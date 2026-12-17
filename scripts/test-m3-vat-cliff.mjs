import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

function collectFiles(dir, extRegex) {
  const result = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...collectFiles(full, extRegex));
    } else if (extRegex.test(entry)) {
      result.push(full);
    }
  }
  return result;
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('../src', import.meta.url)),
      '@lark-apaas/client-toolkit-lite': fileURLToPath(new URL('./test-storage.mjs', import.meta.url)),
    },
  },
});

try {
  const vatCliff = await server.ssrLoadModule('/src/modules/risk-engine/vat-cliff.ts');
  const { DEMO_CASES_2026, WUHAN_ZHICHUANG_DATA, WUHAN_ZHICHUANG_PROFILE } = await server.ssrLoadModule(
    '/src/modules/domain/demo-data.ts',
  );
  const { activateDemoCase } = await server.ssrLoadModule('/src/modules/domain/demo-loader.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');
  const { scopedStorage } = await server.ssrLoadModule('/scripts/test-storage.mjs');

  const {
    calculateVatCliff,
    deriveVatCliffPresetFromEnterprise,
    determineVatCliffZone,
    VAT_CLIFF_SALES_MIN_WAN,
    VAT_CLIFF_SALES_MAX_WAN,
    VAT_CLIFF_INPUT_RATIO_MIN_PCT,
    VAT_CLIFF_INPUT_RATIO_MAX_PCT,
  } = vatCliff;

  // =========================================================================
  // 1. 关键精度基准校验（501 万 / 0% 合规进项 / 13% 税率）与全量整数分零浮点漂移扫描
  // =========================================================================
  const benchmark = calculateVatCliff({
    rolling12mSalesWan: 501,
    inputInvoiceRatioPct: 0,
    vatRatePct: 13,
  });

  // 对比：若直接用 JS 浮点 65.13 - 5.01 会得出 60.120000000000005；整数分引擎必须严格精确等于 60.12
  assert.equal(benchmark.zone, 'cliff');
  assert.equal(benchmark.salesCents, 501_000_000);
  assert.equal(benchmark.smallScaleVat1PctCents, 5_010_000, '小规模 1% 税额应精确为 5,010,000 分（5.01 万元）');
  assert.equal(benchmark.smallScaleVat3PctCents, 15_030_000, '小规模 3% 法定对照税额应精确为 15,030,000 分（15.03 万元）');
  assert.equal(benchmark.outputVatCents, 65_130_000, '一般纳税人 13% 销项税额应精确为 65,130,000 分（65.13 万元）');
  assert.equal(benchmark.inputVatCents, 0);
  assert.equal(benchmark.generalVatCents, 65_130_000, '一般纳税人应纳税额应精确为 65,130,000 分（65.13 万元）');
  assert.equal(benchmark.cliffDeltaCents, 60_120_000, '税负断崖增量应精确为 60,120,000 分（+60.12 万元）');

  assert.equal(benchmark.wan.smallScaleVat1Pct, 5.01);
  assert.equal(benchmark.wan.generalVat, 65.13);
  assert.equal(benchmark.wan.cliffDelta, 60.12);
  assert.equal(benchmark.formatted.smallScaleVat1PctWan, '5.01');
  assert.equal(benchmark.formatted.generalVatWan, '65.13');
  assert.equal(benchmark.formatted.cliffDeltaWanSigned, '+60.12');
  assert.equal(benchmark.effectiveGeneralBurdenBps, 1300);
  assert.equal(benchmark.effectiveGeneralBurdenPct, 13);
  assert.equal(benchmark.burdenJumpMultiple, 13);

  // 全空间遍历扫描（400~800 万 × 0~85% × 13/9/6%），确保无任何非安全整数或浮点格式残余
  let combinationsChecked = 0;
  const twoDecimalPattern = /^[+-]?\d+\.\d{2}$/;
  for (let salesWan = VAT_CLIFF_SALES_MIN_WAN; salesWan <= VAT_CLIFF_SALES_MAX_WAN; salesWan += 1) {
    for (
      let inputPct = VAT_CLIFF_INPUT_RATIO_MIN_PCT;
      inputPct <= VAT_CLIFF_INPUT_RATIO_MAX_PCT;
      inputPct += 5
    ) {
      for (const ratePct of [13, 9, 6]) {
        const res = calculateVatCliff({
          rolling12mSalesWan: salesWan,
          inputInvoiceRatioPct: inputPct,
          vatRatePct: ratePct,
        });
        assert.ok(Number.isSafeInteger(res.salesCents));
        assert.ok(Number.isSafeInteger(res.smallScaleVat1PctCents));
        assert.ok(Number.isSafeInteger(res.smallScaleVat3PctCents));
        assert.ok(Number.isSafeInteger(res.outputVatCents));
        assert.ok(Number.isSafeInteger(res.inputVatCents));
        assert.ok(Number.isSafeInteger(res.generalVatCents));
        assert.ok(Number.isSafeInteger(res.cliffDeltaCents));
        assert.ok(Number.isSafeInteger(res.missingInputBaseCents));

        assert.equal(res.outputVatCents - res.inputVatCents, res.generalVatCents);
        assert.equal(res.generalVatCents - res.smallScaleVat1PctCents, res.cliffDeltaCents);
        assert.match(res.formatted.smallScaleVat1PctWan, twoDecimalPattern);
        assert.match(res.formatted.generalVatWan, twoDecimalPattern);
        assert.match(res.formatted.cliffDeltaWanSigned, twoDecimalPattern);
        assert.match(res.formatted.missingInputBaseWan, twoDecimalPattern);
        combinationsChecked += 1;
      }
    }
  }
  console.log(
    `场景1 PASS: 501万/0%进项/13%基准精确输出 5.01万 / 65.13万 / +60.12万，且 ${combinationsChecked} 组参数组合零浮点尾差`,
  );

  // =========================================================================
  // 2. 500 万红线三区边界判定（449万 -> safe, 450万 -> warning, 500万 -> warning, 501万 -> cliff）
  // =========================================================================
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 400, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'safe');
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 449, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'safe');
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 450, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'warning');
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 488, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'warning');
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 500, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'warning');
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 501, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'cliff');
  assert.equal(calculateVatCliff({ rolling12mSalesWan: 800, inputInvoiceRatioPct: 20, vatRatePct: 13 }).zone, 'cliff');

  // 分级微边界：449.999999 万 vs 450.000000 万 vs 500.000000 万 vs 500.000001 万
  assert.equal(determineVatCliffZone(449_999_999), 'safe');
  assert.equal(determineVatCliffZone(450_000_000), 'warning');
  assert.equal(determineVatCliffZone(500_000_000), 'warning');
  assert.equal(determineVatCliffZone(500_000_001), 'cliff');
  console.log('场景2 PASS: 500 万红线三区边界（449万 safe / 450万 warning / 500万 warning / 501万 cliff）精确闭合');

  // =========================================================================
  // 3. 13% / 9% / 6% 三档税率、3% 税负进项缺口反推、1% 持平临界值与 0% / 85% 极端边界
  // =========================================================================
  const rateExpectations = [
    {
      ratePct: 13,
      breakevenPct: 92.31,
      required3Pct: 76.92,
      at0BurdenBps: 1300,
      at85BurdenBps: 195, // 13% * (1 - 0.85) = 1.95%
      at85DeltaPositive: true,
    },
    {
      ratePct: 9,
      breakevenPct: 88.89,
      required3Pct: 66.67,
      at0BurdenBps: 900,
      at85BurdenBps: 135, // 9% * (1 - 0.85) = 1.35%
      at85DeltaPositive: true,
    },
    {
      ratePct: 6,
      breakevenPct: 83.33,
      required3Pct: 50,
      at0BurdenBps: 600,
      at85BurdenBps: 90, // 6% * (1 - 0.85) = 0.90% (< 1.00% 小规模税负！)
      at85DeltaPositive: false,
    },
  ];

  for (const exp of rateExpectations) {
    const atZero = calculateVatCliff({
      rolling12mSalesWan: 600,
      inputInvoiceRatioPct: 0,
      vatRatePct: exp.ratePct,
    });
    assert.equal(atZero.breakevenInputRatioPct, exp.breakevenPct, `${exp.ratePct}% 档 1% 持平临界进项占比不符`);
    assert.equal(
      atZero.requiredInputRatioFor3PctBurden,
      exp.required3Pct,
      `${exp.ratePct}% 档 3% 税负目标进项占比不符`,
    );
    assert.equal(atZero.inputVatCents, 0);
    assert.equal(atZero.generalVatCents, atZero.outputVatCents);
    assert.equal(atZero.effectiveGeneralBurdenBps, exp.at0BurdenBps);
    assert.equal(atZero.missingInputBaseCents, atZero.requiredInputBaseFor3PctCents);
    assert.ok(atZero.missingInputBaseCents > 0);

    // 验证反推闭环：补齐 missingInputBaseCents 后，按适用税率计算的进项税额足以将实际增值税额压至 <= 3%（smallScaleVat3PctCents）
    const totalBaseAfterFillBig = BigInt(atZero.deductibleInputBaseCents + atZero.missingInputBaseCents);
    const inputVatAfterFillBig = (totalBaseAfterFillBig * BigInt(exp.ratePct) * 100n + 5000n) / 10_000n;
    const vatAfterFillBig = BigInt(atZero.outputVatCents) - inputVatAfterFillBig;
    assert.ok(
      vatAfterFillBig <= BigInt(atZero.smallScaleVat3PctCents),
      `${exp.ratePct}% 档补齐反推缺口后实际增值税额必须 <= 3% 销售额上限`,
    );

    const atMax85 = calculateVatCliff({
      rolling12mSalesWan: 600,
      inputInvoiceRatioPct: 85,
      vatRatePct: exp.ratePct,
    });
    assert.equal(atMax85.effectiveGeneralBurdenBps, exp.at85BurdenBps);
    assert.equal(atMax85.missingInputBaseCents, 0, `${exp.ratePct}% 档在 85% 高合规进项下 3% 税负缺口应为 0`);
    assert.equal(atMax85.formatted.missingInputBaseWan, '0.00');
    if (exp.at85DeltaPositive) {
      assert.ok(atMax85.cliffDeltaCents > 0);
      assert.ok(atMax85.formatted.cliffDeltaWanSigned.startsWith('+'));
    } else {
      assert.ok(atMax85.cliffDeltaCents < 0, '6% 现代服务档在 85% 进项（>83.33%）下实际税负应低于 1% 小规模');
      assert.equal(atMax85.formatted.cliffDeltaWanSigned, '-0.60');
    }
  }
  console.log('场景3 PASS: 13% / 9% / 6% 三档税率、3% 税负缺口反推闭环及 0% / 85% 极端边界全部核验通过');

  // =========================================================================
  // 4. 3 套 2026 Demo 的 v2Benchmarks 映射联动与无痕模式（incognitoMode）零污染校验
  // =========================================================================
  const defaultPreset = deriveVatCliffPresetFromEnterprise(WUHAN_ZHICHUANG_PROFILE, WUHAN_ZHICHUANG_DATA);
  assert.deepEqual(defaultPreset.input, {
    rolling12mSalesWan: 800,
    inputInvoiceRatioPct: 78,
    vatRatePct: 13,
  });

  // 案例一：星辰优选电商（518万 / 22% 进项 / 小规模 0.01 自动按商贸映射为一般纳税人 13% 档）
  const ecomCase = DEMO_CASES_2026.find((c) => c.id === 'ecommerce-2026');
  const ecomPreset = deriveVatCliffPresetFromEnterprise(ecomCase.profile, ecomCase.data);
  assert.deepEqual(ecomPreset.input, {
    rolling12mSalesWan: 518,
    inputInvoiceRatioPct: 22,
    vatRatePct: 13,
  });
  assert.equal(ecomPreset.isSalesClamped, false);
  assert.equal(ecomPreset.isInputRatioClamped, false);
  const ecomSim = calculateVatCliff(ecomPreset.input);
  assert.equal(ecomSim.zone, 'cliff');
  assert.equal(ecomSim.formatted.cliffDeltaWanSigned, '+47.35');

  // 案例二：华通建材商贸（1,260万钳制至滑块上限 800万 / 58% 进项 / 13% 档）
  const tradeCase = DEMO_CASES_2026.find((c) => c.id === 'trade-audit-2026');
  const tradePreset = deriveVatCliffPresetFromEnterprise(tradeCase.profile, tradeCase.data);
  assert.deepEqual(tradePreset.input, {
    rolling12mSalesWan: 800,
    inputInvoiceRatioPct: 58,
    vatRatePct: 13,
  });
  assert.equal(tradePreset.rawRolling12mSalesWan, 1260);
  assert.equal(tradePreset.isSalesClamped, true);

  // 案例三：智元算法科技（640万 / 91% 进项钳制至滑块上限 85% / 6% 现代服务档）
  const techCase = DEMO_CASES_2026.find((c) => c.id === 'hightech-subsidy-2026');
  const techPreset = deriveVatCliffPresetFromEnterprise(techCase.profile, techCase.data);
  assert.deepEqual(techPreset.input, {
    rolling12mSalesWan: 640,
    inputInvoiceRatioPct: 85,
    vatRatePct: 6,
  });
  assert.equal(techPreset.rawInputInvoiceRatioPct, 91);
  assert.equal(techPreset.isInputRatioClamped, true);
  const techSim = calculateVatCliff(techPreset.input);
  assert.equal(techSim.zone, 'cliff');
  assert.equal(techSim.missingInputBaseCents, 0);
  assert.equal(techSim.formatted.cliffDeltaWanSigned, '-0.64');

  // 验证无痕模式下切换案例 + 反复试算零 localStorage 写入，且绝不污染原始报告台账快照
  storage.clearAllClientStorage();
  storage.setIncognitoMode(true);
  const { report: incognitoReport } = activateDemoCase('ecommerce-2026');
  const beforeSnapshotJson = JSON.stringify(incognitoReport.inputSnapshot);
  const derivedInIncognito = deriveVatCliffPresetFromEnterprise(
    incognitoReport.profile,
    incognitoReport.inputSnapshot,
  );
  calculateVatCliff({ ...derivedInIncognito.input, rolling12mSalesWan: 750, inputInvoiceRatioPct: 10 });
  assert.equal(JSON.stringify(incognitoReport.inputSnapshot), beforeSnapshotJson, '试算器不得污染原始台账快照');
  assert.ok(!scopedStorage.getItem('taxshield_v2_report'), '无痕模式下试算不得产生任何持久化写入');
  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();
  console.log('场景4 PASS: 3 套 2026 Demo v2Benchmarks 精准映射（518万/13%、800万/13%、640万/6%）且遵守无痕零存储约束');

  // =========================================================================
  // 5. 页面嵌入、双视图话术、法条引用与全仓库零国际准则术语静态核验
  // =========================================================================
  const srcDir = fileURLToPath(new URL('../src', import.meta.url));
  const simulatorSource = readFileSync(join(srcDir, 'components', 'VatCliffSimulator.tsx'), 'utf8');
  const dashboardSource = readFileSync(join(srcDir, 'pages', 'DashboardPage', 'DashboardPage.tsx'), 'utf8');
  const riskPageSource = readFileSync(join(srcDir, 'pages', 'RiskAnalysisPage', 'RiskAnalysisPage.tsx'), 'utf8');

  assert.ok(dashboardSource.includes('<VatCliffSimulator'), '首页 DashboardPage 必须嵌入 VatCliffSimulator');
  assert.ok(riskPageSource.includes('<VatCliffSimulator'), '风险分析页 RiskAnalysisPage 必须嵌入 VatCliffSimulator');
  assert.ok(
    simulatorSource.includes('2026《增值税法》500 万红线复核与追溯补税测算') &&
      simulatorSource.includes('500 万红线税负断崖模拟器'),
    'VatCliffSimulator 必须具备事务所审计视图与企业自查视图双话术标题',
  );
  assert.ok(
    simulatorSource.includes('PRC-TAX-VAT2026-THRESHOLD') && simulatorSource.includes('PRC-TAX-ADMIN'),
    'VatCliffSimulator 必须关联引用 M2 四法库中的 2026《增值税法》与《税收征收管理法》滞纳金条款',
  );

  const forbiddenAcronymPattern = /\b(?:IFRS|ISA|IAS|GAAP|SOX|GDPR|AICPA)\b/i;
  const forbiddenUsGaapPattern = /US\s*GAAP/i;
  const allSrcFiles = collectFiles(srcDir, /\.(?:ts|tsx|js|mjs|css)$/);
  for (const filePath of allSrcFiles) {
    const content = readFileSync(filePath, 'utf8');
    assert.equal(
      forbiddenAcronymPattern.test(content) || forbiddenUsGaapPattern.test(content),
      false,
      `发现禁止出现的境外会计/审计准则术语: ${filePath}`,
    );
  }
  console.log(`场景5 PASS: 首页与风险分析页嵌入、双视图话术、法条挂载及全库 ${allSrcFiles.length} 个源码文件零境外准则术语校验通过`);

  console.log('\n✅ M3 阶段（2026《增值税法》500 万红线“税负断崖”动态交互试算器）全部自动化验收测试通过！');
} finally {
  await server.close();
}
