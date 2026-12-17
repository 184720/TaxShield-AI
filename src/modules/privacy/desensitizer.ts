import type { PolicyDocument, RiskEvidence, RiskLevel, RiskRecord } from '@/modules/domain/types';

export type DesensitizationCategory =
  | 'enterprise'
  | 'counterparty'
  | 'person'
  | 'creditCode'
  | 'bankAccount'
  | 'phone';

export interface DesensitizationEntry {
  category: DesensitizationCategory;
  original: string;
  normalizedKey: string;
  alias: string;
}

export interface DesensitizerContext {
  auditedEnterpriseName?: string;
  counterparties?: string[];
  personNames?: string[];
}

export interface OutboundAIPayloadRecord {
  key: string;
  task: 'explanation' | 'remediation' | 'chat';
  endpoint: string;
  sentAt: string;
  isPreview: boolean;
  desensitized: boolean;
  replacedCount: number;
  payload: Record<string, unknown>;
}

/**
 * 严禁外发至云端大模型的原始台账/凭证明细字段黑名单。
 * 即使手动关闭文本脱敏开关，原始台账明细行也一律在本地强制剥离。
 */
export const FORBIDDEN_RAW_DETAIL_KEYS = new Set([
  'sourceRows',
  'rows',
  'rawRows',
  'rawRecords',
  'rawDetails',
  'ledgerRows',
  'invoiceRows',
  'declarationRows',
  'transactions',
  'lineItems',
  'voucherItems',
  'bankStatements',
  // M4a：银行/微信/支付宝/电商平台原始流水行，永不外发云端 AI
  'cashflowRows',
  'cashflowTransactions',
  'bankTransactions',
  'rawTransactions',
  'originalFile',
  'rawSheet',
  'inputSnapshot',
]);

const STATUTORY_OR_GOV_TERMS =
  /国务院|财政部|国家税务总局|税务局|全国人民代表大会|科技部|人民政府|会计准则|暂行条例|实施条例|管理办法|征收管理法|企业所得税法/;

const NON_PERSON_WORDS = new Set([
  '未提供', '待核实', '未知', '暂无', '正常', '异常', '合计', '小计', '总计',
  '一般纳税', '小规模', '增值税', '所得税', '专业人员', '税务机关', '主管税务',
  '企业名称', '公司名称', '自然人', '供应商', '被审计', '负责人', '代理人',
  '经办人', '联系人', '收款人', '付款人', '报销人', '办税员', '法定代表',
]);

const NON_NAME_FRAGMENT =
  /电话|手机|号码|联系|账号|账户|卡号|银行|身份|信息|资料|清单|名单|人数|签字|签名|盖章|确认|复核|审核|审批|说明|情况|原因|金额|税额|收入|成本|费用|公司|企业|单位|部门|机关|凭证|发票|合同|报表|台账/;

const COMMON_SURNAME_INITIAL =
  /^[王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤庞樊兰殷施陶洪翟安颜倪严牛温芦季俞章鲁葛伍韦申尤毕聂丛焦柳]/;

const LABELED_PERSON_WITH_SEP_PATTERN =
  /((?:法定代表人|法人代表|实际控制人|实控人|财务负责人|财务总监|主管会计|办税人员|办税员|联系人|经办人|收款人|付款人|报销人|个人股东|自然人股东|自然人|个人账户|私户户名|户名|姓名)\s*[：:为系]\s*)([\u4e00-\u9fa5]{2,4})(?![\u4e00-\u9fa5A-Za-z0-9_])/g;

const LABELED_PERSON_COMPACT_PATTERN =
  /((?:法定代表人|法人代表|实际控制人|实控人|财务负责人|财务总监|主管会计|办税人员|办税员|联系人|经办人|收款人|付款人|报销人|个人股东|自然人股东)\s*)([\u4e00-\u9fa5]{2,3})(?![\u4e00-\u9fa5A-Za-z0-9_])/g;

