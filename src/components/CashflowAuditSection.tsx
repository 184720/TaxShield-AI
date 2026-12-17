import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Loader2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import PrcLawBasisList from '@/components/PrcLawBasisList';
import { RiskBadge } from '@/components/TaxShieldPrimitives';
import { Button } from '@/components/ui/button';
import {
  loadChecklists,
  loadRectificationPlans,
  loadReport,
  loadUploads,
} from '@/lib/taxshield-store';
import { cn } from '@/lib/utils';
import type {
  CashflowChannel,
  CashflowRuleId,
  StoredCashflowAuditRecord,
} from '@/modules/domain/types';
import { downloadAuditWorkpaperXlsx } from '@/modules/report/workpaper-xlsx';
import {
  CASHFLOW_RULE_CATALOG,
  formatCentsToWanString,
  formatCentsToYuan,
} from '@/modules/risk-engine';
import { useWorkbench } from '@/modules/workbench/workbench-context';

export interface CashflowAuditSectionProps {
  record: StoredCashflowAuditRecord | null;
  activeEnterpriseName: string;
}

const CHANNEL_LABELS: Record<CashflowChannel, string> = {
  bank: '银行对公',
  wechat: '微信支付',
  alipay: '支付宝',
  platform: '电商平台',
  unknown: '其他渠道',
};

function formatBpsSignedPct(bps: number | null): string {
  if (bps === null) return '—';
  const sign = bps > 0 ? '+' : bps < 0 ? '-' : '';
  const abs = Math.abs(bps);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
}

