import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileCheck2,
  FileCode2,
  FileDown,
  FileSpreadsheet,
  FolderCheck,
  Hash,
  Loader2,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import DesensitizedPayloadModal from '@/components/DesensitizedPayloadModal';
import {
  AIAttribution,
  ComplianceNote,
  EmptyReport,
  formatMoney,
  HealthScoreDial,
  MetaItem,
  PageTitle,
  RiskBadge,
  scoreTone,
  SectionCard,
  StatCard,
} from '@/components/TaxShieldPrimitives';
import AISourceBadge from '@/components/AISourceBadge';
import PrcLawBasisList from '@/components/PrcLawBasisList';
import { generateRemediationPlan, getOnlineBrandName } from '@/modules/ai';
import { buildProfileDesensitizerContext } from '@/modules/domain/demo-data';
import type { RiskRecord, TaxHealthReport } from '@/modules/domain/types';
import type { ChecklistItem, RectificationPlan } from '@/modules/rectification';
import {
  loadCashflowAudit,
  loadChecklists,
  loadRectificationPlans,
  loadReport,
  loadReportById,
  loadUploads,
  saveRectificationPlan,
  toggleChecklistItem,
} from '@/lib/taxshield-store';
import { compareReports, formatHealthScoreDelta, formatSignedMoneyDelta } from '@/modules/report/report-diff';
import { downloadAuditWorkpaperXlsx } from '@/modules/report/workpaper-xlsx';
import { usePdfExport } from '@/hooks/use-pdf-export';
import TaxHealthReportDocument from '@/pages/ReportPage/components/TaxHealthReportDocument';
import {
  getOutboundAIPayload,
  prepareRiskAIPayload,
  setDesensitizerContext,
  type OutboundAIPayloadRecord,
} from '@/modules/privacy';
import { getWorkingPaperMeta } from '@/modules/workbench/terminology';
import { useWorkbench } from '@/modules/workbench/workbench-context';

function rectificationStatusLabel(status: RectificationPlan['status']) {
  return status === 'pending' ? '待整改' : status === 'in-progress' ? '整改中' : '已完成';
}

function rectificationStatusTone(status: RectificationPlan['status']) {
  return status === 'completed'
    ? 'bg-status-ok-soft text-status-ok border-status-ok-line'
    : status === 'in-progress'
      ? 'bg-status-warn-soft text-status-warn border-status-warn-line'
      : 'bg-slate-100 text-slate-600 border-slate-200';
}

