export type Industry = 'software' | 'trade' | 'manufacturing' | 'catering';
export type TaxpayerType = 'general' | 'small-scale';
export type RiskLevel = 'low' | 'medium' | 'high';
export type PrcLawCategory = 'tax' | 'accounting' | 'audit' | 'economic';

export interface EnterpriseProfile {
  id: string;
  name: string;
  industry: Industry;
  region: string;
  taxpayerType: TaxpayerType;
  employeeCount: number;
  annualRevenue: number;
  foundedYear: number;
  mainTaxes: string[];
  isHighTechEnterprise?: boolean;
  /** 是否涉及政府财政补贴/科研专项资金或国资参股（用于精准判定《审计法》边界） */
  hasGovSubsidy?: boolean;
}

export interface FinancialData {
  accountingRevenue: number;
  operatingCost: number;
  sellingExpenses: number;
  adminExpenses: number;
  rAndDExpenses: number;
  totalProfit: number;
}

export interface InvoiceData {
  invoicedRevenue: number;
  outputTax: number;
  inputTax: number;
  supplierConcentration: number;
  redInvoiceAmount: number;
  abnormalInvoiceAmount: number;
}

export interface TaxDeclarationData {
  declaredRevenue: number;
  vatPayable: number;
  corporateIncomeTaxPayable: number;
}

export interface MonthlyTrendData {
  month: string;
  revenue: number;
  cost: number;
  expenses: number;
}

export interface RiskEvidence {
  label: string;
  value: string;
  comparison?: string;
}

export interface PolicyDocument {
  id: string;
  title: string;
  documentNumber: string;
  issuer: string;
  effectiveDate: string;
  status: 'current' | 'review-required' | 'superseded';
  articleNumber: string;
  content: string;
  riskTypes: string[];
  industries: Industry[];
  lawCategory?: PrcLawCategory;
  scopeBoundary?: string;
}

export type DataSource = 'demo' | 'uploaded';
export type RemediationStatus = 'pending' | 'in-progress' | 'completed';

export interface UploadPreview {
  id: string;
  kind: 'financial' | 'invoice' | 'declaration';
  fileName: string;
  sheetName: string;
  headers: string[];
  rows: Array<Record<string, string | number | null>>;
  sourceRows: Array<Record<string, string | number | null>>;
  mapping: Record<string, string>;
  missingFields: string[];
  rowCount: number;
}

export interface RuleDataInsufficiency {
  ruleId: string;
  category: string;
  requiredFields: string[];
  dataInsufficient: true;
}

export interface RemediationPlan {
  summary: string;
  steps: string[];
  requiredMaterials: string[];
  precautions: string[];
}

export interface RiskRecord {
  id: string;
  category: string;
  riskName: string;
  level: RiskLevel;
  probability: number;
  severity: number;
  impactAmount: number;
  reason: string;
  evidence: RiskEvidence[];
  status: 'detected';
  policyReferences: PolicyDocument[];
  suggestion: RemediationPlan;
}

export interface V2Benchmarks {
  /** 连续 12 个月累计应税销售额（元），供 M3 500 万税负断崖试算器消费 */
  rolling12mSales: number;
  /** 合规进项发票取得比例（0–1），供 M3 税负断崖试算器消费 */
  inputInvoiceRatio: number;
  /** 当前适用增值税率或征收率（如 0.01 / 0.06 / 0.13） */
  vatRate: number;
  /** 互联网平台按季报送税局的交易净流水（元，国务院令第810号口径） */
  platformReportedRevenue?: number;
  /** 自然人股东跨年未归还借款余额（元，财税〔2003〕158号口径） */
  shareholderLoanAmount?: number;
  /** 第三方支付或公户转私卡高频笔数（笔，供 M4 流水异常初筛引擎消费） */
  privateTransferCount?: number;
  /** 是否含政府财政补贴/科研专项资金或国资参股 */
  hasGovSubsidy: boolean;
  /** 租入固定资产或研发办公混用待按月比例转出/次年1月清算的进项税额（元） */
  mixedInputTaxPendingAmount?: number;
}

export interface TaxDataBundle {
  financial: FinancialData;
  invoice: InvoiceData;
  declaration: TaxDeclarationData;
  receivedAmount: number;
  contractAmount: number;
  monthlyTrend: MonthlyTrendData[];
  availability?: {
    receivedAmount?: boolean;
    contractAmount?: boolean;
    monthlyTrend?: boolean;
  };
  v2Benchmarks?: V2Benchmarks;
}