const LEADING_GRAMMAR_PREFIX =
  /^(?:(?:由于|因为|其中|包括|涉及|发现|核查|复核|审计|抽查|测试|本年|本期|当期|近期|主要|重点|最大|第一大|第二大|关联方|我们|我司|贵司|该公司|该企业)?(?:向|从|与|跟|和|及|或|对|给|由|为|系|在|自|到|于|客户|供应商|交易方|交易对手|销货方|购货方|开票方|受票方|收款方|付款方|往来方|对手方)+)/;

const COUNTERPARTY_CUE_PREFIX =
  /(?:客户|供应商|交易方|交易对手|销货方|购货方|开票方|受票方|收款方|付款方|往来方|对手方|向|从)$/;

const AUDITED_ENTITY_LABEL_PATTERN =
  /((?:被审计单位|委托单位|委托方|本企业|本公司|企业全称|企业名称|公司名称|纳税人名称)\s*[：:为系]?\s*)([\u4e00-\u9fa5]{2,26}(?:（[\u4e00-\u9fa5]{2,10}）|\([\u4e00-\u9fa5]{2,10}\))?(?:股份有限公司|有限责任公司|有限公司|集团有限公司|集团公司|合伙企业（有限合伙）|合伙企业\(有限合伙\)|事务所（特殊普通合伙）|中心（有限合伙）|个体工商户|电子商务中心|经营部|服务部|商行))/g;

const COMPANY_FULL_NAME_PATTERN =
  /([\u4e00-\u9fa5]{2,30}(?:（[\u4e00-\u9fa5]{2,10}）|\([\u4e00-\u9fa5]{2,10}\))?(?:股份有限公司|有限责任公司|有限公司|集团有限公司|集团公司|合伙企业（有限合伙）|合伙企业\(有限合伙\)|事务所（特殊普通合伙）|中心（有限合伙）|个体工商户|电子商务中心|经营部|服务部|商行))/g;

const LABELED_USCC_PATTERN =
  /((?:统一社会信用代码|社会信用代码|信用代码|纳税人识别号|税号)\s*[：:为]?\s*)([0-9A-Za-z]{18})(?![0-9A-Za-z])/g;

const STANDALONE_USCC_PATTERN =
  /(?<![0-9A-Za-z-])((?:1[1239]|5[1239]|9[123]|Y1)\d{6}(?=[0-9A-Za-z]*[A-Za-z])[0-9A-Za-z]{10}|9[123][1-8]\d{5}[0-9A-Za-z]{10})(?![0-9A-Za-z-])/g;

const LABELED_BANK_PATTERN =
  /((?:银行账号|银行卡号|银行账户|对公账号|对公账户|收款账号|付款账号|基本户账号|一般户账号|卡号)\s*[：:为]?\s*)(\d(?:[\s-]?\d){15,18})(?!\d)/g;

const SPACED_BANK_PATTERN =
  /(?<![0-9A-Za-z¥￥.,-])(\d{4}(?:[\s-]\d{4}){3}(?:[\s-]?\d{1,3})?)(?![0-9A-Za-z.%])/g;

const CONTINUOUS_BANK_PATTERN =
  /(?<![0-9A-Za-z¥￥.,-])(\d{16,19})(?![0-9A-Za-z.%])/g;

const PHONE_PATTERN =
  /(?<![0-9A-Za-z¥￥.,-])(?:\+?86[\s-]?)?(1[3-9]\d(?:[\s-]?\d{4}){2})(?![0-9A-Za-z.%])/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function enterpriseCodeOf(index: number): string {
  if (index < 26) return `被审计单位_${String.fromCharCode(65 + index)}`;
  return `被审计单位_A${index - 25}`;
}

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

export class DesensitizerEngine {
  private entries = new Map<string, DesensitizationEntry>();
  private counts: Record<DesensitizationCategory, number> = {
    enterprise: 0,
    counterparty: 0,
    person: 0,
    creditCode: 0,
    bankAccount: 0,
    phone: 0,
  };

  constructor(initialContext?: DesensitizerContext) {
    if (initialContext) {
      this.applyContext(initialContext);
    }
  }

