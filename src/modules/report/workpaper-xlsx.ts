import type { CellObject, WorkSheet } from 'xlsx';
import { buildProfileDesensitizerContext } from '@/modules/domain/demo-data';
import type {
  CashflowFinding,
  CashflowFlaggedSample,
  Industry,
  PolicyDocument,
  RiskLevel,
  RiskRecord,
  StoredCashflowAuditRecord,
  TaxHealthReport,
  UploadPreview,
} from '@/modules/domain/types';
import { createDesensitizer } from '@/modules/privacy/desensitizer';
import type { ChecklistItem, RectificationPlan } from '@/modules/rectification';
import {
  calculateVatCliff,
  CASHFLOW_RULE_CATALOG,
  deriveVatCliffPresetFromEnterprise,
  resolveGeneralVatRatePct,
  yuanToCents,
} from '@/modules/risk-engine';
import { getWorkingPaperMeta, type ViewMode } from '@/modules/workbench/terminology';

/**
 * M5 多 Sheet 标准化 Excel 审计底稿（.xlsx）纯本地懒加载导出引擎
 * ----------------------------------------------------------------------------
 * 1. 遵循《中国注册会计师审计准则第1131号——审计工作底稿》（财会〔2022〕1号，CSA 1131）；
 * 2. 仅在调用导出时通过 `await import('xlsx')` 动态加载工作簿序列化模块；
 * 3. 100% 浏览器内存生成并触发本地下载，零服务端传输、零 localStorage 写入（完全兼容无痕模式）；
 * 4. 支持「本地内部原名版」与「脱敏归档版（DesensitizerEngine 匿名代号替换）」双模式导出。
 */

export const WORKPAPER_SHEET_NAMES = [
  'A-1 风险汇总与底稿封面',
  'B-1 账票税流水勾稽表',
  'C-1 异常流水与抽凭测试表',
  'D-1 PBC清单与整改跟进表',
] as const;

export type WorkpaperSheetName = (typeof WORKPAPER_SHEET_NAMES)[number];

export interface AuditWorkpaperInput {
  report: TaxHealthReport;
  cashflowRecord?: StoredCashflowAuditRecord | null;
  plans?: RectificationPlan[];
  checklists?: ChecklistItem[];
  uploads?: UploadPreview[];
}

export interface AuditWorkpaperOptions {
  /** 是否开启脱敏导出（默认 false：本地内部原名版；true：替换为匿名代号，适合外部演示或脱敏归档） */
  desensitize?: boolean;
  /** 当前工作台视图（默认 'firm'） */
  viewMode?: ViewMode;
  /** 编制人（默认留空供底稿签字） */
  preparedBy?: string;
  /** 复核人（默认留空供底稿签字） */
  reviewedBy?: string;
  /** 导出日期 YYYY-MM-DD（默认当前本地日期） */
  exportDate?: string;
}

const INDUSTRY_LABELS: Record<Industry, string> = {
  software: '软件和信息技术服务业',
  trade: '批发和零售商贸业',
  manufacturing: '生产制造业',
  catering: '餐饮住宿生活服务业',
};

const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
};

const LEVEL_PRIORITY_LABELS: Record<RiskLevel, string> = {
  high: 'P0 · 优先实质性核查/立行整改',
  medium: 'P1 · 限期补充凭证/分析复核',
  low: 'P2 · 常规关注/持续合规跟踪',
};

const LEVEL_WEIGHT: Record<RiskLevel, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function centsToYuan(cents: number): number {
  return Math.round(cents) / 100;
}

function roundYuan(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatLocalYmd(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sanitizeWindowsFilenameSegment(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, '')
    .slice(0, 60);
}

function textCell(value: string): CellObject {
  return { t: 's', v: value };
}

function moneyCell(yuanValue: number): CellObject {
  return { t: 'n', v: roundYuan(yuanValue), z: '#,##0.00' };
}

function intCell(intValue: number): CellObject {
  return { t: 'n', v: Math.round(intValue), z: '#,##0' };
}

function moneyFormulaCell(formula: string, cachedYuanValue: number): CellObject {
  return { t: 'n', f: formula, v: roundYuan(cachedYuanValue), z: '#,##0.00' };
}

function pctFormulaCell(formula: string, cachedDecimalRatio: number): CellObject {
  return { t: 'n', f: formula, v: Number(cachedDecimalRatio.toFixed(6)), z: '0.00%' };
}

function intFormulaCell(formula: string, cachedInt: number): CellObject {
  return { t: 'n', f: formula, v: Math.round(cachedInt), z: '#,##0' };
}

function textFormulaCell(formula: string, cachedText: string): CellObject {
  return { t: 's', f: formula, v: cachedText };
}

type CellInput = CellObject | string | number | null | undefined;

interface SheetMergeRange {
  s: { c: number; r: number };
  e: { c: number; r: number };
}

interface SheetBuildOptions {
  minWidths: number[];
  maxWidths?: number[];
  merges?: SheetMergeRange[];
  defaultMinWidth?: number;
  defaultMaxWidth?: number;
}

function calcLineDisplayWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xffef) ||
      (code >= 0x2014 && code <= 0x2026)
    ) {
      width += 2.2;
    } else {
      width += 1.1;
    }
  }
  return width;
}

function formatCellForWidthEstimate(cell: CellObject): string {
  if (cell.v === null || cell.v === undefined) return '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    if (cell.z === '0.00%') {
      return `${(cell.v * 100).toFixed(2)}%`;
    }
    if (cell.z === '#,##0.00') {
      return cell.v.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    if (cell.z === '#,##0') {
      return Math.round(cell.v).toLocaleString('en-US');
    }
  }
  return String(cell.v);
}

function estimateCellDisplayWidth(cell: CellObject): number {
  const text = formatCellForWidthEstimate(cell);
  if (!text) return 0;
  const lines = text.split(/\r?\n/);
  let maxLineWidth = 0;
  for (const line of lines) {
    const lineWidth = calcLineDisplayWidth(line);
    if (lineWidth > maxLineWidth) {
      maxLineWidth = lineWidth;
    }
  }
  return Math.ceil(maxLineWidth + 4);
}

function isInsideHorizontalMerge(r: number, c: number, merges: SheetMergeRange[]): boolean {
  return merges.some(
    (m) => m.e.c > m.s.c && r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c,
  );
}