export interface TaxHealthReport {
  previousReportId?: string;
  recheckOfReportId?: string;
  id: string;
  reportId: string;
  createdAt: string;
  profile: EnterpriseProfile;
  healthIndex: number;
  overallLevel: RiskLevel;
  totalImpactAmount: number;
  risks: RiskRecord[];
  dataInsufficiencies: RuleDataInsufficiency[];
  inputSnapshot: TaxDataBundle;
  trend: MonthlyTrendData[];
  dataSource: DataSource;
  ruleVersion: string;
  engineVersion: string;
  aiExplanationSnapshot?: Record<string, AIExplanation>;
  remediationStatus?: Record<string, RemediationStatus>;
}

export interface AIExplanation {
  riskId: string;
  reportId: string;
  summary: string;
  reasonAnalysis: string;
  evidence: RiskEvidence[];
  impact: string;
  suggestion: string[];
  confidence: number;
  disclaimer: string;
  provider: 'qwen' | 'mock';
  model: string;
  generatedAt: string;
  fallbackReason?: string;
}

export interface AssessmentHistoryItem {
  highRiskCount?: number;
  previousReportId?: string;
  recheckOfReportId?: string;
  id: string;
  createdAt: string;
  enterpriseName: string;
  healthIndex: number;
  riskCount: number;
  totalImpactAmount: number;
  reportId: string;
  dataSource?: DataSource;
  remediationStatus?: Record<string, RemediationStatus>;
}

/* ============================================================================
 * M4a 银行/平台流水解析与异常初筛（金额一律为整数“分”，零浮点）
 * 结构直接对应 M5 Excel 底稿：B-1《四维收入勾稽表》、C-1《资金流水异常抽凭清单》
 * ========================================================================== */

export type CashflowDirection = 'inflow' | 'outflow';
export type CashflowChannel = 'bank' | 'wechat' | 'alipay' | 'platform' | 'unknown';
export type CashflowCounterpartyKind = 'enterprise' | 'person' | 'government' | 'internal' | 'unknown';
export type CashflowAmountMode = 'debit-credit' | 'signed' | 'amount-with-direction';
export type CashflowFieldKey =
  | 'date'
  | 'counterpartyName'
  | 'counterpartyAccount'
  | 'inflow'
  | 'outflow'
  | 'direction'
  | 'signedAmount'
  | 'summary'
  | 'purpose'
  | 'channel';

export type CashflowRuleId =
  | 'CF_FOUR_DIM_GAP'
  | 'CF_PRIVATE_MIXING'
  | 'CF_SHAREHOLDER_LOAN'
  | 'CF_ROUND_TRIP_LARGE_INT';

export type CashflowWorkingPaperCode = 'WP-CF-01' | 'WP-CF-02' | 'WP-CF-03' | 'WP-CF-04';

/** 标准化后的单笔流水（仅本地内存流转，严禁外发云端 AI） */
export interface CashflowTransaction {
  /** 确定性流水编号，如 CF-TX-0001 */
  id: string;
  /** 原始表格中的行号（含表头前说明行，1 起算），便于回溯抽凭 */
  rowIndex: number;
  /** 交易日期 YYYY-MM-DD */
  date: string;
  counterpartyName: string;
  counterpartyAccount?: string;
  direction: CashflowDirection;
  /** 交易金额（正整数“分”） */
  amountCents: number;
  /** 摘要 + 用途/附言合并文本 */
  summary: string;
  channel: CashflowChannel;
  counterpartyKind: CashflowCounterpartyKind;
}

export interface CashflowParseResult {
  fileName: string;
  sheetName: string;
  /** 识别到的表头所在行号（1 起算） */
  headerRowIndex: number;
  headers: string[];
  headerMapping: Partial<Record<CashflowFieldKey, string>>;
  amountMode: CashflowAmountMode;
  transactions: CashflowTransaction[];
  skippedRowCount: number;
  warnings: string[];
  totalInflowCents: number;
  totalOutflowCents: number;
  periodStart?: string;
  periodEnd?: string;
}

/** B-1 四维收入勾稽表单行 */
export interface FourDimReconciliationLine {
  lineNo: number;
  dimension: string;
  /** 金额（分）；数据未提供时为 null */
  amountCents: number | null;
  /** 与纳税申报销售额的差额（分） */
  diffVsDeclaredCents: number | null;
  /** 差异率（整数基点，100 bps = 1%） */
  diffRatioBps: number | null;
  note: string;
}