  private getOrAssign(category: DesensitizationCategory, original: string, normalizedOverride?: string): string {
    const trimmed = original.trim();
    const normalized = normalizedOverride ?? trimmed;
    const mapKey = `${category}:${normalized}`;
    const existing = this.entries.get(mapKey);
    if (existing) return existing.alias;

    // 若同一企业全称已被注册为被审计单位，优先复用被审计单位代号，避免同一主体出现两个代号
    if (category === 'counterparty') {
      const asAudited = this.entries.get(`enterprise:${normalized}`);
      if (asAudited) return asAudited.alias;
    }

    const nextIndex = this.counts[category];
    this.counts[category] = nextIndex + 1;

    let alias: string;
    switch (category) {
      case 'enterprise':
        alias = enterpriseCodeOf(nextIndex);
        break;
      case 'counterparty':
        alias = `供应商_S${pad2(nextIndex + 1)}`;
        break;
      case 'person':
        alias = `自然人_P${pad2(nextIndex + 1)}`;
        break;
      case 'creditCode':
        alias = `信用代码_C${pad2(nextIndex + 1)}`;
        break;
      case 'bankAccount':
        alias = `银行账号_B${pad2(nextIndex + 1)}`;
        break;
      case 'phone':
        alias = `手机号_M${pad2(nextIndex + 1)}`;
        break;
    }

    this.entries.set(mapKey, {
      category,
      original: trimmed,
      normalizedKey: normalized,
      alias,
    });
    return alias;
  }

  public registerAuditedEnterprise(name: string): string {
    const clean = name.trim();
    if (clean.length < 2) return clean;
    return this.getOrAssign('enterprise', clean);
  }

  public registerCounterparty(name: string): string {
    const clean = name.trim();
    if (clean.length < 2) return clean;
    return this.getOrAssign('counterparty', clean);
  }

  public registerPerson(name: string): string {
    const clean = name.trim();
    if (clean.length < 2) return clean;
    return this.getOrAssign('person', clean);
  }

  /**
   * 注册银行账号/支付账号（任意长度 ≥ 6 位，如对公账号、微信/支付宝收款账号），注册后在文本中按字面量替换为银行账号代号。
   */
  public registerBankAccount(account: string): string {
    const clean = account.trim();
    if (clean.length < 6) return clean;
    const compact = clean.replace(/[\s-]/g, '');
    const normalized = /^\d+$/.test(compact) ? compact : clean;
    return this.getOrAssign('bankAccount', clean, normalized);
  }

  public applyContext(context?: DesensitizerContext): void {
    if (!context) return;
    if (context.auditedEnterpriseName?.trim()) {
      this.registerAuditedEnterprise(context.auditedEnterpriseName);
    }
    for (const cp of context.counterparties ?? []) {
      if (cp?.trim()) this.registerCounterparty(cp);
    }
    for (const person of context.personNames ?? []) {
      if (person?.trim()) this.registerPerson(person);
    }
  }

