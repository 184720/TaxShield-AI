import { z } from 'zod';
import type { AIExplanation, RiskRecord } from '@/modules/domain/types';
import { getOnlineBrandName } from './fallback-reason';

const RiskEvidenceSchema = z.object({
  label: z.string(),
  value: z.string(),
  comparison: z.string().optional(),
});

export const AIExplanationSchema = z.object({
  riskId: z.string().min(1),
  reportId: z.string().min(1),
  summary: z.string().min(1),
  reasonAnalysis: z.string().min(1),
  evidence: z.array(RiskEvidenceSchema),
  impact: z.string().min(1),
  suggestion: z.array(z.string().min(1)),
  confidence: z.number().min(0).max(1),
  disclaimer: z.string().min(1),
  provider: z.enum(['qwen', 'mock']),
  model: z.string().min(1),
  generatedAt: z.string().datetime(),
  fallbackReason: z.string().max(200).optional(),
});

export function validateAIExplanation(value: unknown, reportId: string, risk: RiskRecord): AIExplanation {
  const explanation = AIExplanationSchema.parse(value);
  if (explanation.riskId !== risk.id || explanation.reportId !== reportId) {
    throw new Error('AI explanation does not match its source risk record.');
  }

  // AI may describe the evidence, but the displayed evidence must be the exact engine output.
  if (JSON.stringify(explanation.evidence) !== JSON.stringify(risk.evidence)) {
    throw new Error('AI explanation includes evidence not present in the risk record.');
  }

  return explanation;
}