/** B-1《账载收入 / 开票金额 / 申报销售额 / 银行及平台流水》四维勾稽 */
export interface FourDimReconciliation {
  sheetCode: 'B-1';
  workingPaperCode: 'WP-CF-01';
  grossInflowCents: number;
  excludedInternalTransferCents: number;
  excludedLoanAndFinancingCents: number;
  excludedRefundCents: number;
  excludedGovSubsidyCents: number;
  operatingInflowCents: number;
  /** 其中经平台/第三方支付渠道的经营性回款（分） */
  platformInflowCents: number;
  declaredRevenueCents: number;
  accountingRevenueCents: number | null;
  invoicedRevenueCents: number | null;
  /** 国务院令第 810 号口径平台按季报送流水（分） */
  platformReportedRevenueCents: number | null;
  /** 经营性流入 - 申报销售额（分） */
  gapCents: number;
  /** 差异率（bps）；申报销售额为 0 时为 null */
  gapRatioBps: number | null;
  /** 平台回款/报送流水高于申报销售额的差额（分，未超出为 0） */
  platformGapCents: number;
  triggered: boolean;
  lines: FourDimReconciliationLine[];
}

export interface CashflowPolicyRef {
  id: string;
  lawName: string;
  documentNumber: string;
  articleRef: string;
}

export interface CashflowFindingMetric {
  label: string;
  value: string;
}

/** 初筛规则命中结论（C-1 表头汇总） */
export interface CashflowFinding {
  ruleId: CashflowRuleId;
  workingPaperCode: CashflowWorkingPaperCode;
  title: string;
  level: RiskLevel;
  description: string;
  /** 涉及金额（分） */
  amountCents: number;
  transactionCount: number;
  /** 潜在税款敞口（分，如 20% 视同分红个税） */
  estimatedTaxExposureCents?: number;
  metrics: CashflowFindingMetric[];
  sampleIds: string[];
  policyRefs: CashflowPolicyRef[];
  /** 供前端直接挂载 PrcLawBasisList 展示四法徽章、文号与适用边界 */
  policyReferences: PolicyDocument[];
  auditProcedures: string[];
  enterpriseAdvice: string[];
}

/** C-1 资金流水异常抽凭清单明细行 */
export interface CashflowFlaggedSample {
  sheetCode: 'C-1';
  sampleNo: number;
  /** 如 C1-001 */
  sampleId: string;
  ruleId: CashflowRuleId;
  workingPaperCode: CashflowWorkingPaperCode;
  transactionId: string;
  rowIndex: number;
  date: string;
  counterpartyName: string;
  counterpartyKind: CashflowCounterpartyKind;
  direction: CashflowDirection;
  amountCents: number;
  summary: string;
  channel: CashflowChannel;
  reason: string;
  suggestedProcedure: string;
  pairedTransactionId?: string;
}

export interface CashflowAuditSummary {
  transactionCount: number;
  periodStart?: string;
  periodEnd?: string;
  totalInflowCents: number;
  totalOutflowCents: number;
  operatingInflowCents: number;
  findingCount: number;
  highFindingCount: number;
  flaggedSampleCount: number;
  overallLevel: RiskLevel;
  /** 全部规则潜在税款敞口合计（分） */
  totalTaxExposureCents: number;
}

export interface CashflowAuditResult {
  engineVersion: string;
  summary: CashflowAuditSummary;
  fourDimReconciliation: FourDimReconciliation;
  findings: CashflowFinding[];
  flaggedSamples: CashflowFlaggedSample[];
}

export interface StoredCashflowAuditRecord {
  profileId: string;
  enterpriseName: string;
  dataSource: DataSource;
  fileName?: string;
  analyzedAt: string;
  headerMapping?: Partial<Record<CashflowFieldKey, string>>;
  result: CashflowAuditResult;
  /** 普通模式持久化最多保留前 30 条高风险抽凭样本元数据，绝不存储原始流水全集 */
  persistedSampleCap: number;
  isSampleTruncated: boolean;
}

export interface ReportDiff {
  previousReportId: string;
  currentReportId: string;
  healthIndexBefore: number;
  healthIndexAfter: number;
  healthIndexDelta: number;
  riskCountBefore: number;
  riskCountAfter: number;
  highRiskCountBefore: number;
  highRiskCountAfter: number;
  impactAmountBefore: number;
  impactAmountAfter: number;
  resolvedRiskIds: string[];
  remainingRiskIds: string[];
  newRiskIds: string[];
}
