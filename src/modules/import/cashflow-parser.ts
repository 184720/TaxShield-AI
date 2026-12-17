import type {
  CashflowAmountMode,
  CashflowChannel,
  CashflowCounterpartyKind,
  CashflowDirection,
  CashflowFieldKey,
  CashflowParseResult,
  CashflowTransaction,
} from '@/modules/domain/types';
import { registerDesensitizerEntities, type DesensitizerEngine } from '@/modules/privacy/desensitizer';

/**
 * M4a 本地银行/平台流水解析器
 * ----------------------------------------------------------------------------
 * - 纯浏览器本地解析（复用 xlsx 依赖），支持银行对账单、微信商户、支付宝、电商平台导出的 Excel / CSV；
 * - 自动跳过表头前的标题/账号说明行，模糊匹配常见中文表头；
 * - 金额统一转为整数“分”（字符串逐位解析 + 第三位小数四舍五入），容错千分位、¥/￥、括号负数与空行；
 * - 原始行仅在本函数内存中使用，解析结果不保留任何原始行数组。
 */

export const CASHFLOW_MAX_ROWS = 20_000;
const HEADER_SCAN_ROWS = 40;

const FIELD_ALIASES: Record<CashflowFieldKey, string[]> = {
  date: ['交易日期', '交易时间', '记账日期', '入账日期', '记账时间', '发生日期', '交易日', '日期', '时间'],
  counterpartyName: [
    '对方户名',
    '对方账户名称',
    '对方账户名',
    '对方名称',
    '对方单位',
    '交易对方',
    '收付款人',
    '收款人名称',
    '付款人名称',
    '对手方',
    '对方',
  ],
  counterpartyAccount: ['对方账号', '对方账户', '对方卡号', '对方账户号', '收款账号', '付款账号'],
  inflow: ['贷方发生额', '贷方金额', '收入金额', '存入金额', '收款金额', '入账金额', '贷方', '收入', '存入'],
  outflow: ['借方发生额', '借方金额', '支出金额', '取出金额', '付款金额', '出账金额', '借方', '支出', '取出'],
  direction: ['借贷方向', '借贷标志', '收/支', '收支类型', '收支', '资金流向', '交易方向', '借贷', '方向'],
  signedAmount: ['交易金额', '金额(元)', '金额（元）', '发生额', '金额'],
  summary: ['摘要', '交易摘要', '业务摘要', '商品说明', '商品名称', '商品', '交易类型', '交易分类', '业务类型'],
  purpose: ['用途', '附言', '交易附言', '备注', '说明'],
  channel: ['交易渠道', '支付方式', '收/付款方式', '交易方式', '交易来源', '渠道'],
};

/** 字段匹配优先级（先匹配语义更明确的列，防止“金额”抢占“借方金额”等） */
const FIELD_PRIORITY: CashflowFieldKey[] = [
  'date',
  'counterpartyAccount',
  'counterpartyName',
  'inflow',
  'outflow',
  'direction',
  'signedAmount',
  'channel',
  'summary',
  'purpose',
];

const normalizeHeader = (value: string) => value.replace(/[\s_\-:：]/g, '').toLowerCase();

function isExcludedHeader(field: CashflowFieldKey, header: string): boolean {
  const h = normalizeHeader(header);
  switch (field) {
    case 'counterpartyName':
      return /账号|卡号|账户号|开户行|行名|银行/.test(h);
    case 'counterpartyAccount':
      return /户名|名称|开户行|行名/.test(h);
    case 'signedAmount':
      return /余额|手续费|借方|贷方|收入|支出|存入|取出|服务费/.test(h);
    case 'inflow':
    case 'outflow':
      return /余额|笔数|手续费/.test(h);
    case 'date':
      return /起息|到期/.test(h);
    case 'channel':
      return /状态/.test(h);
    default:
      return false;
  }
}

export function detectCashflowHeaderMapping(headers: string[]): Partial<Record<CashflowFieldKey, string>> {
  const mapping: Partial<Record<CashflowFieldKey, string>> = {};
  const used = new Set<string>();

  const tryMatch = (field: CashflowFieldKey, exact: boolean) => {
    if (mapping[field]) return;
    for (const alias of FIELD_ALIASES[field]) {
      const target = normalizeHeader(alias);
      const hit = headers.find((header) => {
        if (!header || used.has(header) || isExcludedHeader(field, header)) return false;
        const h = normalizeHeader(header);
        return exact ? h === target : h.includes(target);
      });
      if (hit) {
        mapping[field] = hit;
        used.add(hit);
        return;
      }
    }
  };

  for (const field of FIELD_PRIORITY) tryMatch(field, true);
  for (const field of FIELD_PRIORITY) tryMatch(field, false);
  return mapping;
}