function buildSheetFromGrid(
  encodeCell: (cell: { c: number; r: number }) => string,
  encodeRange: (range: { s: { c: number; r: number }; e: { c: number; r: number } }) => string,
  rows: CellInput[][],
  options: SheetBuildOptions,
): WorkSheet {
  const ws: WorkSheet = {};
  const merges = options.merges ?? [];
  const defaultMin = options.defaultMinWidth ?? 14;
  const defaultMax = options.defaultMaxWidth ?? 72;
  let maxCol = Math.max(0, options.minWidths.length - 1);

  for (const row of rows) {
    if (row.length - 1 > maxCol) {
      maxCol = row.length - 1;
    }
  }
  for (const merge of merges) {
    if (merge.e.c > maxCol) {
      maxCol = merge.e.c;
    }
  }

  const computedWidths: number[] = Array.from({ length: maxCol + 1 }, (_, cIdx) =>
    Math.max(defaultMin, options.minWidths[cIdx] ?? defaultMin),
  );

  rows.forEach((row, rIdx) => {
    row.forEach((item, cIdx) => {
      if (item === null || item === undefined) return;
      const addr = encodeCell({ c: cIdx, r: rIdx });
      const cellObj: CellObject =
        typeof item === 'object' && 't' in item
          ? item
          : typeof item === 'number'
            ? moneyCell(item)
            : textCell(String(item));
      ws[addr] = cellObj;

      if (!isInsideHorizontalMerge(rIdx, cIdx, merges)) {
        const estimated = estimateCellDisplayWidth(cellObj);
        const colMax = options.maxWidths?.[cIdx] ?? defaultMax;
        const clamped = Math.min(colMax, estimated);
        if (clamped > computedWidths[cIdx]) {
          computedWidths[cIdx] = clamped;
        }
      }
    });
  });

  ws['!ref'] = encodeRange({
    s: { c: 0, r: 0 },
    e: { c: maxCol, r: Math.max(0, rows.length - 1) },
  });
  ws['!cols'] = computedWidths.map((wch) => ({ wch }));
  if (merges.length > 0) {
    ws['!merges'] = merges;
  }
  return ws;
}

/**
 * 构造独立内存态脱敏转换器：不污染全局会话状态、不写 localStorage。
 */
function createExportTextSanitizer(
  report: TaxHealthReport,
  cashflowRecord: StoredCashflowAuditRecord | null | undefined,
  desensitize: boolean,
): (text: string) => string {
  if (!desensitize) {
    return (text: string) => text;
  }

  const baseCtx = buildProfileDesensitizerContext(report.profile);
  const engine = createDesensitizer(baseCtx);

  // 额外注册去除括号后缀的企业主体名（如“星辰优选电商有限公司”），防止不带“（演示）”的简称残留
  const bareCompanyName = report.profile.name.replace(/[（(][^）)]*[）)]/g, '').trim();
  if (bareCompanyName.length >= 4 && bareCompanyName !== report.profile.name) {
    engine.registerAuditedEnterprise(bareCompanyName);
  }

  for (const sample of cashflowRecord?.result.flaggedSamples ?? []) {
    const rawName = sample.counterpartyName?.trim();
    if (!rawName) continue;
    const stripped = rawName
      .replace(/^(?:微信|支付宝|财付通)[-:：_]?/, '')
      .replace(/[（(][^）)]{1,12}[）)]$/, '')
      .trim();
    if (sample.counterpartyKind === 'person') {
      if (stripped.length >= 2) engine.registerPerson(stripped);
      if (rawName !== stripped && rawName.length >= 2) engine.registerPerson(rawName);
    } else if (sample.counterpartyKind === 'enterprise' || sample.counterpartyKind === 'unknown') {
      if (rawName.length >= 2) engine.registerCounterparty(rawName);
    }
  }

  // 同时扫描流水规则指标中的姓名标签（如“王建通（2025 年末）”）
  for (const finding of cashflowRecord?.result.findings ?? []) {
    for (const metric of finding.metrics) {
      const m = metric.label.match(/^([\u4e00-\u9fa5]{2,4})[（(]\d{4}\s*年末[）)]$/);
      if (m?.[1]) {
        engine.registerPerson(m[1]);
      }
    }
  }

  return (text: string) => (text ? engine.desensitizeText(text) : text);
}

export function buildAuditWorkpaperFilename(
  enterpriseName: string,
  options?: { desensitize?: boolean; dateCompact?: string },
): string {
  const dateCompact = (options?.dateCompact ?? formatLocalYmd()).replace(/-/g, '');
  const safeName = sanitizeWindowsFilenameSegment(enterpriseName || '未命名单位');
  return `税智盾审计底稿_${safeName}_${dateCompact}.xlsx`;
}

function formatRiskLawCitations(policies: PolicyDocument[], hasGovSubsidy: boolean): string {
  const filtered = policies.filter((p) => p.id !== 'PRC-AUD-LAW2021' || hasGovSubsidy);
  if (filtered.length === 0) {
    return '待注册会计师补充适用的中国现行法规条款';
  }
  return filtered
    .slice(0, 4)
    .map((p) => `《${p.title}》（${p.documentNumber}）${p.articleNumber}`)
    .join('；');
}

function formatCashflowFindingCitations(finding: CashflowFinding): string {
  return finding.policyRefs
    .map((p) => `《${p.lawName}》（${p.documentNumber}）${p.articleRef}`)
    .join('；');
}

/* ============================================================================
 * Sheet 1: A-1 风险汇总与底稿封面
 * ========================================================================== */
