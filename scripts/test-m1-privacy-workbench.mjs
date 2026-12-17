import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

function collectFiles(dir) {
  const result = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...collectFiles(full));
    } else if (/\.(?:ts|tsx|js|mjs|css)$/.test(entry)) {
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

const originalFetch = globalThis.fetch;

try {
  const privacy = await server.ssrLoadModule('/src/modules/privacy/desensitizer.ts');
  const { TERMINOLOGY } = await server.ssrLoadModule('/src/modules/workbench/terminology.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');
  const { scopedStorage } = await server.ssrLoadModule('/scripts/test-storage.mjs');
  const { explainRisk } = await server.ssrLoadModule('/src/modules/ai/ai-service.ts');
  const { generateRemediationPlan } = await server.ssrLoadModule('/src/modules/ai/remediation-service.ts');
  const { chatWithAssistant } = await server.ssrLoadModule('/src/modules/ai/qwen-provider.ts');
  const { runRiskEngine } = await server.ssrLoadModule('/src/modules/risk-engine/index.ts');
  const { WUHAN_ZHICHUANG_PROFILE, WUHAN_ZHICHUANG_DATA } = await server.ssrLoadModule('/src/modules/domain/demo-data.ts');

  // 1. 单元测试：企业全称、18位统一社会信用代码、16-19位银行卡号、手机号、交易对手与自然人姓名脱敏 + 本地映射表
  const engine = privacy.createDesensitizer({
    auditedEnterpriseName: '武汉智创科技有限公司',
    counterparties: ['深圳华盛光电科技有限公司'],
    personNames: ['陈志强'],
  });

  const sampleText = [
    '被审计单位：武汉智创科技有限公司（统一社会信用代码：91420100MA4KL8892X），',
    '基本户银行账号 6222021202001389988（19位卡号，内含138段），备用卡号 6228 4800 1888 7777 666，16位对公卡 6225880112345678；',
    '法定代表人：张明远，财务负责人陈志强，办税员联系电话 13812345678，备用手机 +86 139-8765-4321；',
    '本期向深圳华盛光电科技有限公司及上海远航供应链管理有限公司采购服务器，含税金额 ¥2,100,000，差异率 10.5%，',
    '依据《中华人民共和国企业所得税法》第八条及国务院令第691号进行核对。',
    '复核确认武汉智创科技有限公司与上海远航供应链管理有限公司往来余额一致。',
  ].join('');

  const desensitized = engine.desensitizeText(sampleText);

  // 敏感原件必须 100% 消失
  for (const secret of [
    '武汉智创科技有限公司',
    '91420100MA4KL8892X',
    '6222021202001389988',
    '6228 4800 1888 7777 666',
    '6225880112345678',
    '张明远',
    '陈志强',
    '13812345678',
    '139-8765-4321',
    '深圳华盛光电科技有限公司',
    '上海远航供应链管理有限公司',
  ]) {
    assert.equal(desensitized.includes(secret), false, `敏感原件未脱敏: ${secret}\n实际输出: ${desensitized}`);
  }

  // 映射代号必须确定性生成且二次出现保持同一代号
  assert.ok(desensitized.includes('被审计单位_A'), '被审计单位应映射为 被审计单位_A');
  assert.ok(desensitized.includes('信用代码_C01'), '18位统一社会信用代码应映射为 信用代码_C01');
  assert.ok(desensitized.includes('银行账号_B01'), '19位连续银行卡号应映射为 银行账号_B01（不得被误切为手机号）');
  assert.ok(desensitized.includes('银行账号_B02'), '空格分隔的19位银行卡号应映射为 银行账号_B02');
  assert.ok(desensitized.includes('银行账号_B03'), '16位银行卡号应映射为 银行账号_B03');
  assert.ok(desensitized.includes('手机号_M01'), '11位手机号应映射为 手机号_M01');
  assert.ok(desensitized.includes('手机号_M02'), '+86横线分隔手机号应映射为 手机号_M02');
  assert.ok(desensitized.includes('供应商_S01'), '第一家交易对手应映射为 供应商_S01');
  assert.ok(desensitized.includes('供应商_S02'), '第二家交易对手应映射为 供应商_S02');
  assert.ok(desensitized.includes('自然人_P01'), '显式注册自然人应映射为 自然人_P01');
  assert.ok(desensitized.includes('自然人_P02'), '法定代表人自然人应映射为 自然人_P02');

  // 财务金额、比例与法规文号不得被误伤
  assert.ok(desensitized.includes('¥2,100,000'), '财务金额不得被误脱敏');
  assert.ok(desensitized.includes('10.5%'), '财务百分比不得被误脱敏');
  assert.ok(desensitized.includes('《中华人民共和国企业所得税法》'), '法规标题不得被误脱敏');
  assert.ok(desensitized.includes('国务院令第691号'), '法规文号不得被误脱敏');

  // 幂等性与本地映射表校验
  assert.equal(engine.desensitizeText(desensitized), desensitized, '二次执行脱敏必须保持幂等');
  const mappingRecord = engine.getMappingRecord();
  assert.equal(mappingRecord['武汉智创科技有限公司'], '被审计单位_A');
  assert.equal(mappingRecord['91420100MA4KL8892X'], '信用代码_C01');
  assert.equal(mappingRecord['6222021202001389988'], '银行账号_B01');
  assert.equal(mappingRecord['13812345678'], '手机号_M01');
  assert.equal(mappingRecord['深圳华盛光电科技有限公司'], '供应商_S01');
  assert.equal(mappingRecord['上海远航供应链管理有限公司'], '供应商_S02');
  assert.equal(mappingRecord['陈志强'], '自然人_P01');
  assert.equal(mappingRecord['张明远'], '自然人_P02');
  console.log('场景1 PASS: 企业全称、18位信用代码、16-19位银行卡号、手机号、交易对手与自然人确定性脱敏及映射表校验通过');

  // 2. 原始台账明细字段强制剥离校验
  const dirtyObject = {
    summary: '武汉智创科技有限公司增值税风险摘要',
    metrics: { vatRate: '1.2%' },
    sourceRows: [{ 发票号码: '001', 购销方: '深圳华盛光电科技有限公司', 金额: 500000 }],
    rows: [{ 科目: '主营业务收入', 金额: 2100000 }],
    ledgerRows: [{ 凭证字号: '记-001' }],
    transactions: [{ 银行卡号: '6222021202001389988', 金额: 88000 }],
    inputSnapshot: { financial: { accountingRevenue: 2100000 } },
    nested: {
      note: '联系人王磊，手机 13600136000',
      invoiceRows: [{ raw: true }],
      bankStatements: [{ raw: true }],
    },
  };

  const sanitizedObj = engine.desensitizeValue(dirtyObject);
  const serializedSanitized = JSON.stringify(sanitizedObj);
  for (const forbidden of ['sourceRows', 'rows', 'ledgerRows', 'transactions', 'inputSnapshot', 'invoiceRows', 'bankStatements']) {
    assert.equal(forbidden in sanitizedObj, false, `顶层原始明细字段必须被剥离: ${forbidden}`);
    assert.equal(serializedSanitized.includes(`"${forbidden}"`), false, `嵌套原始明细字段必须被剥离: ${forbidden}`);
  }
  assert.equal(sanitizedObj.summary, '被审计单位_A增值税风险摘要');
  assert.ok(sanitizedObj.nested.note.includes('自然人_P03') && sanitizedObj.nested.note.includes('手机号_M03'));
  console.log('场景2 PASS: 原始台账明细行字段（sourceRows / rows / transactions / inputSnapshot 等）递归剥离校验通过');

  // 3. AI 代理全链路脱敏拦截 + 查看外发脱敏报文记录 + 手动开关切换校验
  privacy.resetDesensitizerSession();
  privacy.setDesensitizeEnabled(true);
  assert.equal(privacy.isDesensitizeEnabled(), true, '脱敏开关默认必须为 ON');
  privacy.setDesensitizerContext({ auditedEnterpriseName: '武汉智创科技有限公司' });

  const baseReport = runRiskEngine(WUHAN_ZHICHUANG_PROFILE, WUHAN_ZHICHUANG_DATA);
  const sampleRisk = {
    ...baseReport.risks[0],
    reason: '武汉智创科技有限公司（税号 91420100MA4KL8892X）对供应商湖北宏图信息技术有限公司开票收入与申报存在差异，经办人赵敏（13711112222），收款卡号 6222021202009999888。',
    sourceRows: [{ 敏感原始行: '绝不可外发' }],
  };

  let capturedBodies = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/.netlify/functions/qwen-explain');
    const body = JSON.parse(options.body);
    capturedBodies.push(body);
    if (body.task === 'chat') {
      return Response.json({
        data: { reply: '建议优先核对收入台账与申报口径差异。' },
        meta: { provider: 'qwen', model: 'deepseek-chat', generatedAt: '2026-12-16T10:00:00.000Z' },
      });
    }
    if (body.task === 'remediation') {
      return Response.json({
        data: {
          riskId: sampleRisk.id,
          reportId: 'report-m1-test',
          summary: '核对账票税收入差异',
          steps: ['核对总账与申报表', '复核跨期未开票收入'],
          requiredMaterials: ['申报表', '收入明细账'],
          precautions: ['须经注册会计师复核'],
          evidence_indices: [0],
          policy_ids: [sampleRisk.policyReferences[0].id],
        },
        meta: { provider: 'qwen', model: 'deepseek-chat', generatedAt: '2026-12-16T10:00:00.000Z' },
      });
    }
    return Response.json({
      data: {
        riskId: sampleRisk.id,
        reportId: 'report-m1-test',
        risk_summary: '账载收入与纳税申报收入存在勾稽差异',
        reason_analysis: '跨期确认或未开票收入口径不一致',
        evidence_explanation: '会计收入与申报收入存在差异',
        possible_impact: '可能引致纳税调整风险',
        suggestion: '建议逐笔核对开票与未开票收入台账',
        confidence: 'medium',
        data_gaps: [],
        evidence_indices: [0],
        policy_ids: [sampleRisk.policyReferences[0].id],
      },
      meta: { provider: 'qwen', model: 'deepseek-chat', generatedAt: '2026-12-16T10:00:00.000Z' },
    });
  };

  await explainRisk('report-m1-test', sampleRisk);
  await generateRemediationPlan(sampleRisk, 'report-m1-test');
  await chatWithAssistant(
    [{ role: 'user', content: '武汉智创科技有限公司向湖北宏图信息技术有限公司付款账号 6222021202009999888 如何核查？' }],
    { industry: '软件和信息技术服务业', taxpayerType: '一般纳税人', healthIndex: 89, overallLevel: 'low', riskNames: ['武汉智创科技有限公司收入差异'] },
  );

  assert.equal(capturedBodies.length, 3);
  for (const wireBody of capturedBodies) {
    const wireJson = JSON.stringify(wireBody);
    assert.equal(wireJson.includes('武汉智创科技有限公司'), false, '外发报文不得含被审计单位原名');
    assert.equal(wireJson.includes('湖北宏图信息技术有限公司'), false, '外发报文不得含供应商原名');
    assert.equal(wireJson.includes('91420100MA4KL8892X'), false, '外发报文不得含信用代码');
    assert.equal(wireJson.includes('6222021202009999888'), false, '外发报文不得含19位银行卡号');
    assert.equal(wireJson.includes('13711112222'), false, '外发报文不得含手机号');
    assert.equal(wireJson.includes('赵敏'), false, '外发报文不得含经办人原名');
    assert.equal(wireJson.includes('sourceRows'), false, '外发报文不得含原始台账明细');
    assert.ok(wireJson.includes('被审计单位_A'), '外发报文应替换为 被审计单位_A');
  }

  // 校验“查看发给 AI 的脱敏报文”记录器与实际发出的报文完全一致
  const recordedExplain = privacy.getOutboundAIPayload(`explanation:report-m1-test:${sampleRisk.id}`);
  assert.ok(recordedExplain && recordedExplain.desensitized === true && recordedExplain.isPreview === false);
  assert.deepEqual(recordedExplain.payload, capturedBodies[0]);
  const recordedChat = privacy.getOutboundAIPayload('chat:latest');
  assert.ok(recordedChat && recordedChat.desensitized === true);
  assert.deepEqual(recordedChat.payload, capturedBodies[2]);

  // 手动关闭脱敏开关时：保留文本原样用于企业内部测试，但仍然强制剥离 sourceRows 原始明细行
  privacy.setDesensitizeEnabled(false);
  capturedBodies = [];
  await explainRisk('report-m1-raw-test', sampleRisk);
  assert.equal(capturedBodies.length, 1);
  assert.equal('sourceRows' in capturedBodies[0].riskRecord, false, '关闭文本脱敏后仍必须强制剥离 sourceRows 原始台账明细');
  assert.equal(capturedBodies[0].riskRecord.reason.includes('武汉智创科技有限公司'), true);
  privacy.setDesensitizeEnabled(true);
  console.log('场景3 PASS: AI 代理全链路脱敏、原始明细强制剥离与外发脱敏报文审计记录校验通过');

  // 4. 事务所无痕审阅模式（incognitoMode）拦截 localStorage 写入 + 一键清空当前客户数据
  storage.clearAllClientStorage();
  assert.equal(storage.loadReport(), null);

  // 先在普通模式写入一条基准数据，随后清空并开启无痕模式
  storage.setIncognitoMode(true);
  assert.equal(storage.isIncognitoMode(), true);

  storage.saveProfile({ ...WUHAN_ZHICHUANG_PROFILE, name: '无痕审阅测试客户有限公司' });
  storage.saveUploads([
    {
      id: 'fin-1',
      kind: 'financial',
      fileName: '客户机密总账.xlsx',
      sheetName: 'Sheet1',
      headers: ['营业收入'],
      rows: [{ 营业收入: 500000 }],
      sourceRows: [{ 营业收入: 500000 }],
      mapping: { accountingRevenue: '营业收入' },
      missingFields: [],
      rowCount: 1,
    },
  ]);
  storage.saveReport(baseReport);

  // 无痕模式下内存读取正常，但底层 scopedStorage / localStorage 必须零写入
  assert.equal(storage.loadProfile().name, '无痕审阅测试客户有限公司');
  assert.equal(storage.loadReport()?.reportId, baseReport.reportId);
  assert.equal(storage.loadUploads().length, 1);
  assert.ok(!scopedStorage.getItem('taxshield_v2_profile'), '无痕模式下严禁向 localStorage 写入客户画像');
  assert.ok(!scopedStorage.getItem('taxshield_v2_report'), '无痕模式下严禁向 localStorage 写入诊断报告');
  assert.ok(!scopedStorage.getItem('taxshield_v2_reports'), '无痕模式下严禁向 localStorage 写入报告列表');
  assert.ok(!scopedStorage.getItem('taxshield_v2_uploads'), '无痕模式下严禁向 localStorage 写入上传记录');

  // 一键清空当前客户数据：同时清空无痕内存、常规持久化缓存、脱敏映射表与报文记录
  storage.setIncognitoMode(false);
  storage.saveReport(baseReport);
  assert.ok(scopedStorage.getItem('taxshield_v2_report'));
  storage.clearAllClientStorage();
  privacy.resetDesensitizerSession();
  assert.equal(storage.loadReport(), null);
  assert.deepEqual(storage.loadReports(), []);
  assert.deepEqual(storage.loadUploads(), []);
  assert.deepEqual(storage.loadHistory(), []);
  assert.deepEqual(privacy.getDesensitizationMappings(), []);
  assert.equal(privacy.getOutboundAIPayload('latest'), null);
  console.log('场景4 PASS: 无痕审阅模式零 localStorage 写入与一键清空当前客户数据校验通过');

  // 5. 双视图术语映射与国内现行法律合规校验（严禁出现 IFRS / ISA 等国际准则术语）
  assert.equal(TERMINOLOGY.firm.modeBadge, '事务所审计视图');
  assert.equal(TERMINOLOGY.firm.dashboard.kpiFourthLabel, 'PBC 资料齐备度');
  assert.equal(TERMINOLOGY.firm.report.radarCardTitle, '重大错报与舞弊风险雷达');
  assert.equal(TERMINOLOGY.firm.dashboard.kpiRiskCountLabel, '账票税勾稽差异');
  assert.ok(TERMINOLOGY.firm.report.progressCardTitle.includes('审计底稿索引'));

  assert.equal(TERMINOLOGY.enterprise.modeBadge, '企业自查视图');
  assert.equal(TERMINOLOGY.enterprise.dashboard.dialBadge, '企业税务健康总分');
  assert.equal(TERMINOLOGY.enterprise.dashboard.kpiRiskCountLabel, '缺票与税负预警');
  assert.equal(TERMINOLOGY.enterprise.dashboard.kpiFourthLabel, '整改清单与融资准备');

  const srcFiles = collectFiles(resolve('src'));
  const forbiddenIntlPattern = /\b(?:IFRS|ISA|IAS|GAAP|GDPR|SOX|AICPA)\b/;
  for (const file of srcFiles) {
    if (file.includes(`${join('components', 'ui')}`)) continue;
    const content = readFileSync(file, 'utf8');
    assert.doesNotMatch(content, forbiddenIntlPattern, `严禁出现国际准则术语: ${file}`);
  }
  console.log('场景5 PASS: 双视图核心术语对齐，且全库仅引用中国现行法律法规（零 IFRS/ISA 术语）');
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
