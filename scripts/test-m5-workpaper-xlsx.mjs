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

function dumpWorkbookText(wb) {
  const chunks = [];
  for (const name of wb.SheetNames) {
    chunks.push(name);
    const ws = wb.Sheets[name];
    for (const [key, cell] of Object.entries(ws)) {
      if (key.startsWith('!')) continue;
      if (cell && typeof cell === 'object') {
        if (cell.v !== undefined && cell.v !== null) chunks.push(String(cell.v));
        if (cell.f) chunks.push(String(cell.f));
      }
    }
  }
  return chunks.join('\n');
}

function dumpSheetText(ws) {
  const chunks = [];
  for (const [key, cell] of Object.entries(ws)) {
    if (key.startsWith('!')) continue;
    if (cell && typeof cell === 'object' && cell.v !== undefined && cell.v !== null) {
      chunks.push(String(cell.v));
    }
  }
  return chunks.join('\n');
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
  const workpaper = await server.ssrLoadModule('/src/modules/report/workpaper-xlsx.ts');
  const { DEMO_CASES_2026 } = await server.ssrLoadModule('/src/modules/domain/demo-data.ts');
  const { activateDemoCase } = await server.ssrLoadModule('/src/modules/domain/demo-loader.ts');
  const privacy = await server.ssrLoadModule('/src/modules/privacy/desensitizer.ts');
  const storage = await server.ssrLoadModule('/src/lib/taxshield-store.ts');
  const { scopedStorage } = await server.ssrLoadModule('/scripts/test-storage.mjs');

  const {
    WORKPAPER_SHEET_NAMES,
    buildAuditWorkpaperBuffer,
    buildAuditWorkpaperFilename,
    downloadAuditWorkpaperXlsx,
  } = workpaper;

  const EXPECTED_SHEETS = [
    'A-1 风险汇总与底稿封面',
    'B-1 账票税流水勾稽表',
    'C-1 异常流水与抽凭测试表',
    'D-1 PBC清单与整改跟进表',
  ];
  assert.deepEqual([...WORKPAPER_SHEET_NAMES], EXPECTED_SHEETS);

  // =========================================================================
  // 1. 动态懒加载 import('xlsx') 与 Windows 安全文件名核验
  // =========================================================================
  const srcDir = fileURLToPath(new URL('../src', import.meta.url));
  const workpaperSrc = readFileSync(join(srcDir, 'modules', 'report', 'workpaper-xlsx.ts'), 'utf8');
  assert.ok(workpaperSrc.includes("await import('xlsx')"), 'workpaper-xlsx.ts 必须使用动态 await import("xlsx") 懒加载');
  assert.equal(
    /^\s*import\s+(?!type\b).*from\s+['"]xlsx['"]/m.test(workpaperSrc),
    false,
    'workpaper-xlsx.ts 严禁出现非 type 的静态 xlsx 导入',
  );

  const safeName = buildAuditWorkpaperFilename('星辰优选:电商/测试*公司?', { dateCompact: '20261217' });
  assert.equal(/[<>:"/\\|?*]/.test(safeName), false, '导出文件名必须过滤 Windows 非法字符');
  assert.ok(safeName.startsWith('税智盾审计底稿_') && safeName.endsWith('_20261217.xlsx'));
  console.log('场景1 PASS: workpaper-xlsx.ts 动态懒加载 import("xlsx") 与 Windows 安全文件名校验通过');

  // =========================================================================
  // 2. 三套 2026 行业 Demo 4-Sheet 结构、B-1 真实公式、C-1 抽凭/零异常降级、A-1《审计法》边界校验
  // =========================================================================
  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();

  const parsedWorkbooks = {};
  const desensitizedWorkbooks = {};

  for (const preset of DEMO_CASES_2026) {
    privacy.resetDesensitizerSession();
    const { report } = activateDemoCase(preset.id);
    const cashflowRecord = storage.loadCashflowAudit();

    // 模拟在报告页已生成并勾选 1 条整改 Checklist
    const mockChecklists = [
      {
        id: `chk-${preset.id}-1`,
        riskId: report.risks[0].id,
        reportId: report.reportId,
        content: `核对${preset.profile.name}与${preset.sampleCounterparties[0]}本年合同及发票台账`,
        done: true,
        createdAt: '2026-06-30T10:00:00.000Z',
        completedAt: '2026-07-02T15:30:00.000Z',
      },
      {
        id: `chk-${preset.id}-2`,
        riskId: report.risks[0].id,
        reportId: report.reportId,
        content: '补充留存银行回单与税会差异调节表备查',
        done: false,
        createdAt: '2026-06-30T10:00:00.000Z',
      },
    ];

    const buf = await buildAuditWorkpaperBuffer(
      { report, cashflowRecord, checklists: mockChecklists },
      { desensitize: false, viewMode: 'firm', exportDate: '2026-12-17' },
    );
    assert.ok(buf instanceof Uint8Array && buf.byteLength > 10_000, `${preset.id} 生成的 .xlsx 字节长度异常`);
    // ZIP/OOXML 魔数 PK\x03\x04
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);

    const wb = XLSX.read(buf, { type: 'array', cellFormula: true, cellNF: true, cellStyles: true });
    assert.deepEqual(wb.SheetNames, EXPECTED_SHEETS, `${preset.id} 必须严格包含 4 张标准名称 Sheet`);
    for (const sName of EXPECTED_SHEETS) {
      const ws = wb.Sheets[sName];
      assert.ok(Array.isArray(ws['!cols']) && ws['!cols'].length >= 6, `${sName} 必须配置 !cols 列宽防止 ### 截断`);
    }
    parsedWorkbooks[preset.id] = { wb, report, cashflowRecord };

    // 同时生成脱敏归档版用于场景 3 验证
    const desBuf = await buildAuditWorkpaperBuffer(
      { report, cashflowRecord, checklists: mockChecklists },
      { desensitize: true, viewMode: 'firm', exportDate: '2026-12-17' },
    );
    desensitizedWorkbooks[preset.id] = XLSX.read(desBuf, { type: 'array', cellFormula: true, cellNF: true, cellStyles: true });
  }

  // --- 2.1 核验 B-1 账票税流水勾稽表的真实 Excel 公式（cell.f）与缓存数值（cell.v） ---
  const b1Ecom = parsedWorkbooks['ecommerce-2026'].wb.Sheets['B-1 账票税流水勾稽表'];
  assert.equal(b1Ecom['C5'].v, 5_180_000, '案例一账面收入应为 5,180,000.00 元');
  assert.equal(b1Ecom['C6'].v, 3_420_000, '案例一开票金额应为 3,420,000.00 元');
  assert.equal(b1Ecom['C7'].v, 3_450_000, '案例一申报收入应为 3,450,000.00 元');
  assert.equal(b1Ecom['D5'].f, 'C5-C7', 'B-1 账税收入差额必须写入公式 C5-C7');
  assert.equal(b1Ecom['D5'].v, 1_730_000);
  assert.equal(b1Ecom['E5'].f, 'IF(C7=0,0,D5/C7)', 'B-1 账税差异率必须写入 IF 防除零公式');
  assert.equal(b1Ecom['C13'].f, 'C8-SUM(C9:C12)', 'B-1 经营性流入净额必须由 C8-SUM(C9:C12) 公式计算');
  assert.equal(b1Ecom['C13'].v, 5_260_000, '案例一剔除内部调拨与退货退款后经营性流入应为 5,260,000.00 元');
  assert.equal(b1Ecom['D13'].f, 'C13-C7', 'B-1 流税差异必须写入公式 C13-C7');
  assert.equal(b1Ecom['D13'].v, 1_810_000);
  assert.equal(b1Ecom['E13'].f, 'IF(C7=0,0,D13/C7)');
  assert.equal(b1Ecom['C15'].f, 'SUM(C9:C12)', 'B-1 校验行必须包含 SUM 公式');
  assert.ok(b1Ecom['E15'].f?.startsWith('IF('), 'B-1 校验行必须包含 IF 自动勾稽判定公式');
  assert.equal(b1Ecom['E15'].v, '存在差异需核查');

  // 案例三 B-1：120 万政府科研专项补贴在 C12 剔除后，C13 经营性流入精确等于 C7 申报收入 640 万，D13 差额为 0
  const b1Tech = parsedWorkbooks['hightech-subsidy-2026'].wb.Sheets['B-1 账票税流水勾稽表'];
  assert.equal(b1Tech['C12'].v, 1_200_000);
  assert.equal(b1Tech['C13'].v, 6_400_000);
  assert.equal(b1Tech['D13'].v, 0);

  // --- 2.2 核验 C-1 异常流水与抽凭测试表（案例一/二抽凭样本 + 4个审计填空列；案例三零异常优雅降级） ---
  const c1Ecom = parsedWorkbooks['ecommerce-2026'].wb.Sheets['C-1 异常流水与抽凭测试表'];
  assert.equal(c1Ecom['A4'].v, '抽样序号');
  assert.equal(c1Ecom['I4'].v, '建议核查程序');
  assert.equal(c1Ecom['J4'].v, '记账凭证号', 'C-1 必须包含审计实务留白列：记账凭证号');
  assert.equal(c1Ecom['K4'].v, '后附原始单据核验', 'C-1 必须包含审计实务留白列：后附原始单据核验');
  assert.equal(c1Ecom['L4'].v, '是否存在异常(是/否)', 'C-1 必须包含审计实务留白列：是否存在异常(是/否)');
  assert.equal(c1Ecom['M4'].v, '审计核查结论与备注', 'C-1 必须包含审计实务留白列：审计核查结论与备注');

  const ecomSampleCount = parsedWorkbooks['ecommerce-2026'].cashflowRecord.result.flaggedSamples.length; // 10
  const ecomSumRow = 5 + ecomSampleCount; // Row 15
  assert.equal(c1Ecom['J5'].v, '', '审计填空列默认应留白供现场审计员填写');
  assert.equal(c1Ecom[`C${ecomSumRow}`].f, `COUNTA(A5:A${ecomSumRow - 1})`);
  assert.equal(c1Ecom[`G${ecomSumRow}`].f, `SUM(G5:G${ecomSumRow - 1})`, 'C-1 底部必须含 SUM 抽凭金额汇总公式');
  assert.ok(c1Ecom[`G${ecomSumRow}`].v > 5_000_000);

  const c1Trade = parsedWorkbooks['trade-audit-2026'].wb.Sheets['C-1 异常流水与抽凭测试表'];
  const c1TradeText = dumpSheetText(c1Trade);
  assert.ok(c1TradeText.includes('WP-CF-03') && c1TradeText.includes('WP-CF-04'), '案例二 C-1 应包含股东借款与回流/整万抽凭样本');

  const c1Tech = parsedWorkbooks['hightech-subsidy-2026'].wb.Sheets['C-1 异常流水与抽凭测试表'];
  const c1TechText = dumpSheetText(c1Tech);
  assert.ok(
    c1TechText.includes('未见异常') && c1TechText.includes('无需追加异常抽凭样本'),
    '案例三 C-1 零异常时必须优雅输出无异常合规说明行',
  );
  assert.equal(c1Tech['G6'].f, 'SUM(G5:G5)');
  assert.equal(c1Tech['G6'].v, 0);

  // 同时验证未导入流水（cashflowRecord: null）时的 C-1 优雅降级
  const noCashflowBuf = await buildAuditWorkpaperBuffer({
    report: parsedWorkbooks['ecommerce-2026'].report,
    cashflowRecord: null,
  });
  const noCashflowWb = XLSX.read(noCashflowBuf, { type: 'array', cellFormula: true });
  const noCashflowC1Text = dumpSheetText(noCashflowWb.Sheets['C-1 异常流水与抽凭测试表']);
  assert.ok(noCashflowC1Text.includes('尚未导入银行/平台流水'));

  // --- 2.3 核验 A-1 风险汇总与底稿封面（CSA 1131 签字栏、500万红线摘要、《审计法》严格门控）与 D-1 Checklist 同步 ---
  const a1EcomText = dumpSheetText(parsedWorkbooks['ecommerce-2026'].wb.Sheets['A-1 风险汇总与底稿封面']);
  const a1TradeText = dumpSheetText(parsedWorkbooks['trade-audit-2026'].wb.Sheets['A-1 风险汇总与底稿封面']);
  const a1TechText = dumpSheetText(parsedWorkbooks['hightech-subsidy-2026'].wb.Sheets['A-1 风险汇总与底稿封面']);

  for (const coverText of [a1EcomText, a1TradeText, a1TechText]) {
    assert.ok(coverText.includes('编制人（签字）') && coverText.includes('复核人（签字）'), 'A-1 必须包含 CSA 1131 编制与复核签字栏');
    assert.ok(coverText.includes('1131'), 'A-1 必须标明 CSA 第 1131 号审计工作底稿准则');
    assert.ok(coverText.includes('500 万红线'), 'A-1 必须包含 2026《增值税法》500 万红线复核摘要');
  }

  // 《审计法》严格门控：仅案例三（含政府科研专项补贴）出现，案例一、案例二全工作簿绝不误现
  assert.equal(
    dumpWorkbookText(parsedWorkbooks['ecommerce-2026'].wb).includes('审计法'),
    false,
    '无财政补贴的案例一全套 Excel 底稿严禁出现《审计法》字样',
  );
  assert.equal(
    dumpWorkbookText(parsedWorkbooks['trade-audit-2026'].wb).includes('审计法'),
    false,
    '无财政补贴的案例二全套 Excel 底稿严禁出现《审计法》字样',
  );
  assert.equal(
    a1TechText.includes('中华人民共和国审计法'),
    true,
    '含政府科研专项补贴的案例三 A-1 底稿必须出现《中华人民共和国审计法》专项边界提示',
  );

  // D-1 PBC 与整改 Checklist 同步核验
  const d1EcomText = dumpSheetText(parsedWorkbooks['ecommerce-2026'].wb.Sheets['D-1 PBC清单与整改跟进表']);
  assert.ok(d1EcomText.includes('PBC-01') && d1EcomText.includes('PBC-08'), 'D-1 上半区应包含完整 PBC 资料核验项');
  assert.ok(
    d1EcomText.includes('已完成（待复检验证）') &&
      d1EcomText.includes('2026-07-02') &&
      d1EcomText.includes('企业对接人') &&
      d1EcomText.includes('复核人确认'),
    'D-1 下半区应同步已勾选 Checklist 状态、完成日期及所企交接签字栏',
  );
  console.log('场景2 PASS: 三套案例 4-Sheet 结构、B-1 真实公式、C-1 抽凭/零异常降级、D-1 Checklist 及《审计法》门控全部通过');

  // =========================================================================
  // 3. 脱敏导出模式（desensitize: true）零真名泄漏与无痕模式（incognitoMode）零存储写入校验
  // =========================================================================
  const extraCashflowNamesByCase = {
    'ecommerce-2026': ['陈阿强'],
    'trade-audit-2026': ['苏州宏远建材贸易有限公司', '中建华东市政工程有限公司'],
    'hightech-subsidy-2026': [],
  };

  for (const preset of DEMO_CASES_2026) {
    const desWb = desensitizedWorkbooks[preset.id];
    const fullText = dumpWorkbookText(desWb);
    const bareCompany = preset.profile.name.replace(/[（(][^）)]*[）)]/g, '').trim();

    assert.equal(fullText.includes(preset.profile.name), false, `${preset.id} 脱敏底稿不得残留被审计单位全称`);
    assert.equal(fullText.includes(bareCompany), false, `${preset.id} 脱敏底稿不得残留去除括号的企业名称`);
    assert.ok(fullText.includes('被审计单位_A'), `${preset.id} 脱敏底稿应使用 被审计单位_A 代号`);

    for (const cp of [...preset.sampleCounterparties, ...(extraCashflowNamesByCase[preset.id] ?? [])]) {
      assert.equal(fullText.includes(cp), false, `${preset.id} 脱敏底稿不得残留交易对手或关联个人真名: ${cp}`);
    }
    for (const person of preset.samplePersons) {
      assert.equal(fullText.includes(person), false, `${preset.id} 脱敏底稿不得残留自然人真名: ${person}`);
    }
  }

  // 验证无痕审阅模式（incognitoMode）下调用 downloadAuditWorkpaperXlsx 零 localStorage 写入
  storage.clearAllClientStorage();
  storage.setIncognitoMode(true);
  const { report: incogReport } = activateDemoCase('ecommerce-2026');
  const incogCashflow = storage.loadCashflowAudit();
  const dlResult = await downloadAuditWorkpaperXlsx(
    { report: incogReport, cashflowRecord: incogCashflow },
    { desensitize: true, viewMode: 'enterprise', exportDate: '2026-12-17' },
  );
  assert.ok(dlResult.fileName.includes('被审计单位_A') && dlResult.byteLength > 10_000);
  for (const lsKey of [
    'taxshield_v2_profile',
    'taxshield_v2_report',
    'taxshield_v2_reports',
    'taxshield_v2_cashflow_audit',
  ]) {
    assert.ok(!scopedStorage.getItem(lsKey), `无痕模式下导出 Excel 底稿严禁向 localStorage 写入 ${lsKey}`);
  }
  storage.setIncognitoMode(false);
  storage.clearAllClientStorage();
  privacy.resetDesensitizerSession();
  console.log('场景3 PASS: 脱敏导出全工作簿零企业/交易对手/自然人真名泄漏，且无痕模式下零 localStorage 写入');

  // =========================================================================
  // 4. 页面按钮接入与全仓库 src/ + 全部生成 Excel 工作簿零境外准则术语（IFRS / ISA / US GAAP）校验
  // =========================================================================
  const reportPageSrc = readFileSync(join(srcDir, 'pages', 'ReportPage', 'ReportPage.tsx'), 'utf8');
  const cashflowSectionSrc = readFileSync(join(srcDir, 'components', 'CashflowAuditSection.tsx'), 'utf8');
  assert.ok(
    reportPageSrc.includes('一键导出 Excel 审计底稿（.xlsx）') &&
      reportPageSrc.includes('导出所企对接 PBC 与底稿包（.xlsx）'),
    'ReportPage 必须具备事务所与企业双视图 Excel 导出主按钮文案',
  );
  assert.ok(
    cashflowSectionSrc.includes('导出 C-1 抽凭底稿（.xlsx）'),
    'CashflowAuditSection 必须具备 C-1 抽凭底稿快捷导出按钮',
  );

  const forbiddenAcronymPattern = /\b(?:IFRS|ISA|IAS|GAAP|SOX|GDPR|AICPA)\b/i;
  const forbiddenUsGaapPattern = /US\s*GAAP/i;
  const allSrcFiles = collectFiles(srcDir, /\.(?:ts|tsx|js|mjs|css)$/);
  for (const filePath of allSrcFiles) {
    const content = readFileSync(filePath, 'utf8');
    assert.equal(
      forbiddenAcronymPattern.test(content) || forbiddenUsGaapPattern.test(content),
      false,
      `源码发现禁止出现的境外准则术语: ${filePath}`,
    );
  }

  for (const preset of DEMO_CASES_2026) {
    for (const [label, wbObj] of [
      ['原名版', parsedWorkbooks[preset.id].wb],
      ['脱敏版', desensitizedWorkbooks[preset.id]],
    ]) {
      const wbText = dumpWorkbookText(wbObj);
      assert.equal(
        forbiddenAcronymPattern.test(wbText) || forbiddenUsGaapPattern.test(wbText),
        false,
        `${preset.id} (${label}) 导出的 Excel 工作簿文本发现禁止出现的境外准则术语`,
      );
    }
  }
  console.log(
    `场景4 PASS: 双页面导出入口、${allSrcFiles.length} 个源码文件及 6 份导出工作簿文本零境外准则术语核验通过`,
  );

  console.log('\n✅ M5 收官阶段（4-Sheet 标准化 Excel 审计底稿懒加载纯本地导出）全部自动化验收测试通过！');
} finally {
  await server.close();
}