function buildCoverAndSummaryRows(
  report: TaxHealthReport,
  cashflowRecord: StoredCashflowAuditRecord | null | undefined,
  options: Required<Pick<AuditWorkpaperOptions, 'desensitize' | 'viewMode' | 'exportDate'>> &
    Pick<AuditWorkpaperOptions, 'preparedBy' | 'reviewedBy'>,
  clean: (text: string) => string,
): { rows: CellInput[][]; merges: SheetMergeRange[] } {
  const { profile, inputSnapshot } = report;
  const hasGovSubsidy = Boolean(profile.hasGovSubsidy || inputSnapshot.v2Benchmarks?.hasGovSubsidy);
  const masterWpCode = `WP-${report.reportId.slice(-8).toUpperCase()}`;

  const trendMonths = report.trend.map((t) => t.month).sort();
  const periodText =
    trendMonths.length >= 2
      ? `${trendMonths[0]} 至 ${trendMonths[trendMonths.length - 1]}`
      : cashflowRecord?.result.summary.periodStart && cashflowRecord?.result.summary.periodEnd
        ? `${cashflowRecord.result.summary.periodStart} 至 ${cashflowRecord.result.summary.periodEnd}`
        : `${options.exportDate.slice(0, 4)} 年度审阅期`;

  // 2026《增值税法》500 万红线整数测算摘要（复用 vat-cliff.ts 确定性引擎，按企业真实销售额口径不截断）
  const preset = deriveVatCliffPresetFromEnterprise(profile, inputSnapshot);
  const rawVatRatePct = resolveGeneralVatRatePct(
    inputSnapshot.v2Benchmarks?.vatRate,
    profile.industry,
  );
  const cliffResult = calculateVatCliff(
    {
      rolling12mSalesWan: preset.rawRolling12mSalesWan,
      inputInvoiceRatioPct: preset.rawInputInvoiceRatioPct,
      vatRatePct: rawVatRatePct,
    },
    { clampToSliderBounds: false },
  );

  const zoneText =
    cliffResult.zone === 'cliff'
      ? '已突破 500 万元法定红线（须按一般纳税人计税）'
      : cliffResult.zone === 'warning'
        ? '处于 450 万–500 万元临界预警区（逼近转登记门槛）'
        : '处于 450 万元以下安全区（可适用小规模简易计税）';

  const rows: CellInput[][] = [
    [
      options.viewMode === 'firm'
        ? '税智盾 TaxShield AI · 涉税审阅与账票税流勾稽审计工作底稿（A-1 封面与风险汇总表）'
        : '税智盾 TaxShield AI · 企业税务健康自查与所企对接工作底稿（A-1 封面与预警汇总表）',
    ],
    [
      `主底稿索引号：${masterWpCode}  |  编制准则依据：《中国注册会计师审计准则第1131号——审计工作底稿》（财会〔2022〕1号，CSA 1131）`,
    ],
    [],
    ['【一、底稿封面元数据与三级复核签字栏（CSA 1131 法定要素）】'],
    [
      '被审计单位名称',
      clean(profile.name),
      '所属地区与行业',
      `${clean(profile.region)} · ${INDUSTRY_LABELS[profile.industry]}`,
      '纳税人资格',
      profile.taxpayerType === 'general' ? '增值税一般纳税人' : '增值税小规模纳税人',
    ],
    [
      '高新技术企业资质',
      profile.isHighTechEnterprise ? '是（亏损结转弥补年限延长至 10 年）' : '否（一般企业亏损结转年限 5 年）',
      '财政专项资金情况',
      hasGovSubsidy
        ? '涉及财政专项资金（触发《中华人民共和国审计法》第22、23条提示）'
        : '不涉及政府财政补贴或专项资金（属常规社会审计与自查范畴）',
      '审阅/自查所属期间',
      periodText,
    ],
    [
      '底稿导出模式',
      options.desensitize
        ? '脱敏归档版（单位、交易对手与自然人已匿名替换）'
        : '本地内部原名版（保留真实主体名称，仅供内部留存）',
      '账票税勾稽健康指数',
      `${report.healthIndex} / 100 分（${RISK_LEVEL_LABELS[report.overallLevel]}）`,
      '引擎与规则版本',
      `${report.engineVersion} / ${report.ruleVersion}`,
    ],
    [
      '编制人（签字）',
      options.preparedBy ? clean(options.preparedBy) : '______________（项目审计员/自查专员）',
      '编制日期',
      options.exportDate,
      '复核人（签字）',
      options.reviewedBy ? clean(options.reviewedBy) : '______________（项目经理/签字注册会计师）',
      '复核日期',
      '______年____月____日',
    ],
    [
      '保密与合法性声明',
      '本底稿遵循《中华人民共和国注册会计师法》第十九条、《中国注册会计师职业道德守则》（保密原则）、《中华人民共和国数据安全法》第二十七条及《中华人民共和国个人信息保护法》在浏览器本地生成，零云端中转；初筛结论由本地规则引擎计算，须经签字注册会计师复核确认。',
    ],
    [],
    ['【二、2026《中华人民共和国增值税法》（2026-01-01 施行）500 万红线复核摘要（WP-VAT-02-CLIFF）】'],
    [
      '连续12个月销售额(万元)',
      '500万红线状态判定',
      '当前合规进项专票覆盖率',
      '行业一般计税适用税率',
      '小规模1%优惠测算税额(万元)',
      '一般纳税人测算税额(万元)',
      '税负断崖年增量(万元)',
      '3%安全税负进项缺口(万元)',
    ],
    [
      moneyCell(cliffResult.wan.sales),
      zoneText,
      `${cliffResult.normalizedInput.inputInvoiceRatioPct}%`,
      `${cliffResult.normalizedInput.vatRatePct}%`,
      moneyCell(cliffResult.wan.smallScaleVat1Pct),
      moneyCell(cliffResult.wan.generalVat),
      `${cliffResult.formatted.cliffDeltaWanSigned} 万元（实际税负率 ${cliffResult.formatted.effectiveGeneralBurdenPct}）`,
      moneyCell(cliffResult.wan.missingInputBase),
    ],
    [],
    ['【三、账票税核心风险与资金流水异常初筛综合汇总表】'],
    [
      '序号',
      '底稿索引号',
      '风险 / 审计关注事项名称',
      '审阅模块',
      '风险等级',
      '量化敞口 / 涉及金额(元)',
      '中国现行四法依据（精确文号与条款）',
      '处置优先级与当前状态',
    ],
  ];

  const merges: SheetMergeRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 7 } },
    { s: { r: 8, c: 1 }, e: { r: 8, c: 7 } },
    { s: { r: 10, c: 0 }, e: { r: 10, c: 7 } },
    { s: { r: 14, c: 0 }, e: { r: 14, c: 7 } },
  ];

  const tableStartExcelRow = rows.length + 1;
  let seq = 0;
  let totalExposureYuan = 0;

  const sortedRisks: RiskRecord[] = [...report.risks].sort(
    (a, b) => LEVEL_WEIGHT[a.level] - LEVEL_WEIGHT[b.level] || b.impactAmount - a.impactAmount,
  );

  sortedRisks.forEach((risk, idx) => {
    seq += 1;
    const wp = getWorkingPaperMeta(risk.id, idx);
    const remStatus = report.remediationStatus?.[risk.id] ?? 'pending';
    const statusText =
      remStatus === 'completed' ? '已完成核查/整改' : remStatus === 'in-progress' ? '核查/整改进行中' : '待执行核查';
    const amountYuan = roundYuan(risk.impactAmount);
    totalExposureYuan = roundYuan(totalExposureYuan + amountYuan);

    rows.push([
      intCell(seq),
      wp.code,
      clean(risk.riskName),
      `账票税勾稽 · ${clean(risk.category)}`,
      RISK_LEVEL_LABELS[risk.level],
      moneyCell(amountYuan),
      formatRiskLawCitations(risk.policyReferences, hasGovSubsidy),
      `${LEVEL_PRIORITY_LABELS[risk.level]}（${statusText}）`,
    ]);
  });

  const cashflowFindings = [...(cashflowRecord?.result.findings ?? [])].sort(
    (a, b) => LEVEL_WEIGHT[a.level] - LEVEL_WEIGHT[b.level] || b.amountCents - a.amountCents,
  );

  cashflowFindings.forEach((finding) => {
    seq += 1;
    const exposureCents = finding.estimatedTaxExposureCents ?? finding.amountCents;
    const exposureYuan = centsToYuan(exposureCents);
    totalExposureYuan = roundYuan(totalExposureYuan + exposureYuan);
    const metricNote =
      typeof finding.estimatedTaxExposureCents === 'number' && finding.estimatedTaxExposureCents > 0
        ? `（涉及借款净额 ${centsToYuan(finding.amountCents).toLocaleString('zh-CN', { minimumFractionDigits: 2 })} 元，20% 潜在个税）`
        : '';

    rows.push([
      intCell(seq),
      finding.workingPaperCode,
      clean(`${finding.title}${metricNote}`),
      '资金流水实质性初筛',
      RISK_LEVEL_LABELS[finding.level],
      moneyCell(exposureYuan),
      formatCashflowFindingCitations(finding),
      `${LEVEL_PRIORITY_LABELS[finding.level]}（已锁定 ${finding.sampleIds.length} 笔抽凭样本）`,
    ]);
  });

  if (seq === 0) {
    rows.push([
      intCell(1),
      'WP-PASS-00',
      '本期账票税勾稽与资金流水初筛未检出异常事项',
      '全模块综合复核',
      '低风险',
      moneyCell(0),
      '《中华人民共和国增值税法》（中华人民共和国主席令第四十一号）；《中华人民共和国会计法》（中华人民共和国主席令第二十八号）',
      '常规底稿归档',
    ]);
    const onlyRow = tableStartExcelRow;
    rows.push([
      '合计',
      '—',
      '综合识别关注事项 0 项',
      '—',
      '—',
      moneyFormulaCell(`SUM(F${onlyRow}:F${onlyRow})`, 0),
      hasGovSubsidy
        ? '注：涉及财政专项资金，须按《中华人民共和国审计法》第二十二条、第二十三条独立核算备查。'
        : '注：全部法定依据均取自本地中国现行四法知识库。',
      '已就绪',
    ]);
  } else {
    const tableEndExcelRow = tableStartExcelRow + seq - 1;
    rows.push([
      '合计',
      '—',
      `共汇总 ${seq} 项审计关注与涉税预警事项`,
      '—',
      '—',
      moneyFormulaCell(`SUM(F${tableStartExcelRow}:F${tableEndExcelRow})`, totalExposureYuan),
      hasGovSubsidy
        ? '注：涉及财政专项补贴资金，须按《中华人民共和国审计法》第二十二条、第二十三条独立建账备查。'
        : '注：风险敞口合计仅供参考测算，具体以税务机关核定与签字注册会计师职业判断为准。',
      `健康指数 ${report.healthIndex} 分`,
    ]);
  }

  return { rows, merges };
}