function headerScore(mapping: Partial<Record<CashflowFieldKey, string>>): number {
  const hasAmount = Boolean(mapping.inflow || mapping.outflow || mapping.signedAmount);
  if (!mapping.date || !hasAmount) return 0;
  return Object.keys(mapping).length;
}

/* ------------------------------------------------------------------ 金额 / 日期 */

/**
 * 将任意金额单元格解析为整数“分”（带符号）。纯字符串逐位解析，零浮点乘法。
 * 支持：1,234.56 / ¥1,234.56 / -￥3,000 / (1,000.00) / +12800.5 / 1234.565（四舍五入至 1234.57）。
 */
export function parseAmountToCents(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    text = String(value);
    if (/e/i.test(text)) text = value.toFixed(2);
  } else {
    text = String(value);
  }
  text = text
    .trim()
    .replace(/[¥￥$,，\s]/g, '')
    .replace(/(?:元|RMB|CNY)/gi, '');
  if (!text || text === '-' || text === '--' || text === '—') return null;

  let negative = false;
  const paren = text.match(/^[(（](.*)[)）]$/);
  if (paren) {
    negative = true;
    text = paren[1];
  }
  if (text.endsWith('-')) {
    negative = !negative;
    text = text.slice(0, -1);
  }
  const m = text.match(/^([+-])?(\d+)(?:\.(\d*))?$/);
  if (!m) return null;
  if (m[1] === '-') negative = !negative;

  const intPart = BigInt(m[2]);
  const frac = (m[3] ?? '').padEnd(3, '0');
  let cents = intPart * 100n + BigInt(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) cents += 1n;
  const result = Number(cents);
  return negative ? -result : result;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= daysInMonth;
}

/** 解析日期单元格为 YYYY-MM-DD；支持 Excel 序列号、2026-01-05、2026/1/5、2026年1月5日、20260105 103000 */
export function parseCashflowDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 19_000_000 && value < 21_000_000) {
      return parseCashflowDate(String(Math.trunc(value)));
    }
    if (value < 1 || value > 80_000) return null;
    const ms = Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000;
    const dt = new Date(ms);
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  const text = String(value).trim();
  let m = text.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (!m) m = text.match(/^(\d{4})(\d{2})(\d{2})(?!\d)/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!isValidYmd(y, mo, d)) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

function parseDirectionText(value: unknown): CashflowDirection | 'ignore' | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/不计|中性|\/$/.test(text) || text === '/') return 'ignore';
  if (/收|贷|入|存|income|credit|^c$/i.test(text)) return 'inflow';
  if (/支|借|出|付|取|debit|^d$/i.test(text)) return 'outflow';
  return null;
}

/* ------------------------------------------------------------------ 渠道 / 对手分类 */

const PLATFORM_PATTERN = /抖音|字节|淘宝|天猫|京东|拼多多|快手|美团|有赞|小红书|唯品会|得物|视频号|平台结算|平台货款|电商结算|小店/;
const WECHAT_PATTERN = /微信|财付通|wechat|tenpay/i;
const ALIPAY_PATTERN = /支付宝|alipay|蚂蚁/i;

export const ENTERPRISE_NAME_PATTERN =
  /公司|企业|集团|中心|商行|经营部|服务部|工作室|合作社|门市|门店|超市|工厂|厂$|店$|银行|信用社|事务所|研究院|研究所|大学|学院|学校|医院|协会|基金|合伙|科技|网络|贸易|物流|平台|结算|财付通|支付宝/;

export const GOVERNMENT_NAME_PATTERN =
  /财政|国库|金库|人民政府|管理委员会|管委会|税务|社会保险|社保|医疗保障|公积金管理|人力资源和社会保障|科学技术局|科技局|工业和信息化|商务局|发展和改革/;

export const INTERNAL_TRANSFER_PATTERN = /内部调拨|内部转账|资金调拨|同名(?:账户)?(?:划转|转账|互转)|账户互转|自有账户|本公司账户|调入一般户|调入基本户/;

const PERSONAL_ACCOUNT_HINT = /个人微信|个人支付宝|微信零钱|转账到个人|转入个人|个人账户|个人卡|私人账户|私卡|私户/;
const CORPORATE_ENTITY_SUFFIX = /公司|企业|集团|商行|经营部|服务部|工作室|合作社|事务所|研究院|研究所|银行|信用社|中心$/;

