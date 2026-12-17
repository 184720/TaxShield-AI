import { useCallback, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  PlayCircle,
  ShieldCheck,
  Trash2,
  UploadCloud,
  WalletCards,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import DemoCaseSwitcherBar from '@/components/DemoCaseSwitcherBar';
import { PageTitle, SectionCard } from '@/components/TaxShieldPrimitives';
import {
  clearCashflowAudit,
  loadProfile,
  loadReport,
  saveCashflowAudit,
  saveReport,
  saveUploads,
} from '@/lib/taxshield-store';
import {
  buildProfileDesensitizerContext,
  getDemoCaseByProfileId,
  WUHAN_ZHICHUANG_DATA,
} from '@/modules/domain/demo-data';
import type { CashflowFieldKey, CashflowParseResult, UploadPreview } from '@/modules/domain/types';
import { parseCashflowFile, registerCashflowEntities } from '@/modules/import/cashflow-parser';
import {
  applyFieldMapping,
  getUploadFieldLabel,
  parseSpreadsheet,
  UPLOAD_FIELD_META,
  UPLOAD_FIELDS,
} from '@/modules/import/file-parser';
import { buildTaxDataBundle } from '@/modules/import/mapping';
import type { UploadKind } from '@/modules/import/types';
import { setDesensitizerContext } from '@/modules/privacy';
import {
  buildCashflowAuditInput,
  formatCentsToWanString,
  formatCentsToYuan,
  runCashflowAudit,
  runRiskEngine,
} from '@/modules/risk-engine';
import { useWorkbench } from '@/modules/workbench/workbench-context';

const UPLOADS: Array<{ kind: UploadKind; name: string; description: string }> = [
  { kind: 'financial', name: '财务报表', description: '收入、成本、费用、利润及月度数据' },
  { kind: 'invoice', name: '发票明细', description: '发票、税额、交易对方等数据' },
  { kind: 'declaration', name: '纳税申报数据', description: '申报收入、增值税、企业所得税数据' },
];

const CASHFLOW_FIELD_LABELS: Record<CashflowFieldKey, string> = {
  date: '交易日期',
  counterpartyName: '对方户名',
  counterpartyAccount: '对方账号',
  inflow: '流入/贷方',
  outflow: '流出/借方',
  direction: '借贷方向',
  signedAmount: '交易金额',
  summary: '交易摘要',
  purpose: '用途附言',
  channel: '交易渠道',
};

const AMOUNT_MODE_LABELS = {
  'debit-credit': '双列借贷发生额',
  signed: '单列正负金额',
  'amount-with-direction': '收支方向 + 金额',
} as const;

export default function UploadPage() {
  const navigate = useNavigate();
  const { viewMode, loadDemoCase, notifyDataChanged } = useWorkbench();
  const [previews, setPreviews] = useState<Record<UploadKind, UploadPreview | undefined>>({
    financial: undefined,
    invoice: undefined,
    declaration: undefined,
  });
  const [cashflowParsed, setCashflowParsed] = useState<CashflowParseResult | null>(null);
  const [cashflowError, setCashflowError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [running, setRunning] = useState(false);

  const handleFile = useCallback(async (kind: UploadKind, file?: File) => {
    if (!file) return;
    try {
      const parsed = await parseSpreadsheet(file, kind);
      setPreviews((current) => ({ ...current, [kind]: parsed }));
      setMessage(`已在浏览器本地读取 ${file.name}，共 ${parsed.rowCount} 行。`);
    } catch {
      setMessage('文件读取失败，请确认文件格式为 xlsx、xls 或 csv。');
    }
  }, []);

  const handleCashflowUpload = useCallback(async (file?: File) => {
    if (!file) return;
    setCashflowError(null);
    try {
      const activeProfile = loadReport()?.profile ?? loadProfile();
      const parsed = await parseCashflowFile(file, {
        auditedEnterpriseName: activeProfile.name,
      });
      setCashflowParsed(parsed);
      if (parsed.transactions.length === 0) {
        setCashflowError(parsed.warnings[0] ?? '未解析到有效流水记录，请检查表头是否包含日期与金额列。');
      } else {
        toast.success(
          `本地解析流水成功：共识别 ${parsed.transactions.length} 笔收付款记录（原始明细仅驻留本地内存）`,
        );
      }
    } catch {
      setCashflowError('流水文件解析失败，请确认格式为银行/微信/支付宝导出的 .xlsx、.xls 或 .csv 文件。');
    }
  }, []);

  const setMapping = (kind: UploadKind, field: string, value: string) =>
    setPreviews((current) => ({
      ...current,
      [kind]: current[kind] ? applyFieldMapping(current[kind], field, value) : undefined,
    }));

  const runUploaded = () => {
    const result = buildTaxDataBundle(previews);
    if (!result.data) {
      setMessage(`数据不足：请完成 ${result.missing.join('、')} 映射。`);
      return;
    }
    const profile = loadProfile();
    const cpHeader = previews.invoice?.mapping.counterparty;
    const counterparties = cpHeader
      ? Array.from(
          new Set(
            (previews.invoice?.sourceRows ?? [])
              .map((row) => String(row[cpHeader] ?? '').trim())
              .filter((val) => val.length >= 2),
          ),
        ).slice(0, 200)
      : [];
    setDesensitizerContext(buildProfileDesensitizerContext(profile, counterparties));

    const report = runRiskEngine(profile, result.data, 'uploaded');
    saveUploads(Object.values(previews).filter(Boolean) as UploadPreview[]);
    saveReport(report);

    if (cashflowParsed && cashflowParsed.transactions.length > 0) {
      registerCashflowEntities(cashflowParsed.transactions);
      const cfAudit = runCashflowAudit(
        buildCashflowAuditInput(profile, result.data, cashflowParsed.transactions),
      );
      saveCashflowAudit({
        profileId: profile.id,
        enterpriseName: profile.name,
        dataSource: 'uploaded',
        fileName: cashflowParsed.fileName,
        analyzedAt: report.createdAt,
        headerMapping: cashflowParsed.headerMapping,
        result: cfAudit,
      });
    } else {
      clearCashflowAudit();
    }

    notifyDataChanged();
    navigate('/risk-analysis');
  };

  const runStandaloneCashflowAudit = () => {
    if (!cashflowParsed || cashflowParsed.transactions.length === 0) return;
    let activeReport = loadReport();
    if (!activeReport) {
      const currentProfile = loadProfile();
      const matchedDemo = getDemoCaseByProfileId(currentProfile.id);
      const fallbackData = matchedDemo ? matchedDemo.data : WUHAN_ZHICHUANG_DATA;
      setDesensitizerContext(buildProfileDesensitizerContext(currentProfile));
      activeReport = runRiskEngine(currentProfile, fallbackData, 'demo');
      saveReport(activeReport);
    } else {
      setDesensitizerContext(buildProfileDesensitizerContext(activeReport.profile));
    }

    registerCashflowEntities(cashflowParsed.transactions);
    const cfAudit = runCashflowAudit(
      buildCashflowAuditInput(
        activeReport.profile,
        activeReport.inputSnapshot,
        cashflowParsed.transactions,
      ),
    );
    saveCashflowAudit({
      profileId: activeReport.profile.id,
      enterpriseName: activeReport.profile.name,
      dataSource: 'uploaded',
      fileName: cashflowParsed.fileName,
      analyzedAt: new Date().toISOString(),
      headerMapping: cashflowParsed.headerMapping,
      result: cfAudit,
    });
    notifyDataChanged();
    toast.success(
      `流水初筛完成：扫描 ${cfAudit.summary.transactionCount} 笔，命中 ${cfAudit.summary.findingCount} 项规则，锁定 ${cfAudit.summary.flaggedSampleCount} 笔抽凭样本`,
    );
    navigate('/risk-analysis');
  };

  const startDemo = () => {
    setRunning(true);
    window.setTimeout(() => {
      loadDemoCase('ecommerce-2026');
      navigate('/risk-analysis');
    }, 250);
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 md:px-6 md:py-10">
      <PageTitle
        eyebrow={viewMode === 'firm' ? 'PBC Data Intake' : 'Data Intake'}
        title={viewMode === 'firm' ? 'PBC 台账导入与本地勾稽解析' : '数据上传与本地解析'}
        description="XLSX、XLS 和 CSV 文件仅在浏览器本地解析，原始台账与银行流水明细行绝不外发云端或上传至税务机关。依据《数据安全法》《注册会计师法》保护客户账务机密。"
        action={
          <Button className="gap-2 bg-brand hover:bg-brand/90" onClick={startDemo} disabled={running}>
            <PlayCircle className="size-4" />
            {running ? '正在生成…' : viewMode === 'firm' ? '载入演示被审计单位' : '使用比赛演示数据'}
          </Button>
        }
      />

      {/* 30 秒典型病历案例一键切换条 */}
      <DemoCaseSwitcherBar navigateOnSelect="/risk-analysis" />

      <div className="grid gap-5 md:grid-cols-3">
        {UPLOADS.map((item) => {
          const preview = previews[item.kind];
          return (
            <section key={item.kind} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <FileSpreadsheet className="size-6 text-brand-2" />
              <h2 className="mt-4 font-semibold text-slate-900">{item.name}</h2>
              <p className="mt-2 min-h-10 text-sm leading-5 text-slate-500">{item.description}</p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-5 text-center hover:border-brand-2">
                <UploadCloud className="size-5 text-slate-400" />
                <span className="mt-2 text-xs text-slate-500">选择 .xlsx / .xls / .csv</span>
                <input
                  className="sr-only"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    event.target.value = '';
                    void handleFile(item.kind, selected);
                  }}
                />
              </label>
              {preview ? (
                <p className="mt-3 flex items-center gap-1 text-xs text-emerald-600">
                  <CheckCircle2 className="size-3.5" />
                  {preview.fileName} · {preview.rowCount} 行
                </p>
              ) : (
                <p className="mt-3 text-xs text-slate-400">尚未选择文件</p>
              )}
            </section>
          );
        })}
      </div>

      {/* ===== M4 新增：银行 / 第三方平台流水（选填）纯本地扫描卡片 ===== */}
      <section
        aria-label="银行与第三方平台流水本地扫描"
        className="rounded-2xl border border-brand-100 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.14)] md:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white">
                <WalletCards className="size-3.5" />
                银行 / 第三方平台流水（选填）
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="size-3.5" />
                纯浏览器本地扫描，原始流水永不上传
              </span>
              {viewMode === 'firm' && (
                <span className="ts-tabular rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  自动生成底稿 B-1 & C-1
                </span>
              )}
            </div>
            <h2 className="mt-2.5 text-base font-bold text-slate-900">
              {viewMode === 'firm'
                ? '银行对账单及微信商户 / 支付宝 / 电商平台结算单实质性初筛'
                : '对公银行与微信 / 支付宝 / 抖音平台流水合规自查'}
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              自动兼容双列借贷发生额、单列正负金额及中文模糊表头，一键完成四维收入比对、公私混同（自动排除工资社保报销）、股东跨年借款 20% 个税测算及快进快出回流排查。
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <label className="ts-focus-ring inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-brand-300 bg-brand-soft/60 px-4 py-2.5 text-xs font-semibold text-brand transition-colors hover:border-brand hover:bg-brand-soft">
              <UploadCloud className="size-4 text-brand-2" />
              <span>选择流水表 (.xlsx / .csv)</span>
              <input
                className="sr-only"
                type="file"
                accept=".xlsx,.xls,.csv"
                aria-label="上传银行或第三方平台流水文件"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  event.target.value = '';
                  void handleCashflowUpload(selected);
                }}
              />
            </label>
            {cashflowParsed && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setCashflowParsed(null);
                  setCashflowError(null);
                }}
                className="h-9 gap-1 border-slate-200 text-xs text-slate-600 hover:text-status-risk"
              >
                <Trash2 className="size-3.5" />
                移除已选流水
              </Button>
            )}
          </div>
        </div>

        {cashflowError && (
          <p role="alert" className="mt-4 rounded-xl border border-status-risk-line bg-status-risk-soft px-3.5 py-2.5 text-xs font-medium text-status-risk">
            {cashflowError}
          </p>
        )}

        {cashflowParsed && cashflowParsed.transactions.length > 0 && (
          <div className="mt-4 space-y-3.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="size-4" />
                  {cashflowParsed.fileName}
                </span>
                <span className="text-slate-300">|</span>
                <span className="ts-tabular text-slate-600">
                  工作表 <strong className="text-slate-800">{cashflowParsed.sheetName}</strong>（第{' '}
                  {cashflowParsed.headerRowIndex} 行为表头 · 模式：{AMOUNT_MODE_LABELS[cashflowParsed.amountMode]}）
                </span>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={runStandaloneCashflowAudit}
                className="gap-1.5 bg-brand text-xs hover:bg-brand-600"
              >
                立即执行流水初筛并查看抽凭清单
                <ArrowRight className="size-3.5" />
              </Button>
            </div>

            <div className="ts-tabular grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200/80 bg-white p-3">
                <p className="text-[11px] text-slate-400">有效流水笔数 / 覆盖期间</p>
                <p className="mt-1 text-base font-bold text-slate-900">
                  {cashflowParsed.transactions.length} 笔
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {cashflowParsed.periodStart ?? '—'} 至 {cashflowParsed.periodEnd ?? '—'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-white p-3">
                <p className="text-[11px] text-slate-400">解析总流入金额</p>
                <p className="mt-1 text-base font-bold text-emerald-700">
                  {formatCentsToWanString(cashflowParsed.totalInflowCents)} 万元
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  ¥{formatCentsToYuan(cashflowParsed.totalInflowCents)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-white p-3">
                <p className="text-[11px] text-slate-400">解析总流出金额</p>
                <p className="mt-1 text-base font-bold text-slate-900">
                  {formatCentsToWanString(cashflowParsed.totalOutflowCents)} 万元
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  ¥{formatCentsToYuan(cashflowParsed.totalOutflowCents)}
                </p>
              </div>
            </div>

            {/* 自动模糊表头映射预览 */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-medium text-slate-500">自动识别表头映射：</span>
              {(Object.entries(cashflowParsed.headerMapping) as Array<[CashflowFieldKey, string | undefined]>)
                .filter(([, colName]) => Boolean(colName))
                .map(([fieldKey, colName]) => (
                  <span
                    key={fieldKey}
                    className="rounded-md border border-brand-100 bg-white px-2 py-0.5 text-slate-700"
                  >
                    {CASHFLOW_FIELD_LABELS[fieldKey]} → <strong className="text-brand">{colName}</strong>
                  </span>
                ))}
            </div>
          </div>
        )}
      </section>

      {Object.values(previews).some(Boolean) && (
        <SectionCard title="字段映射与数据预览">
          {UPLOADS.map((item) => {
            const preview = previews[item.kind];
            if (!preview) return null;
            return (
              <div
                key={item.kind}
                className="mt-6 border-t border-slate-100 pt-5 first:mt-0 first:border-t-0 first:pt-0"
              >
                <p className="font-medium text-slate-800">
                  {item.name} · 工作表：{preview.sheetName}
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  {UPLOAD_FIELDS[item.kind].map((field) => {
                    const meta = UPLOAD_FIELD_META[item.kind][field];
                    const label = meta?.label ?? field;
                    const isRequired = Boolean(meta?.required);
                    return (
                      <label key={field} className="text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-medium text-slate-700">{label}</span>
                          <span
                            className={
                              isRequired
                                ? 'rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-600'
                                : 'rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500'
                            }
                          >
                            {isRequired ? '必填' : '可选'}
                          </span>
                        </span>
                        <select
                          className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700"
                          value={preview.mapping[field] ?? ''}
                          onChange={(event) => setMapping(item.kind, field, event.target.value)}
                        >
                          <option value="">未映射</option>
                          {preview.headers.map((header) => (
                            <option key={header} value={header}>
                              {header}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
                {preview.missingFields.length > 0 && (
                  <p className="mt-3 text-xs text-rose-600">
                    待映射必填字段：{preview.missingFields.map((field) => getUploadFieldLabel(item.kind, field)).join('、')}
                  </p>
                )}
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr>
                        {preview.headers.map((header) => (
                          <th className="border-b bg-slate-50 px-2 py-2 text-slate-500" key={header}>
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((row, index) => (
                        <tr key={index}>
                          {preview.headers.map((header) => (
                            <td className="border-b px-2 py-2 text-slate-600" key={header}>
                              {String(row[header] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button className="bg-brand hover:bg-brand/90" onClick={runUploaded}>
              使用上传数据开始检测
            </Button>
            <span className="text-sm text-slate-500">{message}</span>
          </div>
        </SectionCard>
      )}

      {!Object.values(previews).some(Boolean) && !cashflowParsed && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900">
          尚未上传文件时，可点击上方 3 套 2026 典型案例一键体验账票税与银行流水联动初筛。实际解析上传台账时，缺少关键字段会明确提示“数据不足”，不会臆测生成风险结论。
        </section>
      )}
    </main>
  );
}