  public desensitizeText(text: string, context?: DesensitizerContext): string {
    if (!text || typeof text !== 'string') return text;
    this.applyContext(context);

    let output = text;

    // 1. 先按长度降序替换已显式注册的被审计单位、交易对手与自然人
    const registeredLiterals = Array.from(this.entries.values())
      .filter(
        (entry) =>
          entry.category === 'enterprise' ||
          entry.category === 'counterparty' ||
          entry.category === 'person' ||
          entry.category === 'bankAccount',
      )
      .sort((a, b) => b.original.length - a.original.length);

    for (const entry of registeredLiterals) {
      if (entry.original.length >= 2 && output.includes(entry.original)) {
        output = output.replace(new RegExp(escapeRegExp(entry.original), 'g'), entry.alias);
      }
    }

    // 保护法规书名号《……》避免被企业后缀规则误伤
    const protectedTitles: string[] = [];
    output = output.replace(/《[^》]{2,80}》/g, (match) => {
      const idx = protectedTitles.length;
      protectedTitles.push(match);
      return `\u0000LAW_${idx}\u0000`;
    });

    // 2. 带标签的 18 位统一社会信用代码
    output = output.replace(LABELED_USCC_PATTERN, (_m, prefix: string, code: string) => {
      return `${prefix}${this.getOrAssign('creditCode', code, code.toUpperCase())}`;
    });

    // 3. 带标签的 16-19 位银行账号/卡号（先于无标签信用代码与手机号执行）
    output = output.replace(LABELED_BANK_PATTERN, (_m, prefix: string, digitsRaw: string) => {
      const digits = digitsRaw.replace(/[\s-]/g, '');
      if (digits.length < 16 || digits.length > 19) return _m;
      return `${prefix}${this.getOrAssign('bankAccount', digitsRaw, digits)}`;
    });

    // 4. 独立 18 位统一社会信用代码
    output = output.replace(STANDALONE_USCC_PATTERN, (code: string) => {
      return this.getOrAssign('creditCode', code, code.toUpperCase());
    });

    // 5. 独立 16-19 位银行卡号/账号（分组或连续数字，必须在 11 位手机号之前执行）
    output = output.replace(SPACED_BANK_PATTERN, (raw: string) => {
      const digits = raw.replace(/[\s-]/g, '');
      if (digits.length < 16 || digits.length > 19) return raw;
      return this.getOrAssign('bankAccount', raw, digits);
    });
    output = output.replace(CONTINUOUS_BANK_PATTERN, (digits: string) => {
      return this.getOrAssign('bankAccount', digits, digits);
    });

    // 6. 11 位中国大陆手机号
    output = output.replace(PHONE_PATTERN, (fullMatch: string, phonePart: string) => {
      const digits = phonePart.replace(/[\s-]/g, '');
      if (digits.length !== 11) return fullMatch;
      return this.getOrAssign('phone', fullMatch.trim(), digits);
    });

    // 7. 带明确“被审计单位/本公司/企业名称”标签的企业全称
    output = output.replace(AUDITED_ENTITY_LABEL_PATTERN, (full: string, prefix: string, company: string) => {
      if (STATUTORY_OR_GOV_TERMS.test(company)) return full;
      return `${prefix}${this.getOrAssign('enterprise', company)}`;
    });

    // 8. 自由文本中的企业全称与交易对手（剥离前导介词/角色词后归入被审计单位或供应商代号）
    output = output.replace(COMPANY_FULL_NAME_PATTERN, (matched: string) => {
      let leading = '';
      let coreName = matched;
      const prefixMatch = matched.match(LEADING_GRAMMAR_PREFIX);
      if (prefixMatch && matched.length - prefixMatch[0].length >= 4) {
        leading = prefixMatch[0];
        coreName = matched.slice(leading.length);
      }
      if (coreName.length < 4 || STATUTORY_OR_GOV_TERMS.test(coreName)) {
        return matched;
      }
      if (/^(?:某|该|本|其他|关联|重点)(?:公司|企业|有限公司|有限责任公司)$/.test(coreName)) {
        return matched;
      }
      const existingAudited = this.entries.get(`enterprise:${coreName}`);
      if (existingAudited) {
        return `${leading}${existingAudited.alias}`;
      }
      const isCounterpartyContext = COUNTERPARTY_CUE_PREFIX.test(leading) || this.counts.enterprise > 0;
      const alias = isCounterpartyContext
        ? this.getOrAssign('counterparty', coreName)
        : this.getOrAssign('enterprise', coreName);
      return `${leading}${alias}`;
    });

    // 9. 上下文角色标注的自然人姓名（带分隔符 与 紧凑百家姓双通道识别，排除“办税员联系电话”等非人名复合词）
    output = output.replace(LABELED_PERSON_WITH_SEP_PATTERN, (full: string, prefix: string, name: string) => {
      if (NON_PERSON_WORDS.has(name) || NON_NAME_FRAGMENT.test(name) || STATUTORY_OR_GOV_TERMS.test(name)) {
        return full;
      }
      return `${prefix}${this.getOrAssign('person', name)}`;
    });
    output = output.replace(LABELED_PERSON_COMPACT_PATTERN, (full: string, prefix: string, name: string) => {
      if (
        NON_PERSON_WORDS.has(name) ||
        NON_NAME_FRAGMENT.test(name) ||
        STATUTORY_OR_GOV_TERMS.test(name) ||
        !COMMON_SURNAME_INITIAL.test(name)
      ) {
        return full;
      }
      return `${prefix}${this.getOrAssign('person', name)}`;
    });

    // 还原法规书名号
    output = output.replace(/\u0000LAW_(\d+)\u0000/g, (_m, idxStr: string) => {
      return protectedTitles[Number(idxStr)] ?? '';
    });

    return output;
  }

