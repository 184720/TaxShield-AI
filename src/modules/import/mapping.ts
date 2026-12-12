import type { FinancialData, InvoiceData, MonthlyTrendData, TaxDataBundle, TaxDeclarationData, UploadPreview } from '@/modules/domain/types';
import { REQUIRED_UPLOAD_FIELDS } from './file-parser';

type CellValue = string | number | null | undefined;

const numberOf = (value: CellValue) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value ?? '').replace(/[￥¥,\s]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

const columnValues = (preview: UploadPreview, field: string): CellValue[] => {
  const header = preview.mapping[field];
  return header ? preview.sourceRows.map((row) => row[header]) : [];
};

const sum = (values: CellValue[]) => values.reduce<number>((total, value) => total + numberOf(value), 0);

const clamp01 = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

const isRedMarker = (value: CellValue) => /红|负|^是$|^true$|^y$/i.test(String(value ?? '').trim());

const requireMapped = (preview: UploadPreview, fields: string[]) => fields.every((field) => Boolean(preview.mapping[field]));

export function mapFinancial(preview: UploadPreview): FinancialData | null {
  if (!requireMapped(preview, REQUIRED_UPLOAD_FIELDS.financial)) return null;
  return {
    accountingRevenue: sum(columnValues(preview, 'accountingRevenue')),
    operatingCost: sum(columnValues(preview, 'operatingCost')),
    sellingExpenses: sum(columnValues(preview, 'sellingExpenses')),
    adminExpenses: sum(columnValues(preview, 'adminExpenses')),
    rAndDExpenses: preview.mapping.rAndDExpenses ? sum(columnValues(preview, 'rAndDExpenses')) : 0,
    totalProfit: sum(columnValues(preview, 'totalProfit')),
  };
}

export function mapInvoice(preview: UploadPreview): InvoiceData | null {
  if (!requireMapped(preview, REQUIRED_UPLOAD_FIELDS.invoice)) return null;
  const amountHeader = preview.mapping.amount;
  const taxHeader = preview.mapping.tax;
  const counterpartyHeader = preview.mapping.counterparty;
  const redHeader = preview.mapping.redFlag;
  const abnormalHeader = preview.mapping.abnormalInvoiceAmount;
  const supplierNetAmounts = new Map<string, number>();
  let netInvoicedRevenue = 0;
  let netOutputTax = 0;
  let redInvoiceAmount = 0;
  preview.sourceRows.forEach((row) => {
    const rawAmount = numberOf(row[amountHeader]);
    const rawTax = numberOf(row[taxHeader]);
    const flaggedRed = redHeader ? isRedMarker(row[redHeader]) : false;
    const isRed = flaggedRed || rawAmount < 0;
    const netAmount = isRed ? -Math.abs(rawAmount) : rawAmount;
    const netTax = flaggedRed || rawTax < 0 ? -Math.abs(rawTax) : rawTax;
    const counterparty = String(row[counterpartyHeader] ?? '未标注交易方').trim() || '未标注交易方';
    supplierNetAmounts.set(counterparty, (supplierNetAmounts.get(counterparty) ?? 0) + netAmount);
    netInvoicedRevenue += netAmount;
    netOutputTax += netTax;
    if (isRed) redInvoiceAmount += Math.abs(rawAmount);
  });
  const invoicedRevenue = Math.max(0, netInvoicedRevenue);
  const outputTax = Math.max(0, netOutputTax);
  const inputTax = preview.mapping.inputTax ? Math.max(0, sum(columnValues(preview, 'inputTax'))) : 0;
  const abnormalInvoiceAmount = abnormalHeader
    ? preview.sourceRows.reduce((total, row) => total + Math.abs(numberOf(row[abnormalHeader])), 0)
    : 0;
  const positiveSupplierNets = Array.from(supplierNetAmounts.values(), (net) => Math.max(0, net));
  const totalPositiveNet = positiveSupplierNets.reduce((total, val) => total + val, 0);
  const largestSupplierNet = Math.max(0, ...positiveSupplierNets);
  const supplierConcentration = totalPositiveNet > 0 ? clamp01(largestSupplierNet / totalPositiveNet) : 0;
  return {
    invoicedRevenue,
    outputTax,
    inputTax,
    supplierConcentration,
    redInvoiceAmount,
    abnormalInvoiceAmount,
  };
}

export function mapDeclaration(preview: UploadPreview): TaxDeclarationData | null {
  if (!requireMapped(preview, REQUIRED_UPLOAD_FIELDS.declaration)) return null;
  return {
    declaredRevenue: sum(columnValues(preview, 'declaredRevenue')),
    vatPayable: sum(columnValues(preview, 'vatPayable')),
    corporateIncomeTaxPayable: sum(columnValues(preview, 'corporateIncomeTaxPayable')),
  };
}

export function mapMonthlyTrend(preview: UploadPreview): MonthlyTrendData[] {
  const monthHeader = preview.mapping.month;
  if (!monthHeader || !preview.mapping.accountingRevenue) return [];
  const grouped = new Map<string, MonthlyTrendData>();
  preview.sourceRows.forEach((row) => {
    const month = String(row[monthHeader] ?? '').trim();
    if (!month) return;
    const entry = grouped.get(month) ?? { month, revenue: 0, cost: 0, expenses: 0 };
    entry.revenue += numberOf(row[preview.mapping.accountingRevenue]);
    entry.cost += numberOf(row[preview.mapping.operatingCost]);
    entry.expenses += numberOf(row[preview.mapping.sellingExpenses]) + numberOf(row[preview.mapping.adminExpenses]);
    grouped.set(month, entry);
  });
  return Array.from(grouped.values()).sort((a, b) => a.month.localeCompare(b.month));
}

export interface TaxDataBuildResult {
  data?: TaxDataBundle;
  missing: string[];
}

export function buildTaxDataBundle(previews: { financial?: UploadPreview; invoice?: UploadPreview; declaration?: UploadPreview }): TaxDataBuildResult {
  const missing: string[] = [];
  const financial = previews.financial && mapFinancial(previews.financial);
  const invoice = previews.invoice && mapInvoice(previews.invoice);
  const declaration = previews.declaration && mapDeclaration(previews.declaration);
  if (!financial) missing.push('财务报表必填字段');
  if (!invoice) missing.push('发票明细必填字段');
  if (!declaration) missing.push('纳税申报数据必填字段');
  if (!financial || !invoice || !declaration) return { missing };
  return {
    missing,
    data: {
      financial,
      invoice,
      declaration,
      receivedAmount: financial.accountingRevenue,
      contractAmount: financial.accountingRevenue,
      monthlyTrend: previews.financial ? mapMonthlyTrend(previews.financial) : [],
      availability: { receivedAmount: false, contractAmount: false, monthlyTrend: Boolean(previews.financial?.mapping.month) },
    },
  };
}
