import type {
  CashflowAuditResult,
  CashflowCounterpartyKind,
  CashflowFinding,
  CashflowFlaggedSample,
  CashflowPolicyRef,
  CashflowRuleId,
  CashflowTransaction,
  CashflowWorkingPaperCode,
  EnterpriseProfile,
  FourDimReconciliation,
  FourDimReconciliationLine,
  PolicyDocument,
  RiskLevel,
  TaxDataBundle,
} from '@/modules/domain/types';
import {
  classifyCounterparty,
  INTERNAL_TRANSFER_PATTERN,
  parseAmountToCents,
} from '@/modules/import/cashflow-parser';
import { PRC_LAW_LIBRARY, prcLawToPolicyArticle } from '@/modules/policy/prc-laws';
import { formatCentsToWanString } from './vat-cliff';

/**
 * M4a 银行/平台流水异常初筛确定性规则引擎（4 条规则）
 * ----------------------------------------------------------------------------
 * 全部金额以整数“分”参与运算，比例以整数基点（bps）比较，零浮点尾差；
 * 规则只做初筛提示，不替代注册会计师职业判断或主管税务机关认定。
 */

export const CASHFLOW_ENGINE_VERSION = 'cashflow-engine-m4a-1.0';

const WAN = 1_000_000; // 1 万元 = 1,000,000 分
const BPS_BASE = 10_000n;

export const CASHFLOW_THRESHOLDS = {
  fourDimGapRatioBps: 1_500,
  fourDimGapMinCents: 20 * WAN,
  privateCountMin: 3,
  privateSumMinCents: 10 * WAN,
  privateShareBps: 1_500,
  shareholderLoanMinCents: 5 * WAN,
  deemedDividendTaxBps: 2_000,
  roundTripMinCents: 5 * WAN,
  roundTripMaxDays: 3,
  roundTripToleranceBps: 200,
  largeIntMinCents: 5 * WAN,
  largeIntMultipleCents: WAN,
  largeIntCountMin: 3,
  largeIntMonthEndCountMin: 2,
  monthEndLastDays: 3,
} as const;

/* ------------------------------------------------------------------ 关键词口径 */

/** 规则 3：股东/自然人借款类摘要 */
const LOAN_PATTERN = /借款|暂借|拆借|往来款|备用金/;
/** 规则 1：融资与借款往来（非经营性流入） */
const FINANCING_PATTERN = /借款|还款|归还|暂借|拆借|往来款|备用金|投资款|注资|增资|实收资本|贷款发放|银行贷款/;
/** 明确退款/退票/冲正 */
const REFUND_PATTERN = /退款|退货|冲正|退票|退汇|错账|撤销|退回原账户|银行退回/;
/** 政府补助与退税（不征税/非销售收入） */
const GOV_SUBSIDY_PATTERN = /财政|补贴|补助|专项资金|奖励资金|扶持资金|退税|稳岗/;
/** 规则 2：正常薪酬与报销类（必须排除） */
const PAYROLL_EXCLUDE_PATTERN = /工资|薪酬|薪资|奖金|社保|公积金|差旅报销|员工报销|劳务费代扣/;
/** 规则 4：银行退票/错账冲正（不视为资金回流） */
const BANK_REVERSAL_PATTERN = /退票|退汇|冲正|错账|银行退回|退回原账户|户名不符|账号有误|账户信息有误/;
/** 规则 4：大额整数抽凭排除的税费/工资/政府补助类 */
const LARGE_INT_EXCLUDE_PATTERN = /税|工资|薪酬|薪资|奖金|社保|公积金|补贴|补助|财政|专项资金/;
const PLATFORM_COUNTERPARTY_PATTERN = /抖音|字节|淘宝|天猫|京东|拼多多|快手|美团|有赞|小红书|财付通|支付宝/;

/* ------------------------------------------------------------------ 整数工具 */

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) return 0n;
  const neg = (numerator < 0n) !== (denominator < 0n);
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = n / d;
  const r = n % d;
  const rounded = r * 2n >= d ? q + 1n : q;
  return neg ? -rounded : rounded;
}

function ratioBps(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Number(divRoundHalfUp(BigInt(part) * BPS_BASE, BigInt(whole)));
}

function sumCents(items: CashflowTransaction[]): number {
  return Number(items.reduce((acc, tx) => acc + BigInt(tx.amountCents), 0n));
}

/** 整数分 → “1,234,567.89” 元字符串（纯整数拼接） */
export function formatCentsToYuan(cents: number): string {
  const big = BigInt(Math.round(cents));
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const yuan = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fen = String(abs % 100n).padStart(2, '0');
  return `${neg ? '-' : ''}${yuan}.${fen}`;
}

function wan(cents: number): string {
  return `${formatCentsToWanString(cents)} 万元`;
}