function RiskRadarChart({ risks }: { risks: RiskRecord[] }) {
  if (risks.length < 3) return <p className="py-8 text-center text-sm leading-6 text-slate-400">风险项少于 3 类，暂不展示风险画像雷达图。</p>;
  const n = risks.length;
  const cx = 140, cy = 140, R = 104;
  const angle = (i: number) => (Math.PI * 2 * i) / n - Math.PI / 2;
  const point = (i: number, r: number) => ({ x: cx + r * Math.cos(angle(i)), y: cy + r * Math.sin(angle(i)) });
  const polygon = (pts: Array<{ x: number; y: number }>) => pts.map((p) => `${p.x},${p.y}`).join(' ');
  const value = (risk: RiskRecord) => Math.max(6, Math.round(risk.probability * risk.severity * 100));
  const valuePoints = risks.map((_, i) => point(i, (R * value(risks[i])) / 100));
  return (
    <svg viewBox="0 0 280 280" className="mx-auto w-full max-w-[300px]" role="img" aria-label="风险画像雷达图">
      {[0.25, 0.5, 0.75, 1].map((level) => <polygon key={level} points={polygon(risks.map((_, i) => point(i, R * level)))} fill="none" stroke="#e2e8f0" />)}
      {risks.map((_, i) => <line key={i} x1={cx} y1={cy} x2={point(i, R).x} y2={point(i, R).y} stroke="#e2e8f0" />)}
      <polygon points={polygon(valuePoints)} fill="#2563eb" fillOpacity="0.18" stroke="#2563eb" strokeWidth="2" />
      {valuePoints.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3" fill="#2563eb" />)}
      {risks.map((risk, i) => { const p = point(i, R + 20); return <text key={risk.id} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="middle" fill="#64748b" style={{ fontSize: 10 }}>{risk.category}</text>; })}
    </svg>
  );
}

function RectificationCard({ plan, checklist, onToggle }: { plan: RectificationPlan; checklist: ChecklistItem[]; onToggle: (id: string) => void }) {
  const doneCount = checklist.filter((item) => item.done).length;
  const progress = checklist.length ? Math.round((doneCount / checklist.length) * 100) : 0;

  return (
    <section className="mt-5 rounded-2xl border border-status-ok-line bg-status-ok-soft/60 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-brand">
          <span className="ts-gradient-ai flex size-6 items-center justify-center rounded-lg text-white">
            <CheckCircle2 className="size-3.5" />
          </span>
          {plan.provider === 'qwen' ? 'AI 整改方案' : '整改方案（离线模板）'}
        </h4>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${rectificationStatusTone(plan.status)}`}>
          {rectificationStatusLabel(plan.status)}
        </span>
      </div>

      <AISourceBadge
        provider={plan.provider}
        model={plan.model}
        generatedAt={plan.generatedAt}
        fallbackReason={plan.fallbackReason}
        kind="plan"
        className="mt-2.5"
      />

      <p className="mt-3.5 text-sm leading-6 text-slate-700">{plan.summary}</p>

      <div className="mt-4">
        <AIAttribution
          variant="block"
          text={
            plan.provider === 'qwen'
              ? '整改方案基于规则引擎输出的风险记录与本地政策库生成，AI 不参与风险定级。'
              : '当前为固定模板整改方案（Mock 离线备用），未经大模型生成；AI 不参与风险定级。'
          }
        />
      </div>

      {/* 整改步骤 */}
      <div className="mt-4">
        <p className="text-sm font-medium text-slate-900">整改步骤</p>
        <ol className="mt-2.5 space-y-2">
          {plan.steps.map((step, index) => (
            <li key={step} className="flex gap-3 rounded-xl border border-white bg-white/80 p-3">
              <span className="ts-tabular flex size-5 shrink-0 items-center justify-center rounded-md bg-status-ok text-[11px] font-semibold text-white">
                {index + 1}
              </span>
              <span className="text-sm leading-6 text-slate-700">{step}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {/* Checklist */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-slate-900">整改任务清单（Checklist）</p>
            <span className="ts-tabular text-xs text-slate-500">{doneCount}/{checklist.length} 已完成</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white">
            <div className="h-full rounded-full bg-status-ok transition-all duration-300" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-3 space-y-2">
            {checklist.map((item) => (
              <label
                key={item.id}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm leading-6 transition-colors ${
                  item.done
                    ? 'border-status-ok-line bg-status-ok-soft text-slate-400'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-status-ok-line hover:bg-status-ok-soft/40'
                }`}
              >
                <input
                  aria-label={item.content}
                  type="checkbox"
                  checked={item.done}
                  onChange={() => onToggle(item.id)}
                  className="ts-focus-ring mt-0.5 size-4 shrink-0 accent-[#15803d]"
                />
                <span className={item.done ? 'line-through' : ''}>{item.content}</span>
              </label>
            ))}
            {checklist.length === 0 && <p className="text-xs leading-5 text-slate-400">尚未生成 Checklist 项。</p>}
          </div>
        </div>

        {/* 材料与注意事项 */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
            <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <FolderCheck className="size-3.5 text-brand-2" />
              所需材料
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {plan.requiredMaterials.map((material) => (
                <span key={material} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{material}</span>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
            <p className="text-sm font-medium text-slate-900">注意事项</p>
            <ul className="mt-2.5 space-y-2">
              {plan.precautions.map((item) => (
                <li key={item} className="flex gap-2 text-sm leading-6 text-slate-600">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-status-warn" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function ReportPage() {
  const { viewMode, terms, desensitizeEnabled, setDesensitizeEnabled, dataRevision } = useWorkbench();
  const [report, setReport] = useState<TaxHealthReport | null>(() => loadReport());
  const [plans, setPlans] = useState<RectificationPlan[]>(() => report ? loadRectificationPlans(report.reportId) : []);
  const [checklists, setChecklists] = useState<ChecklistItem[]>(() => report ? loadChecklists(report.reportId) : []);
  const [generatingRiskId, setGeneratingRiskId] = useState<string | null>(null);
  const [payloadModalOpen, setPayloadModalOpen] = useState(false);
  const [inspectedRecord, setInspectedRecord] = useState<OutboundAIPayloadRecord | null>(null);
  // M5 Excel 审计底稿脱敏导出选项（默认关闭，方便事务所本地保存真实底稿；勾选后替换为匿名代号）
  const [desensitizeXlsxExport, setDesensitizeXlsxExport] = useState(false);
  const [isExportingXlsx, setIsExportingXlsx] = useState(false);

  useEffect(() => {
    const currentReport = loadReport();
    setReport(currentReport);
    setPlans(currentReport ? loadRectificationPlans(currentReport.reportId) : []);
    setChecklists(currentReport ? loadChecklists(currentReport.reportId) : []);
  }, [dataRevision]);

  useEffect(() => {
    if (report?.profile) {
      setDesensitizerContext(buildProfileDesensitizerContext(report.profile));
    }
  }, [report?.profile]);

  function openRemediationPayloadInspector(risk: RiskRecord) {
    if (!report) return;
    const entityContext = buildProfileDesensitizerContext(report.profile);
    setDesensitizerContext(entityContext);
    const sent = getOutboundAIPayload(`remediation:${report.reportId}:${risk.id}`);
    if (sent && sent.desensitized === desensitizeEnabled) {
      setInspectedRecord(sent);
    } else {
      const preview = prepareRiskAIPayload('remediation', report.reportId, risk, {
        desensitize: desensitizeEnabled,
        context: entityContext,
      });
      setInspectedRecord({
        key: `remediation:${report.reportId}:${risk.id}`,
        task: 'remediation',
        endpoint: 'POST /.netlify/functions/qwen-explain',
        sentAt: new Date().toISOString(),
        isPreview: true,
        desensitized: preview.desensitized,
        replacedCount: preview.replacedCount,
        payload: preview.payload as unknown as Record<string, unknown>,
      });
    }
    setPayloadModalOpen(true);
  }

  function refreshRectificationState() {
    const currentReport = loadReport();
    setReport(currentReport);
    setPlans(currentReport ? loadRectificationPlans(currentReport.reportId) : []);
    setChecklists(currentReport ? loadChecklists(currentReport.reportId) : []);
  }

  async function handleGeneratePlan(risk: RiskRecord) {
    if (!report) return;
    setGeneratingRiskId(risk.id);
    try {
      setDesensitizerContext(buildProfileDesensitizerContext(report.profile));
      const plan = await generateRemediationPlan(risk, report.reportId);
      saveRectificationPlan(plan);
      refreshRectificationState();
    } finally {
      setGeneratingRiskId(null);
    }
  }

  function handleToggleChecklist(itemId: string) {
    toggleChecklistItem(itemId);
    refreshRectificationState();
  }

  const { exportPdf, isGenerating, portal } = usePdfExport();
  const [exportError, setExportError] = useState<string | null>(null);

  const recheck = useMemo(() => {
    if (!report) return undefined;
    const previousId = report.recheckOfReportId ?? report.previousReportId;
    if (!previousId) return undefined;
    const previous = loadReportById(previousId);
    if (!previous) return undefined;
    return { previous, diff: compareReports(previous, report) };
  }, [report]);

  async function handleExportPdf() {
    if (!report) return;
    setExportError(null);
    try {
      await exportPdf(() => (
        <TaxHealthReportDocument report={report} plans={plans} checklists={checklists} recheck={recheck} viewMode={viewMode} />
      ));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'PDF 生成失败，请稍后重试。');
    }
  }

  async function handleExportWorkpaperXlsx() {
    if (!report) return;
    setExportError(null);
    setIsExportingXlsx(true);
    try {
      const storedCashflow = loadCashflowAudit();
      const matchedCashflow =
        storedCashflow && storedCashflow.profileId === report.profile.id ? storedCashflow : null;
      const { fileName } = await downloadAuditWorkpaperXlsx(
        {
          report,
          cashflowRecord: matchedCashflow,
          plans,
          checklists,
          uploads: loadUploads(),
        },
        {
          desensitize: desensitizeXlsxExport,
          viewMode,
        },
      );
      toast.success(
        `已导出 4-Sheet 标准底稿「${fileName}」（${
          desensitizeXlsxExport ? '脱敏归档版' : '本地内部原名版'
        } · 纯本地生成，未经过服务器）`,
      );
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Excel 底稿生成失败，请稍后重试。');
    } finally {
      setIsExportingXlsx(false);
    }
  }

  if (!report) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-10">
        <PageTitle eyebrow="AI Tax Report" title="企业税务健康体检报告" description="请先完成一次检测以生成报告。" />
        <div className="mt-7">
          <EmptyReport action={<Button asChild className="gap-2 bg-brand hover:bg-brand-600"><Link to="/upload">前往数据上传</Link></Button>} />
        </div>
      </main>
    );
  }

  const completedRisks = Object.values(report.remediationStatus ?? {}).filter((s) => s === 'completed').length;
  const totalRisks = report.risks.length;
  const doneChecklist = checklists.filter((item) => item.done).length;
  const pbcTotalCount = 8;
  const pbcMissingCount = Math.min(pbcTotalCount, report.dataInsufficiencies?.length ?? 0);
  const pbcReadyCount = pbcTotalCount - pbcMissingCount;
  const workingPaperMasterCode = `WP-${report.reportId.slice(-8).toUpperCase()}`;
  const explanationList = Object.values(report.aiExplanationSnapshot ?? {});
  const onlineExplanations = explanationList.filter((item) => item.provider === 'qwen');
  const onlineExplanationCount = onlineExplanations.length;
  const mockExplanationCount = explanationList.length - onlineExplanationCount;
  const onlineBrands = new Set(onlineExplanations.map((item) => getOnlineBrandName(item.model)));
  const singleOnlineBrand = onlineExplanationCount > 0 && onlineBrands.size === 1 ? [...onlineBrands][0] : null;
  const onlineExplanationPrefix =
    singleOnlineBrand === 'DeepSeek'
      ? 'DeepSeek 在线解释'
      : singleOnlineBrand === 'Qwen'
        ? 'Qwen 在线解释'
        : '在线大模型解释';
  const onlineShortLabel =
    singleOnlineBrand === 'DeepSeek' ? 'DeepSeek' : singleOnlineBrand === 'Qwen' ? 'Qwen' : '在线';
  const createdAtText = new Date(report.createdAt).toLocaleString('zh-CN', { hour12: false });

  return (
    <main className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 md:px-6 md:py-10">
      <PageTitle
        eyebrow={terms.report.eyebrow}
        title={terms.report.pageTitle}
        description={`${report.profile.name} · 本报告由确定性规则引擎自动判定结论，AI 在本地脱敏后提供解释、政策溯源与核查/整改建议。`}
        action={
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                onClick={handleExportWorkpaperXlsx}
                disabled={isExportingXlsx}
                className="gap-2 bg-emerald-700 text-white shadow-md hover:bg-emerald-800"
              >
                {isExportingXlsx ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="size-4" />
                )}
                {isExportingXlsx
                  ? '正在生成底稿…'
                  : viewMode === 'firm'
                    ? '一键导出 Excel 审计底稿（.xlsx）'
                    : '导出所企对接 PBC 与底稿包（.xlsx）'}
              </Button>
              <Button
                onClick={handleExportPdf}
                disabled={isGenerating}
                variant="outline"
                className="gap-2 border-brand-200 bg-white text-brand shadow-sm hover:bg-brand-soft"
              >
                {isGenerating ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
                {isGenerating ? '正在生成…' : viewMode === 'firm' ? '导出审计底稿 PDF' : '导出 PDF 报告'}
              </Button>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 shadow-2xs transition-colors hover:border-brand-200">
              <input
                type="checkbox"
                checked={desensitizeXlsxExport}
                onChange={(e) => setDesensitizeXlsxExport(e.target.checked)}
                className="ts-focus-ring size-3.5 rounded accent-[#1a365d]"
              />
              <span>脱敏导出（替换为匿名代号，适合外部演示/脱敏归档）</span>
            </label>
          </div>
        }
      />
      {exportError && (
        <p role="alert" className="rounded-xl border border-status-risk-line bg-status-risk-soft px-4 py-3 text-sm leading-6 text-status-risk">{exportError}</p>
      )}
      {portal}

      {/* ===== 报告头：编号 / 企业信息 / 生成时间 / 健康指数 ===== */}
      <section className="ts-gradient-brand relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_20px_50px_-24px_rgba(26,54,93,0.7)] md:p-7">
        <div className="ts-grid-texture pointer-events-none absolute inset-0 opacity-[0.06]" />
        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs tracking-[0.16em] text-blue-200 uppercase">
              {viewMode === 'firm' ? `Audit Working Paper · ${workingPaperMasterCode}` : 'Enterprise Tax Health Report'}
            </p>
            <h2 className="mt-2 text-xl leading-8 font-semibold">{terms.report.heroTitle}</h2>
            <p className="mt-1.5 flex items-center gap-2 text-base font-medium text-white">
              <Building2 className="size-4 shrink-0 text-blue-200" />
              <span className="truncate">{report.profile.name}</span>
            </p>

            <div className="mt-4 grid gap-x-6 gap-y-3 border-t border-white/15 pt-4 sm:grid-cols-2">
              <p className="flex items-center gap-2 text-xs text-blue-100">
                <Hash className="size-3.5 shrink-0 text-blue-200" />
                报告编号：<span className="ts-tabular min-w-0 break-all font-medium text-white">{report.reportId}</span>
              </p>
              <p className="flex items-center gap-2 text-xs text-blue-100">
                <CalendarClock className="size-3.5 shrink-0 text-blue-200" />
                生成时间：<span className="ts-tabular font-medium text-white">{createdAtText}</span>
              </p>
              <p className="flex items-center gap-2 text-xs text-blue-100">
                <Database className="size-3.5 shrink-0 text-blue-200" />
                数据来源：<span className="font-medium text-white">{report.dataSource === 'uploaded' ? '企业上传数据' : '内置演示数据'}</span>
              </p>
              <p className="flex items-center gap-2 text-xs text-blue-100">
                <ClipboardCheck className="size-3.5 shrink-0 text-blue-200" />
                引擎版本：<span className="ts-tabular font-medium text-white">{report.engineVersion}</span>
                <span className="text-blue-200">/ 规则 {report.ruleVersion}</span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-5 rounded-2xl border border-white/15 bg-white/[0.07] px-5 py-5 backdrop-blur-sm">
            <HealthScoreDial score={report.healthIndex} variant="dark" size={132} />
            <div className="space-y-3.5">
              <div>
                <p className="text-[11px] text-blue-200">总体等级</p>
                <p className="mt-1.5"><RiskBadge level={report.overallLevel} size="sm" /></p>
              </div>
              <div>
                <p className="text-[11px] text-blue-200">影响金额</p>
                <p className="ts-tabular mt-1 text-lg font-semibold">{formatMoney(report.totalImpactAmount)}</p>
              </div>
              <div>
                <p className="text-[11px] text-blue-200">风险事项</p>
                <p className="ts-tabular mt-1 text-lg font-semibold">{report.risks.length} 项</p>
              </div>
            </div>
          </div>
        </div>

        {/* AI 辅助分析标识 */}
        <div className="relative z-10 mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-white/15 pt-4 text-xs text-blue-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 font-medium text-white ring-1 ring-white/20">
            <Sparkles className="size-3.5" />
            AI 辅助分析
          </span>
          <span>风险结论由规则引擎判定 · AI 负责解释与整改建议 · 政策依据来自本地知识库</span>
          <span className="text-blue-200">
            {explanationList.length > 0
              ? `含${onlineExplanationPrefix} ${onlineExplanationCount} 条 · Mock 离线备用 ${mockExplanationCount} 条`
              : '本报告暂未生成风险解释'}
          </span>
        </div>
      </section>

      <section aria-label="风险管理闭环" className="rounded-2xl border border-slate-200 bg-white p-5">
        <ol className="grid gap-4 sm:grid-cols-4">
          {[
            ['风险发现', `${report.risks.length} 项规则检测结果`],
            ['AI解释', '基于风险证据辅助解读'],
            ['整改执行', '方案、材料与任务清单'],
            ['复检验证', recheck ? '已生成前后对比' : '修改数据后重新检测'],
          ].map(([title, detail], index) => (
            <li key={title} className="flex items-start gap-3">
              <span className="ts-tabular flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-sm font-semibold text-brand-2">{index + 1}</span>
              <div><p className="text-sm font-semibold text-slate-900">{title}{index < 3 && <span aria-hidden="true" className="ml-3 text-slate-300">→</span>}</p><p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p></div>
            </li>
          ))}
        </ol>
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">Checklist 完成仅代表整改流程已执行，不代表风险已解除；健康分与风险结果必须由新数据重新检测产生。</p>
      </section>

      {/* ===== 报告要点统计 ===== */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ShieldCheck} tone={scoreTone(report.healthIndex) === 'good' ? 'good' : scoreTone(report.healthIndex) === 'warn' ? 'warn' : 'bad'} label={terms.report.scoreTileLabel} value={`${report.healthIndex}/100`} detail="规则引擎加权计算" />
        <StatCard icon={ClipboardCheck} label={terms.report.riskTileLabel} value={`${report.risks.length} 项`} detail={viewMode === 'firm' ? `已执行核查 ${completedRisks} 项` : `已完成整改 ${completedRisks} 项`} />
        <StatCard
          icon={CheckCircle2}
          tone={
            viewMode === 'firm'
              ? pbcMissingCount === 0
                ? 'good'
                : 'warn'
              : doneChecklist === checklists.length && checklists.length > 0
                ? 'good'
                : 'default'
          }
          label={viewMode === 'firm' ? 'PBC 资料齐备度' : 'Checklist 进度'}
          value={
            viewMode === 'firm'
              ? `${Math.round((pbcReadyCount / pbcTotalCount) * 100)}% (${pbcReadyCount}/${pbcTotalCount})`
              : checklists.length
                ? `${doneChecklist}/${checklists.length}`
                : '—'
          }
          detail={
            viewMode === 'firm'
              ? pbcMissingCount > 0
                ? `缺 ${pbcMissingCount} 类资料，清单进度 ${doneChecklist}/${checklists.length || 0}`
                : `核心资料域齐备 · 清单 ${doneChecklist}/${checklists.length || 0}`
              : checklists.length
                ? '整改与融资合规准备进度'
                : '尚未生成整改清单'
          }
        />
        <StatCard
          icon={BrainCircuit}
          label="AI 解释覆盖"
          value={`${explanationList.length}/${report.risks.length}`}
          detail={explanationList.length > 0 ? `${onlineShortLabel} ${onlineExplanationCount} · Mock ${mockExplanationCount}` : '尚未生成风险解释'}
        />
      </section>

      {/* ===== 风险画像 + 整改闭环进度 ===== */}
      <section className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <SectionCard title={terms.report.radarCardTitle} icon={ClipboardCheck} description={terms.report.radarCardDesc}>
          <RiskRadarChart risks={report.risks} />
        </SectionCard>

        <SectionCard title={terms.report.progressCardTitle} icon={CheckCircle2} description={terms.report.progressCardDesc}>
          <div className="flex items-end justify-between gap-4">
            <p className="text-sm leading-6 text-slate-500">{terms.report.progressSubLabel}</p>
            <p className="ts-tabular text-2xl font-bold text-slate-900">
              {completedRisks}<span className="text-base font-medium text-slate-400"> / {totalRisks}</span>
            </p>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-status-ok transition-all duration-300" style={{ width: `${totalRisks ? (completedRisks / totalRisks) * 100 : 0}%` }} />
          </div>
          <div className="mt-5 space-y-2">
            {report.risks.map((risk, idx) => {
              const status = report.remediationStatus?.[risk.id] ?? 'pending';
              const label = status === 'completed' ? '已完成' : status === 'in-progress' ? '进行中' : viewMode === 'firm' ? '待核查' : '待整改';
              const tone = status === 'completed' ? 'border-status-ok-line bg-status-ok-soft text-status-ok' : status === 'in-progress' ? 'border-status-warn-line bg-status-warn-soft text-status-warn' : 'border-slate-200 bg-slate-100 text-slate-500';
              const wp = getWorkingPaperMeta(risk.id, idx);
              return (
                <div key={risk.id} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5 text-sm last:border-0">
                  <span className="flex min-w-0 items-center gap-2 truncate text-slate-600">
                    {viewMode === 'firm' && (
                      <span className="ts-tabular shrink-0 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        {wp.code}
                      </span>
                    )}
                    <span className="truncate">{risk.riskName}</span>
                  </span>
                  <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tone}`}>{label}</span>
                </div>
              );
            })}
          </div>
        </SectionCard>
      </section>

      {/* ===== 复检对比（若为复检报告） ===== */}
      {recheck && (
        <SectionCard title="复检对比" icon={Sparkles} description={`对比基准报告：${recheck.previous.reportId}`}>
          <div className="flex flex-wrap items-center justify-center gap-6 rounded-xl border border-slate-200/70 bg-slate-50/70 px-5 py-6">
            <div className="text-center">
              <p className="text-xs text-slate-500">整改前</p>
              <p className="ts-tabular mt-1.5 text-3xl font-bold text-slate-400">{recheck.diff.healthIndexBefore}</p>
            </div>
            <span className="text-2xl text-slate-300">→</span>
            <div className="text-center">
              <p className="text-xs text-slate-500">整改后</p>
              <p className={`ts-tabular mt-1.5 text-3xl font-bold ${recheck.diff.healthIndexDelta < 0 ? 'text-status-risk' : recheck.diff.healthIndexDelta > 0 ? 'text-status-ok' : 'text-slate-700'}`}>{recheck.diff.healthIndexAfter}</p>
            </div>
            <div className={`rounded-xl border px-4 py-2.5 text-center ${recheck.diff.healthIndexDelta < 0 ? 'border-status-risk-line bg-status-risk-soft' : recheck.diff.healthIndexDelta > 0 ? 'border-status-ok-line bg-status-ok-soft' : 'border-slate-200 bg-white'}`}>
              <p className="text-xs text-slate-600">健康指数变化</p>
              <p className={`ts-tabular mt-1 text-xl font-bold ${recheck.diff.healthIndexDelta < 0 ? 'text-status-risk' : recheck.diff.healthIndexDelta > 0 ? 'text-status-ok' : 'text-slate-600'}`}>{formatHealthScoreDelta(recheck.diff.healthIndexDelta)}</p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <MetaItem label="影响金额变化" value={`${formatMoney(recheck.diff.impactAmountBefore)} → ${formatMoney(recheck.diff.impactAmountAfter)}（${formatSignedMoneyDelta(recheck.diff.impactAmountAfter - recheck.diff.impactAmountBefore)}）`} />
            <MetaItem label="已解除风险" value={recheck.diff.resolvedRiskIds.length ? `${recheck.diff.resolvedRiskIds.length} 项` : '无'} />
            <MetaItem label="新增风险" value={recheck.diff.newRiskIds.length ? `${recheck.diff.newRiskIds.length} 项` : '无'} />
          </div>
        </SectionCard>
      )}

      {/* ===== 一、企业画像与数据来源 ===== */}
      <SectionCard title={terms.report.section1Title} icon={Building2}>
        <div className="grid gap-4 text-sm md:grid-cols-3">
          <MetaItem label={viewMode === 'firm' ? '被审计单位名称' : '企业名称'} value={report.profile.name} />
          <MetaItem label="所在地区" value={report.profile.region} />
          <MetaItem label="员工人数" value={`${report.profile.employeeCount} 人`} />
          <MetaItem label="年营业收入" value={formatMoney(report.profile.annualRevenue)} />
          <MetaItem label="纳税人类型" value={report.profile.taxpayerType === 'general' ? '一般纳税人' : '小规模纳税人'} />
          <MetaItem label="高新技术企业" value={report.profile.isHighTechEnterprise ? '是' : '否'} />
          <MetaItem label="财政补贴/科研专项" value={report.profile.hasGovSubsidy ? '涉及（触发《审计法》专项边界提示）' : '不涉及'} />
          <MetaItem label="主要税种" value={report.profile.mainTaxes.join('、')} />
          {viewMode === 'firm' && (
            <>
              <MetaItem label="主底稿索引号" value={workingPaperMasterCode} />
              <MetaItem label="PBC 资料齐备度" value={`${pbcReadyCount}/${pbcTotalCount} 域齐备`} />
            </>
          )}
        </div>
        <div className="mt-4 rounded-xl border border-slate-200/70 bg-slate-50/70 p-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Database className="size-3.5 text-brand-2" />
            数据来源说明
          </p>
          <p className="mt-2 text-xs leading-6 text-slate-500">
            检测范围：财务数据 / 发票数据 / 申报数据 / 月度趋势。
            本次数据来源于{report.dataSource === 'uploaded' ? '企业上传的报表与申报文件' : '系统内置的比赛演示企业数据'}，
            全部指标由规则引擎按 {report.ruleVersion} 规则集计算，AI 不参与数值生成或篡改。
          </p>
        </div>
      </SectionCard>

      {/* ===== 二、风险、证据与整改闭环 ===== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">{terms.report.section2Title}</h2>
          <span className="text-xs text-slate-400">共 {report.risks.length} 项 · 结论由确定性规则引擎判定</span>
        </div>

        {report.risks.map((risk, index) => {
          const plan = plans.find((item) => item.riskId === risk.id);
          const checklist = checklists.filter((item) => item.riskId === risk.id);
          const explanation = report.aiExplanationSnapshot?.[risk.id];
          const isGenerating = generatingRiskId === risk.id;
          return (
            <article key={risk.id} className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_30px_-14px_rgba(15,23,42,0.14)]">
              <div className={`flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-4 ${
                risk.level === 'high' ? 'border-l-4 border-l-status-risk' : risk.level === 'medium' ? 'border-l-4 border-l-status-warn' : 'border-l-4 border-l-status-ok'
              }`}>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-brand-2">
                    <span>风险 {String(index + 1).padStart(2, '0')} · {risk.category}</span>
                    {viewMode === 'firm' && (
                      <span className="ts-tabular rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                        底稿索引 {getWorkingPaperMeta(risk.id, index).code}
                      </span>
                    )}
                  </p>
                  <h3 className="mt-1.5 text-base leading-6 font-semibold text-slate-900">{risk.riskName}</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <RiskBadge level={risk.level} size="sm" />
                  <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${plan?.status === 'completed' ? 'border-status-ok-line bg-status-ok-soft text-status-ok' : 'border-status-warn-line bg-status-warn-soft text-status-warn'}`}>
                    {plan?.status === 'completed' ? '已完成' : plan ? rectificationStatusLabel(plan.status) : '待整改'}
                  </span>
                  <span className="ts-tabular text-sm font-semibold whitespace-nowrap text-slate-900">{formatMoney(risk.impactAmount)}</span>
                </div>
              </div>

              <div className="p-6">
                <div className="grid gap-6 lg:grid-cols-2">
                  {/* 数据证据与风险原因 */}
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                      <FileCheck2 className="size-4 text-brand-2" />
                      数据证据与风险原因
                      <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium tracking-wide text-slate-500 uppercase">规则引擎</span>
                    </p>
                    <p className="mt-2.5 text-sm leading-6 text-slate-600">{risk.reason}</p>
                    <ul className="mt-3 space-y-2">
                      {risk.evidence.map((item) => (
                        <li key={item.label} className="rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-sm leading-6">
                          <span className="text-slate-500">{item.label}：</span>
                          <span className="ts-tabular font-semibold text-slate-900">{item.value}</span>
                          {item.comparison ? <span className="text-slate-400">（{item.comparison}）</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* 中国现行四法法规依据 */}
                  <div>
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
                      <Scale className="size-4 text-brand-2" />
                      中国现行四法依据
                      <span className="ml-1 text-xs font-normal text-slate-400">税法 / 会计法 / 审计准则 / 经济法</span>
                    </p>
                    <PrcLawBasisList policies={risk.policyReferences} compact />
                  </div>
                </div>

                {/* AI 解释（若已生成） */}
                {explanation && (
                  <div className="mt-6 rounded-2xl border border-ai/15 bg-ai-soft/45 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="flex items-center gap-2 text-sm font-semibold text-brand">
                        <span className="ts-gradient-ai flex size-6 items-center justify-center rounded-lg text-white">
                          <BrainCircuit className="size-3.5" />
                        </span>
                        {explanation.provider === 'qwen' ? 'AI 智能解释' : '风险解释（Mock 离线备用）'}
                      </p>
                      {explanation.provider === 'qwen' ? (
                        <AIAttribution confidence={explanation.confidence} />
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-status-warn-line bg-status-warn-soft px-2.5 py-1 text-[11px] font-medium text-status-warn">
                          Mock 离线备用 · 非 AI 生成
                        </span>
                      )}
                    </div>
                    <AISourceBadge
                      provider={explanation.provider}
                      model={explanation.model}
                      generatedAt={explanation.generatedAt}
                      fallbackReason={explanation.fallbackReason}
                      kind="explanation"
                      className="mt-3"
                    />
                    <div className="mt-3 grid gap-3 text-sm leading-6 text-slate-700 md:grid-cols-2">
                      <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                        <p className="text-xs font-semibold text-brand-2">风险是什么</p>
                        <p className="mt-1.5">{explanation.summary}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                        <p className="text-xs font-semibold text-brand-2">为什么产生</p>
                        <p className="mt-1.5">{explanation.reasonAnalysis}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                        <p className="text-xs font-semibold text-brand-2">可能影响</p>
                        <p className="mt-1.5">{explanation.impact}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                        <p className="text-xs font-semibold text-brand-2">建议动作</p>
                        <ul className="mt-1.5 space-y-1">
                          {explanation.suggestion.map((item) => (
                            <li key={item} className="flex gap-2">
                              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-2" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <p className="mt-3 border-t border-slate-200/70 pt-2.5 text-[11px] leading-5 text-slate-500">
                      {explanation.provider === 'qwen' ? 'AI 生成免责声明：' : '离线备用说明：'}{explanation.disclaimer}
                    </p>
                  </div>
                )}

                {/* 整改方案生成 */}
                <div className="mt-6 border-t border-slate-100 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-800">
                          {viewMode === 'firm' ? '审计核查程序与整改方案' : '整改清单与融资准备方案'}
                        </p>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                          <Switch
                            aria-label={`报告风险 ${risk.id} 本地脱敏开关`}
                            checked={desensitizeEnabled}
                            onCheckedChange={setDesensitizeEnabled}
                          />
                          <span>脱敏</span>
                        </label>
                        {desensitizeEnabled ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="size-3" />
                            本地脱敏已开启（合规）
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            <AlertTriangle className="size-3" />
                            脱敏已关闭
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        基于聚合风险指标、影响金额与本地法规生成，含可勾选 Checklist，零原始台账明细外发。
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openRemediationPayloadInspector(risk)}
                        className="gap-1.5 border-slate-300 bg-white text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <FileCode2 className="size-3.5 text-brand-2" />
                        查看发给 AI 的脱敏报文
                      </Button>
                      <Button onClick={() => handleGeneratePlan(risk)} disabled={isGenerating} className="gap-2 bg-status-ok shadow-sm hover:bg-status-ok/90">
                        {isGenerating ? <Loader2 className="size-4 animate-spin" /> : <BrainCircuit className="size-4" />}
                        {isGenerating ? '正在生成…' : plan ? '重新生成整改方案' : '生成整改方案'}
                      </Button>
                    </div>
                  </div>
                  {!desensitizeEnabled && (
                    <div
                      role="status"
                      className="mt-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
                    >
                      <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
                      <span>已关闭脱敏：仅建议企业内部测试使用，事务所审阅客户资料请保持开启</span>
                    </div>
                  )}
                  {plan && <RectificationCard plan={plan} checklist={checklist} onToggle={handleToggleChecklist} />}
                </div>

                {/* 规则引擎建议材料 */}
                <div className="mt-6 border-t border-slate-100 pt-5">
                  <p className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <FolderCheck className="size-3.5 text-brand-2" />
                    规则引擎建议材料
                    <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium tracking-wide text-slate-500 uppercase">规则引擎</span>
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {risk.suggestion.requiredMaterials.map((material) => (
                      <span key={material} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{material}</span>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      <ComplianceNote>{terms.report.complianceNote}</ComplianceNote>
      <DesensitizedPayloadModal
        open={payloadModalOpen}
        onOpenChange={setPayloadModalOpen}
        record={inspectedRecord}
      />
    </main>
  );
}
