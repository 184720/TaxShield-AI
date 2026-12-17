import type { UploadPreview } from '@/modules/domain/types';
import type { ParsedUpload, UploadKind } from './types';

export interface UploadFieldMeta {
  label: string;
  required: boolean;
}

export const UPLOAD_FIELD_META: Record<UploadKind, Record<string, UploadFieldMeta>> = {
  financial: {
    accountingRevenue: { label: '营业收入', required: true },
    operatingCost: { label: '营业成本', required: true },
    sellingExpenses: { label: '销售费用', required: true },
    adminExpenses: { label: '管理费用', required: true },
    rAndDExpenses: { label: '研发费用', required: false },
    totalProfit: { label: '利润总额', required: true },
    month: { label: '所属月份', required: false },
  },
  invoice: {
    amount: { label: '开票金额', required: true },
    tax: { label: '销项税额', required: true },
    counterparty: { label: '交易对方', required: true },
    inputTax: { label: '进项税额', required: false },
    redFlag: { label: '红字标识', required: false },
    abnormalInvoiceAmount: { label: '异常发票金额', required: false },
  },
  declaration: {
    declaredRevenue: { label: '申报收入', required: true },
    vatPayable: { label: '应纳增值税', required: true },
    corporateIncomeTaxPayable: { label: '应纳企业所得税', required: true },
  },
};

export const UPLOAD_FIELDS: Record<UploadKind, string[]> = {
  financial: ['accountingRevenue', 'operatingCost', 'sellingExpenses', 'adminExpenses', 'rAndDExpenses', 'totalProfit', 'month'],
  invoice: ['amount', 'tax', 'counterparty', 'inputTax', 'redFlag', 'abnormalInvoiceAmount'],
  declaration: ['declaredRevenue', 'vatPayable', 'corporateIncomeTaxPayable'],
};

export const REQUIRED_UPLOAD_FIELDS: Record<UploadKind, string[]> = {
  financial: UPLOAD_FIELDS.financial.filter((field) => UPLOAD_FIELD_META.financial[field]?.required),
  invoice: UPLOAD_FIELDS.invoice.filter((field) => UPLOAD_FIELD_META.invoice[field]?.required),
  declaration: UPLOAD_FIELDS.declaration.filter((field) => UPLOAD_FIELD_META.declaration[field]?.required),
};

const aliases: Record<UploadKind, Record<string, string[]>> = {
  financial: {
    accountingRevenue: ['营业收入', '会计收入', '主营业务收入', '收入'],
    operatingCost: ['营业成本', '主营业务成本', '成本'],
    sellingExpenses: ['销售费用'],
    adminExpenses: ['管理费用'],
    rAndDExpenses: ['研发费用', '研发支出'],
    totalProfit: ['利润总额', '利润'],
    month: ['月份', '所属月份', '期间'],
  },
  invoice: {
    counterparty: ['购销方名称', '交易对方', '供应商', '客户名称'],
    amount: ['开票金额', '发票金额', '不含税金额', '价税合计', '金额'],
    tax: ['销项税额', '税额'],
    inputTax: ['进项税额', '进项税'],
    redFlag: ['红字标识', '是否红字', '红字'],
    abnormalInvoiceAmount: ['异常发票金额', '异常金额', '失控发票金额'],
  },
  declaration: {
    declaredRevenue: ['申报收入', '销售额'],
    vatPayable: ['应纳增值税', '应纳税额'],
    corporateIncomeTaxPayable: ['应纳企业所得税', '所得税'],
  },
};

const normal = (value: string) => value.replace(/[\s_-]/g, '').toLowerCase();

function isExcludedHeader(field: string, header: string): boolean {
  const normalized = normal(header);
  if (field === 'tax' && normalized.includes('进项')) return true;
  if (field === 'amount' && (normalized.includes('异常') || normalized.includes('红字'))) return true;
  if (field === 'vatPayable' && normalized.includes('所得税')) return true;
  return false;
}

function findHeaderForField(field: string, names: string[], headers: string[]): string | undefined {
  const candidates = headers.filter((header) => !isExcludedHeader(field, header));
  for (const name of names) {
    const target = normal(name);
    const exact = candidates.find((header) => normal(header) === target);
    if (exact) return exact;
  }
  for (const name of names) {
    const target = normal(name);
    const partial = candidates.find((header) => normal(header).includes(target));
    if (partial) return partial;
  }
  return undefined;
}

export function getUploadFieldLabel(kind: UploadKind, field: string): string {
  return UPLOAD_FIELD_META[kind][field]?.label ?? field;
}

export function computeMissingFields(kind: UploadKind, mapping: Record<string, string>): string[] {
  return REQUIRED_UPLOAD_FIELDS[kind].filter((field) => !mapping[field]);
}

export function applyFieldMapping(preview: UploadPreview, field: string, headerValue: string): UploadPreview {
  const nextMapping = { ...preview.mapping };
  if (headerValue !== '') {
    nextMapping[field] = headerValue;
  } else {
    delete nextMapping[field];
  }
  return {
    ...preview,
    mapping: nextMapping,
    missingFields: computeMissingFields(preview.kind, nextMapping),
  };
}

export async function parseSpreadsheet(file: File, kind: UploadKind): Promise<ParsedUpload> {
  const { read, utils } = await import('xlsx');
  const data = await file.arrayBuffer();
  const workbook = read(data, { type: 'array' });
  const sheetName = workbook.SheetNames[0] ?? 'Sheet1';
  const sheet = workbook.Sheets[sheetName];
  const sourceRows = utils.sheet_to_json<Record<string, string | number | null>>(sheet, { defval: null }).slice(0, 5_000);
  const headers = sourceRows.length ? Object.keys(sourceRows[0]) : [];
  const mapping: Record<string, string> = {};
  UPLOAD_FIELDS[kind].forEach((field) => {
    const names = aliases[kind][field];
    if (!names) return;
    const matched = findHeaderForField(field, names, headers);
    if (matched) mapping[field] = matched;
  });
  const missingFields = computeMissingFields(kind, mapping);
  return { id: `${kind}-${Date.now()}`, kind, fileName: file.name, sheetName, headers, rows: sourceRows.slice(0, 5), sourceRows, mapping, missingFields, rowCount: sourceRows.length };
}
