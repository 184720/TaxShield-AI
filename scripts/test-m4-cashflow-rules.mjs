import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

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
  const parser = await server.ssrLoadModule('/src/modules/import/cashflow-parser.ts');
  const rules = await server.ssrLoadModule('/src/modules/risk-engine/cashflow-rules.ts');
  const { DEMO_CASES_2026 } = await server.ssrLoadModule('/src/modules/domain/demo-data.ts');
  const { activateDemoCase } = await server.ssrLoadModule('/src/modules/domain/demo-loader.ts');
  const privacy = await server.ssrLoadModule('/src/modules/privacy/desensitizer.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');
  const { scopedStorage } = await server.ssrLoadModule('/scripts/test-storage.mjs');

  const {
    parseAmountToCents,
    parseCashflowMatrix,
    parseCashflowWorkbookData,
    registerCashflowEntities,
  } = parser;
  const {
    runCashflowAudit,
    formatCentsToYuan,
    CASHFLOW_RULE_CATALOG,
  } = rules;

  // =========================================================================
  // 1. 流水解析器：双列借贷、单列正负、方向+金额、千分位/货币符/括号负数与 XLSX 二进制解析校验
  // =========================================================================
  assert.equal(parseAmountToCents('¥1,234,567.89'), 123_456_789);
  assert.equal(parseAmountToCents('-￥30,000.05'), -3_000_005);
  assert.equal(parseAmountToCents('(450,000.00)'), -45_000_000);
  assert.equal(parseAmountToCents('0.1'), 10);
  assert.equal(parseAmountToCents('0.2'), 20);
  assert.equal((parseAmountToCents('0.1') ?? 0) + (parseAmountToCents('0.2') ?? 0), 30, '整数分彻底消除 0.1 + 0.2 浮点尾差');
  assert.equal(formatCentsToYuan(45_000_000), '450,000.00');

  // 含前置说明行、空行、合计行、双列借贷发生额的模拟网银 Excel 工作簿
  const bankSheetMatrix = [
    ['中国某某银行企业网银历史交易明细表'],
    ['账号：6222021200001111222', '币种：人民币', '单位：元'],
    [],
    ['记账日期', '对方账户名', '对方账号', '贷方发生额', '借方发生额', '业务摘要', '附言', '交易渠道'],
    ['2026年01月15日', '杭州云锦商贸有限公司', '3301018800991122', '¥128,450.35', '', '货款结算', '合同A01', '企业网银'],
    ['2026/01/18', '赵明（个人微信）', 'wxid_zm01', '', '￥15,200.65', '日常转账', '零散采购', '微信支付'],
    ['', '', '', '', '', '', '', ''],
    ['本页合计', '', '', '128,450.35', '15,200.65', '', '', ''],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(bankSheetMatrix);
  XLSX.utils.book_append_sheet(wb, ws, '企业对账单');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const parsedDual = await parseCashflowWorkbookData(xlsxBuf, { fileName: '企业网银对账单.xlsx' });
  assert.equal(parsedDual.amountMode, 'debit-credit');
  assert.equal(parsedDual.headerRowIndex, 4, '应自动跳过前 3 行网银表头说明行并定位第 4 行表头');
  assert.equal(parsedDual.transactions.length, 2, '空行与本页合计行必须被自动剔除');
  assert.equal(parsedDual.totalInflowCents, 12_845_035);
  assert.equal(parsedDual.totalOutflowCents, 1_520_065);
  assert.equal(parsedDual.transactions[1].counterpartyKind, 'person', '带“(个人微信)”备注的户名必须识别为自然人');
  assert.equal(parsedDual.transactions[1].channel, 'wechat');

  // 单列正负金额 CSV 测试（含带引号千分位与括号负数）
  const validSignedCsv = [
    '交易时间,交易对方,交易金额,商品说明,支付方式',
    '2026-03-05,抖音电商结算专户,"+52,300.80",店铺结算提现,抖音电商',
    '2026-03-06,李四,"-8,600.20",转账到个人支付宝,支付宝',
    '2026-03-07,某商业银行,"(1,200.00)",账户服务支出,企业网银',
  ].join('\n');
  const parsedSigned = await parseCashflowWorkbookData(validSignedCsv, { fileName: '平台流水.csv' });
  assert.equal(parsedSigned.amountMode, 'signed');
  assert.equal(parsedSigned.transactions.length, 3);
  assert.equal(parsedSigned.totalInflowCents, 5_230_080);
  assert.equal(parsedSigned.totalOutflowCents, 980_020);

  // 退票冲正不应误判为资金回流
  const reversalMatrix = [
    ['交易日期', '对方户名', '收入金额', '支出金额', '摘要'],
    ['2026-04-01', '武汉宏达设备有限公司', '', '200,000.00', '支付设备采购款'],
    ['2026-04-02', '武汉宏达设备有限公司', '200,000.00', '', '账号户名不符银行退票退回'],
  ];
  const reversalParsed = parseCashflowMatrix(reversalMatrix);
  const reversalAudit = runCashflowAudit({
    transactions: reversalParsed.transactions,
    declaredRevenueCents: 100_000_000,
  });
  assert.equal(
    reversalAudit.findings.some((f) => f.ruleId === 'CF_ROUND_TRIP_LARGE_INT'),
    false,
    '银行退票/错账冲正必须排除，不得误判为疑似资金回流',
  );
  console.log('场景1 PASS: 双列借贷 XLSX、单列正负 CSV、千分位/括号负数解析精度与银行退票防误判校验通过');

  // =========================================================================
  // 2. 三套 2026 行业 Demo 预置流水精确命中与零误报端到端验证
  // =========================================================================
  assert.equal(CASHFLOW_RULE_CATALOG.length, 4, '应完整导出 WP-CF-01 ~ WP-CF-04 四项初筛规则目录');
  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();

  // --- 案例一：星辰优选电商（命中 CF_FOUR_DIM_GAP + CF_PRIVATE_MIXING，且正常工资绝不误报） ---
  privacy.resetDesensitizerSession();
  const { cashflowAudit: cfCase1 } = activateDemoCase('ecommerce-2026');
  const case1Rules = cfCase1.findings.map((f) => f.ruleId);
  assert.equal(cfCase1.summary.transactionCount, 17);
  assert.ok(case1Rules.includes('CF_FOUR_DIM_GAP'), '案例一必须命中 WP-CF-01 四维收入勾稽差异');
  assert.ok(case1Rules.includes('CF_PRIVATE_MIXING'), '案例一必须命中 WP-CF-02 公私混同转私卡');
  assert.equal(case1Rules.includes('CF_SHAREHOLDER_LOAN'), false, '案例一不应误报股东跨年借款');
  assert.equal(case1Rules.includes('CF_ROUND_TRIP_LARGE_INT'), false, '案例一不应误报回流或整万异常');

  // 确认四维口径：526 万经营流入 vs 345 万申报销售额，差额 +181 万元，且内部调拨 18 万与退货退款 2.46 万已剔除
  assert.equal(cfCase1.fourDimReconciliation.operatingInflowCents, 526_000_000);
  assert.equal(cfCase1.fourDimReconciliation.declaredRevenueCents, 345_000_000);
  assert.equal(cfCase1.fourDimReconciliation.gapCents, 181_000_000);
  assert.equal(cfCase1.fourDimReconciliation.excludedInternalTransferCents, 18_000_000);
  assert.equal(cfCase1.fourDimReconciliation.excludedRefundCents, 2_460_000);

  // 确认 2 笔「员工工资发放」绝未进入异常样本清单
  const case1PrivateSamples = cfCase1.flaggedSamples.filter((s) => s.ruleId === 'CF_PRIVATE_MIXING');
  assert.equal(case1PrivateSamples.length, 5, '案例一应精确锁定 5 笔违规转私卡/个人微信/个人支付宝');
  assert.equal(
    cfCase1.flaggedSamples.some((s) => /工资|薪酬/.test(s.summary)),
    false,
    '正常员工工资发放记录严禁被误判为公私混同',
  );

  // 法条绑定校验
  const fFourDim = cfCase1.findings.find((f) => f.ruleId === 'CF_FOUR_DIM_GAP');
  const fPrivate = cfCase1.findings.find((f) => f.ruleId === 'CF_PRIVATE_MIXING');
  assert.ok(fFourDim.policyRefs.some((p) => p.id === 'PRC-TAX-810'));
  assert.ok(fFourDim.policyRefs.some((p) => p.id === 'PRC-TAX-VAT2026-THRESHOLD'));
  assert.ok(fFourDim.policyRefs.some((p) => p.id === 'PRC-AUD-CSA1313'));
  assert.ok(fPrivate.policyRefs.some((p) => p.id === 'PRC-ECO-COMP2024'));
  assert.ok(fPrivate.policyRefs.some((p) => p.id === 'PRC-ACC-LAW2024'));
  assert.ok(fPrivate.policyRefs.some((p) => p.id === 'PRC-AUD-CSA1141'));

  // --- 案例二：华通建材商贸（命中 CF_SHAREHOLDER_LOAN 45万->9.00万个税 + CF_ROUND_TRIP_LARGE_INT） ---
  privacy.resetDesensitizerSession();
  const { cashflowAudit: cfCase2 } = activateDemoCase('trade-audit-2026');
  const case2Rules = cfCase2.findings.map((f) => f.ruleId);
  assert.equal(cfCase2.summary.transactionCount, 15);
  assert.ok(case2Rules.includes('CF_SHAREHOLDER_LOAN'), '案例二必须命中 WP-CF-03 自然人股东跨年借款');
  assert.ok(case2Rules.includes('CF_ROUND_TRIP_LARGE_INT'), '案例二必须命中 WP-CF-04 快进快出回流与整万大额往来');
  assert.equal(case2Rules.includes('CF_FOUR_DIM_GAP'), false);
  assert.equal(case2Rules.includes('CF_PRIVATE_MIXING'), false);

  const fLoan = cfCase2.findings.find((f) => f.ruleId === 'CF_SHAREHOLDER_LOAN');
  assert.equal(fLoan.amountCents, 45_000_000, '跨年未归还股东借款净额应精确为 45,000,000 分（45.00 万元）');
  assert.equal(
    fLoan.estimatedTaxExposureCents,
    9_000_000,
    '45 万元跨年借款按 20% 视同分红个税必须精确等于 9,000,000 分（9.00 万元）',
  );
  assert.equal(cfCase2.summary.totalTaxExposureCents, 9_000_000);
  assert.ok(fLoan.policyRefs.some((p) => p.id === 'PRC-TAX-158'));
  assert.ok(fLoan.policyRefs.some((p) => p.id === 'PRC-ECO-COMP2024'));

  const fRoundTrip = cfCase2.findings.find((f) => f.ruleId === 'CF_ROUND_TRIP_LARGE_INT');
  assert.ok(fRoundTrip.policyRefs.some((p) => p.id === 'PRC-AUD-CSA1141'));
  assert.ok(fRoundTrip.policyRefs.some((p) => p.id === 'PRC-TAX-ADMIN'));
  assert.ok(
    cfCase2.flaggedSamples.some((s) => s.ruleId === 'CF_ROUND_TRIP_LARGE_INT' && s.pairedTransactionId),
    '案例二抽凭样本必须包含配对的 <=3 天同对手快进快出回流流水',
  );

  // --- 案例三：智元算法科技（工资、社保、公积金、差旅报销、120万政府科技补贴、正常对公收款 -> 4 项规则全部零误报） ---
  privacy.resetDesensitizerSession();
  const { cashflowAudit: cfCase3 } = activateDemoCase('hightech-subsidy-2026');
  assert.equal(cfCase3.summary.transactionCount, 16);
  assert.equal(cfCase3.fourDimReconciliation.excludedGovSubsidyCents, 120_000_000, '120 万元政府科研专项补贴必须精准剔除');
  assert.equal(cfCase3.fourDimReconciliation.operatingInflowCents, 640_000_000, '经营性流入应精确等于 640.00 万元申报收入');
  assert.equal(cfCase3.fourDimReconciliation.gapCents, 0);
  assert.equal(cfCase3.fourDimReconciliation.triggered, false);
  assert.equal(cfCase3.findings.length, 0, '案例三 4 项流水初筛规则必须全部无异常（零误报）');
  assert.equal(cfCase3.flaggedSamples.length, 0, '案例三待抽凭异常样本必须为 0 笔');
  assert.equal(cfCase3.summary.overallLevel, 'low');
  console.log('场景2 PASS: 案例一(WP-CF-01+02)、案例二(WP-CF-03 45万->9.00万个税 + WP-CF-04)、案例三(120万补贴/工资/社保/对公回款零误报)全部精准闭环');

  // =========================================================================
  // 3. 隐私防泄漏与本地存储配额铁律校验（剥离原始流水行、实体脱敏、无痕零写入、普通模式 30 条截断）
  // =========================================================================
  // 3.1 验证 FORBIDDEN_RAW_DETAIL_KEYS 递归剥离 cashflowRows / bankTransactions / rawTransactions
  const dirtyObject = {
    reportId: 'rep-m4-privacy-test',
    summaryNote: '客户陈阿强（个人支付宝）账号 6228480033889911223 存在异常往来',
    cashflowRows: [{ date: '2026-01-01', amount: 88888, secret: 'RAW_ROW_1' }],
    nested: {
      bankTransactions: [{ id: 'tx-1', secret: 'RAW_BANK_TX' }],
      rawTransactions: [{ id: 'tx-2', secret: 'RAW_PLATFORM_TX' }],
      cashflowTransactions: [{ id: 'tx-3', secret: 'RAW_CF_TX' }],
      keepMetric: '181.00 万元',
    },
  };
  const strippedOnly = privacy.stripRawDetailFields(dirtyObject);
  const strippedJson = JSON.stringify(strippedOnly);
  assert.equal(strippedJson.includes('RAW_ROW_1'), false, 'cashflowRows 必须被强制剥离');
  assert.equal(strippedJson.includes('RAW_BANK_TX'), false, 'bankTransactions 必须被强制剥离');
  assert.equal(strippedJson.includes('RAW_PLATFORM_TX'), false, 'rawTransactions 必须被强制剥离');
  assert.equal(strippedJson.includes('RAW_CF_TX'), false, 'cashflowTransactions 必须被强制剥离');
  assert.equal(strippedOnly.nested.keepMetric, '181.00 万元');

  // 验证流水对手与账号注册到 DesensitizerEngine 后的文本脱敏效果
  privacy.resetDesensitizerSession();
  const ecomPreset = DEMO_CASES_2026.find((c) => c.id === 'ecommerce-2026');
  const ecomParsed = parseCashflowMatrix(ecomPreset.demoCashflowMatrix, {
    auditedEnterpriseName: ecomPreset.profile.name,
  });
  const regEntities = registerCashflowEntities(ecomParsed.transactions);
  assert.ok(regEntities.personNames.includes('林星辰'));
  assert.ok(regEntities.bankAccounts.includes('6228480033889911223'));
  const sanitizedSample = privacy.desensitizeValue(dirtyObject);
  const sanitizedStr = JSON.stringify(sanitizedSample);
  assert.equal(sanitizedStr.includes('陈阿强'), false, '流水解析注册的自然人户名应被自动脱敏');
  assert.equal(sanitizedStr.includes('6228480033889911223'), false, '流水解析注册的银行卡号应被自动脱敏');
  assert.ok(sanitizedStr.includes('银行账号_B'), '银行账号应替换为 银行账号_Bxx 代号');

  // 3.2 验证无痕审阅模式（incognitoMode）下零 localStorage / scopedStorage 写入
  storage.clearAllClientStorage();
  storage.setIncognitoMode(true);
  activateDemoCase('ecommerce-2026');
  assert.ok(
    !scopedStorage.getItem('taxshield_v2_cashflow_audit'),
    '无痕审阅模式下流水初筛结果严禁写入 localStorage',
  );
  assert.equal(
    storage.loadCashflowAudit()?.result.summary.findingCount,
    2,
    '无痕审阅模式下当前会话内存态应可正常读取流水初筛结果',
  );

  // 3.3 验证普通模式下持久化自动截断至最多前 30 条样本，且绝不存全量原始流水
  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();
  const fortyFivePrivateMatrix = [
    ['交易日期', '对方户名', '收入金额', '支出金额', '摘要'],
    ...Array.from({ length: 45 }, (_, idx) => [
      `2026-05-${String((idx % 28) + 1).padStart(2, '0')}`,
      '林星辰',
      '',
      '12,345.00',
      `第${idx + 1}笔违规转私卡周转`,
    ]),
  ];
  const bigParsed = parseCashflowMatrix(fortyFivePrivateMatrix);
  const bigAudit = runCashflowAudit({
    transactions: bigParsed.transactions,
    declaredRevenueCents: 100_000_000,
  });
  assert.equal(bigAudit.flaggedSamples.length, 45);

  storage.saveCashflowAudit({
    profileId: 'test-cap-profile',
    enterpriseName: '测试配额企业',
    dataSource: 'uploaded',
    fileName: '45笔转私测试.xlsx',
    analyzedAt: new Date().toISOString(),
    result: bigAudit,
  });

  // 当前会话内存态保留完整 45 条供实时展示
  assert.equal(storage.loadCashflowAudit()?.result.flaggedSamples.length, 45);

  // 检查实际写入持久化层的原始 JSON 字符串：最多 30 条样本，且不含 transactions 原始数组
  const rawPersistedJson = scopedStorage.getItem('taxshield_v2_cashflow_audit');
  assert.ok(rawPersistedJson, '普通模式下应持久化轻量初筛摘要');
  const parsedPersisted = JSON.parse(rawPersistedJson);
  assert.equal(parsedPersisted.result.flaggedSamples.length, 30, '持久化样本必须严格截断至前 30 条');
  assert.equal(parsedPersisted.isSampleTruncated, true);
  assert.equal('transactions' in parsedPersisted, false, '持久化记录严禁包含全量原始流水');
  assert.equal('transactions' in parsedPersisted.result, false, 'CashflowAuditResult 严禁携带全量原始流水');

  // 模拟浏览器刷新（清空会话内存缓存后从 scopedStorage 恢复）
  storage.resetSessionCashflowMemory();
  const restoredAfterReload = storage.loadCashflowAudit();
  assert.equal(restoredAfterReload?.result.flaggedSamples.length, 30);
  assert.equal(restoredAfterReload?.isSampleTruncated, true);

  // 验证一键清空当前客户数据同步归零流水状态
  storage.clearAllClientStorage();
  assert.equal(storage.loadCashflowAudit(), null);
  assert.ok(!scopedStorage.getItem('taxshield_v2_cashflow_audit'));
  privacy.resetDesensitizerSession();
  console.log('场景3 PASS: 原始流水强制剥离、流水对手脱敏注册、无痕零写入、普通模式 30 条样本截断与一键清空同步归零验证通过');

  // =========================================================================
  // 4. 三页面 UI 集成与全仓库 src/ 零境外会计/审计准则术语静态扫描
  // =========================================================================
  const srcDir = fileURLToPath(new URL('../src', import.meta.url));
  const uploadPageSrc = readFileSync(join(srcDir, 'pages', 'UploadPage', 'UploadPage.tsx'), 'utf8');
  const dashboardSrc = readFileSync(join(srcDir, 'pages', 'DashboardPage', 'DashboardPage.tsx'), 'utf8');
  const riskPageSrc = readFileSync(join(srcDir, 'pages', 'RiskAnalysisPage', 'RiskAnalysisPage.tsx'), 'utf8');
  const sectionSrc = readFileSync(join(srcDir, 'components', 'CashflowAuditSection.tsx'), 'utf8');

  assert.ok(uploadPageSrc.includes('纯浏览器本地扫描，原始流水永不上传'), '导入页须醒目标注纯浏览器本地扫描提示');
  assert.ok(dashboardSrc.includes('loadCashflowAudit'), '首页概览须集成资金流水初筛摘要条');
  assert.ok(riskPageSrc.includes('<CashflowAuditSection'), '风险审阅页须嵌入完整流水异常初筛与抽凭板块');
  assert.ok(sectionSrc.includes('<PrcLawBasisList'), '流水初筛规则卡须挂载 M2 PrcLawBasisList 中国四法组件');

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
  console.log(`场景4 PASS: 导入页/首页/风险页三端集成与全库 ${allSrcFiles.length} 个源码文件零境外准则术语核验通过`);

  console.log('\n✅ M4 阶段（银行/平台流水解析引擎 + 4 条确定性初筛规则 + 3 套 Demo 流水与三端 UI 闭环）全部自动化验收测试通过！');
} finally {
  await server.close();
}