export default function CashflowAuditSection({
  record,
  activeEnterpriseName,
}: CashflowAuditSectionProps) {
  const { viewMode, incognitoMode } = useWorkbench();
  const [selectedRuleFilter, setSelectedRuleFilter] = useState<'ALL' | CashflowRuleId>('ALL');
  const [desensitizeExport, setDesensitizeExport] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);

  async function handleQuickExportWorkpaper() {
    const activeReport = loadReport();
    if (!activeReport) {
      toast.error('请先载入案例或完成台账检测后再导出底稿');
      return;
    }
    setExportingXlsx(true);
    try {
      const { fileName } = await downloadAuditWorkpaperXlsx(
        {
          report: activeReport,
          cashflowRecord: record,
          plans: loadRectificationPlans(activeReport.reportId),
          checklists: loadChecklists(activeReport.reportId),
          uploads: loadUploads(),
        },
        {
          desensitize: desensitizeExport,
          viewMode,
        },
      );
      toast.success(
        `已下载 4-Sheet 完整底稿「${fileName}」（${
          desensitizeExport ? '脱敏归档版' : '本地内部原名版'
        } · 纯本地生成，未经过服务器）`,
      );
    } catch {
      toast.error('Excel 底稿导出失败，请稍后重试');
    } finally {
      setExportingXlsx(false);
    }
  }

  const sectionTitle =
    viewMode === 'firm'
      ? '资金流水实质性初筛与抽凭样本（B-1 / C-1 底稿）'
      : '公私账户与银行/平台流水合规自查';

  const sectionSubtitle =
    viewMode === 'firm'
      ? '在浏览器本地完成银行对账单与平台结算流水四维勾稽、公私混同、股东跨年借款及快进快出回流初筛，辅助锁定实质性抽凭样本'
      : '纯本地比对银行/微信/支付宝经营收款与纳税申报差异，自动排查公户转私卡、老板跨年借款个税及短期资金回流隐患';

  const findingsByRule = useMemo(() => {
    const map = new Map(record?.result.findings.map((f) => [f.ruleId, f]) ?? []);
    return map;
  }, [record]);

  const filteredSamples = useMemo(() => {
    const all = record?.result.flaggedSamples ?? [];
    if (selectedRuleFilter === 'ALL') return all;
    return all.filter((item) => item.ruleId === selectedRuleFilter);
  }, [record, selectedRuleFilter]);

  if (!record) {
    return (
      <section
        id="cashflow-audit"
        aria-label={sectionTitle}
        className="rounded-2xl border border-dashed border-slate-300 bg-white/85 p-6 shadow-sm"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">
                <FileSpreadsheet className="size-3.5" />
                {viewMode === 'firm' ? '底稿 B-1 / C-1 待采集' : '流水合规自查（选填）'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                <ShieldCheck className="size-3" />
                纯浏览器本地扫描 · 原始流水永不上传
              </span>
            </div>
            <h2 className="mt-2.5 text-lg font-bold text-slate-900">{sectionTitle}</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              当前「{activeEnterpriseName}」尚未导入银行或第三方平台流水。可前往导入页选择 `.xlsx / .csv` 对账单进行本地初筛，或在首页一键切换 2026 典型行业案例体验预置流水审阅。
            </p>
          </div>
          <Button asChild variant="outline" className="shrink-0 gap-2 border-brand-200 text-brand hover:bg-brand-soft">
            <Link to="/upload">
              <UploadCloud className="size-4" />
              导入银行/平台流水
            </Link>
          </Button>
        </div>
      </section>
    );
  }

  const { summary, fourDimReconciliation: recon } = record.result;
  const maxReconCents = Math.max(
    1,
    recon.accountingRevenueCents ?? 0,
    recon.invoicedRevenueCents ?? 0,
    recon.declaredRevenueCents,
    recon.operatingInflowCents,
    recon.platformReportedRevenueCents ?? 0,
  );

  const reconBars = [
    {
      label: '账载营业收入',
      cents: recon.accountingRevenueCents ?? 0,
      note: '财务报表口径',
      barClass: 'bg-brand',
    },
    {
      label: '增值税开票金额',
      cents: recon.invoicedRevenueCents ?? 0,
      note: '发票系统口径',
      barClass: 'bg-brand-2',
    },
    {
      label: '纳税申报销售额（基准）',
      cents: recon.declaredRevenueCents,
      note: '增值税申报表口径',
      barClass: 'bg-slate-600',
    },
    {
      label: '银行/平台经营性流入',
      cents: recon.operatingInflowCents,
      note:
        recon.platformInflowCents > 0
          ? `含平台/微信/支付宝回款 ${formatCentsToWanString(recon.platformInflowCents)} 万元`
          : '对公银行经营收款净额',
      barClass: recon.triggered ? 'bg-status-risk' : 'bg-emerald-600',
    },
  ];

  const excludedNonOperatingCents =
    recon.excludedInternalTransferCents +
    recon.excludedLoanAndFinancingCents +
    recon.excludedRefundCents +
    recon.excludedGovSubsidyCents;

  return (
    <section
      id="cashflow-audit"
      aria-label={sectionTitle}
      className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-14px_rgba(15,23,42,0.16)]"
    >
      {/* ===== 顶部标题与隐私合规徽章 ===== */}
      <div
        className={cn(
          'flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4 md:px-6',
          'border-l-4',
          summary.findingCount === 0
            ? 'border-l-status-ok'
            : summary.highFindingCount > 0
              ? 'border-l-status-risk'
              : 'border-l-status-warn',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white">
              <FileSpreadsheet className="size-3.5" />
              {viewMode === 'firm' ? '底稿 B-1 & C-1 · 流水初筛引擎' : '银行与第三方支付流水自查'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <ShieldCheck className="size-3" />
              纯浏览器本地扫描 · 原始流水永不外发 AI
            </span>
            {incognitoMode && (
              <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-[11px] font-medium text-purple-700">
                <EyeOff className="size-3" />
                无痕内存态
              </span>
            )}
            {record.fileName && (
              <span className="truncate rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] text-slate-600">
                样本源：{record.fileName}
              </span>
            )}
          </div>
          <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">{sectionTitle}</h2>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">{sectionSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="ts-tabular flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs">
            <span className="text-slate-500">
              已扫描 <strong className="text-slate-900">{summary.transactionCount} 笔</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">
              命中规则{' '}
              <strong className={summary.findingCount > 0 ? 'text-status-risk' : 'text-status-ok'}>
                {summary.findingCount} / 4 项
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">
              待抽凭 <strong className="text-slate-900">{summary.flaggedSampleCount} 笔</strong>
            </span>
          </div>
          <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 border-slate-200 text-xs">
            <Link to="/upload">
              <UploadCloud className="size-3.5 text-brand-2" />
              更新流水
            </Link>
          </Button>
        </div>
      </div>

      <div className="space-y-6 p-5 md:p-6">
        {/* ===== 模块一：账 / 票 / 税 / 流水四维勾稽对比条（B-1） ===== */}
        <div className="rounded-xl border border-slate-200/85 bg-slate-50/60 p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {viewMode === 'firm' && (
                <span className="ts-tabular rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  底稿 B-1 · WP-CF-01
                </span>
              )}
              <h3 className="text-sm font-semibold text-slate-900">
                账载收入 / 开票金额 / 申报销售额 / 经营性流水 四维勾稽对比
              </h3>
            </div>
            <span
              className={cn(
                'ts-tabular inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                recon.triggered
                  ? 'border-status-risk-line bg-status-risk-soft text-status-risk'
                  : 'border-status-ok-line bg-status-ok-soft text-status-ok',
              )}
            >
              {recon.triggered ? (
                <>
                  <ShieldAlert className="size-3.5" />
                  经营流入超申报 +{formatCentsToWanString(Math.max(recon.gapCents, recon.platformGapCents))} 万元（
                  {formatBpsSignedPct(recon.gapRatioBps)}）
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5" />
                  经营流入与纳税申报口径勾稽正常
                </>
              )}
            </span>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {reconBars.map((bar) => {
              const widthPct = bar.cents <= 0 ? 2 : Math.max(4, Math.min(100, (bar.cents / maxReconCents) * 100));
              return (
                <div key={bar.label} className="rounded-lg border border-slate-200/75 bg-white p-3">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800">{bar.label}</span>
                    <span className="ts-tabular font-bold text-slate-900">
                      {formatCentsToWanString(bar.cents)} 万元
                      <span className="ml-1 font-normal text-slate-400">
                        （¥{formatCentsToYuan(bar.cents)}）
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className={cn('h-full rounded-full transition-[width] duration-200', bar.barClass)}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">{bar.note}</p>
                </div>
              );
            })}
          </div>

          {/* 非经营性流入剔除说明条 */}
          <div className="ts-tabular mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-slate-200/70 bg-white px-3 py-2 text-[11px] text-slate-600">
            <span>
              流水总流入：<strong className="text-slate-900">{formatCentsToWanString(recon.grossInflowCents)} 万元</strong>
            </span>
            <span>
              已自动剔除非经营性流入：<strong className="text-brand">{formatCentsToWanString(excludedNonOperatingCents)} 万元</strong>
              （内部调拨 {formatCentsToWanString(recon.excludedInternalTransferCents)} 万 · 借款融资{' '}
              {formatCentsToWanString(recon.excludedLoanAndFinancingCents)} 万 · 退货退款{' '}
              {formatCentsToWanString(recon.excludedRefundCents)} 万 · 政府专项补助{' '}
              {formatCentsToWanString(recon.excludedGovSubsidyCents)} 万）
            </span>
            {recon.platformReportedRevenueCents !== null && recon.platformReportedRevenueCents > 0 && (
              <span className="font-medium text-brand-2">
                810号令平台直报流水：{formatCentsToWanString(recon.platformReportedRevenueCents)} 万元
              </span>
            )}
          </div>
        </div>

        {/* ===== 模块二：4 张确定性规则初筛卡（挂载 PrcLawBasisList 中国四法依据与底稿索引 WP-CF-01~04） ===== */}
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Scale className="size-4 text-brand-2" />
              {viewMode === 'firm' ? '4 项实质性流水初筛规则与国内四法底稿索引' : '4 项核心流水风险排查与现行法规提示'}
            </h3>
            {summary.totalTaxExposureCents > 0 && (
              <span className="ts-tabular rounded-full border border-status-risk-line bg-status-risk-soft px-3 py-0.5 text-xs font-semibold text-status-risk">
                测算潜在个税代扣敞口：{formatCentsToWanString(summary.totalTaxExposureCents)} 万元
              </span>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {CASHFLOW_RULE_CATALOG.map((catalog) => {
              const finding = findingsByRule.get(catalog.ruleId);
              const cardTitle = viewMode === 'firm' ? catalog.firmTitle : catalog.enterpriseTitle;
              const guidanceList = finding
                ? viewMode === 'firm'
                  ? finding.auditProcedures
                  : finding.enterpriseAdvice
                : [];

              return (
                <article
                  key={catalog.ruleId}
                  className={cn(
                    'flex flex-col justify-between rounded-xl border p-4 transition-shadow hover:shadow-sm',
                    finding
                      ? finding.level === 'high'
                        ? 'border-status-risk-line/85 bg-white border-l-4 border-l-status-risk'
                        : 'border-status-warn-line/85 bg-white border-l-4 border-l-status-warn'
                      : 'border-slate-200/80 bg-slate-50/45 border-l-4 border-l-status-ok',
                  )}
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="ts-tabular rounded bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                            {catalog.workingPaperCode}
                          </span>
                          <span className="ts-tabular text-[11px] font-medium text-slate-400">
                            {catalog.ruleId}
                          </span>
                        </div>
                        <h4 className="mt-1.5 text-sm font-bold text-slate-900">{cardTitle}</h4>
                      </div>

                      {finding ? (
                        <RiskBadge level={finding.level} size="sm" />
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-status-ok-line bg-status-ok-soft px-2.5 py-0.5 text-[11px] font-semibold text-status-ok">
                          <CheckCircle2 className="size-3" />
                          未见异常
                        </span>
                      )}
                    </div>

                    {finding ? (
                      <>
                        <p className="mt-2.5 text-xs leading-5 text-slate-700">{finding.description}</p>

                        {/* 量化指标与潜在补税额 */}
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <span className="ts-tabular rounded-md border border-brand-100 bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
                            涉及金额：{formatCentsToWanString(finding.amountCents)} 万元
                          </span>
                          {typeof finding.estimatedTaxExposureCents === 'number' &&
                            finding.estimatedTaxExposureCents > 0 && (
                              <span className="ts-tabular rounded-md border border-status-risk-line bg-status-risk-soft px-2 py-0.5 text-[11px] font-bold text-status-risk">
                                潜在 20% 视同分红个税：{formatCentsToWanString(finding.estimatedTaxExposureCents)} 万元
                              </span>
                            )}
                          {finding.metrics.map((metric) => (
                            <span
                              key={`${metric.label}-${metric.value}`}
                              className="ts-tabular rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600"
                            >
                              {metric.label}：<strong className="text-slate-800">{metric.value}</strong>
                            </span>
                          ))}
                        </div>

                        {/* 双视图核查程序 / 整改建议 */}
                        {guidanceList.length > 0 && (
                          <div className="mt-3 rounded-lg border border-slate-200/75 bg-slate-50/75 p-2.5">
                            <p className="text-[11px] font-semibold text-slate-800">
                              {viewMode === 'firm' ? '建议实质性审计程序：' : '企业合规自查建议：'}
                            </p>
                            <ul className="mt-1 space-y-1 text-[11px] leading-4.5 text-slate-600">
                              {guidanceList.map((item) => (
                                <li key={item} className="flex items-start gap-1.5">
                                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-brand-2" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="mt-2.5 text-xs leading-5 text-slate-600">
                        {viewMode === 'firm' ? catalog.clearFirmSummary : catalog.clearEnterpriseSummary}
                      </p>
                    )}
                  </div>

                  {/* 挂载 M2 PrcLawBasisList（四法徽章、文号、施行日期与适用边界） */}
                  <div className="mt-3 border-t border-slate-200/70 pt-2">
                    <PrcLawBasisList
                      policies={finding?.policyReferences ?? catalog.policyReferences}
                      compact
                      defaultExpandFirst={false}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* ===== 模块三：可按规则筛选的「待抽凭异常流水样本表」（C-1） ===== */}
        <div className="rounded-xl border border-slate-200/85 bg-white p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {viewMode === 'firm' && (
                  <span className="ts-tabular rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                    底稿 C-1 · 实质性抽凭样本清单
                  </span>
                )}
                <h3 className="text-sm font-semibold text-slate-900">
                  {viewMode === 'firm' ? '待抽凭异常流水样本表' : '待核实异常收付款明细清单'}
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                支持按触发规则筛选；已自动排除正常员工工资薪酬、社保公积金、差旅报销及政府专项补贴，避免无效抽凭干扰。
              </p>
            </div>

            {/* 右上角：脱敏导出开关 + 快捷导出 C-1 抽凭底稿按钮 + 规则筛选按钮组 */}
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 transition-colors hover:border-brand-200">
                  <input
                    type="checkbox"
                    checked={desensitizeExport}
                    onChange={(e) => setDesensitizeExport(e.target.checked)}
                    className="ts-focus-ring size-3.5 rounded accent-[#1a365d]"
                  />
                  <span>脱敏导出（替换为匿名代号）</span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleQuickExportWorkpaper}
                  disabled={exportingXlsx}
                  className="h-7 gap-1.5 bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  {exportingXlsx ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  {exportingXlsx ? '生成中…' : '导出 C-1 抽凭底稿（.xlsx）'}
                </Button>
              </div>

              <div role="group" aria-label="按流水初筛规则筛选样本" className="flex flex-wrap items-center gap-1.5">
                <Filter className="mr-1 size-3.5 text-slate-400" />
                {[
                  { key: 'ALL' as const, label: `全部 (${record.result.flaggedSamples.length})` },
                  ...CASHFLOW_RULE_CATALOG.map((cat) => {
                    const count = record.result.flaggedSamples.filter((s) => s.ruleId === cat.ruleId).length;
                    return {
                      key: cat.ruleId,
                      label: `${cat.workingPaperCode} (${count})`,
                    };
                  }),
                ].map((tab) => {
                  const active = selectedRuleFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedRuleFilter(tab.key)}
                      className={cn(
                        'ts-focus-ring ts-tabular rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                        active
                          ? 'border-brand bg-brand text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-brand-200 hover:text-brand',
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {record.result.flaggedSamples.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-status-ok-line bg-status-ok-soft/45 px-4 py-8 text-center">
              <CheckCircle2 className="size-8 text-status-ok" />
              <p className="mt-2.5 text-sm font-semibold text-slate-900">
                4 项流水初筛规则全部通过，零异常抽凭样本
              </p>
              <p className="mt-1 max-w-xl text-xs leading-5 text-slate-600">
                本次共本地核验 {summary.transactionCount} 笔流水（总流入 {formatCentsToWanString(summary.totalInflowCents)}{' '}
                万元，总流出 {formatCentsToWanString(summary.totalOutflowCents)}{' '}
                万元），正常研发/经营回款、工资社保、差旅报销及政府专项补贴均已精准识别，未触发任何误报。
              </p>
            </div>
          ) : filteredSamples.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs text-slate-500">
              当前所选规则（{selectedRuleFilter}）下无异常抽凭样本，可切换至“全部”或其他规则查看。
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                    <th className="px-3 py-2.5 font-semibold">样本号 / 底稿索引</th>
                    <th className="px-3 py-2.5 font-semibold">日期 / 渠道</th>
                    <th className="px-3 py-2.5 font-semibold">对方户名</th>
                    <th className="px-3 py-2.5 font-semibold">方向 / 金额（元）</th>
                    <th className="px-3 py-2.5 font-semibold">原始摘要</th>
                    <th className="px-3 py-2.5 font-semibold">
                      {viewMode === 'firm' ? '触发原因与建议核查程序' : '预警原因与合规核实建议'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSamples.map((sample) => (
                    <tr
                      key={sample.sampleId}
                      className="border-b border-slate-100 align-top transition-colors last:border-0 hover:bg-brand-soft/35"
                    >
                      <td className="ts-tabular px-3 py-2.5 whitespace-nowrap">
                        <span className="font-bold text-slate-900">{sample.sampleId}</span>
                        <span className="ml-1.5 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          {sample.workingPaperCode}
                        </span>
                        <p className="mt-0.5 text-[10px] text-slate-400">原表第 {sample.rowIndex} 行</p>
                      </td>
                      <td className="ts-tabular px-3 py-2.5 whitespace-nowrap text-slate-700">
                        <div className="font-medium">{sample.date}</div>
                        <span className="text-[10px] text-slate-400">{CHANNEL_LABELS[sample.channel]}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{sample.counterpartyName || '（未注明户名）'}</div>
                        <span className="text-[10px] text-slate-400">
                          {sample.counterpartyKind === 'person'
                            ? '自然人账户'
                            : sample.counterpartyKind === 'enterprise'
                              ? '企业/平台主体'
                              : '待核实主体'}
                        </span>
                      </td>
                      <td className="ts-tabular px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                            sample.direction === 'inflow'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700',
                          )}
                        >
                          {sample.direction === 'inflow' ? (
                            <>
                              <ArrowDownLeft className="size-3" />
                              流入
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="size-3" />
                              流出
                            </>
                          )}
                        </span>
                        <div className="mt-1 font-bold text-slate-900">¥{formatCentsToYuan(sample.amountCents)}</div>
                      </td>
                      <td className="max-w-[190px] px-3 py-2.5 text-slate-600">{sample.summary || '—'}</td>
                      <td className="max-w-[270px] px-3 py-2.5 leading-5">
                        <p className="font-medium text-slate-800">{sample.reason}</p>
                        <p className="mt-0.5 text-[11px] text-brand-2">{sample.suggestedProcedure}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {record.isSampleTruncated && (
            <p className="mt-3 text-[11px] text-slate-500">
              注：为严守浏览器 5MB 存储边界且不落盘原始流水，页面刷新后本地缓存最多保留前{' '}
              {record.persistedSampleCap} 条高优抽凭样本（本次共命中 {summary.flaggedSampleCount}{' '}
              条）；重新导入流水文件即可在当前会话内存中检视全量样本。
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
