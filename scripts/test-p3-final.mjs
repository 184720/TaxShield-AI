import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { utils, write } from 'xlsx';

function makeWorkbookFile(rows, fileName) {
  const wb = utils.book_new();
  const ws = utils.json_to_sheet(rows);
  utils.book_append_sheet(wb, ws, 'Sheet1');
  const buf = write(wb, { type: 'array', bookType: 'xlsx' });
  return new File([buf], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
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
  const { parseSpreadsheet } = await server.ssrLoadModule('/src/modules/import/file-parser.ts');
  const { mapInvoice } = await server.ssrLoadModule('/src/modules/import/mapping.ts');
  const { evaluateRiskRules } = await server.ssrLoadModule('/src/modules/risk-engine/riskRules.ts');
  const { runRiskEngine } = await server.ssrLoadModule('/src/modules/risk-engine/index.ts');
  const { WUHAN_ZHICHUANG_PROFILE, createRectifiedDemoData } = await server.ssrLoadModule('/src/modules/domain/demo-data.ts');
  const {
    formatHealthScoreDelta,
    formatSignedDelta,
    formatSignedMoneyDelta,
  } = await server.ssrLoadModule('/src/modules/report/report-diff.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');

  // 1. 红字冲红净额口径：正数红字行负向冲红 & 全额红冲供应商不虚增集中度
  const fullRedFlushFile = makeWorkbookFile(
    [
      { 购销方名称: '甲供应商', 金额: 200_000, 税额: 26_000, 红字标识: '正常' },
      { 购销方名称: '甲供应商', 金额: 200_000, 税额: 26_000, 红字标识: '红字' }, // 正数金额但命中 redFlag，按 -200,000 冲红
      { 购销方名称: '乙供应商', 金额: 60_000, 税额: 7_800, 红字标识: '正常' },
      { 购销方名称: '丙供应商', 金额: 40_000, 税额: 5_200, 红字标识: '正常' },
    ],
    'invoice-full-red-flush.xlsx',
  );
  const parsedFullFlush = await parseSpreadsheet(fullRedFlushFile, 'invoice');
  const mappedFullFlush = mapInvoice(parsedFullFlush);
  assert.ok(mappedFullFlush);
  assert.equal(mappedFullFlush.invoicedRevenue, 100_000, '正数红字行应按负向冲红计入 invoicedRevenue');
  assert.equal(mappedFullFlush.outputTax, 13_000, '正数红字行税额应同步冲红');
  assert.equal(mappedFullFlush.redInvoiceAmount, 200_000, 'redInvoiceAmount 仍应累计 Math.abs(amount)');
  assert.equal(mappedFullFlush.supplierConcentration, 0.6, '全额红冲的甲供应商净额为 0，不应虚增集中度，最大正净额为乙供应商 60%');

  const priorReturnFile = makeWorkbookFile(
    [
      { 购销方名称: '甲供应商', 金额: 80_000, 税额: 10_400, 红字标识: '正常' },
      { 购销方名称: '乙供应商', 金额: 20_000, 税额: 2_600, 红字标识: '正常' },
      { 购销方名称: '丙供应商', 金额: -30_000, 税额: -3_900, 红字标识: '红字' },
    ],
    'invoice-prior-return.xlsx',
  );
  const mappedPriorReturn = mapInvoice(await parseSpreadsheet(priorReturnFile, 'invoice'));
  assert.ok(mappedPriorReturn);
  assert.equal(mappedPriorReturn.invoicedRevenue, 70_000);
  assert.equal(mappedPriorReturn.redInvoiceAmount, 30_000);
  assert.equal(mappedPriorReturn.supplierConcentration, 0.8, '负净额供应商截断为 0，正净额分母 100,000，集中度 0.8');
  console.log('场景1 PASS: 红字冲红净额口径、invoicedRevenue 与供应商净额集中度校验通过');

  // 2. 小规模纳税人增值税建议与影响额兜底
  const smallScaleProfile = { ...WUHAN_ZHICHUANG_PROFILE, taxpayerType: 'small-scale' };
  const highBurdenSmallScale = createRectifiedDemoData();
  highBurdenSmallScale.financial.accountingRevenue = 500_000;
  highBurdenSmallScale.declaration.declaredRevenue = 500_000;
  highBurdenSmallScale.declaration.vatPayable = 22_500; // 4.5% > 3.5%
  highBurdenSmallScale.invoice.invoicedRevenue = 500_000;
  highBurdenSmallScale.invoice.outputTax = 22_500; // outputTax === vatPayable 且 inputTax === 0
  highBurdenSmallScale.invoice.inputTax = 0;

  const ssBurdenEval = evaluateRiskRules(smallScaleProfile, highBurdenSmallScale);
  const ssBurdenVat = ssBurdenEval.risks.find((risk) => risk.id === 'vat');
  assert.ok(ssBurdenVat);
  assert.equal(ssBurdenVat.impactAmount, 5_000, '仅税负超 3.5% 且差额为 0 时应按超出 3.5% 差额 5,000 元兜底');
  assert.ok(!ssBurdenVat.suggestion.summary.includes('抵扣链条'), '小规模纯税负异常不应照搬一般纳税人进项抵扣链条建议');
  assert.ok(!ssBurdenVat.suggestion.requiredMaterials.includes('进项发票清单'), '小规模纯税负异常资料清单不应要求进项发票清单');
  assert.ok(ssBurdenVat.suggestion.summary.includes('征收率'), '小规模建议应聚焦征收率、免税额度与开票口径');

  const ssInputTaxData = structuredClone(highBurdenSmallScale);
  ssInputTaxData.declaration.vatPayable = 5_000;
  ssInputTaxData.invoice.outputTax = 5_000;
  ssInputTaxData.invoice.inputTax = 1_500;
  const ssInputVat = evaluateRiskRules(smallScaleProfile, ssInputTaxData).risks.find((risk) => risk.id === 'vat');
  assert.ok(ssInputVat);
  assert.equal(ssInputVat.impactAmount, 1_500);
  assert.ok(ssInputVat.suggestion.summary.includes('纳税人身份') && ssInputVat.suggestion.summary.includes('进项'));
  console.log('场景2 PASS: 小规模纳税人增值税专属整改建议与超 3.5% 影响额兜底校验通过');

  // 3. 高新技术企业开关持久化与研发优惠规则联动
  storage.saveProfile({ ...WUHAN_ZHICHUANG_PROFILE, isHighTechEnterprise: true });
  const loadedHighTech = storage.loadProfile();
  assert.equal(loadedHighTech.isHighTechEnterprise, true);
  const highTechReport = runRiskEngine(loadedHighTech, createRectifiedDemoData());
  assert.equal(highTechReport.risks.some((risk) => risk.id === 'benefit'), false, '开启高新技术企业后不应触发研发优惠可能漏享');

  storage.saveProfile({ ...WUHAN_ZHICHUANG_PROFILE, isHighTechEnterprise: false });
  const nonHighTechReport = runRiskEngine(storage.loadProfile(), createRectifiedDemoData());
  assert.equal(nonHighTechReport.risks.some((risk) => risk.id === 'benefit'), true, '关闭高新技术企业后应恢复触发研发优惠可能漏享');
  console.log('场景3 PASS: 高新技术企业画像开关持久化与 benefit 规则联动校验通过');

  // 4. 重新生成整改方案同步刷新对应 (reportId, riskId) Checklist 且不影响旧报告与其他风险
  const reportOld = runRiskEngine(WUHAN_ZHICHUANG_PROFILE, createRectifiedDemoData());
  const reportCurrent = runRiskEngine(WUHAN_ZHICHUANG_PROFILE, createRectifiedDemoData());
  storage.saveReport(reportOld);
  storage.saveReport(reportCurrent);

  const oldPlan = {
    id: `rectification-${reportOld.reportId}-vat`,
    reportId: reportOld.reportId,
    riskId: 'vat',
    summary: '旧报告方案',
    steps: ['旧报告步骤1', '旧报告步骤2'],
    requiredMaterials: ['申报表'],
    precautions: ['复核'],
    status: 'pending',
    provider: 'mock',
    model: 'fixed-template-v1',
    generatedAt: '2026-12-12T08:00:00.000Z',
  };
  storage.saveRectificationPlan(oldPlan);
  const oldItemsBefore = storage.loadChecklists(reportOld.reportId);
  storage.toggleChecklistItem(oldItemsBefore[0].id);

  const otherRiskPlan = {
    id: `rectification-${reportCurrent.reportId}-cit`,
    reportId: reportCurrent.reportId,
    riskId: 'cit',
    summary: '当前报告其他风险方案',
    steps: ['CIT步骤1', 'CIT步骤2'],
    requiredMaterials: ['费用明细账'],
    precautions: ['复核'],
    status: 'pending',
    provider: 'mock',
    model: 'fixed-template-v1',
    generatedAt: '2026-12-12T08:01:00.000Z',
  };
  storage.saveRectificationPlan(otherRiskPlan);
  for (const item of storage.loadChecklists(reportCurrent.reportId).filter((i) => i.riskId === 'cit')) {
    storage.toggleChecklistItem(item.id);
  }

  const currentVatV1 = {
    id: `rectification-${reportCurrent.reportId}-vat`,
    reportId: reportCurrent.reportId,
    riskId: 'vat',
    summary: '初版方案',
    steps: ['初版步骤A', '初版步骤B'],
    requiredMaterials: ['申报表'],
    precautions: ['复核'],
    status: 'pending',
    provider: 'mock',
    model: 'fixed-template-v1',
    generatedAt: '2026-12-12T08:02:00.000Z',
  };
  storage.saveRectificationPlan(currentVatV1);
  for (const item of storage.loadChecklists(reportCurrent.reportId).filter((i) => i.riskId === 'vat')) {
    storage.toggleChecklistItem(item.id);
  }
  assert.equal(storage.loadReport().remediationStatus.vat, 'completed');

  // 重新生成 vat 方案（新步骤）
  const currentVatV2 = {
    ...currentVatV1,
    summary: '新版 AI 整改方案',
    steps: ['新步骤1：核对销项台账', '新步骤2：复核进项凭证', '新步骤3：形成合规说明'],
    provider: 'qwen',
    model: 'deepseek-chat',
    generatedAt: '2026-12-12T08:05:00.000Z',
  };
  storage.saveRectificationPlan(currentVatV2);

  const refreshedVatItems = storage.loadChecklists(reportCurrent.reportId).filter((i) => i.riskId === 'vat');
  assert.deepEqual(refreshedVatItems.map((i) => i.content), currentVatV2.steps, '重新生成方案后应同步刷新对应 Checklist 步骤');
  assert.ok(refreshedVatItems.every((i) => i.done === false), '新生成的 Checklist 应重置为未勾选');
  assert.equal(storage.loadReport().remediationStatus.vat, 'pending', '刷新 Checklist 后应重算当前风险整改状态为 pending');
  assert.equal(storage.loadRectificationPlans(reportCurrent.reportId).find((p) => p.riskId === 'vat')?.status, 'pending');

  // 验证当前报告其他风险与旧报告 Checklist 均未受影响
  const citItemsAfter = storage.loadChecklists(reportCurrent.reportId).filter((i) => i.riskId === 'cit');
  assert.equal(citItemsAfter.length, 2);
  assert.ok(citItemsAfter.every((i) => i.done === true), '同一报告其他风险的 Checklist 不应受影响');
  assert.equal(storage.loadReport().remediationStatus.cit, 'completed');

  const oldItemsAfter = storage.loadChecklists(reportOld.reportId);
  assert.deepEqual(oldItemsAfter.map((i) => i.content), ['旧报告步骤1', '旧报告步骤2']);
  assert.equal(oldItemsAfter[0].done, true, '旧报告的 Checklist 勾选状态不应受影响');
  assert.equal(oldItemsAfter[1].done, false);
  assert.equal(storage.loadReportById(reportOld.reportId)?.remediationStatus?.vat, 'in-progress');
  console.log('场景4 PASS: 重新生成整改方案同步刷新对应 Checklist，且严格隔离其他风险与旧报告');

  // 5. 复检健康分与金额变化文案格式化无双符号
  assert.equal(formatHealthScoreDelta(12), '提升 +12 分');
  assert.equal(formatHealthScoreDelta(-12), '下降 12 分');
  assert.equal(formatHealthScoreDelta(0), '持平 0 分');
  assert.equal(formatHealthScoreDelta(-0), '持平 0 分');
  assert.equal(formatSignedDelta(3, ' 项'), '+3 项');
  assert.equal(formatSignedDelta(-5, ' 项'), '-5 项');
  assert.equal(formatSignedDelta(0, ' 项'), '0 项');
  assert.equal(formatSignedMoneyDelta(12000), '+¥12,000');
  assert.equal(formatSignedMoneyDelta(-134300), '-¥134,300');
  assert.equal(formatSignedMoneyDelta(0), '¥0');
  for (let d = -100; d <= 100; d++) {
    const text = formatHealthScoreDelta(d);
    assert.ok(!text.includes('+-') && !text.includes('-+') && !text.includes('提升-'), `分差文案异常: ${text}`);
  }
  console.log('场景5 PASS: 健康分上升/下降/持平及风险数/金额变化格式化无 +- 双符号');

  // 6. V1 遗留文件与旧路由已清理
  const removedFiles = [
    'src/lib/tax-store.ts',
    'src/lib/risk-calc.ts',
    'src/data/gauge.ts',
    'src/data/suggestions.ts',
    'src/data/testdata.ts',
    'src/pages/DataInputPage/DataInputPage.tsx',
    'src/pages/RiskResultPage/RiskResultPage.tsx',
    'src/pages/SuggestionPage/SuggestionPage.tsx',
    'src/pages/ExamplePage/ExamplePage.tsx',
  ];
  for (const relPath of removedFiles) {
    assert.equal(existsSync(resolve(relPath)), false, `V1 遗留文件应已删除: ${relPath}`);
  }
  const appSource = readFileSync(resolve('src/app.tsx'), 'utf8');
  assert.doesNotMatch(appSource, /DataInputPage|RiskResultPage|SuggestionPage|path=["'](?:result|suggestions)["']/);
  console.log('场景6 PASS: V1 遗留文件、旧 Store 与废弃路由已全部清理');
} finally {
  await server.close();
}