  public desensitizeValue<T>(input: T, context?: DesensitizerContext): T {
    this.applyContext(context);
    const stripped = stripRawDetailFields(input);
    return this.transformValue(stripped, '');
  }

  private transformValue<T>(value: T, keyName: string): T {
    if (typeof value === 'string') {
      // 保留协议枚举/标识符/时间戳字段，避免破坏路由与 schema 校验
      if (
        keyName === 'id' ||
        keyName === 'riskId' ||
        keyName === 'reportId' ||
        keyName === 'task' ||
        keyName === 'level' ||
        keyName === 'overallLevel' ||
        keyName === 'role' ||
        keyName === 'status' ||
        keyName === 'provider' ||
        keyName === 'model' ||
        keyName === 'effectiveDate' ||
        keyName === 'generatedAt' ||
        keyName === 'documentNumber' ||
        keyName === 'articleNumber'
      ) {
        return value;
      }
      return this.desensitizeText(value) as unknown as T;
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.transformValue(item, keyName)) as unknown as T;
    }
    if (value && typeof value === 'object') {
      if (keyName === 'policyReferences') {
        return structuredClone(value);
      }
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (isForbiddenDetailKey(k)) continue;
        if (k === 'policyReferences' && Array.isArray(v)) {
          result[k] = v.map((policy) => sanitizePolicyReference(policy as PolicyDocument));
        } else {
          result[k] = this.transformValue(v, k);
        }
      }
      return result as T;
    }
    return value;
  }

  public getMappings(): DesensitizationEntry[] {
    return Array.from(this.entries.values()).map((entry) => ({ ...entry }));
  }

  public getMappingRecord(): Record<string, string> {
    const record: Record<string, string> = {};
    for (const entry of this.entries.values()) {
      record[entry.original] = entry.alias;
    }
    return record;
  }

  public reset(): void {
    this.entries.clear();
    this.counts = {
      enterprise: 0,
      counterparty: 0,
      person: 0,
      creditCode: 0,
      bankAccount: 0,
      phone: 0,
    };
  }
}

export function isForbiddenDetailKey(key: string): boolean {
  return FORBIDDEN_RAW_DETAIL_KEYS.has(key) || /^(?:raw|source)Rows$/i.test(key);
}

/**
 * 递归剥离所有原始台账明细行字段（sourceRows / rows / transactions / inputSnapshot 等），不修改原对象。
 */
export function stripRawDetailFields<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripRawDetailFields(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (isForbiddenDetailKey(key)) continue;
      out[key] = stripRawDetailFields(val);
    }
    return out as T;
  }
  return input;
}

function sanitizePolicyReference(policy: PolicyDocument): PolicyDocument {
  return {
    id: policy.id,
    title: policy.title,
    documentNumber: policy.documentNumber,
    issuer: policy.issuer,
    effectiveDate: policy.effectiveDate,
    status: policy.status,
    articleNumber: policy.articleNumber,
    content: policy.content,
    riskTypes: [...policy.riskTypes],
    industries: [...policy.industries],
    ...(policy.lawCategory ? { lawCategory: policy.lawCategory } : {}),
    ...(policy.scopeBoundary ? { scopeBoundary: policy.scopeBoundary } : {}),
  };
}