/* ============================================================================
 * Sheet 2: B-1 账票税流水勾稽表（含真实 Excel 公式 f + 缓存值 v）
 * ========================================================================== */
function buildFourDimReconciliationRows(
  report: TaxHealthReport,
  cashflowRecord: StoredCashflowAuditRecord | null | undefined,
  desensitize: boolean,
  clean: (text: string) => string,
): { rows: CellInput[][]; merges: SheetMergeRange[] } {
  const { inputSnapshot, profile } = report;
  const recon = cashflowRecord?.result.fourDimReconciliation;

  const accountingYuan = roundYuan(inputSnapshot.financial.accountingRevenue);
  const invoicedYuan = roundYuan(inputSnapshot.invoice.invoicedRevenue);
  const declaredYuan = roundYuan(inputSnapshot.declaration.declaredRevenue);

  const grossInflowYuan = recon
    ? centsToYuan(recon.grossInflowCents)
    : roundYuan(inputSnapshot.receivedAmount);
  const excludedInternalYuan = recon ? centsToYuan(recon.excludedInternalTransferCents) : 0;
  const excludedFinancingYuan = recon ? centsToYuan(recon.excludedLoanAndFinancingCents) : 0;
  const excludedRefundYuan = recon ? centsToYuan(recon.excludedRefundCents) : 0;
  const excludedGovSubsidyYuan = recon ? centsToYuan(recon.excludedGovSubsidyCents) : 0;
  const excludedSumYuan = roundYuan(
    excludedInternalYuan + excludedFinancingYuan + excludedRefundYuan + excludedGovSubsidyYuan,
  );
  const operatingInflowYuan = roundYuan(grossInflowYuan - excludedSumYuan);

  const platformRefCents = Math.max(
    recon?.platformInflowCents ?? 0,
    recon?.platformReportedRevenueCents ?? yuanToCents(inputSnapshot.v2Benchmarks?.platformReportedRevenue ?? 0),
  );
  const platformRefYuan = centsToYuan(platformRefCents);

  const diffOf = (val: number) => roundYuan(val - declaredYuan);
  const ratioOf = (val: number) => (declaredYuan === 0 ? 0 : (val - declaredYuan) / declaredYuan);

  const absDiffSum = roundYuan(
    Math.abs(diffOf(accountingYuan)) +
      Math.abs(diffOf(invoicedYuan)) +
      Math.abs(diffOf(operatingInflowYuan)),
  );
  const isAllConsistent =
    Math.abs(diffOf(accountingYuan)) < 1 &&
    Math.abs(diffOf(invoicedYuan)) < 1 &&
    Math.abs(diffOf(operatingInflowYuan)) < 1;

  // 行坐标严格对齐：
  // Row 5 -> 账面收入 (C5), Row 6 -> 开票金额 (C6), Row 7 -> 纳税申报收入基准 (C7)
  // Row 8 -> 流水总流入 (C8), Row 9..12 -> 4 类非经营剔除项 (C9:C12)
  // Row 13 -> 经营性资金流入净额 (=C8-SUM(C9:C12)), Row 14 -> 第三方平台参考回款 (C14)
  // Row 15 -> 合计与自动勾稽校验行 (SUM & IF)
  const rows: CellInput[][] = [
    ['税智盾 TaxShield AI · 账载收入、开票金额、纳税申报与资金流水四维勾稽表（底稿 B-1 / 索引 WP-CF-01）'],
    [
      `被审计单位：${clean(profile.name)}  |  法规与准则依据：《中国注册会计师审计准则第1313号——分析程序》（财会〔2010〕21号）、《互联网平台企业涉税信息报送规定》（国务院令第810号）、《中华人民共和国增值税法》（2026-01-01施行）`,
    ],
    [],
    ['行次', '核对维度 / 勾稽项目', '本期金额（元）', '较申报收入差异（元）', '较申报差异率', '数据来源与口径说明'],
    [
      '1',
      '企业账面营业收入',
      moneyCell(accountingYuan),
      moneyFormulaCell('C5-C7', diffOf(accountingYuan)),
      pctFormulaCell('IF(C7=0,0,D5/C7)', ratioOf(accountingYuan)),
      '财务报表利润表营业收入口径（执行企业会计准则或小企业会计准则权责发生制）',
    ],
    [
      '2',
      '增值税开票金额',
      moneyCell(invoicedYuan),
      moneyFormulaCell('C6-C7', diffOf(invoicedYuan)),
      pctFormulaCell('IF(C7=0,0,D6/C7)', ratioOf(invoicedYuan)),
      '增值税发票台账正负冲红后不含税开票净额',
    ],
    [
      '3',
      '纳税申报收入（四维勾稽基准）',
      moneyCell(declaredYuan),
      moneyFormulaCell('C7-C7', 0),
      pctFormulaCell('IF(C7=0,0,D7/C7)', 0),
      '增值税及附加税费纳税申报表累计申报应税销售额（作为差异公式计算基准 C7）',
    ],
    [
      '4',
      '银行及第三方支付流水总流入',
      moneyCell(grossInflowYuan),
      '—',
      '—',
      recon
        ? desensitize
          ? '本地已解析流水文件（已脱敏对账单）全部贷方/正数流入合计'
          : clean(`本地已解析流水文件（${cashflowRecord?.fileName ?? '对账单'}）全部贷方/正数流入合计`)
        : '尚未单独上传银行对账单，暂按台账累计收款金额填列参考',
    ],
    [
      '4.1',
      '减：同名账户内部调拨流入',
      moneyCell(excludedInternalYuan),
      '—',
      '—',
      '基本户、一般户及自有支付商户号之间的同名资金划转（不构成应税收入）',
    ],
    [
      '4.2',
      '减：借款融资及股东往来退回流入',
      moneyCell(excludedFinancingYuan),
      '—',
      '—',
      '银行贷款发放、股东注资及往来借款归还本金（非经营性流入）',
    ],
    [
      '4.3',
      '减：采购退货退款及退票冲正流入',
      moneyCell(excludedRefundYuan),
      '—',
      '—',
      '供应商原路退货退款、银行退汇及错账冲正款项',
    ],
    [
      '4.4',
      '减：政府财政专项补贴及税费退还',
      moneyCell(excludedGovSubsidyYuan),
      '—',
      '—',
      '政府科研/产业专项扶持补助及税库退税款（须专账核算，非增值税应税销售额）',
    ],
    [
      '5',
      '经营性资金流入净额（自动剔除非经营项）',
      moneyFormulaCell('C8-SUM(C9:C12)', operatingInflowYuan),
      moneyFormulaCell('C13-C7', diffOf(operatingInflowYuan)),
      pctFormulaCell('IF(C7=0,0,D13/C7)', ratioOf(operatingInflowYuan)),
      'Excel 公式自动计算 =C8-SUM(C9:C12)；若高出申报收入 >15% 且差额 >=20 万元触发 WP-CF-01 预警',
    ],
    [
      '6',
      '第三方互联网平台参考回款 / 直报流水',
      moneyCell(platformRefYuan),
      moneyFormulaCell('C14-C7', diffOf(platformRefYuan)),
      pctFormulaCell('IF(C7=0,0,D14/C7)', ratioOf(platformRefYuan)),
      '国务院令第 810 号平台按季报送净流水或微信/支付宝/电商平台渠道经营回款参考值',
    ],
    [
      '校验',
      '非经营剔除项合计 & 四维勾稽自动判定',
      moneyFormulaCell('SUM(C9:C12)', excludedSumYuan),
      moneyFormulaCell('ABS(D5)+ABS(D6)+ABS(D13)', absDiffSum),
      textFormulaCell(
        'IF(AND(ABS(D5)<1,ABS(D6)<1,ABS(D13)<1),"一致","存在差异需核查")',
        isAllConsistent ? '一致' : '存在差异需核查',
      ),
      'C15 汇总非经营剔除总额；D15 汇总账税/票税/流税绝对差额；E15 自动输出勾稽判定结论',
    ],
    [],
    ['【勾稽口径与实质性分析程序说明】'],
    [
      '1.',
      '账税收入差异（D5/E5）：当账面确认营业收入高于增值税申报销售额时，应重点核查未开票收入是否已按《中华人民共和国增值税法》纳税义务发生时间如实申报，或编制跨期税会差异调节台账。',
    ],
    [
      '2.',
      '流税收入差异（D13/E13）与平台比对（D14/E14）：依据《互联网平台企业涉税信息报送规定》（国务院令第810号）及《中国注册会计师审计准则第1313号——分析程序》，当经营性资金流入或平台报送流水高于申报收入时，须执行销售截止测试、平台后台结算单核对及个人卡体外收款延伸排查。',
    ],
  ];

  const merges: SheetMergeRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 5 } },
    { s: { r: 16, c: 0 }, e: { r: 16, c: 5 } },
    { s: { r: 17, c: 1 }, e: { r: 17, c: 5 } },
    { s: { r: 18, c: 1 }, e: { r: 18, c: 5 } },
  ];

  return { rows, merges };
}

