import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

function collectSourceFiles(dir) {
  const result = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...collectSourceFiles(full));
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
  const { PRC_LAW_LIBRARY, PRC_LAW_CATEGORY_META, matchPrcLawsForRisk } = await server.ssrLoadModule(
    '/src/modules/policy/prc-laws.ts',
  );
  const { DEMO_CASES_2026, createRectifiedDemoData } = await server.ssrLoadModule(
    '/src/modules/domain/demo-data.ts',
  );
  const { activateDemoCase } = await server.ssrLoadModule('/src/modules/domain/demo-loader.ts');
  const { recheckReport } = await server.ssrLoadModule('/src/modules/report/recheck.ts');
  const privacy = await server.ssrLoadModule('/src/modules/privacy/desensitizer.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');
  const { scopedStorage } = await server.ssrLoadModule('/scripts/test-storage.mjs');
  const { createQwenMessages, createChatMessages } = await server.ssrLoadModule('/src/modules/ai/prompts.ts');
  const { handleQwenRequest } = await server.ssrLoadModule('/src/modules/ai/server/qwen-handler.ts');

  // =========================================================================
  // 1. 中国现行四法知识库完整性、文号、施行日期与适用边界校验
  // =========================================================================
  const categories = new Set(PRC_LAW_LIBRARY.map((item) => item.category));
  for (const requiredCat of ['tax', 'accounting', 'audit', 'economic']) {
    assert.ok(categories.has(requiredCat), `缺少法律维度分类: ${requiredCat}`);
    assert.ok(PRC_LAW_CATEGORY_META[requiredCat]?.shortLabel, `缺少分类标签元数据: ${requiredCat}`);
  }

  for (const entry of PRC_LAW_LIBRARY) {
    assert.ok(entry.id && entry.lawName && entry.effectiveDate && entry.articleRef, `法条核心字段缺失: ${entry.id}`);
    assert.ok(entry.summary.length >= 20, `法条摘要过短: ${entry.id}`);
    assert.ok(entry.scopeBoundary.length >= 15, `法条适用边界说明缺失: ${entry.id}`);
    assert.ok(Array.isArray(entry.relatedRiskTypes) && entry.relatedRiskTypes.length > 0, `未关联风险类型: ${entry.id}`);
  }

  const byId = Object.fromEntries(PRC_LAW_LIBRARY.map((item) => [item.id, item]));
  // 2026《增值税法》
  assert.equal(byId['PRC-TAX-VAT2026-THRESHOLD']?.effectiveDate, '2026-01-01');
  assert.ok(byId['PRC-TAX-VAT2026-THRESHOLD']?.summary.includes('五百万元'));
  assert.equal(byId['PRC-TAX-VAT2026-INPUT']?.effectiveDate, '2026-01-01');
  assert.ok(byId['PRC-TAX-VAT2026-INPUT']?.summary.includes('次年 1 月'));
  // 《企业所得税法》、征管法、810号令、财税158号
  assert.ok(byId['PRC-TAX-CIT-CORE']?.summary.includes('十年') || byId['PRC-TAX-CIT-CORE']?.summary.includes('10'));
  assert.ok(byId['PRC-TAX-ADMIN']?.summary.includes('万分之五'));
  assert.ok(byId['PRC-TAX-810']?.documentNumber.includes('810'));
  assert.ok(byId['PRC-TAX-158']?.documentNumber.includes('158') && byId['PRC-TAX-158']?.summary.includes('20%'));
  // 2024 新《会计法》与国内会计准则
  assert.equal(byId['PRC-ACC-LAW2024']?.effectiveDate, '2024-07-01');
  assert.ok(byId['PRC-ACC-CAS']?.lawName.includes('小企业会计准则'));
  // 《注册会计师法》、CSA 1131/1141/1313 与《审计法》边界
  assert.ok(byId['PRC-AUD-CPA']?.lawName.includes('注册会计师法'));
  assert.ok(byId['PRC-AUD-CSA1131']?.documentNumber.includes('1131'));
  assert.ok(byId['PRC-AUD-CSA1141']?.documentNumber.includes('1141'));
  assert.ok(byId['PRC-AUD-CSA1313']?.documentNumber.includes('1313'));
  assert.equal(byId['PRC-AUD-LAW2021']?.requiresGovSubsidy, true, '《审计法》必须开启 requiresGovSubsidy 严格门控');
  assert.ok(
    byId['PRC-AUD-LAW2021']?.scopeBoundary.includes('国家审计机关') &&
      byId['PRC-AUD-LAW2021']?.scopeBoundary.includes('补贴'),
    '《审计法》必须明确国家审计机关与财政专项补贴适用边界',
  );
  // 2024 新《公司法》与数安/个保法
  assert.equal(byId['PRC-ECO-COMP2024']?.effectiveDate, '2024-07-01');
  assert.ok(byId['PRC-ECO-COMP2024']?.articleRef.includes('二十三条') && byId['PRC-ECO-COMP2024']?.articleRef.includes('四十七条'));
  assert.ok(byId['PRC-ECO-DATASEC']?.lawName.includes('数据安全法') && byId['PRC-ECO-DATASEC']?.lawName.includes('个人信息保护法'));
  console.log(`场景1 PASS: 中国现行四法知识库（共 ${PRC_LAW_LIBRARY.length} 条，覆盖 4 大法律维度）文号、施行日期与适用边界核验通过`);

  // =========================================================================
  // 2. 全仓库 src/ 静态扫描零国际准则缩写泄漏
  // =========================================================================
  const srcDir = fileURLToPath(new URL('../src', import.meta.url));
  const forbiddenAcronymPattern = /\b(?:IFRS|ISA|IAS|GAAP|SOX|GDPR|AICPA)\b/i;
  const forbiddenUsGaapPattern = /US\s*GAAP/i;
  const allSrcFiles = collectSourceFiles(srcDir);
  assert.ok(allSrcFiles.length >= 30, 'src 文件扫描数量异常');
  for (const filePath of allSrcFiles) {
    const content = readFileSync(filePath, 'utf8');
    assert.equal(
      forbiddenAcronymPattern.test(content) || forbiddenUsGaapPattern.test(content),
      false,
      `发现禁止出现的境外会计/审计准则术语: ${filePath}`,
    );
  }
  console.log(`场景2 PASS: 全仓库 src/（${allSrcFiles.length} 个源码文件）静态扫描零境外准则术语泄漏`);

  // =========================================================================
  // 3. 三套 2026 本土行业病历 Demo 差异化风险、四法映射、《审计法》边界与 V2 扩展字段校验
  // =========================================================================
  assert.equal(DEMO_CASES_2026.length, 3, '应内置 3 套 2026 本土行业病历 Demo');

  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();

  const loadedReports = {};
  for (const preset of DEMO_CASES_2026) {
    const bm = preset.data.v2Benchmarks;
    assert.ok(bm, `${preset.id} 必须预置 v2Benchmarks 结构化扩展字段`);
    for (const field of [
      'rolling12mSales',
      'inputInvoiceRatio',
      'vatRate',
      'platformReportedRevenue',
      'shareholderLoanAmount',
      'privateTransferCount',
      'hasGovSubsidy',
    ]) {
      assert.notEqual(bm[field], undefined, `${preset.id}.v2Benchmarks 缺少预留字段: ${field}`);
    }

    privacy.resetDesensitizerSession();
    const { report } = activateDemoCase(preset.id);
    loadedReports[preset.id] = report;
    assert.ok(report.risks.length >= 3, `${preset.id} 应至少识别出 3 项风险`);
    assert.equal(report.dataInsufficiencies.length, 0, `${preset.id} 演示台账不应出现数据不足跳过项`);
  }

  // 案例一：星辰优选电商（518万红线 + 810号令 + 私卡回款，不触发《审计法》）
  const rEcommerce = loadedReports['ecommerce-2026'];
  const ecomLawIds = new Set(rEcommerce.risks.flatMap((r) => r.policyReferences.map((p) => p.id)));
  assert.ok(rEcommerce.risks.some((r) => r.id === 'revenue-consistency'), '电商案例应触发收入申报一致性差异');
  assert.ok(rEcommerce.risks.some((r) => r.id === 'three-flow'), '电商案例应触发三流一致性/私卡混同风险');
  assert.ok(ecomLawIds.has('PRC-TAX-810'), '电商案例应命中《互联网平台企业涉税信息报送规定》（810号令）');
  assert.ok(ecomLawIds.has('PRC-TAX-VAT2026-THRESHOLD'), '电商案例应命中 2026《增值税法》500 万红线条款');
  assert.ok(ecomLawIds.has('PRC-ECO-COMP2024'), '电商案例应命中 2024 新《公司法》第 23 条人格混同警示');
  assert.ok(ecomLawIds.has('PRC-AUD-CSA1141'), '电商案例应命中 CSA 第 1141 号舞弊与异常资金关注');
  assert.equal(ecomLawIds.has('PRC-AUD-LAW2021'), false, '无财政补贴的电商小微严禁误触发《审计法》');

  // 案例二：华通建材商贸（红冲68万+集中度78% + 无票成本 + 股东跨年借款160万，不触发《审计法》）
  const rTrade = loadedReports['trade-audit-2026'];
  const tradeLawIds = new Set(rTrade.risks.flatMap((r) => r.policyReferences.map((p) => p.id)));
  assert.ok(rTrade.risks.some((r) => r.id === 'invoice' && r.level === 'high'), '商贸案例应触发高风险发票与供应商集中异常');
  assert.ok(rTrade.risks.some((r) => r.id === 'cit'), '商贸案例应触发企业所得税成本费用异常');
  assert.ok(tradeLawIds.has('PRC-TAX-158'), '商贸案例应命中财税〔2003〕158 号股东跨年借款 20% 个税条款');
  assert.ok(tradeLawIds.has('PRC-TAX-CIT-VOUCHER'), '商贸案例应命中企业所得税税前扣除凭证规定');
  assert.ok(tradeLawIds.has('PRC-ECO-COMP2024'), '商贸案例应命中新《公司法》股东违规资金占用警示');
  assert.equal(tradeLawIds.has('PRC-AUD-LAW2021'), false, '无财政补贴的传统商贸企业严禁误触发《审计法》');

  // 案例三：智元算法科技（高新开启不误报 benefit + 亏损 -181 万正常走 cit + 混用进项清算 + 精准触发《审计法》）
  const rHightech = loadedReports['hightech-subsidy-2026'];
  const hightechLawIds = new Set(rHightech.risks.flatMap((r) => r.policyReferences.map((p) => p.id)));
  assert.equal(rHightech.profile.isHighTechEnterprise, true);
  assert.equal(rHightech.profile.hasGovSubsidy, true);
  assert.equal(rHightech.risks.some((r) => r.id === 'benefit'), false, '已开启高新资质不应再报研发优惠可能漏享');
  assert.ok(rHightech.risks.some((r) => r.id === 'cit'), '亏损高新企业应正常执行 cit 规则而非被跳过');
  assert.ok(hightechLawIds.has('PRC-TAX-CIT-CORE'), '高新亏损案例应命中企业所得税法高新 10 年亏损结转条款');
  assert.ok(hightechLawIds.has('PRC-TAX-VAT2026-INPUT'), '高新案例应命中 2026《增值税法》混用进项按月转出与次年 1 月清算条款');
  assert.equal(hightechLawIds.has('PRC-AUD-LAW2021'), true, '含政府科研专项补贴的高新案例必须精准触发《审计法》补充边界提示');

  // 三套病历风险组合指纹互不相同，且均支持复检提分
  const fingerprint = (rep) => rep.risks.map((r) => `${r.id}:${r.level}`).sort().join('|');
  assert.notEqual(fingerprint(rEcommerce), fingerprint(rTrade), '案例一与案例二风险画像应具有明显差异');
  assert.notEqual(fingerprint(rTrade), fingerprint(rHightech), '案例二与案例三风险画像应具有明显差异');
  assert.notEqual(fingerprint(rEcommerce), fingerprint(rHightech), '案例一与案例三风险画像应具有明显差异');

  for (const preset of DEMO_CASES_2026) {
    const baseReport = loadedReports[preset.id];
    const rectifiedReport = recheckReport(baseReport, createRectifiedDemoData(preset.profile.id));
    assert.ok(
      rectifiedReport.healthIndex > baseReport.healthIndex,
      `${preset.id} 整改后复检健康分应提升 (${baseReport.healthIndex} -> ${rectifiedReport.healthIndex})`,
    );
  }
  console.log('场景3 PASS: 三套 2026 行业病历风险画像差异化、V2 预留字段、复检闭环及《审计法》专项补贴严格门控校验通过');

  // =========================================================================
  // 4. Demo 一键切换与 M1 无痕审阅（incognitoMode）、脱敏引擎及 AI 四法上下文联动校验
  // =========================================================================
  storage.clearAllClientStorage();
  storage.setIncognitoMode(true);
  privacy.setDesensitizeEnabled(true);

  for (const preset of DEMO_CASES_2026) {
    privacy.resetDesensitizerSession();
    privacy.setDesensitizeEnabled(true);
    const { report } = activateDemoCase(preset.id);

    // 无痕模式下 localStorage 必须零写入，但内存态立即可读
    assert.ok(!scopedStorage.getItem('taxshield_v2_profile'), `无痕审阅模式下切换 ${preset.id} 不得向 localStorage 写入画像`);
    assert.ok(!scopedStorage.getItem('taxshield_v2_report'), `无痕审阅模式下切换 ${preset.id} 不得向 localStorage 写入报告`);
    assert.ok(!scopedStorage.getItem('taxshield_v2_reports'), `无痕审阅模式下切换 ${preset.id} 不得向 localStorage 写入报告列表`);
    assert.equal(storage.loadReport()?.reportId, report.reportId, '无痕模式下内存应可立即读取最新载入的病历报告');

    // 取带有临床业务证据的风险项验证外发 AI 脱敏报文
    const clinicalRiskId = Object.keys(preset.clinicalEvidenceByRisk)[0];
    const targetRisk = report.risks.find((r) => r.id === clinicalRiskId) ?? report.risks[0];
    const prepared = privacy.prepareRiskAIPayload('explanation', report.reportId, targetRisk);
    const serialized = JSON.stringify(prepared.payload);

    assert.equal(serialized.includes(preset.profile.name), false, `${preset.id} 企业全称未脱敏`);
    assert.equal(serialized.includes(preset.sampleCounterparties[0]), false, `${preset.id} 交易对手未脱敏`);
    assert.ok(serialized.includes('被审计单位_A'), `${preset.id} 报文应包含 被审计单位_A`);
    assert.ok(
      serialized.includes('供应商_S01') || serialized.includes('自然人_P01'),
      `${preset.id} 报文应包含供应商或自然人脱敏代号`,
    );
    assert.ok(
      prepared.payload.riskRecord.policyReferences.every((p) => p.lawCategory && p.scopeBoundary),
      `${preset.id} 发往 AI 的法条上下文应携带 lawCategory 与 scopeBoundary`,
    );

    // 验证 AI Prompt 与服务端 Zod Schema 100% 兼容新增的 lawCategory / scopeBoundary / matchedLaws
    const qwenMsgs = createQwenMessages(report.reportId, prepared.sanitizedRiskRecord);
    assert.ok(qwenMsgs[1].content.includes('lawCategory') && qwenMsgs[1].content.includes('scopeBoundary'));

    const matchedLaws = report.risks
      .flatMap((r) => r.policyReferences.map((p) => `《${p.title}》（${p.articleNumber}）`))
      .slice(0, 6);
    const chatPrepared = privacy.prepareChatAIPayload(
      [{ role: 'user', content: `请说明${preset.profile.name}适用哪些中国现行法条` }],
      {
        industry: '批发和零售业',
        taxpayerType: '小规模纳税人',
        healthIndex: report.healthIndex,
        overallLevel: report.overallLevel,
        riskNames: report.risks.map((r) => r.riskName),
        matchedLaws,
      },
    );
    const chatMsgs = createChatMessages(chatPrepared.payload.messages, chatPrepared.payload.context);
    assert.ok(chatMsgs[0].content.includes('命中的中国现行法条'), '小助手系统上下文应注入命中的中国现行法条清单');
    assert.equal(chatMsgs[1].content.includes(preset.profile.name), false, '小助手用户提问中的演示企业名应已脱敏');
  }

  // 验证服务端 qwen-handler 严格 schema 接受携带 lawCategory/scopeBoundary 与 matchedLaws 的请求体
  globalThis.fetch = async () =>
    Response.json({
      model: 'deepseek-chat',
      choices: [
        {
          finish_reason: 'stop',
          message: { content: '根据《中华人民共和国增值税法》及国务院令第810号，建议核对平台流水与申报差异。' },
        },
      ],
    });

  const sampleReport = loadedReports['ecommerce-2026'];
  const sampleChatPayload = privacy.prepareChatAIPayload(
    [{ role: 'user', content: '电商平台流水大于申报收入有哪些法规依据？' }],
    {
      industry: '批发和零售业',
      taxpayerType: '小规模纳税人',
      healthIndex: sampleReport.healthIndex,
      overallLevel: sampleReport.overallLevel,
      riskNames: sampleReport.risks.map((r) => r.riskName),
      matchedLaws: ['《中华人民共和国增值税法》（第九条、第十条、第十二条）', '《互联网平台企业涉税信息报送规定》（第二条、第四条、第六条）'],
    },
  );
  const handlerRes = await handleQwenRequest(
    new Request('https://taxshieldai.netlify.app/.netlify/functions/qwen-explain', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://taxshieldai.netlify.app',
      },
      body: JSON.stringify(sampleChatPayload.payload),
    }),
    { DEEPSEEK_API_KEY: 'sk-test-m2' },
  );
  assert.equal(handlerRes.status, 200, 'qwen-handler 应正常通过带 matchedLaws 的 strict schema 校验');

  // 确认手动测试 matchPrcLawsForRisk 开关《审计法》边界行为
  const dummyVatRisk = sampleReport.risks[0];
  const withoutSubsidyLaws = matchPrcLawsForRisk(dummyVatRisk, 'software', {
    profile: { ...sampleReport.profile, hasGovSubsidy: false },
    data: { ...sampleReport.inputSnapshot, v2Benchmarks: { ...sampleReport.inputSnapshot.v2Benchmarks, hasGovSubsidy: false } },
  });
  const withSubsidyLaws = matchPrcLawsForRisk({ ...dummyVatRisk, id: 'vat' }, 'software', {
    profile: { ...sampleReport.profile, hasGovSubsidy: true },
    data: { ...sampleReport.inputSnapshot, v2Benchmarks: { ...sampleReport.inputSnapshot.v2Benchmarks, hasGovSubsidy: true } },
  });
  assert.equal(withoutSubsidyLaws.some((p) => p.id === 'PRC-AUD-LAW2021'), false);
  assert.equal(withSubsidyLaws.some((p) => p.id === 'PRC-AUD-LAW2021'), true);

  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();
  privacy.resetDesensitizerSession();
  console.log('场景4 PASS: Demo 一键切换与 M1 无痕内存拦截、自动脱敏注册、AI 四法上下文及 qwen-handler Schema 联动校验通过');

  console.log('\n✅ M2 阶段（中国现行四法知识库 + 3 套 2026 本土行业病历 Demo）全部自动化验收测试通过！');
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