function bpsToPct(bps: number | null): string {
  if (bps === null) return '—';
  const neg = bps < 0;
  const abs = Math.abs(bps);
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function isInLastDaysOfMonth(date: string, lastDays: number): boolean {
  const [y, m, d] = date.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d > daysInMonth - lastDays;
}

function normalizeName(name: string): string {
  return name.replace(/\s+/g, '').replace(/[（]/g, '(').replace(/[）]/g, ')');
}

function policyRef(id: string, focusArticle?: string): CashflowPolicyRef {
  const entry = PRC_LAW_LIBRARY.find((item) => item.id === id);
  return {
    id,
    lawName: entry?.lawName ?? id,
    documentNumber: entry?.documentNumber ?? '',
    articleRef: focusArticle ?? entry?.articleRef ?? '',
  };
}

function policyDoc(id: string, focusArticle?: string): PolicyDocument | null {
  const entry = PRC_LAW_LIBRARY.find((item) => item.id === id);
  if (!entry) return null;
  const converted = prcLawToPolicyArticle(entry);
  return focusArticle ? { ...converted, articleNumber: focusArticle } : converted;
}

function buildPolicyBundle(specs: Array<{ id: string; focusArticle?: string }>): {
  policyRefs: CashflowPolicyRef[];
  policyReferences: PolicyDocument[];
} {
  return {
    policyRefs: specs.map((s) => policyRef(s.id, s.focusArticle)),
    policyReferences: specs
      .map((s) => policyDoc(s.id, s.focusArticle))
      .filter((item): item is PolicyDocument => Boolean(item)),
  };
}

export interface CashflowRuleCatalogItem {
  ruleId: CashflowRuleId;
  workingPaperCode: CashflowWorkingPaperCode;
  firmTitle: string;
  enterpriseTitle: string;
  clearFirmSummary: string;
  clearEnterpriseSummary: string;
  policyRefs: CashflowPolicyRef[];
  policyReferences: PolicyDocument[];
}

const RULE_POLICIES: Record<CashflowRuleId, { policyRefs: CashflowPolicyRef[]; policyReferences: PolicyDocument[] }> = {
  CF_FOUR_DIM_GAP: buildPolicyBundle([
    { id: 'PRC-TAX-810' },
    { id: 'PRC-TAX-VAT2026-THRESHOLD' },
    { id: 'PRC-AUD-CSA1313' },
  ]),
  CF_PRIVATE_MIXING: buildPolicyBundle([
    { id: 'PRC-ECO-COMP2024', focusArticle: '第二十三条' },
    { id: 'PRC-ACC-LAW2024' },
    { id: 'PRC-AUD-CSA1141' },
  ]),
  CF_SHAREHOLDER_LOAN: buildPolicyBundle([
    { id: 'PRC-TAX-158', focusArticle: '第二条' },
    { id: 'PRC-ECO-COMP2024', focusArticle: '第五十三条' },
  ]),
  CF_ROUND_TRIP_LARGE_INT: buildPolicyBundle([
    { id: 'PRC-AUD-CSA1141' },
    { id: 'PRC-TAX-ADMIN', focusArticle: '第三十二条、第六十三条' },
  ]),
};

export const CASHFLOW_RULE_CATALOG: readonly CashflowRuleCatalogItem[] = [
  {
    ruleId: 'CF_FOUR_DIM_GAP',
    workingPaperCode: 'WP-CF-01',
    firmTitle: '账载 / 开票 / 申报 / 流水四维收入勾稽',
    enterpriseTitle: '经营收款与纳税申报差异自查',
    clearFirmSummary: '剔除内部调拨、借款、退款及政府补助后，经营性流入与纳税申报销售额勾稽匹配，未见超阈值偏差。',
    clearEnterpriseSummary: '银行及平台经营收款与增值税申报销售额口径一致，未检出隐匿或漏报收入迹象。',
    ...RULE_POLICIES.CF_FOUR_DIM_GAP,
  },
  {
    ruleId: 'CF_PRIVATE_MIXING',
    workingPaperCode: 'WP-CF-02',
    firmTitle: '公私账户混同与高频转私卡实质性初筛',
    enterpriseTitle: '公户转私卡 / 个人微信支付宝合规排查',
    clearFirmSummary: '剔除正常工资薪酬、社保公积金及差旅/员工报销后，未检出异常高频或大额公转私交易。',
    clearEnterpriseSummary: '对私转账均为正常薪酬发放或合规员工报销，未见公私财产混同或私卡分流风险。',
    ...RULE_POLICIES.CF_PRIVATE_MIXING,
  },
  {
    ruleId: 'CF_SHAREHOLDER_LOAN',
    workingPaperCode: 'WP-CF-03',
    firmTitle: '自然人股东跨年借款与 20% 视同分红个税复核',
    enterpriseTitle: '老板 / 自然人股东跨年借款个税预警',
    clearFirmSummary: '未检出跨纳税年度终了仍未归还且达 5 万元以上的自然人股东借款净额。',
    clearEnterpriseSummary: '未发现股东跨年未归还借款挂账，暂无财税〔2003〕158 号 20% 视同分红个税敞口。',
    ...RULE_POLICIES.CF_SHAREHOLDER_LOAN,
  },
  {
    ruleId: 'CF_ROUND_TRIP_LARGE_INT',
    workingPaperCode: 'WP-CF-04',
    firmTitle: '快进快出疑似回流与整万大额异常抽凭',
    enterpriseTitle: '短期同额资金回流与月末整万付款排查',
    clearFirmSummary: '未检出 3 天内同对手相近金额资金回流或非税/非薪酬/非补贴类整万异常集中交易。',
    clearEnterpriseSummary: '往来收付款节奏与业务实质匹配，未见短期资金空转回流或月末突击整万划款。',
    ...RULE_POLICIES.CF_ROUND_TRIP_LARGE_INT,
  },
] as const;

/* ------------------------------------------------------------------ 输入构建 */

export interface CashflowAuditInput {
  transactions: CashflowTransaction[];
  /** 纳税申报销售额（分） */
  declaredRevenueCents: number;
  accountingRevenueCents?: number | null;
  invoicedRevenueCents?: number | null;
  /** 国务院令第 810 号平台按季报送流水（分） */
  platformReportedRevenueCents?: number | null;
  auditedEnterpriseName?: string;
  internalAccountNames?: string[];
  /** 流水覆盖期末日（YYYY-MM-DD），用于判定是否已跨越自然年度期末；缺省取最后一笔流水日期 */
  periodEndDate?: string;
}

/** 元 → 整数分（字符串逐位解析，避免 0.1 + 0.2 类浮点尾差） */
export function yuanToCents(yuan: number | null | undefined): number {
  return parseAmountToCents(yuan) ?? 0;
}

/** 由现有企业档案与台账快照组装流水初筛输入 */
export function buildCashflowAuditInput(
  profile: Pick<EnterpriseProfile, 'name'>,
  data: Pick<TaxDataBundle, 'financial' | 'invoice' | 'declaration' | 'v2Benchmarks'>,
  transactions: CashflowTransaction[],
  extra?: Pick<CashflowAuditInput, 'internalAccountNames' | 'periodEndDate'>,
): CashflowAuditInput {
  const platform = data.v2Benchmarks?.platformReportedRevenue ?? 0;
  return {
    transactions,
    declaredRevenueCents: yuanToCents(data.declaration.declaredRevenue),
    accountingRevenueCents: yuanToCents(data.financial.accountingRevenue),
    invoicedRevenueCents: yuanToCents(data.invoice.invoicedRevenue),
    platformReportedRevenueCents: platform > 0 ? yuanToCents(platform) : null,
    auditedEnterpriseName: profile.name,
    ...extra,
  };
}

/* ------------------------------------------------------------------ 规则中间结构 */

type PendingSample = Omit<CashflowFlaggedSample, 'sheetCode' | 'sampleNo' | 'sampleId'>;

interface RuleOutput {
  finding: Omit<CashflowFinding, 'sampleIds'> | null;
  samples: PendingSample[];
}

function toSample(
  tx: CashflowTransaction,
  kind: CashflowCounterpartyKind,
  ruleId: CashflowRuleId,
  workingPaperCode: CashflowWorkingPaperCode,
  reason: string,
  suggestedProcedure: string,
  pairedTransactionId?: string,
): PendingSample {
  return {
    ruleId,
    workingPaperCode,
    transactionId: tx.id,
    rowIndex: tx.rowIndex,
    date: tx.date,
    counterpartyName: tx.counterpartyName,
    counterpartyKind: kind,
    direction: tx.direction,
    amountCents: tx.amountCents,
    summary: tx.summary,
    channel: tx.channel,
    reason,
    suggestedProcedure,
    ...(pairedTransactionId ? { pairedTransactionId } : {}),
  };
}

/* ------------------------------------------------------------------ 规则 1：四维收入勾稽 */

type InflowClass = 'internal' | 'financing' | 'refund' | 'govSubsidy' | 'operating';

function classifyInflow(tx: CashflowTransaction, kind: CashflowCounterpartyKind): InflowClass {
  if (kind === 'internal' || INTERNAL_TRANSFER_PATTERN.test(tx.summary)) return 'internal';
  if (REFUND_PATTERN.test(tx.summary)) return 'refund';
  if (kind === 'government' || GOV_SUBSIDY_PATTERN.test(tx.summary)) return 'govSubsidy';
  if (FINANCING_PATTERN.test(tx.summary)) return 'financing';
  return 'operating';
}

function isPlatformInflow(tx: CashflowTransaction): boolean {
  return (
    tx.channel === 'platform' ||
    tx.channel === 'wechat' ||
    tx.channel === 'alipay' ||
    PLATFORM_COUNTERPARTY_PATTERN.test(tx.counterpartyName)
  );
}

function evaluateFourDimGap(
  input: CashflowAuditInput,
  kindOf: (tx: CashflowTransaction) => CashflowCounterpartyKind,
): { reconciliation: FourDimReconciliation; output: RuleOutput } {
  const inflows = input.transactions.filter((tx) => tx.direction === 'inflow');
  const buckets: Record<InflowClass, CashflowTransaction[]> = {
    internal: [],
    financing: [],
    refund: [],
    govSubsidy: [],
    operating: [],
  };
  inflows.forEach((tx) => buckets[classifyInflow(tx, kindOf(tx))].push(tx));

  const operatingInflowCents = sumCents(buckets.operating);
  const platformInflows = buckets.operating.filter(isPlatformInflow);
  const platformInflowCents = sumCents(platformInflows);
  const declared = input.declaredRevenueCents;
  const platformReported = input.platformReportedRevenueCents ?? null;

  const gapCents = operatingInflowCents - declared;
  const gapRatioBps = ratioBps(gapCents, declared);
  const platformBase = Math.max(platformInflowCents, platformReported ?? 0);
  const platformGapCents = Math.max(0, platformBase - declared);

  const gapTriggered =
    gapCents >= CASHFLOW_THRESHOLDS.fourDimGapMinCents &&
    (gapRatioBps === null || gapRatioBps > CASHFLOW_THRESHOLDS.fourDimGapRatioBps);
  const platformTriggered = platformBase > 0 && platformGapCents > 0;
  const triggered = gapTriggered || platformTriggered;

  const line = (
    lineNo: number,
    dimension: string,
    amountCents: number | null,
    note: string,
  ): FourDimReconciliationLine => ({
    lineNo,
    dimension,
    amountCents,
    diffVsDeclaredCents: amountCents === null ? null : amountCents - declared,
    diffRatioBps: amountCents === null ? null : ratioBps(amountCents - declared, declared),
    note,
  });

  const reconciliation: FourDimReconciliation = {
    sheetCode: 'B-1',
    workingPaperCode: 'WP-CF-01',
    grossInflowCents: sumCents(inflows),
    excludedInternalTransferCents: sumCents(buckets.internal),
    excludedLoanAndFinancingCents: sumCents(buckets.financing),
    excludedRefundCents: sumCents(buckets.refund),
    excludedGovSubsidyCents: sumCents(buckets.govSubsidy),
    operatingInflowCents,
    platformInflowCents,
    declaredRevenueCents: declared,
    accountingRevenueCents: input.accountingRevenueCents ?? null,
    invoicedRevenueCents: input.invoicedRevenueCents ?? null,
    platformReportedRevenueCents: platformReported,
    gapCents,
    gapRatioBps,
    platformGapCents,
    triggered,
    lines: [
      line(1, '纳税申报销售额（勾稽基准）', declared, '增值税纳税申报表口径'),
      line(2, '账载营业收入', input.accountingRevenueCents ?? null, '账簿与财务报表口径'),
      line(3, '开票金额', input.invoicedRevenueCents ?? null, '增值税发票开具口径'),
      line(4, '银行及支付流水经营性流入', operatingInflowCents, '已剔除内部调拨、借款往来、明确退款与政府补助/退税'),
      line(5, '其中：平台/第三方支付经营性回款', platformInflowCents, '电商平台、微信、支付宝渠道'),
      line(6, '平台按季报送流水', platformReported, '国务院令第 810 号报送口径'),
    ],
  };

  if (!triggered) return { reconciliation, output: { finding: null, samples: [] } };

  const level: RiskLevel =
    platformTriggered ||
    gapCents >= 100 * WAN ||
    (gapRatioBps !== null && gapRatioBps >= 3_000) ||
    gapRatioBps === null
      ? 'high'
      : 'medium';

  const sampleTx = [...buckets.operating]
    .sort((a, b) => Number(isPlatformInflow(b)) - Number(isPlatformInflow(a)) || b.amountCents - a.amountCents)
    .slice(0, 5);

  return {
    reconciliation,
    output: {
      finding: {
        ruleId: 'CF_FOUR_DIM_GAP',
        workingPaperCode: 'WP-CF-01',
        title: '银行/平台经营性流入与申报销售额四维勾稽差异',
        level,
        description: gapTriggered
          ? `剔除内部调拨、借款往来、明确退款及政府补助后，经营性流入 ${wan(operatingInflowCents)} 高于申报销售额 ${wan(declared)}，差额 ${wan(gapCents)}（差异率 ${bpsToPct(gapRatioBps)}），存在少计收入或跨期确认风险。`
          : `平台回款/报送流水 ${wan(platformBase)} 单独高于申报销售额 ${wan(declared)}，差额 ${wan(platformGapCents)}，与国务院令第 810 号平台涉税信息报送口径存在比对差异。`,
        amountCents: Math.max(gapCents, platformGapCents),
        transactionCount: buckets.operating.length,
        metrics: [
          { label: '经营性流入', value: wan(operatingInflowCents) },
          { label: '申报销售额', value: wan(declared) },
          { label: '差额 / 差异率', value: `${wan(gapCents)} / ${bpsToPct(gapRatioBps)}` },
          { label: '平台回款或报送流水超申报', value: wan(platformGapCents) },
          {
            label: '已剔除非经营性流入',
            value: wan(
              reconciliation.excludedInternalTransferCents +
                reconciliation.excludedLoanAndFinancingCents +
                reconciliation.excludedRefundCents +
                reconciliation.excludedGovSubsidyCents,
            ),
          },
        ],
        ...RULE_POLICIES.CF_FOUR_DIM_GAP,
        auditProcedures: [
          '编制 B-1 四维勾稽表，逐月比对银行/平台经营性流入、开票金额、账载收入与申报销售额。',
          '对大额经营性流入实施函证与合同、出库单、物流单据核对，确认收入归属期间。',
          '获取电商平台后台结算单与第 810 号令报送口径数据，核实退款净额与未开票收入申报情况。',
        ],
        enterpriseAdvice: [
          '按月核对平台结算净额与申报销售额，未开票收入应如实申报。',
          '对借款往来、内部调拨等非经营性收款在摘要中写明用途并留存协议。',
        ],
      },
      samples: sampleTx.map((tx) =>
        toSample(
          tx,
          kindOf(tx),
          'CF_FOUR_DIM_GAP',
          'WP-CF-01',
          isPlatformInflow(tx) ? '平台/第三方支付经营性回款，纳入平台流水比对' : '大额经营性流入，纳入收入截止与函证抽样',
          '核对合同、发票、出库及物流单据，确认收入确认期间与申报口径',
        ),
      ),
    },
  };
}

/* ------------------------------------------------------------------ 规则 2：公私账户混同 */

function evaluatePrivateMixing(
  input: CashflowAuditInput,
  kindOf: (tx: CashflowTransaction) => CashflowCounterpartyKind,
): RuleOutput {
  const outflows = input.transactions.filter((tx) => tx.direction === 'outflow');
  const totalOutflowCents = sumCents(outflows);
  const privateTx = outflows.filter((tx) => {
    if (kindOf(tx) !== 'person') return false;
    if (PAYROLL_EXCLUDE_PATTERN.test(tx.summary) || REFUND_PATTERN.test(tx.summary)) return false;
    // 银行对公渠道明确记载的正式股东/个人借款协议划款交由 WP-CF-03 专项测算，避免与日常无依据公转私重复报警
    const isFormalBankLoan =
      tx.channel === 'bank' &&
      /(?:股东|实控人|临时|协议)?(?:借款|暂借|拆借)/.test(tx.summary) &&
      !/私卡|个人微信|个人支付宝|消费|提现|分流/.test(tx.summary);
    return !isFormalBankLoan;
  });
  const count = privateTx.length;
  const sum = sumCents(privateTx);
  const shareBps = ratioBps(sum, totalOutflowCents) ?? 0;

  const triggered =
    count > 0 &&
    (count >= CASHFLOW_THRESHOLDS.privateCountMin ||
      sum >= CASHFLOW_THRESHOLDS.privateSumMinCents ||
      shareBps >= CASHFLOW_THRESHOLDS.privateShareBps);
  if (!triggered) return { finding: null, samples: [] };

  const level: RiskLevel = sum >= 50 * WAN || count >= 10 || shareBps >= 3_000 ? 'high' : 'medium';
  const personCount = new Set(privateTx.map((tx) => normalizeName(tx.counterpartyName))).size;

  return {
    finding: {
      ruleId: 'CF_PRIVATE_MIXING',
      workingPaperCode: 'WP-CF-02',
      title: '公户资金转入自然人私卡/个人微信/个人支付宝',
      level,
      description: `已排除工资、薪酬、奖金、社保、公积金、差旅/员工报销及劳务费代扣后，仍有 ${count} 笔共 ${wan(sum)} 转入 ${personCount} 名自然人账户，占总支出 ${bpsToPct(shareBps)}，存在公私财产混同与收入/费用体外循环风险。`,
      amountCents: sum,
      transactionCount: count,
      metrics: [
        { label: '转私笔数', value: `${count} 笔` },
        { label: '转私金额', value: wan(sum) },
        { label: '占总支出比例', value: bpsToPct(shareBps) },
        { label: '涉及自然人', value: `${personCount} 人` },
      ],
      ...RULE_POLICIES.CF_PRIVATE_MIXING,
      auditProcedures: [
        '逐笔获取转私付款审批单、合同与收款人身份关系说明，区分备用金、借款与费用列支。',
        '对实控人及关键人员个人账户实施延伸流水核查，识别回流公户或代收经营款迹象。',
      ],
      enterpriseAdvice: [
        '经营款项统一通过对公账户收付，确需向个人付款的应取得合规发票或完税凭证。',
        '股东个人消费不得由公司账户承担，避免触发法人人格否认的连带责任。',
      ],
    },
    samples: privateTx.slice(0, 50).map((tx) =>
      toSample(
        tx,
        'person',
        'CF_PRIVATE_MIXING',
        'WP-CF-02',
        '公户转入自然人账户且摘要非工资/社保/报销类',
        '获取付款审批、合同及收款人关系说明，核实款项性质与入账科目',
      ),
    ),
  };
}

/* ------------------------------------------------------------------ 规则 3：股东跨年借款 */

function evaluateShareholderLoan(
  input: CashflowAuditInput,
  kindOf: (tx: CashflowTransaction) => CashflowCounterpartyKind,
): RuleOutput {
  const loanTx = input.transactions.filter(
    (tx) =>
      kindOf(tx) === 'person' &&
      LOAN_PATTERN.test(tx.summary) &&
      !PAYROLL_EXCLUDE_PATTERN.test(tx.summary),
  );
  if (loanTx.length === 0) return { finding: null, samples: [] };

  const allDates = input.transactions.map((tx) => tx.date).sort();
  const coverageEnd = [input.periodEndDate, allDates[allDates.length - 1]]
    .filter((d): d is string => Boolean(d))
    .sort()
    .pop() as string;

  const byPerson = new Map<string, CashflowTransaction[]>();
  loanTx.forEach((tx) => {
    const key = normalizeName(tx.counterpartyName);
    byPerson.set(key, [...(byPerson.get(key) ?? []), tx]);
  });

  interface PersonExposure {
    name: string;
    year: number;
    balanceCents: number;
    taxCents: number;
    subsequentRepaidCents: number;
    txs: CashflowTransaction[];
  }
  const exposures: PersonExposure[] = [];

  for (const txs of byPerson.values()) {
    const years = [...new Set(txs.map((tx) => Number(tx.date.slice(0, 4))))].sort();
    let best: { year: number; balance: bigint } | null = null;
    for (const year of years) {
      // 仅当流水覆盖期已跨越该自然年度期末时方可判定“纳税年度终了后未归还”
      if (coverageEnd < `${year + 1}-01-01`) continue;
      const yearEnd = `${year}-12-31`;
      let balance = 0n;
      for (const tx of txs) {
        if (tx.date > yearEnd) continue;
        balance += tx.direction === 'outflow' ? BigInt(tx.amountCents) : -BigInt(tx.amountCents);
      }
      if (balance > 0n && (!best || balance > best.balance)) best = { year, balance };
    }
    if (!best || best.balance < BigInt(CASHFLOW_THRESHOLDS.shareholderLoanMinCents)) continue;

    const yearEnd = `${best.year}-12-31`;
    const subsequentRepaid = txs
      .filter((tx) => tx.direction === 'inflow' && tx.date > yearEnd)
      .reduce((acc, tx) => acc + BigInt(tx.amountCents), 0n);
    const taxCents = divRoundHalfUp(best.balance * BigInt(CASHFLOW_THRESHOLDS.deemedDividendTaxBps), BPS_BASE);

    exposures.push({
      name: txs[0].counterpartyName,
      year: best.year,
      balanceCents: Number(best.balance),
      taxCents: Number(taxCents),
      subsequentRepaidCents: Number(subsequentRepaid),
      txs,
    });
  }

  if (exposures.length === 0) return { finding: null, samples: [] };

  const totalBalance = exposures.reduce((acc, e) => acc + BigInt(e.balanceCents), 0n);
  const totalTax = exposures.reduce((acc, e) => acc + BigInt(e.taxCents), 0n);
  const level: RiskLevel = totalBalance >= BigInt(20 * WAN) ? 'high' : 'medium';

  return {
    finding: {
      ruleId: 'CF_SHAREHOLDER_LOAN',
      workingPaperCode: 'WP-CF-03',
      title: '自然人股东借款跨纳税年度未归还（视同红利分配）',
      level,
      description: `${exposures.length} 名自然人借款在纳税年度终了后仍未归还，期末未还净额合计 ${wan(Number(totalBalance))}，按财税〔2003〕158 号“利息、股息、红利所得” 20% 测算潜在个人所得税 ${wan(Number(totalTax))}。`,
      amountCents: Number(totalBalance),
      transactionCount: exposures.reduce((acc, e) => acc + e.txs.length, 0),
      estimatedTaxExposureCents: Number(totalTax),
      metrics: exposures.map((e) => ({
        label: `${e.name}（${e.year} 年末）`,
        value: `未还净额 ${wan(e.balanceCents)} · 潜在个税 ${wan(e.taxCents)}${
          e.subsequentRepaidCents > 0 ? ` · 期后归还 ${wan(e.subsequentRepaidCents)}` : ''
        }`,
      })),
      ...RULE_POLICIES.CF_SHAREHOLDER_LOAN,
      auditProcedures: [
        '获取其他应收款—自然人股东明细账、借款协议及股东会决议，核实借款是否用于企业生产经营。',
        '检查资产负债表日后归还情况与资金来源，识别年末突击还款、次年初再借出的循环迹象。',
        '评估代扣代缴个人所得税义务及按日万分之五加收滞纳金的敞口。',
      ],
      enterpriseAdvice: [
        '股东借款应在纳税年度终了前归还，或留存用于企业生产经营的完整证据链。',
        '避免长期挂账，以免被视同红利分配并承担 20% 个人所得税代扣代缴责任。',
      ],
    },
    samples: exposures.flatMap((e) =>
      e.txs.map((tx) =>
        toSample(
          tx,
          'person',
          'CF_SHAREHOLDER_LOAN',
          'WP-CF-03',
          `${e.year} 年末未还净额 ${wan(e.balanceCents)}，潜在视同分红个税 ${wan(e.taxCents)}`,
          '核对借款协议、用途证明及期后还款银行回单',
        ),
      ),
    ),
  };
}

/* ------------------------------------------------------------------ 规则 4：资金回流与大额整数 */

function evaluateRoundTripLargeInt(
  input: CashflowAuditInput,
  kindOf: (tx: CashflowTransaction) => CashflowCounterpartyKind,
): RuleOutput {
  const t = CASHFLOW_THRESHOLDS;
  const eligibleKind = (tx: CashflowTransaction) => {
    const k = kindOf(tx);
    return k !== 'internal' && k !== 'government';
  };

  // 4A：同对手 ≤3 天内转出 ≥5 万元且相近金额（误差 ≤2%）转回
  const sorted = [...input.transactions].sort((a, b) => a.date.localeCompare(b.date) || a.rowIndex - b.rowIndex);
  const usedInflows = new Set<string>();
  const pairs: Array<{ out: CashflowTransaction; back: CashflowTransaction }> = [];

  for (const out of sorted) {
    if (out.direction !== 'outflow' || out.amountCents < t.roundTripMinCents) continue;
    if (!out.counterpartyName.trim() || !eligibleKind(out) || BANK_REVERSAL_PATTERN.test(out.summary)) continue;
    const outDay = dayNumber(out.date);
    const outName = normalizeName(out.counterpartyName);
    const back = sorted.find((tx) => {
      if (tx.direction !== 'inflow' || usedInflows.has(tx.id)) return false;
      if (normalizeName(tx.counterpartyName) !== outName) return false;
      if (BANK_REVERSAL_PATTERN.test(tx.summary)) return false;
      const diffDays = dayNumber(tx.date) - outDay;
      if (diffDays < 0 || diffDays > t.roundTripMaxDays) return false;
      const diff = BigInt(Math.abs(tx.amountCents - out.amountCents));
      return diff * BPS_BASE <= BigInt(out.amountCents) * BigInt(t.roundTripToleranceBps);
    });
    if (back) {
      usedInflows.add(back.id);
      pairs.push({ out, back });
    }
  }

  // 4B：单笔 ≥5 万元且为 1 万元整倍数的非税/非工资/非政府补助交易
  const largeInt = input.transactions.filter(
    (tx) =>
      tx.amountCents >= t.largeIntMinCents &&
      tx.amountCents % t.largeIntMultipleCents === 0 &&
      eligibleKind(tx) &&
      !LARGE_INT_EXCLUDE_PATTERN.test(tx.summary) &&
      !REFUND_PATTERN.test(tx.summary) &&
      !BANK_REVERSAL_PATTERN.test(tx.summary),
  );
  const monthEnd = largeInt.filter((tx) => isInLastDaysOfMonth(tx.date, t.monthEndLastDays));
  const largeTriggered = largeInt.length >= t.largeIntCountMin || monthEnd.length >= t.largeIntMonthEndCountMin;

  if (pairs.length === 0 && !largeTriggered) return { finding: null, samples: [] };

  const pairAmount = pairs.reduce((acc, p) => acc + BigInt(p.out.amountCents), 0n);
  const largeAmount = sumCents(largeInt);
  const level: RiskLevel = pairs.length > 0 ? 'high' : 'medium';

  const samples: PendingSample[] = [];
  const sampled = new Set<string>();
  for (const { out, back } of pairs) {
    samples.push(
      toSample(out, kindOf(out), 'CF_ROUND_TRIP_LARGE_INT', 'WP-CF-04', `疑似资金回流：${back.date} 同对手转回 ${formatCentsToYuan(back.amountCents)} 元`, '获取交易合同与对方回款说明，核实是否构成虚构交易或资金空转', back.id),
      toSample(back, kindOf(back), 'CF_ROUND_TRIP_LARGE_INT', 'WP-CF-04', `疑似资金回流：对应 ${out.date} 转出 ${formatCentsToYuan(out.amountCents)} 元`, '核对回款性质，排除退票/错账后确认是否为资金回流', out.id),
    );
    sampled.add(out.id);
    sampled.add(back.id);
  }
  if (largeTriggered) {
    for (const tx of largeInt) {
      if (sampled.has(tx.id)) continue;
      const atMonthEnd = isInLastDaysOfMonth(tx.date, t.monthEndLastDays);
      samples.push(
        toSample(
          tx,
          kindOf(tx),
          'CF_ROUND_TRIP_LARGE_INT',
          'WP-CF-04',
          atMonthEnd ? '大额整数金额且发生于月末最后 3 天' : '大额整数金额（1 万元整倍数）',
          '重点抽凭：核对合同、发票、验收/入库单与审批流程',
        ),
      );
      sampled.add(tx.id);
    }
  }

  return {
    finding: {
      ruleId: 'CF_ROUND_TRIP_LARGE_INT',
      workingPaperCode: 'WP-CF-04',
      title: '疑似资金回流与大额整数异常交易',
      level,
      description: `识别疑似资金回流 ${pairs.length} 组（转出合计 ${wan(Number(pairAmount))}，已排除银行退票/错账冲正）；单笔 ≥5 万元且为 1 万元整倍数的交易 ${largeInt.length} 笔（合计 ${wan(largeAmount)}，其中月末最后 3 天 ${monthEnd.length} 笔）。`,
      amountCents: Number(pairAmount) + (largeTriggered ? largeAmount : 0),
      transactionCount: samples.length,
      metrics: [
        { label: '疑似资金回流', value: `${pairs.length} 组 / ${wan(Number(pairAmount))}` },
        { label: '大额整数交易', value: `${largeInt.length} 笔 / ${wan(largeAmount)}` },
        { label: '月末最后 3 天', value: `${monthEnd.length} 笔` },
      ],
      ...RULE_POLICIES.CF_ROUND_TRIP_LARGE_INT,
      auditProcedures: [
        '对疑似回流交易对手实施函证并核查工商关联关系，识别虚构采购或资金空转。',
        '对大额整数及月末集中交易实施截止性测试与重点抽凭，核对审批与业务实质。',
      ],
      enterpriseAdvice: [
        '大额付款应与真实合同、发票及验收单据金额一致，避免整数化与月末突击付款。',
        '供应商退回款项应在摘要中写明原因并留存退款协议。',
      ],
    },
    samples,
  };
}

/* ------------------------------------------------------------------ 统一入口 */

const LEVEL_ORDER: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 };