/* ============================================================================
 * Sheet 3: C-1 异常流水与抽凭测试表
 * ========================================================================== */
function buildFlaggedSamplesRows(
  report: TaxHealthReport,
  cashflowRecord: StoredCashflowAuditRecord | null | undefined,
  clean: (text: string) => string,
): { rows: CellInput[][]; merges: SheetMergeRange[] } {
  const ruleMetaMap = new Map(CASHFLOW_RULE_CATALOG.map((item) => [item.ruleId, item]));
  const findingLevelMap = new Map<string, RiskLevel>(
    (cashflowRecord?.result.findings ?? []).map((f) => [f.ruleId, f.level]),
  );

  const headerRow: string[] = [
    '抽样序号',
    '底稿索引',
    '触发规则',
    '交易日期',
    '对方户名',
    '资金方向',
    '交易金额(元)',
    '交易摘要',
    '建议核查程序',
    '记账凭证号',
    '后附原始单据核验',
    '是否存在异常(是/否)',
    '审计核查结论与备注',
  ];

  const rows: CellInput[][] = [
    ['税智盾 TaxShield AI · 银行与第三方平台异常流水实质性抽凭测试表（底稿 C-1）'],
    [
      `被审计单位：${clean(report.profile.name)}  |  右侧 4 列（J~M 列）为现场审计/企业财务核凭留白填空栏，请逐笔核对记账凭证、合同、发票与审批单后填写结论`,
    ],
    [],
    headerRow,
  ];

  const merges: SheetMergeRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 12 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 12 } },
  ];

  const sortedSamples: CashflowFlaggedSample[] = [...(cashflowRecord?.result.flaggedSamples ?? [])].sort(
    (a, b) => {
      const levelA = findingLevelMap.get(a.ruleId) ?? 'medium';
      const levelB = findingLevelMap.get(b.ruleId) ?? 'medium';
      return (
        LEVEL_WEIGHT[levelA] - LEVEL_WEIGHT[levelB] ||
        b.amountCents - a.amountCents ||
        a.sampleNo - b.sampleNo
      );
    },
  );

  // 零异常或未导入流水的优雅降级行
  if (!cashflowRecord) {
    rows.push([
      '—',
      'WP-CF-00',
      '尚未导入流水文件',
      '—',
      '—',
      '—',
      moneyCell(0),
      '尚未导入银行/平台流水，建议补充 PBC 银行对账单及第三方结算单后重生成。',
      '获取完整银行对账单及已开立银行结算账户清单',
      '',
      '',
      '',
      '',
    ]);
    rows.push([
      '合计',
      '—',
      '待抽凭异常样本 0 笔',
      '—',
      '—',
      '总金额汇总',
      moneyFormulaCell('SUM(G5:G5)', 0),
      '待补充流水资料后执行初筛',
    ]);
    merges.push({ s: { r: rows.length - 1, c: 7 }, e: { r: rows.length - 1, c: 12 } });
    return { rows, merges };
  }

  if (sortedSamples.length === 0) {
    const summary = cashflowRecord.result.summary;
    const periodStr =
      summary.periodStart && summary.periodEnd ? `${summary.periodStart}~${summary.periodEnd}` : '本期';
    rows.push([
      '无异常',
      'WP-CF-PASS',
      '4 项流水初筛规则全部通过',
      periodStr,
      '—',
      '—',
      moneyCell(0),
      `本期资金流水初筛 4 项规则均未见异常，无需追加异常抽凭样本（已核验 ${summary.transactionCount} 笔流水）。`,
      '执行常规银行存款余额调节表复核及银行询证函程序即可归档',
      '',
      '',
      '否',
      '初筛无异常，常规归档',
    ]);
    rows.push([
      '合计',
      '—',
      '待抽凭异常样本 0 笔（零误报通过）',
      '—',
      '—',
      '总金额汇总',
      moneyFormulaCell('SUM(G5:G5)', 0),
      `已扫描 ${summary.transactionCount} 笔流水，正常经营回款、员工工资社保、差旅报销及政府专项补贴均已合规排除，0 笔异常`,
    ]);
    merges.push({ s: { r: rows.length - 1, c: 7 }, e: { r: rows.length - 1, c: 12 } });
    return { rows, merges };
  }

  const firstSampleExcelRow = 5;
  let totalSampleYuan = 0;

  sortedSamples.forEach((sample) => {
    const ruleMeta = ruleMetaMap.get(sample.ruleId);
    const level = findingLevelMap.get(sample.ruleId) ?? 'medium';
    const ruleDisplay = `${ruleMeta?.firmTitle ?? sample.ruleId} [${RISK_LEVEL_LABELS[level]}]`;
    const sampleYuan = centsToYuan(sample.amountCents);
    totalSampleYuan = roundYuan(totalSampleYuan + sampleYuan);

    rows.push([
      sample.sampleId,
      sample.workingPaperCode,
      ruleDisplay,
      sample.date,
      clean(sample.counterpartyName || '（未注明户名）'),
      sample.direction === 'inflow' ? '流入（收）' : '流出（支）',
      moneyCell(sampleYuan),
      clean(sample.summary || '—'),
      clean(`${sample.reason}；${sample.suggestedProcedure}`),
      '', // J: 记账凭证号（审计实务留白）
      '', // K: 后附原始单据核验（审计实务留白）
      '', // L: 是否存在异常(是/否)（审计实务留白）
      '', // M: 审计核查结论与备注（审计实务留白）
    ]);
  });

  const lastSampleExcelRow = firstSampleExcelRow + sortedSamples.length - 1;
  rows.push([
    '合计',
    'C-1 汇总',
    intFormulaCell(`COUNTA(A${firstSampleExcelRow}:A${lastSampleExcelRow})`, sortedSamples.length),
    `共 ${sortedSamples.length} 笔待抽凭样本`,
    '—',
    '抽凭总金额',
    moneyFormulaCell(`SUM(G${firstSampleExcelRow}:G${lastSampleExcelRow})`, totalSampleYuan),
    cashflowRecord.isSampleTruncated
      ? `注：当前本地持久化缓存保留前 ${cashflowRecord.persistedSampleCap} 条高优样本；重新选入原流水表可导出全量样本。`
      : '注：请重点核查记账凭证附件完整性、对手方商业实质与期末截止性（CSA 1131 / CSA 1141）。',
  ]);
  merges.push({ s: { r: rows.length - 1, c: 7 }, e: { r: rows.length - 1, c: 12 } });

  return { rows, merges };
}