/* ============================================================================
 * 全局运行态：手动脱敏开关（默认 ON）、默认会话引擎与外发报文审计记录
 * 纯内存安全存储，零浏览器 SDK 强耦合，兼容 Node SSR 回归测试与无痕审阅模式。
 * ========================================================================== */

let desensitizeEnabledState = true;
let activeContextState: DesensitizerContext = {};
const defaultEngine = new DesensitizerEngine();
const outboundPayloads = new Map<string, OutboundAIPayloadRecord>();

export function createDesensitizer(initialContext?: DesensitizerContext): DesensitizerEngine {
  return new DesensitizerEngine(initialContext);
}

export function isDesensitizeEnabled(): boolean {
  return desensitizeEnabledState;
}

export function setDesensitizeEnabled(enabled: boolean): void {
  desensitizeEnabledState = Boolean(enabled);
}

export function setDesensitizerContext(context: DesensitizerContext): void {
  activeContextState = { ...context };
  defaultEngine.applyContext(activeContextState);
}

export function desensitizeText(text: string, context?: DesensitizerContext): string {
  return defaultEngine.desensitizeText(text, context ?? activeContextState);
}

export function desensitizeValue<T>(input: T, context?: DesensitizerContext): T {
  return defaultEngine.desensitizeValue(input, context ?? activeContextState);
}

/**
 * 向默认会话脱敏引擎批量注册流水解析出的交易对手、自然人姓名与银行/支付账号。
 */
export function registerDesensitizerEntities(entities: {
  counterparties?: string[];
  personNames?: string[];
  bankAccounts?: string[];
}): void {
  for (const cp of entities.counterparties ?? []) {
    if (cp?.trim()) defaultEngine.registerCounterparty(cp);
  }
  for (const person of entities.personNames ?? []) {
    if (person?.trim()) defaultEngine.registerPerson(person);
  }
  for (const account of entities.bankAccounts ?? []) {
    if (account?.trim()) defaultEngine.registerBankAccount(account);
  }
}

export function getDesensitizationMappings(): DesensitizationEntry[] {
  return defaultEngine.getMappings();
}

export function getDesensitizationMappingRecord(): Record<string, string> {
  return defaultEngine.getMappingRecord();
}

export function resetDesensitizerSession(): void {
  defaultEngine.reset();
  activeContextState = {};
  outboundPayloads.clear();
}

function countAliasesInString(serialized: string): number {
  const matches = serialized.match(/(?:被审计单位_[A-Z]\d*|供应商_S\d+|自然人_P\d+|信用代码_C\d+|银行账号_B\d+|手机号_M\d+)/g);
  return matches ? matches.length : 0;
}

/**
 * 严格构造只含聚合风险指标与匿名摘要的 AI 解释/整改请求体，绝不附带任何原始台账明细行。
 */
export function prepareRiskAIPayload(
  task: 'explanation' | 'remediation',
  reportId: string,
  riskRecord: RiskRecord,
  options?: { desensitize?: boolean; context?: DesensitizerContext; engine?: DesensitizerEngine },
): {
  payload: {
    task: 'explanation' | 'remediation';
    reportId: string;
    riskRecord: Pick<RiskRecord, 'id' | 'category' | 'riskName' | 'level' | 'reason' | 'evidence' | 'policyReferences'>;
  };
  sanitizedRiskRecord: RiskRecord;
  desensitized: boolean;
  replacedCount: number;
} {
  const shouldDesensitize = options?.desensitize ?? desensitizeEnabledState;
  const engine = options?.engine ?? defaultEngine;
  const ctx = options?.context ?? activeContextState;
  if (shouldDesensitize) {
    engine.applyContext(ctx);
  }

  const transform = (text: string) => (shouldDesensitize ? engine.desensitizeText(text) : text);

  const sanitizedEvidence: RiskEvidence[] = riskRecord.evidence.map((item) => ({
    label: transform(String(item.label ?? '')),
    value: transform(String(item.value ?? '')),
    ...(item.comparison != null ? { comparison: transform(String(item.comparison)) } : {}),
  }));

  const sanitizedPolicies = (riskRecord.policyReferences ?? []).map(sanitizePolicyReference);

  const wireRiskRecord = {
    id: riskRecord.id,
    category: transform(riskRecord.category),
    riskName: transform(riskRecord.riskName),
    level: riskRecord.level,
    reason: transform(riskRecord.reason),
    evidence: sanitizedEvidence,
    policyReferences: sanitizedPolicies,
  };

  const sanitizedRiskRecord: RiskRecord = {
    ...wireRiskRecord,
    probability: riskRecord.probability,
    severity: riskRecord.severity,
    impactAmount: riskRecord.impactAmount,
    status: 'detected',
    suggestion: {
      summary: transform(riskRecord.suggestion.summary),
      steps: riskRecord.suggestion.steps.map(transform),
      requiredMaterials: riskRecord.suggestion.requiredMaterials.map(transform),
      precautions: riskRecord.suggestion.precautions.map(transform),
    },
  };

  const payload = {
    task,
    reportId,
    riskRecord: wireRiskRecord,
  };

  const replacedCount = shouldDesensitize ? countAliasesInString(JSON.stringify(payload)) : 0;
  return { payload, sanitizedRiskRecord, desensitized: shouldDesensitize, replacedCount };
}