export function detectCashflowChannel(...hints: Array<string | undefined | null>): CashflowChannel {
  const joined = hints.filter(Boolean).join(' ');
  if (!joined.trim()) return 'unknown';
  if (PLATFORM_PATTERN.test(joined)) return 'platform';
  if (WECHAT_PATTERN.test(joined)) return 'wechat';
  if (ALIPAY_PATTERN.test(joined)) return 'alipay';
  return 'bank';
}

function normalizeName(name: string): string {
  return name.replace(/\s+/g, '').replace(/[（]/g, '(').replace(/[）]/g, ')');
}

export interface CounterpartyClassifyContext {
  auditedEnterpriseName?: string;
  internalAccountNames?: string[];
}

/**
 * 交易对手类型分类（被审计单位自身/内部账户 > 政府与社保机构 > 明确自然人标识 > 企业 > 自然人姓名）。
 */
export function classifyCounterparty(
  name: string,
  summary: string,
  context?: CounterpartyClassifyContext,
): CashflowCounterpartyKind {
  const clean = normalizeName(name || '');
  const ownNames = [context?.auditedEnterpriseName, ...(context?.internalAccountNames ?? [])]
    .filter((item): item is string => Boolean(item && item.trim()))
    .map(normalizeName);

  if ((clean && ownNames.includes(clean)) || INTERNAL_TRANSFER_PATTERN.test(summary)) return 'internal';
  if (!clean) return PERSONAL_ACCOUNT_HINT.test(summary) ? 'person' : 'unknown';
  if (GOVERNMENT_NAME_PATTERN.test(clean)) return 'government';

  // 剥离户名括号备注（如“周晓雯(个人微信)”“王建通（股东）”）以及“微信-”“支付宝-”渠道前缀后再判断姓名
  const strippedPersonCandidate = clean
    .replace(/^(?:微信|支付宝|财付通)[-:：_]?/, '')
    .replace(/\([^)]{1,12}\)$/, '');

  if (
    !CORPORATE_ENTITY_SUFFIX.test(strippedPersonCandidate) &&
    (PERSONAL_ACCOUNT_HINT.test(clean) ||
      PERSONAL_ACCOUNT_HINT.test(summary) ||
      /\((?:股东|实控人|法人|个人|私卡|私户|员工)\)/.test(clean))
  ) {
    return 'person';
  }

  if (
    !ENTERPRISE_NAME_PATTERN.test(strippedPersonCandidate) &&
    /^[\u4e00-\u9fa5·*＊]{2,5}$/.test(strippedPersonCandidate) &&
    /[\u4e00-\u9fa5]/.test(strippedPersonCandidate)
  ) {
    return 'person';
  }

  if (ENTERPRISE_NAME_PATTERN.test(clean) || clean.length > 6) return 'enterprise';
  if (/^[\u4e00-\u9fa5·*＊]{2,6}$/.test(clean) && /[\u4e00-\u9fa5]/.test(clean)) return 'person';
  return 'unknown';
}

/* ------------------------------------------------------------------ 主解析流程 */