/* ============================================================================
 * Sheet 4: D-1 PBC清单与整改跟进表
 * ========================================================================== */
function buildPbcAndFollowupRows(
  report: TaxHealthReport,
  cashflowRecord: StoredCashflowAuditRecord | null | undefined,
  plans: RectificationPlan[],
  checklists: ChecklistItem[],
  uploads: UploadPreview[],
  desensitize: boolean,
  clean: (text: string) => string,
): { rows: CellInput[][]; merges: SheetMergeRange[] } {
  const { profile, inputSnapshot, dataInsufficiencies } = report;
  const hasGovSubsidy = Boolean(profile.hasGovSubsidy || inputSnapshot.v2Benchmarks?.hasGovSubsidy);

  const missingCategories = new Set(dataInsufficiencies.map((d) => d.category));
  const uploadedByKind = new Map(uploads.map((u) => [u.kind, u]));

  const hasPlatformActivity =
    (inputSnapshot.v2Benchmarks?.platformReportedRevenue ?? 0) > 0 ||
    (cashflowRecord?.result.fourDimReconciliation.platformInflowCents ?? 0) > 0;

  const pbcRows: Array<[string, string, string, string, string]> = [
    [
      'PBC-01',
      '财务报表与科目余额表',
      '资产负债表、利润表、末级科目余额表及期间费用明细账',
      missingCategories.has('企业所得税') ? '部分缺失' : '已提供',
      uploadedByKind.has('financial')
        ? desensitize
          ? '已上传财务报表文件（文件名已脱敏）'
          : clean(`已上传文件：${uploadedByKind.get('financial')?.fileName ?? '财务表'}`)
        : report.dataSource === 'demo'
          ? '已载入内置演示财务报表台账'
          : '已采集汇总财务报表数据',
    ],
    [
      'PBC-02',
      '增值税发票明细台账',
      '销项开票明细表、进项专票认证抵扣统计表、红字信息表及异常凭证核查表',
      missingCategories.has('发票风险') ? '部分缺失' : '已提供',
      uploadedByKind.has('invoice')
        ? desensitize
          ? '已上传发票明细文件（文件名已脱敏）'
          : clean(`已上传文件：${uploadedByKind.get('invoice')?.fileName ?? '发票表'}`)
        : '已采集销进项税额、红冲金额与首大供应商集中度指标',
    ],
    [
      'PBC-03',
      '纳税申报表全套',
      '增值税及附加税费申报表、企业所得税季度预缴及年度汇算清缴申报表',
      missingCategories.has('增值税') || missingCategories.has('收入申报一致性') ? '部分缺失' : '已提供',
      uploadedByKind.has('declaration')
        ? desensitize
          ? '已上传纳税申报文件（文件名已脱敏）'
          : clean(`已上传文件：${uploadedByKind.get('declaration')?.fileName ?? '申报表'}`)
        : '已采集申报收入、应纳增值税与企业所得税数据',
    ],
    [
      'PBC-04',
      '银行对账单与余额调节表',
      '基本存款账户、一般存款账户完整银行对账单、期末银行存款余额调节表及已开立账户清单',
      cashflowRecord ? '已提供' : '缺失待补交',
      cashflowRecord
        ? desensitize
          ? `已在浏览器本地扫描 ${cashflowRecord.result.summary.transactionCount} 笔流水（源文件标识已脱敏）`
          : clean(
              `已在浏览器本地扫描 ${cashflowRecord.result.summary.transactionCount} 笔流水（源文件：${cashflowRecord.fileName ?? '银行对账单'}）`,
            )
        : '尚未导入银行对账单，建议尽快补交以执行 B-1 四维勾稽与 C-1 异常抽凭',
    ],
    [
      'PBC-05',
      '第三方支付与电商平台结算单',
      '微信商户号、支付宝商户及抖音/天猫等平台季度涉税信息报送表与后台提现账单（国务院令第810号）',
      hasPlatformActivity
        ? cashflowRecord
          ? '已提供'
          : '待补交后台原表'
        : '按需提供',
      hasPlatformActivity
        ? '存在互联网平台经营收款，须重点核对平台按季直报税局净流水与增值税申报表差异'
        : '纯线下对公结算主体可免；若拓展线上直播/电商渠道须按季留存平台结算单',
    ],
    [
      'PBC-06',
      '重大购销合同与股东往来协议',
      '前五大客户/供应商合同、出入库验收单、自然人股东借款协议及董事会/股东会决议',
      inputSnapshot.availability?.contractAmount === false ? '缺失待补交' : '已提供基础台账',
      (inputSnapshot.v2Benchmarks?.shareholderLoanAmount ?? 0) > 0 ||
      (cashflowRecord?.result.findings.some((f) => f.ruleId === 'CF_SHAREHOLDER_LOAN') ?? false)
        ? '检出自然人股东跨年借款余额，须重点补交借款协议、经营用途凭证及期后还款回单'
        : '抽凭测试阶段需调阅大额合同与物流验收单原件',
    ],
    [
      'PBC-07',
      '高新技术企业与研发辅助账',
      '高新技术企业资质证书、研发项目立项决议、研发支出辅助账及工时分配表（2023年第7号公告）',
      profile.isHighTechEnterprise
        ? '已提供资质标识'
        : inputSnapshot.financial.rAndDExpenses > 0
          ? '待补交研发辅助账'
          : '不适用',
      profile.isHighTechEnterprise
        ? '已具备高新资质（含混用研发设备进项税额按月转出与次年 1 月年度清算台账备查）'
        : inputSnapshot.financial.rAndDExpenses > 0
          ? '账面存在研发支出，需补交研发辅助账以核实加计扣除合规性'
          : '本期账面无研发费用列支',
    ],
    [
      'PBC-08',
      '政府财政专项补贴批文与专账',
      '财政补贴立项批复文件、银行拨款回单、专项资金独立核算辅助账及验收结题报告',
      hasGovSubsidy ? '已识别（需核原件）' : '不适用',
      hasGovSubsidy
        ? '涉及财政专项资金，须核验独立专账核算及专款专用合规性，备查国家审计机关延伸监督'
        : '本期不涉及政府财政补贴或专项扶持资金',
    ],
  ];

  const section2RowIdx = 5 + pbcRows.length + 1;

  const rows: CellInput[][] = [
    ['税智盾 TaxShield AI · PBC 审计资料清单与所企合规整改跟进表（底稿 D-1）'],
    [
      `被审计单位：${clean(profile.name)}  |  用途：上半区核验客户资料齐备度（PBC），下半区跟踪风险整改与期后复核闭环`,
    ],
    [],
    ['【一、PBC 审计与税务合规资料核验清单】'],
    [
      '资料编码',
      'PBC 资料类别',
      '具体资料明细要求',
      '当前提供状态',
      '系统核验说明与缺失提醒',
      '企业资料提供人',
      '接收确认日期',
      '审计员签收确认',
    ],
    ...pbcRows.map((r) => [...r, '', '', '']),
    [],
    ['【二、涉税风险合规整改与期后复核跟进清单（所企协同流转）】'],
    [
      '序号',
      '关联底稿索引',
      '关联风险 / 预警事项',
      '具体整改动作 / 实质性核查要求',
      '当前跟进状态',
      '企业对接人',
      '整改完成日期',
      '复核人确认',
    ],
  ];

  const merges: SheetMergeRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 7 } },
    { s: { r: section2RowIdx, c: 0 }, e: { r: section2RowIdx, c: 7 } },
  ];

  let itemSeq = 0;
  const risksWithChecklist = new Set<string>();
  const riskById = new Map(report.risks.map((r, idx) => [r.id, { risk: r, wp: getWorkingPaperMeta(r.id, idx) }]));
  const planByRiskId = new Map(plans.map((p) => [p.riskId, p]));

  // 1. 优先写入用户已在报告页激活/勾选的真实 Checklist 项（100% 同步完成状态）
  for (const item of checklists) {
    const matched = riskById.get(item.riskId);
    const wpCode = matched?.wp.code ?? 'WP-GEN-00';
    const riskTitle = matched?.risk.riskName ?? item.riskId;
    risksWithChecklist.add(item.riskId);
    itemSeq += 1;

    rows.push([
      intCell(itemSeq),
      wpCode,
      clean(riskTitle),
      clean(item.content),
      item.done ? '已完成（待复检验证）' : '待整改执行',
      '',
      item.completedAt ? item.completedAt.slice(0, 10) : '',
      '',
    ]);
  }

  // 2. 对尚未手动生成 AI Checklist 的其余风险项，自动带出规则引擎标准核查/整改动作，确保底稿开箱可用
  report.risks.forEach((risk, idx) => {
    if (risksWithChecklist.has(risk.id)) return;
    const wp = getWorkingPaperMeta(risk.id, idx);
    const plan = planByRiskId.get(risk.id);
    const steps = (plan?.steps?.length ? plan.steps : risk.suggestion.steps).slice(0, 2);
    const status = report.remediationStatus?.[risk.id] ?? 'pending';
    const statusLabel =
      status === 'completed' ? '已完成（待复检验证）' : status === 'in-progress' ? '整改进行中' : '待分派跟进';

    steps.forEach((step) => {
      itemSeq += 1;
      rows.push([
        intCell(itemSeq),
        wp.code,
        clean(risk.riskName),
        clean(step),
        statusLabel,
        '',
        '',
        '',
      ]);
    });
  });

  // 3. 同步纳入 M4 资金流水异常规则的跟进项
  for (const finding of cashflowRecord?.result.findings ?? []) {
    const actions = finding.auditProcedures.slice(0, 2);
    actions.forEach((act) => {
      itemSeq += 1;
      rows.push([
        intCell(itemSeq),
        finding.workingPaperCode,
        clean(finding.title),
        clean(act),
        '待抽凭与整改确认',
        '',
        '',
        '',
      ]);
    });
  }

  if (itemSeq === 0) {
    rows.push([
      intCell(1),
      'WP-PASS-00',
      '本期未检出需专项整改的异常事项',
      '保持现有账票税申报一致性与合规凭证归档节奏，按期履行纳税申报义务',
      '常规持续合规',
      '',
      '',
      '',
    ]);
  }

  return { rows, merges };
}