/**
 * 运行 4 条确定性流水初筛规则，输出统一的 CashflowAuditResult（B-1 四维勾稽 + C-1 抽凭清单）。
 */
export function runCashflowAudit(input: CashflowAuditInput): CashflowAuditResult {
  const ctx = {
    auditedEnterpriseName: input.auditedEnterpriseName,
    internalAccountNames: input.internalAccountNames,
  };
  const kindCache = new Map<string, CashflowCounterpartyKind>();
  const kindOf = (tx: CashflowTransaction): CashflowCounterpartyKind => {
    const cached = kindCache.get(tx.id);
    if (cached) return cached;
    const reclassified = classifyCounterparty(tx.counterpartyName, tx.summary, ctx);
    const kind = tx.counterpartyKind === 'internal' || reclassified === 'internal' ? 'internal' : tx.counterpartyKind;
    kindCache.set(tx.id, kind);
    return kind;
  };

  const { reconciliation, output: fourDim } = evaluateFourDimGap(input, kindOf);
  const outputs = [
    fourDim,
    evaluatePrivateMixing(input, kindOf),
    evaluateShareholderLoan(input, kindOf),
    evaluateRoundTripLargeInt(input, kindOf),
  ];

  const flaggedSamples: CashflowFlaggedSample[] = [];
  const findings: CashflowFinding[] = [];
  for (const out of outputs) {
    if (!out.finding) continue;
    const sampleIds: string[] = [];
    for (const sample of out.samples) {
      const sampleNo = flaggedSamples.length + 1;
      const sampleId = `C1-${String(sampleNo).padStart(3, '0')}`;
      flaggedSamples.push({ sheetCode: 'C-1', sampleNo, sampleId, ...sample });
      sampleIds.push(sampleId);
    }
    findings.push({ ...out.finding, sampleIds });
  }

  findings.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const highCount = findings.filter((f) => f.level === 'high').length;
  const dates = input.transactions.map((tx) => tx.date).sort();
  const totalIn = sumCents(input.transactions.filter((tx) => tx.direction === 'inflow'));
  const totalOut = sumCents(input.transactions.filter((tx) => tx.direction === 'outflow'));
  const totalTax = findings.reduce((acc, f) => acc + BigInt(f.estimatedTaxExposureCents ?? 0), 0n);

  return {
    engineVersion: CASHFLOW_ENGINE_VERSION,
    summary: {
      transactionCount: input.transactions.length,
      ...(dates.length ? { periodStart: dates[0], periodEnd: dates[dates.length - 1] } : {}),
      totalInflowCents: totalIn,
      totalOutflowCents: totalOut,
      operatingInflowCents: reconciliation.operatingInflowCents,
      findingCount: findings.length,
      highFindingCount: highCount,
      flaggedSampleCount: flaggedSamples.length,
      overallLevel: highCount > 0 ? 'high' : findings.length > 0 ? 'medium' : 'low',
      totalTaxExposureCents: Number(totalTax),
    },
    fourDimReconciliation: reconciliation,
    findings,
    flaggedSamples,
  };
}
