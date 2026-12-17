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