/**
 * 在内存中异步懒加载 `xlsx` 并构建 4-Sheet 标准化 Excel 审计底稿二进制缓冲区（Uint8Array）。
 * 便于浏览器直接下载及 Node 自动化验收脚本直接回读核验公式与单元格内容。
 */
export async function buildAuditWorkpaperBuffer(
  input: AuditWorkpaperInput,
  options: AuditWorkpaperOptions = {},
): Promise<Uint8Array> {
  const XLSX = await import('xlsx');

  const desensitize = Boolean(options.desensitize);
  const viewMode: ViewMode = options.viewMode ?? 'firm';
  const exportDate = options.exportDate ?? formatLocalYmd();
  const clean = createExportTextSanitizer(input.report, input.cashflowRecord, desensitize);

  const wb = XLSX.utils.book_new();
  const encodeCell = XLSX.utils.encode_cell;
  const encodeRange = XLSX.utils.encode_range;

  // Sheet 1: A-1 风险汇总与底稿封面
  const sheetA1Data = buildCoverAndSummaryRows(
    input.report,
    input.cashflowRecord,
    {
      desensitize,
      viewMode,
      exportDate,
      preparedBy: options.preparedBy,
      reviewedBy: options.reviewedBy,
    },
    clean,
  );
  const sheetA1 = buildSheetFromGrid(encodeCell, encodeRange, sheetA1Data.rows, {
    minWidths: [22, 28, 36, 26, 22, 26, 52, 32],
    merges: sheetA1Data.merges,
    defaultMaxWidth: 72,
  });
  XLSX.utils.book_append_sheet(wb, sheetA1, WORKPAPER_SHEET_NAMES[0]);

  // Sheet 2: B-1 账票税流水勾稽表
  const sheetB1Data = buildFourDimReconciliationRows(
    input.report,
    input.cashflowRecord,
    desensitize,
    clean,
  );
  const sheetB1 = buildSheetFromGrid(encodeCell, encodeRange, sheetB1Data.rows, {
    minWidths: [14, 40, 22, 24, 20, 56],
    merges: sheetB1Data.merges,
    defaultMaxWidth: 72,
  });
  XLSX.utils.book_append_sheet(wb, sheetB1, WORKPAPER_SHEET_NAMES[1]);

  // Sheet 3: C-1 异常流水与抽凭测试表
  const sheetC1Data = buildFlaggedSamplesRows(input.report, input.cashflowRecord, clean);
  const sheetC1 = buildSheetFromGrid(encodeCell, encodeRange, sheetC1Data.rows, {
    minWidths: [14, 16, 30, 16, 26, 16, 20, 36, 44, 20, 26, 24, 34],
    merges: sheetC1Data.merges,
    defaultMaxWidth: 72,
  });
  XLSX.utils.book_append_sheet(wb, sheetC1, WORKPAPER_SHEET_NAMES[2]);

  // Sheet 4: D-1 PBC清单与整改跟进表
  const sheetD1Data = buildPbcAndFollowupRows(
    input.report,
    input.cashflowRecord,
    input.plans ?? [],
    input.checklists ?? [],
    input.uploads ?? [],
    desensitize,
    clean,
  );
  const sheetD1 = buildSheetFromGrid(encodeCell, encodeRange, sheetD1Data.rows, {
    minWidths: [14, 24, 36, 46, 34, 20, 20, 20],
    merges: sheetD1Data.merges,
    defaultMaxWidth: 72,
  });
  XLSX.utils.book_append_sheet(wb, sheetD1, WORKPAPER_SHEET_NAMES[3]);

  const rawOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  return rawOut instanceof Uint8Array ? rawOut : new Uint8Array(rawOut);
}

/**
 * 浏览器端纯本地生成并下载 4-Sheet Excel 审计底稿（零服务端请求、零 localStorage 写入）。
 */
export async function downloadAuditWorkpaperXlsx(
  input: AuditWorkpaperInput,
  options: AuditWorkpaperOptions = {},
): Promise<{ fileName: string; byteLength: number }> {
  const desensitize = Boolean(options.desensitize);
  const exportDate = options.exportDate ?? formatLocalYmd();
  const clean = createExportTextSanitizer(input.report, input.cashflowRecord, desensitize);
  const displayUnitName = clean(input.report.profile.name);
  const fileName = buildAuditWorkpaperFilename(displayUnitName, {
    desensitize,
    dateCompact: exportDate.replace(/-/g, ''),
  });

  const bytes = await buildAuditWorkpaperBuffer(input, {
    ...options,
    exportDate,
  });

  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const safeBytes = new Uint8Array(bytes.byteLength);
    safeBytes.set(bytes);
    const blob = new Blob([safeBytes.buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    }
  }

  return { fileName, byteLength: bytes.byteLength };
}