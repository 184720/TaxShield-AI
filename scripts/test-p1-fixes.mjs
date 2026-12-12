import assert from 'node:assert/strict';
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
  const { evaluateRiskRules } = await server.ssrLoadModule('/src/modules/risk-engine/riskRules.ts');
  const { runRiskEngine } = await server.ssrLoadModule('/src/modules/risk-engine/index.ts');
  const { WUHAN_ZHICHUANG_PROFILE, createRectifiedDemoData } = await server.ssrLoadModule('/src/modules/domain/demo-data.ts');
  const {
    UPLOAD_FIELDS,
    UPLOAD_FIELD_META,
    applyFieldMapping,
    parseSpreadsheet,
  } = await server.ssrLoadModule('/src/modules/import/file-parser.ts');
  const { buildTaxDataBundle, mapInvoice } = await server.ssrLoadModule('/src/modules/import/mapping.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');
  const { scopedStorage } = await server.ssrLoadModule('/scripts/test-storage.mjs');

  // 1. 亏损企业（totalProfit < 0）正常执行 cit 规则且不进 dataInsufficiencies；policy() 已清理
  const lossAbnormalData = createRectifiedDemoData();
  lossAbnormalData.financial.accountingRevenue = 1_000_000;
  lossAbnormalData.financial.operatingCost = 700_000; // 毛利率 30% < 软件业基准 45%
  lossAbnormalData.financial.sellingExpenses = 220_000;
  lossAbnormalData.financial.adminExpenses = 260_000; // 期间费用率 48% > 38%
  lossAbnormalData.financial.totalProfit = -180_000;
  const lossEval = evaluateRiskRules(WUHAN_ZHICHUANG_PROFILE, lossAbnormalData);
  assert.equal(lossEval.dataInsufficiencies.some((item) => item.ruleId === 'cit'), false, '亏损企业不应将 cit 判为数据不足');
  const citRisk = lossEval.risks.find((risk) => risk.id === 'cit');
  assert.ok(citRisk, '亏损且成本费用异常企业应触发 cit 风险');
  assert.deepEqual(citRisk.policyReferences, [], 'riskRules 内部应保持 policyReferences 为空数组');
  assert.ok(citRisk.evidence.some((e) => e.label === '利润总额' && e.value.includes('-180,000')));

  const lossReport = runRiskEngine(WUHAN_ZHICHUANG_PROFILE, lossAbnormalData);
  const enrichedCit = lossReport.risks.find((risk) => risk.id === 'cit');
  assert.ok(enrichedCit && enrichedCit.policyReferences.length > 0, 'runRiskEngine 应通过 getPoliciesForRisk 统一注入政策依据');

  const lossNormalData = createRectifiedDemoData();
  lossNormalData.financial.totalProfit = -20_000; // 营业外支出导致亏损，毛利率与费用率仍在基准内
  const lossNormalEval = evaluateRiskRules(WUHAN_ZHICHUANG_PROFILE, lossNormalData);
  assert.equal(lossNormalEval.dataInsufficiencies.some((item) => item.ruleId === 'cit'), false);
  assert.equal(lossNormalEval.risks.some((risk) => risk.id === 'cit'), false);

  const nanProfitData = createRectifiedDemoData();
  nanProfitData.financial.totalProfit = Number.NaN;
  const nanEval = evaluateRiskRules(WUHAN_ZHICHUANG_PROFILE, nanProfitData);
  assert.equal(nanEval.dataInsufficiencies.some((item) => item.ruleId === 'cit'), true, '非有限值利润总额仍应判为数据不足');
  console.log('场景1 PASS: 亏损企业 cit 正常执行且不进 dataInsufficiencies；policy() 已清理并由引擎统一注入');

  // 2. 小规模纳税人增值税分流校验
  const smallScaleProfile = { ...WUHAN_ZHICHUANG_PROFILE, taxpayerType: 'small-scale' };
  const smallScaleNormalData = createRectifiedDemoData();
  smallScaleNormalData.financial.accountingRevenue = 500_000;
  smallScaleNormalData.declaration.declaredRevenue = 500_000;
  smallScaleNormalData.declaration.vatPayable = 5_000; // 1% 税负
  smallScaleNormalData.invoice.invoicedRevenue = 500_000;
  smallScaleNormalData.invoice.outputTax = 5_000;
  smallScaleNormalData.invoice.inputTax = 0;

  const smallScaleOkEval = evaluateRiskRules(smallScaleProfile, smallScaleNormalData);
  assert.equal(smallScaleOkEval.dataInsufficiencies.some((item) => item.ruleId === 'vat'), false);
  assert.equal(smallScaleOkEval.risks.some((risk) => risk.id === 'vat'), false, '小规模纳税人 1% 税负且进项为 0 不应触发 vat 异常');

  const smallScaleInputTaxData = structuredClone(smallScaleNormalData);
  smallScaleInputTaxData.invoice.inputTax = 1_200;
  const smallScaleInputEval = evaluateRiskRules(smallScaleProfile, smallScaleInputTaxData);
  const smallScaleVatRisk = smallScaleInputEval.risks.find((risk) => risk.id === 'vat');
  assert.ok(smallScaleVatRisk, '小规模纳税人进项税额 > 0 时应触发 vat 异常');
  assert.equal(smallScaleVatRisk.evidence.find((e) => e.label === '实际税负')?.comparison, '0%–3.5%（小规模参考）');
  assert.ok(
    smallScaleVatRisk.evidence.some((e) => (e.comparison ?? '').includes('小规模纳税人通常不可抵扣进项税额')),
    '证据中应明确提示小规模纳税人通常不可抵扣进项税额',
  );
  assert.ok(smallScaleVatRisk.impactAmount >= 1_200);

  const smallScaleHighBurdenData = structuredClone(smallScaleNormalData);
  smallScaleHighBurdenData.declaration.vatPayable = 22_500; // 4.5% > 3.5%
  const smallScaleHighEval = evaluateRiskRules(smallScaleProfile, smallScaleHighBurdenData);
  const smallScaleHighVat = smallScaleHighEval.risks.find((risk) => risk.id === 'vat');
  assert.ok(smallScaleHighVat, '小规模纳税人税负超过 3.5% 应触发 vat 异常');
  assert.equal(smallScaleHighVat.evidence.find((e) => e.label === '实际税负')?.comparison, '0%–3.5%（小规模参考）');

  const generalLowVatEval = evaluateRiskRules(WUHAN_ZHICHUANG_PROFILE, smallScaleNormalData);
  const generalVatRisk = generalLowVatEval.risks.find((risk) => risk.id === 'vat');
  assert.ok(generalVatRisk, '一般纳税人软件业 1% 税负仍应按行业基准触发 vat 异常');
  assert.equal(generalVatRisk.evidence.find((e) => e.label === '实际税负')?.comparison, '3%–8%');
  console.log('场景2 PASS: 小规模纳税人增值税 0%–3.5% 分流与进项税额异常提示校验通过');

  // 3. Excel 解析、必填对齐、中文标签与 applyFieldMapping（setMapping）
  for (const kind of ['financial', 'invoice', 'declaration']) {
    for (const field of UPLOAD_FIELDS[kind]) {
      const meta = UPLOAD_FIELD_META[kind][field];
      assert.ok(meta, `字段 ${kind}.${field} 必须有元数据`);
      assert.match(meta.label, /[\u4e00-\u9fa5]/, `字段 ${kind}.${field} 标签必须为中文`);
      assert.notEqual(meta.label, field);
      assert.equal(typeof meta.required, 'boolean');
    }
  }

  const financialFileNoRnd = makeWorkbookFile(
    [{ 营业收入: 600_000, 营业成本: 420_000, 销售费用: 50_000, 管理费用: 60_000, 利润总额: 70_000 }],
    'financial-no-rnd.xlsx',
  );
  const invoiceFileBasic = makeWorkbookFile(
    [{ 购销方名称: '甲公司', 金额: 600_000, 税额: 6_000 }],
    'invoice-basic.xlsx',
  );
  const declarationFileBasic = makeWorkbookFile(
    [{ 申报收入: 600_000, 应纳增值税: 6_000, 应纳企业所得税: 3_500 }],
    'declaration-basic.xlsx',
  );

  const parsedFinancial = await parseSpreadsheet(financialFileNoRnd, 'financial');
  const parsedInvoice = await parseSpreadsheet(invoiceFileBasic, 'invoice');
  const parsedDeclaration = await parseSpreadsheet(declarationFileBasic, 'declaration');

  assert.deepEqual(parsedFinancial.missingFields, [], '无研发费用/月份列的财务表 missingFields 应为空');
  assert.deepEqual(parsedInvoice.missingFields, [], '无发票日期/号码/类型的发票表 missingFields 应为空');
  assert.deepEqual(parsedDeclaration.missingFields, [], '无申报期间列的申报表 missingFields 应为空');

  const builtNoRnd = buildTaxDataBundle({
    financial: parsedFinancial,
    invoice: parsedInvoice,
    declaration: parsedDeclaration,
  });
  assert.deepEqual(builtNoRnd.missing, []);
  assert.ok(builtNoRnd.data, '缺少研发费用列的财务表应正常通过 buildTaxDataBundle');
  assert.equal(builtNoRnd.data.financial.rAndDExpenses, 0);

  // applyFieldMapping（对应 UploadPage setMapping）选回未映射时删除键并按必填重算
  const unmappedRequired = applyFieldMapping(parsedFinancial, 'accountingRevenue', '');
  assert.equal('accountingRevenue' in unmappedRequired.mapping, false, '选回未映射时应删除 mapping 键');
  assert.deepEqual(unmappedRequired.missingFields, ['accountingRevenue']);
  const remappedRequired = applyFieldMapping(unmappedRequired, 'accountingRevenue', '营业收入');
  assert.equal(remappedRequired.mapping.accountingRevenue, '营业收入');
  assert.deepEqual(remappedRequired.missingFields, []);
  const unmappedOptional = applyFieldMapping(
    { ...parsedFinancial, mapping: { ...parsedFinancial.mapping, rAndDExpenses: '营业成本' } },
    'rAndDExpenses',
    '',
  );
  assert.equal('rAndDExpenses' in unmappedOptional.mapping, false);
  assert.deepEqual(unmappedOptional.missingFields, [], '取消可选字段映射不应进入 missingFields');

  // 发票明细补充进项税额与异常发票金额且不与税额/金额串列
  const invoiceFileExtended = makeWorkbookFile(
    [
      { 供应商: '甲供应商', 异常发票金额: 8_000, 金额: 100_000, 进项税额: 3_000, 税额: 13_000 },
      { 供应商: '乙供应商', 异常发票金额: 2_000, 金额: 50_000, 进项税额: 1_500, 税额: 6_500 },
    ],
    'invoice-extended.xlsx',
  );
  const parsedInvoiceExt = await parseSpreadsheet(invoiceFileExtended, 'invoice');
  assert.equal(parsedInvoiceExt.mapping.amount, '金额');
  assert.equal(parsedInvoiceExt.mapping.tax, '税额');
  assert.equal(parsedInvoiceExt.mapping.inputTax, '进项税额');
  assert.equal(parsedInvoiceExt.mapping.abnormalInvoiceAmount, '异常发票金额');
  const mappedExtInvoice = mapInvoice(parsedInvoiceExt);
  assert.ok(mappedExtInvoice);
  assert.equal(mappedExtInvoice.inputTax, 4_500);
  assert.equal(mappedExtInvoice.abnormalInvoiceAmount, 10_000);
  console.log('场景3 PASS: 无研发费用财务表通过 buildTaxDataBundle、missingFields 对齐、中文标签及 setMapping 重算通过');

  // 4. 含负数红字行的发票表 redInvoiceAmount >= 0 且 supplierConcentration 在 [0, 1] 内
  const redInvoiceFile = makeWorkbookFile(
    [
      { 购销方名称: '甲供应商', 金额: 100_000, 税额: 13_000, 红字标识: '正常' },
      { 购销方名称: '乙供应商', 金额: -30_000, 税额: -3_900, 红字标识: '红字' },
      { 购销方名称: '丙供应商', 金额: -10_000, 税额: -1_300, 红字标识: '' },
    ],
    'invoice-red.xlsx',
  );
  const parsedRedInvoice = await parseSpreadsheet(redInvoiceFile, 'invoice');
  const mappedRedInvoice = mapInvoice(parsedRedInvoice);
  assert.ok(mappedRedInvoice);
  assert.equal(mappedRedInvoice.redInvoiceAmount, 40_000, '负数红字行应按绝对值汇总');
  assert.ok(mappedRedInvoice.redInvoiceAmount >= 0);
  assert.ok(
    mappedRedInvoice.supplierConcentration >= 0 && mappedRedInvoice.supplierConcentration <= 1,
    `supplierConcentration 应在 [0, 1] 内，实际为 ${mappedRedInvoice.supplierConcentration}`,
  );
  const redBundle = buildTaxDataBundle({
    financial: parsedFinancial,
    invoice: parsedRedInvoice,
    declaration: parsedDeclaration,
  });
  assert.ok(redBundle.data);
  const redEval = evaluateRiskRules(WUHAN_ZHICHUANG_PROFILE, redBundle.data);
  assert.equal(redEval.dataInsufficiencies.some((item) => item.ruleId === 'invoice'), false, '含负数红字行不应导致 invoice 规则数据不足');

  const allNegativeInvoiceFile = makeWorkbookFile(
    [
      { 购销方名称: '甲供应商', 金额: -20_000, 税额: -2_600 },
      { 购销方名称: '乙供应商', 金额: -10_000, 税额: -1_300 },
    ],
    'invoice-all-negative.xlsx',
  );
  const mappedAllNeg = mapInvoice(await parseSpreadsheet(allNegativeInvoiceFile, 'invoice'));
  assert.ok(mappedAllNeg);
  assert.equal(mappedAllNeg.redInvoiceAmount, 30_000);
  assert.ok(mappedAllNeg.invoicedRevenue >= 0);
  assert.ok(mappedAllNeg.supplierConcentration >= 0 && mappedAllNeg.supplierConcentration <= 1);
  console.log('场景4 PASS: 负数红字发票金额取绝对值且供应商集中度严格钳制在 [0, 1]');

  // 5. localStorage 防爆仓：saveUploads 剥离 sourceRows；saveReport 超 12 份自动裁剪
  const bigRows = Array.from({ length: 1_200 }, (_, i) => ({ 营业收入: 1000 + i }));
  const largeUpload = {
    ...parsedFinancial,
    rows: bigRows.slice(0, 8),
    sourceRows: bigRows,
    rowCount: bigRows.length,
  };
  storage.saveUploads([largeUpload]);
  assert.equal(largeUpload.sourceRows.length, 1_200, 'saveUploads 不应原地修改调用方内存对象');
  const persistedUploads = storage.loadUploads();
  assert.equal(persistedUploads.length, 1);
  assert.deepEqual(persistedUploads[0].sourceRows, [], '持久化后的 upload.sourceRows 必须为空数组');
  assert.equal(persistedUploads[0].rows.length, 5, '持久化预览 rows 最多保留前 5 行');
  assert.equal(persistedUploads[0].rowCount, 1_200);
  assert.equal(persistedUploads[0].fileName, parsedFinancial.fileName);
  assert.deepEqual(persistedUploads[0].mapping, parsedFinancial.mapping);
  const rawUploads = JSON.parse(scopedStorage.getItem('taxshield_v2_uploads'));
  assert.deepEqual(rawUploads[0].sourceRows, []);

  const savedIds = [];
  for (let i = 1; i <= 15; i++) {
    const baseReport = runRiskEngine(WUHAN_ZHICHUANG_PROFILE, lossNormalData);
    const id = `report-cap-${String(i).padStart(2, '0')}`;
    const report = { ...baseReport, id, reportId: id };
    savedIds.push(id);
    storage.saveReport(report);
  }
  const storedReports = storage.loadReports();
  const rawReports = JSON.parse(scopedStorage.getItem('taxshield_v2_reports'));
  const storedHistory = storage.loadHistory();
  assert.equal(storedReports.length, 12, 'loadReports 应裁剪为最近 12 份');
  assert.equal(rawReports.length, 12, 'taxshield_v2_reports 应裁剪为最近 12 份');
  assert.equal(storedHistory.length, 12, 'taxshield_v2_history 应为最近 12 份');
  assert.equal(rawReports[0].reportId, 'report-cap-15');
  assert.equal(rawReports[11].reportId, 'report-cap-04');
  assert.equal(storage.loadReportById('report-cap-01'), null);
  assert.equal(storage.loadReportById('report-cap-03'), null);
  assert.ok(storage.loadReportById('report-cap-04'));
  assert.ok(storage.loadReportById('report-cap-15'));
  console.log('场景5 PASS: saveUploads 已剥离 sourceRows 明细，saveReport 超 12 份后自动裁剪');
} finally {
  await server.close();
}