export interface CashflowParseOptions extends CounterpartyClassifyContext {
  fileName?: string;
  sheetName?: string;
  /** 强制渠道提示（如已知为微信商户账单） */
  channelHint?: CashflowChannel;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

const TOTAL_ROW_PATTERN = /^(?:本页)?(?:合计|小计|总计|累计|汇总)/;

/**
 * 从二维单元格矩阵（含可能的标题说明行）解析标准化流水。纯函数，可在 Node 与浏览器中运行。
 */
export function parseCashflowMatrix(matrix: unknown[][], options: CashflowParseOptions = {}): CashflowParseResult {
  const warnings: string[] = [];
  let headerRowIdx = -1;
  let bestScore = 0;
  let bestMapping: Partial<Record<CashflowFieldKey, string>> = {};
  let headers: string[] = [];

  const scanLimit = Math.min(matrix.length, HEADER_SCAN_ROWS);
  for (let i = 0; i < scanLimit; i += 1) {
    const row = (matrix[i] ?? []).map(cellText);
    const mapping = detectCashflowHeaderMapping(row);
    const score = headerScore(mapping);
    if (score > bestScore) {
      bestScore = score;
      bestMapping = mapping;
      headerRowIdx = i;
      headers = row;
    }
  }

  const fileHint = options.fileName ?? '';
  const baseResult = {
    fileName: options.fileName ?? '',
    sheetName: options.sheetName ?? 'Sheet1',
  };

  if (headerRowIdx < 0) {
    return {
      ...baseResult,
      headerRowIndex: 0,
      headers: [],
      headerMapping: {},
      amountMode: 'signed',
      transactions: [],
      skippedRowCount: matrix.length,
      warnings: ['未识别到包含“日期 + 金额（收入/支出/借贷/交易金额）”的流水表头，请检查文件格式。'],
      totalInflowCents: 0,
      totalOutflowCents: 0,
    };
  }

  const col = (field: CashflowFieldKey): number => {
    const header = bestMapping[field];
    return header ? headers.indexOf(header) : -1;
  };
  const idx = {
    date: col('date'),
    name: col('counterpartyName'),
    account: col('counterpartyAccount'),
    inflow: col('inflow'),
    outflow: col('outflow'),
    direction: col('direction'),
    signed: col('signedAmount'),
    summary: col('summary'),
    purpose: col('purpose'),
    channel: col('channel'),
  };

  const amountMode: CashflowAmountMode =
    idx.inflow >= 0 || idx.outflow >= 0
      ? 'debit-credit'
      : idx.direction >= 0
        ? 'amount-with-direction'
        : 'signed';

  const transactions: CashflowTransaction[] = [];
  let skipped = 0;
  let totalIn = 0n;
  let totalOut = 0n;
  const dataRows = matrix.slice(headerRowIdx + 1, headerRowIdx + 1 + CASHFLOW_MAX_ROWS);
  if (matrix.length - headerRowIdx - 1 > CASHFLOW_MAX_ROWS) {
    warnings.push(`流水行数超过 ${CASHFLOW_MAX_ROWS} 行，仅解析前 ${CASHFLOW_MAX_ROWS} 行。`);
  }

  dataRows.forEach((rawRow, offset) => {
    const row = rawRow ?? [];
    const rowIndex = headerRowIdx + 2 + offset;
    const get = (i: number) => (i >= 0 ? row[i] : null);

    if (row.every((cell) => cellText(cell) === '')) {
      skipped += 1;
      return;
    }
    const firstText = cellText(get(idx.date)) || cellText(row[0]);
    if (TOTAL_ROW_PATTERN.test(firstText)) {
      skipped += 1;
      return;
    }

    const date = parseCashflowDate(get(idx.date));
    if (!date) {
      skipped += 1;
      return;
    }

    let direction: CashflowDirection | null = null;
    let amountCents = 0;

    if (amountMode === 'debit-credit') {
      const inC = parseAmountToCents(get(idx.inflow)) ?? 0;
      const outC = parseAmountToCents(get(idx.outflow)) ?? 0;
      if (inC !== 0) {
        direction = inC > 0 ? 'inflow' : 'outflow';
        amountCents = Math.abs(inC);
      } else if (outC !== 0) {
        direction = outC > 0 ? 'outflow' : 'inflow';
        amountCents = Math.abs(outC);
      }
    } else {
      const signedC = parseAmountToCents(get(idx.signed));
      if (signedC !== null && signedC !== 0) {
        amountCents = Math.abs(signedC);
        if (amountMode === 'amount-with-direction') {
          const parsedDir = parseDirectionText(get(idx.direction));
          if (parsedDir === 'ignore') {
            skipped += 1;
            return;
          }
          direction = parsedDir ?? (signedC > 0 ? 'inflow' : 'outflow');
        } else {
          direction = signedC > 0 ? 'inflow' : 'outflow';
        }
      }
    }

    if (!direction || amountCents === 0) {
      skipped += 1;
      return;
    }

    const counterpartyName = cellText(get(idx.name));
    const accountText = cellText(get(idx.account)).replace(/^'/, '');
    const summary = [cellText(get(idx.summary)), cellText(get(idx.purpose))].filter(Boolean).join(' ');
    const channelCell = cellText(get(idx.channel));

    const detectedChannel = detectCashflowChannel(channelCell, counterpartyName, summary, fileHint);
    const channel: CashflowChannel =
      detectedChannel === 'unknown' || (detectedChannel === 'bank' && options.channelHint)
        ? (options.channelHint ?? 'bank')
        : detectedChannel;

    const tx: CashflowTransaction = {
      id: `CF-TX-${String(transactions.length + 1).padStart(4, '0')}`,
      rowIndex,
      date,
      counterpartyName,
      ...(accountText ? { counterpartyAccount: accountText } : {}),
      direction,
      amountCents,
      summary,
      channel,
      counterpartyKind: classifyCounterparty(counterpartyName, summary, options),
    };
    transactions.push(tx);
    if (direction === 'inflow') totalIn += BigInt(amountCents);
    else totalOut += BigInt(amountCents);
  });

  const dates = transactions.map((t) => t.date).sort();
  if (transactions.length === 0) {
    warnings.push('表头已识别，但未解析到有效的流水金额行。');
  }

  return {
    ...baseResult,
    headerRowIndex: headerRowIdx + 1,
    headers: headers.filter(Boolean),
    headerMapping: bestMapping,
    amountMode,
    transactions,
    skippedRowCount: skipped,
    warnings,
    totalInflowCents: Number(totalIn),
    totalOutflowCents: Number(totalOut),
    ...(dates.length ? { periodStart: dates[0], periodEnd: dates[dates.length - 1] } : {}),
  };
}

/**
 * 解析 Excel 二进制（ArrayBuffer）或 CSV 文本。CSV 以纯文本模式读取，避免长账号被科学计数法截断、日期被时区偏移。
 */
export async function parseCashflowWorkbookData(
  data: ArrayBuffer | Uint8Array | string,
  options: CashflowParseOptions = {},
): Promise<CashflowParseResult> {
  const { read, utils } = await import('xlsx');
  const isText = typeof data === 'string';
  const workbook = isText
    ? read((data as string).replace(/^\uFEFF/, ''), { type: 'string', raw: true })
    : read(data, { type: 'array' });
  const sheetName = workbook.SheetNames[0] ?? 'Sheet1';
  const sheet = workbook.Sheets[sheetName];
  const matrix = sheet
    ? utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: true, blankrows: true })
    : [];
  return parseCashflowMatrix(matrix, { ...options, sheetName });
}