export interface OutboundChatContextInput {
  industry?: string;
  taxpayerType?: string;
  healthIndex?: number | null;
  overallLevel?: RiskLevel | null;
  riskNames?: string[];
  matchedLaws?: string[];
}

/**
 * 严格构造只含匿名聚合上下文与脱敏消息的 AI 小助手对话请求体，绝不附带企业原名或原始台账明细行。
 */
export function prepareChatAIPayload(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  chatContext?: OutboundChatContextInput,
  options?: { desensitize?: boolean; context?: DesensitizerContext; engine?: DesensitizerEngine },
): {
  payload: {
    task: 'chat';
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    context?: OutboundChatContextInput;
  };
  desensitized: boolean;
  replacedCount: number;
} {
  const shouldDesensitize = options?.desensitize ?? desensitizeEnabledState;
  const engine = options?.engine ?? defaultEngine;
  const ctx = options?.context ?? activeContextState;
  if (shouldDesensitize) {
    engine.applyContext(ctx);
  }

  const transform = (text: string) => (shouldDesensitize ? engine.desensitizeText(text) : text);

  const sanitizedMessages = messages.map((msg) => ({
    role: msg.role,
    content: transform(msg.content),
  }));

  const sanitizedContext: OutboundChatContextInput | undefined = chatContext
    ? {
      ...(chatContext.industry ? { industry: chatContext.industry } : {}),
      ...(chatContext.taxpayerType ? { taxpayerType: chatContext.taxpayerType } : {}),
      ...(chatContext.healthIndex !== undefined ? { healthIndex: chatContext.healthIndex } : {}),
      ...(chatContext.overallLevel !== undefined ? { overallLevel: chatContext.overallLevel } : {}),
      ...(chatContext.riskNames ? { riskNames: chatContext.riskNames.map(transform) } : {}),
      ...(chatContext.matchedLaws?.length
        ? { matchedLaws: chatContext.matchedLaws.slice(0, 16).map((item) => item.slice(0, 120)) }
        : {}),
    }
    : undefined;

  const payload = {
    task: 'chat' as const,
    messages: sanitizedMessages,
    ...(sanitizedContext ? { context: sanitizedContext } : {}),
  };

  const replacedCount = shouldDesensitize ? countAliasesInString(JSON.stringify(payload)) : 0;
  return { payload, desensitized: shouldDesensitize, replacedCount };
}

export function recordOutboundAIPayload(record: OutboundAIPayloadRecord): void {
  outboundPayloads.set(record.key, record);
  outboundPayloads.set('latest', record);
  if (record.task === 'chat') {
    outboundPayloads.set('chat:latest', record);
  }
}

export function getOutboundAIPayload(key: string): OutboundAIPayloadRecord | null {
  return outboundPayloads.get(key) ?? null;
}

export function clearOutboundAIPayloads(): void {
  outboundPayloads.clear();
}