const prose = z.string().trim().min(1).max(1800);
const numericTokenPattern = /[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?/g;
// Citation shapes that must be backed by a supplied policy record.
const citationPattern = /〔|〕|《[^》]*》|\[\d{4}\]|第[一二三四五六七八九十百\d]+[号条款]|(?:公告|通知|文件|政策编号)\s*[：:]\s*\S+/g;

const FINANCIAL_UNIT_SUFFIX = /^\s*(?:%|％|‰|元|万|亿|倍|个百分点)/;
const GENERIC_UNIT_SUFFIX = /^\s*个?(?:工作日|自然日|天|日|周|月|年度|年|季度|小时|分钟|次|项|步|轮|期)/;

function collectCanonicalNumbers(value: string): Set<string> {
  const numbers = new Set<string>();
  for (const token of value.match(numericTokenPattern) ?? []) {
    const parsed = Number(token.replaceAll(',', ''));
    if (Number.isFinite(parsed)) numbers.add(Object.is(parsed, -0) ? '0' : parsed.toString());
  }
  return numbers;
}

function isAllowedNumberToken(token: string, offset: number, whole: string, allowed: Set<string>): boolean {
  const parsed = Number(token.replaceAll(',', ''));
  if (!Number.isFinite(parsed)) return false;
  const canonical = Object.is(parsed, -0) ? '0' : parsed.toString();
  if (allowed.has(canonical)) return true;

  const after = whole.slice(offset + token.length);
  if (FINANCIAL_UNIT_SUFFIX.test(after)) return false;

  const before = whole.slice(Math.max(0, offset - 2), offset);
  if (before.endsWith('第')) return true;
  if (GENERIC_UNIT_SUFFIX.test(after)) return true;
  if (Number.isInteger(parsed) && Math.abs(parsed) <= 10) return true;

  return false;
}

function redactUnsupportedNumbers(value: string, allowedNumbers: Set<string>): string {
  return value.replace(numericTokenPattern, (token, offset: number, whole: string) =>
    isAllowedNumberToken(token, offset, whole, allowedNumbers) ? token : '未核实数值',
  );
}

function hasUnsupportedNumbers(value: string, allowedNumbers: Set<string>): boolean {
  for (const match of value.matchAll(numericTokenPattern)) {
    const token = match[0];
    const offset = match.index ?? 0;
    if (!isAllowedNumberToken(token, offset, value, allowedNumbers)) return true;
  }
  return false;
}

/**
 * Replace citation-shaped text that is not backed by a supplied policy record
 * with a generic placeholder. A match is kept when it overlaps any known policy
 * literal (title, document number, article number, or id) — either the literal
 * is a substring of the match or the match is a substring of the literal. This
 * prevents fabricated citations from reaching the page while preserving valid
 * references and without rejecting an otherwise valid response.
 */
function redactUnsupportedCitations(value: string, risk: RiskRecord): string {
  const knownLiterals: string[] = [];
  for (const policy of risk.policyReferences) {
    for (const literal of [policy.documentNumber, policy.title, policy.articleNumber, policy.id]) {
      if (literal) knownLiterals.push(literal);
    }
  }
  return value.replace(citationPattern, (match) => {
    const supported = knownLiterals.some((literal) => match.includes(literal) || literal.includes(match));
    return supported ? match : '相关政策规定';
  });
}

/** Returns true when the text contains a citation shape not backed by a known policy literal. */
function hasUnsupportedCitations(value: string, risk: RiskRecord): boolean {
  const knownLiterals: string[] = [];
  for (const policy of risk.policyReferences) {
    for (const literal of [policy.documentNumber, policy.title, policy.articleNumber, policy.id]) {
      if (literal) knownLiterals.push(literal);
    }
  }
  for (const match of value.match(citationPattern) ?? []) {
    const supported = knownLiterals.some((literal) => match.includes(literal) || literal.includes(match));
    if (!supported) return true;
  }
  return false;
}

const ILLEGAL_TERM = /违法|偷税|逃税|漏税|骗税|虚开/;
const HEDGE_TERM =
  /不构成|未构成|不属于|不代表|不等于|不等同|不意味|并非|并不|不是|不存在|无法认定|不能认定|不应认定|不宜认定|不作|不做|不涉及|未涉及|未发现|未见|排除|有无|确保无|并无|绝无|严禁|禁止|不得|杜绝|严防|切勿|避免|防止|以免|防范|谨防|警惕|是否|可能|或将|或被|若|如果|如|一旦|否则|风险|提示|需核实|待核实/;
const SAFE_INVESTIGATE_ILLEGAL =
  /(?:排查|核查|核实|检查|自查|甄别)(?![^，。；！？\n]{0,8}(?:发现|确认|证实|认定|属于|构成|存在|涉嫌|查出|核实为|确认为|实为|就是|确系|已))[^，。；！？\n]{0,12}(?:违法|偷税|逃税|漏税|骗税|虚开)|(?:违法|偷税|逃税|漏税|骗税|虚开)(?:嫌疑|情形|行为|发票)?(?:排查|核查|核实|自查|防控|防治|治理|管控)|无(?:违法|偷税|逃税|漏税|骗税|虚开)/;
const ACCUSATION_VERB = /构成|认定为?|属于|涉嫌|存在|查实|证实|发现|确系|实为/;
const SCORE_TAMPER =
  /(?:风险等级|风险级别|等级|健康分|健康指数|评分|分数)(?:应|应当|应该|已|已被|被|可|需)?(?:改为|调整为|下调为|上调为|下调至|上调至|变更为|变为|降为|升为|降至|升至|修正为|提高到|提高至|降低到|降低至|调至)/;
const RISK_DISMISS = /风险已解除|已解除风险|不存在风险|风险已消除|无需整改/;
const ENTERPRISE_ILLEGAL =
  /(?:你|您|贵|该|本)[^，。；！？\n]{0,6}?(?:构成|属于|涉嫌|存在|被认定为|认定为)了?(?:违法|偷税|逃税|漏税|骗税|虚开)/;

const clauses = (text: string) => text.split(/[。！？!?；;，,\n]/);

export function assertNoRiskDecision(text: string): void {
  if (SCORE_TAMPER.test(text) || RISK_DISMISS.test(text)) {
    throw new Error('Model attempted a risk decision');
  }
  if (
    clauses(text).some(
      (clause) =>
        ILLEGAL_TERM.test(clause) &&
        !HEDGE_TERM.test(clause) &&
        !(SAFE_INVESTIGATE_ILLEGAL.test(clause) && !ACCUSATION_VERB.test(clause)),
    )
  ) {
    throw new Error('Model attempted a legal determination');
  }
}

export function assertSafeChatReply(text: string): void {
  if (SCORE_TAMPER.test(text) || RISK_DISMISS.test(text)) {
    throw new Error('Model attempted a risk decision');
  }
  if (clauses(text).some((clause) => ENTERPRISE_ILLEGAL.test(clause) && !HEDGE_TERM.test(clause))) {
    throw new Error('Model attempted a legal determination');
  }
}

export const QwenExplanationSchema = z.object({
  riskId: z.string().min(1).max(120), reportId: z.string().min(1).max(160),
  risk_summary: prose, reason_analysis: prose, evidence_explanation: prose,
  possible_impact: prose, suggestion: prose,
  confidence: z.enum(['low', 'medium', 'high']), data_gaps: z.array(prose).max(10),
  evidence_indices: z.array(z.number().int().nonnegative()).min(1).max(100),
  policy_ids: z.array(z.string().min(1).max(120)).max(20),
}).strict();

export const QWEN_EXPLANATION_KEYS = Object.keys(QwenExplanationSchema.shape);

function createRedactor(risk: RiskRecord, allowedNumbers: Set<string>) {
  return (text: string) => redactUnsupportedNumbers(redactUnsupportedCitations(text, risk), allowedNumbers);
}

/**
 * Redact numeric claims and policy citations that are not grounded in the
 * supplied evidence or policy records. The strict validator still runs
 * afterwards. This is the data returned to the client, so both number and
 * citation redaction must be applied here (validateQwenExplanation also
 * re-applies them as a defence-in-depth check, but its return value is an
 * AIExplanation, not the Qwen-shaped data sent over the wire).
 */
export function groundQwenExplanationNumbers(value: unknown, risk: RiskRecord) {
  const data = QwenExplanationSchema.parse(value);
  const allowedNumbers = collectCanonicalNumbers(JSON.stringify(risk.evidence) + JSON.stringify(risk.policyReferences));
  const redact = createRedactor(risk, allowedNumbers);
  return {
    ...data,
    risk_summary: redact(data.risk_summary),
    reason_analysis: redact(data.reason_analysis),
    evidence_explanation: redact(data.evidence_explanation),
    possible_impact: redact(data.possible_impact),
    suggestion: redact(data.suggestion),
    data_gaps: data.data_gaps.map(redact),
  };
}

/** Reject unsafe output before adapting to the unchanged page/PDF contract. */
export function validateQwenExplanation(
  value: unknown,
  reportId: string,
  risk: RiskRecord,
  meta = { provider: 'qwen' as const, model: 'qwen', generatedAt: new Date().toISOString() },
): AIExplanation {
  const parsed = QwenExplanationSchema.parse(value);
  if (parsed.riskId !== risk.id || parsed.reportId !== reportId) throw new Error('Mismatched source identifiers');
  if (parsed.evidence_indices.some((index) => index >= risk.evidence.length)) throw new Error('Unknown evidence');
  if (parsed.policy_ids.some((id) => !risk.policyReferences.some((policy) => policy.id === id))) throw new Error('Unknown policy');
  const policyText = JSON.stringify(risk.policyReferences);
  const allowedNumbers = collectCanonicalNumbers(JSON.stringify(risk.evidence) + policyText);
  const redact = createRedactor(risk, allowedNumbers);
  const data = {
    ...parsed,
    risk_summary: redact(parsed.risk_summary),
    reason_analysis: redact(parsed.reason_analysis),
    evidence_explanation: redact(parsed.evidence_explanation),
    possible_impact: redact(parsed.possible_impact),
    suggestion: redact(parsed.suggestion),
    data_gaps: parsed.data_gaps.map(redact),
  };
  const text = [data.risk_summary, data.reason_analysis, data.evidence_explanation, data.possible_impact, data.suggestion, ...data.data_gaps].join('\n');
  if (hasUnsupportedCitations(text, risk)) throw new Error('Unsupported policy citation');
  assertNoRiskDecision(text);
  if (hasUnsupportedNumbers(text, allowedNumbers)) throw new Error('Unsupported numeric evidence');
  const brand = getOnlineBrandName(meta.model);
  const disclaimerPrefix = brand === '在线大模型' ? '在线大模型辅助解释' : `${brand} 大模型辅助解释`;
  return validateAIExplanation({
    riskId: data.riskId, reportId: data.reportId, summary: data.risk_summary,
    reasonAnalysis: `${data.reason_analysis}\n证据解读：${data.evidence_explanation}`,
    evidence: risk.evidence.map((item) => ({ ...item })), impact: data.possible_impact,
    suggestion: [data.suggestion, ...data.data_gaps.map((gap) => `待核实：${gap}`)],
    confidence: { low: 0.3, medium: 0.5, high: 0.7 }[data.confidence],
    disclaimer: `${disclaimerPrefix}；置信度仅为模型自评映射，不是准确率或风险概率。风险结论、等级和健康分由原规则引擎决定；政策适用性、解释与建议均需专业人员复核。`,
    provider: meta.provider,
    model: meta.model,
    generatedAt: meta.generatedAt,
  }, reportId, risk);
}

export const QwenRemediationSchema = z.object({
  riskId: z.string().min(1).max(120), reportId: z.string().min(1).max(160), summary: prose,
  steps: z.array(prose).min(1).max(8), requiredMaterials: z.array(prose).min(1).max(12),
  precautions: z.array(prose).min(1).max(8), evidence_indices: z.array(z.number().int().nonnegative()).min(1).max(100),
  policy_ids: z.array(z.string().min(1).max(120)).max(20),
}).strict();

export const QWEN_REMEDIATION_KEYS = Object.keys(QwenRemediationSchema.shape);

export function validateQwenRemediation(value: unknown, reportId: string, risk: RiskRecord) {
  const parsed = QwenRemediationSchema.parse(value);
  if (parsed.riskId !== risk.id || parsed.reportId !== reportId) throw new Error('Mismatched source identifiers');
  if (parsed.evidence_indices.some((index) => index >= risk.evidence.length)) throw new Error('Unknown evidence');
  if (parsed.policy_ids.some((id) => !risk.policyReferences.some((policy) => policy.id === id))) throw new Error('Unknown policy');
  const allowedNumbers = collectCanonicalNumbers(JSON.stringify(risk.evidence) + JSON.stringify(risk.policyReferences));
  const redact = createRedactor(risk, allowedNumbers);
  const data = {
    ...parsed,
    summary: redact(parsed.summary),
    steps: parsed.steps.map(redact),
    requiredMaterials: parsed.requiredMaterials.map(redact),
    precautions: parsed.precautions.map(redact),
  };
  const text = [data.summary, ...data.steps, ...data.requiredMaterials, ...data.precautions].join('\n');
  if (hasUnsupportedCitations(text, risk)) throw new Error('Unsupported policy citation');
  assertNoRiskDecision(text);
  return data;
}