/** 浏览器端入口：读取用户选择的银行对账单 / 微信 / 支付宝 / 电商平台 Excel 或 CSV 文件 */
export async function parseCashflowFile(file: File, options: Omit<CashflowParseOptions, 'fileName'> = {}): Promise<CashflowParseResult> {
  const isCsv = /\.(?:csv|txt)$/i.test(file.name);
  const channelHint = options.channelHint ?? (detectCashflowChannel(file.name) === 'bank' ? undefined : detectCashflowChannel(file.name));
  if (isCsv) {
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buffer);
    // 银行网银/支付宝导出 CSV 常为 GBK 编码：UTF-8 解码出现替换符时回退 GB18030
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('gb18030').decode(buffer);
      } catch {
        /* keep utf-8 */
      }
    }
    return parseCashflowWorkbookData(text, { ...options, channelHint, fileName: file.name });
  }
  return parseCashflowWorkbookData(await file.arrayBuffer(), { ...options, channelHint, fileName: file.name });
}

/**
 * 将解析出的交易对手、自然人姓名、银行/支付账号注册进脱敏引擎（不传 engine 时注册到默认会话引擎）。
 * 被审计单位内部账户与政府机构不作为交易对手注册。
 */
export function registerCashflowEntities(
  transactions: CashflowTransaction[],
  engine?: DesensitizerEngine,
): { counterparties: string[]; personNames: string[]; bankAccounts: string[] } {
  const counterparties = new Set<string>();
  const personNames = new Set<string>();
  const bankAccounts = new Set<string>();

  for (const tx of transactions) {
    const name = tx.counterpartyName.trim();
    if (name && !/[*＊]/.test(name)) {
      if (tx.counterpartyKind === 'person') personNames.add(name);
      else if (tx.counterpartyKind === 'enterprise' || tx.counterpartyKind === 'unknown') {
        if (name.length >= 2) counterparties.add(name);
      }
    }
    const account = tx.counterpartyAccount?.trim();
    if (account && account.replace(/[\s*＊-]/g, '').length >= 6 && !/[*＊]/.test(account)) {
      bankAccounts.add(account);
    }
  }

  const result = {
    counterparties: [...counterparties],
    personNames: [...personNames],
    bankAccounts: [...bankAccounts],
  };

  if (engine) {
    result.counterparties.forEach((cp) => engine.registerCounterparty(cp));
    result.personNames.forEach((p) => engine.registerPerson(p));
    result.bankAccounts.forEach((acc) => engine.registerBankAccount(acc));
  } else {
    registerDesensitizerEntities(result);
  }
  return result;
}
