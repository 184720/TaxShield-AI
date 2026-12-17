import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FileUp,
  History,
  PlayCircle,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  WalletCards,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  ComplianceNote,
  EmptyReport,
  formatMoney,
  HealthScoreDial,
  MetaItem,
  RiskBadge,
  scoreBandLabel,
  scoreTone,
  SectionCard,
  StatCard,
  StatusDot,
} from '@/components/TaxShieldPrimitives';
import DemoCaseSwitcherBar from '@/components/DemoCaseSwitcherBar';
import VatCliffSimulator from '@/components/VatCliffSimulator';
import { loadCashflowAudit, loadHistory, loadProfile, loadReport } from '@/lib/taxshield-store';
import { PRC_LAW_CATEGORY_META } from '@/modules/policy/prc-laws';
import type { PrcLawCategory, RiskRecord } from '@/modules/domain/types';
import { formatCentsToWanString } from '@/modules/risk-engine';
import { getWorkingPaperMeta } from '@/modules/workbench/terminology';
import { useWorkbench } from '@/modules/workbench/workbench-context';

const FLOW_ICONS = [FileUp, ShieldCheck, BrainCircuit, Scale, ClipboardCheck, TrendingUp] as const;

/** 按风险等级排序，用于挑选最需要优先处置的事项（仅排序展示，不改变任何判定结果） */
const LEVEL_WEIGHT = { high: 0, medium: 1, low: 2 } as const;

function pickTopRisks(risks: RiskRecord[], limit: number) {
  return [...risks].sort((a, b) => LEVEL_WEIGHT[a.level] - LEVEL_WEIGHT[b.level] || b.impactAmount - a.impactAmount).slice(0, limit);
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { viewMode, terms, loadDemoCase, dataRevision } = useWorkbench();
  const profile = useMemo(() => {
    void dataRevision;
    return loadProfile();
  }, [dataRevision]);
  const report = useMemo(() => {
    void dataRevision;
    return loadReport();
  }, [dataRevision]);
  const history = useMemo(() => {
    void dataRevision;
    return loadHistory();
  }, [dataRevision]);
  const cashflowRecord = useMemo(() => {
    void dataRevision;
    const stored = loadCashflowAudit();
    const activeId = report?.profile.id ?? profile.id;
    return stored && stored.profileId === activeId ? stored : null;
  }, [dataRevision, report?.profile.id, profile.id]);
  const [demoRunning, setDemoRunning] = useState(false);

  const highCount = report?.risks.filter((risk) => risk.level === 'high').length ?? 0;
  const mediumCount = report?.risks.filter((risk) => risk.level === 'medium').length ?? 0;
  const lowCount = report?.risks.filter((risk) => risk.level === 'low').length ?? 0;
  const completedCount = Object.values(report?.remediationStatus ?? {}).filter((s) => s === 'completed').length;
  const pbcTotalCount = 8;
  const pbcMissingCount = Math.min(pbcTotalCount, report?.dataInsufficiencies?.length ?? 0);
  const pbcReadyCount = pbcTotalCount - pbcMissingCount;
  const healthTone = !report ? 'default' : scoreTone(report.healthIndex);
  const topRisks = report ? pickTopRisks(report.risks, 3) : [];

  function startDemo() {
    setDemoRunning(true);
    window.setTimeout(() => {
      loadDemoCase('ecommerce-2026');
      navigate('/risk-analysis');
    }, 250);
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 md:px-6 md:py-10">
      {/* ===== 产品品牌区 ===== */}
      <section className="ts-gradient-brand relative overflow-hidden rounded-2xl px-6 py-7 text-white shadow-[0_20px_50px_-24px_rgba(26,54,93,0.75)] md:px-8 md:py-8">
        <div className="ts-grid-texture pointer-events-none absolute inset-0 opacity-[0.06]" />
        <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-brand-2/25 blur-3xl" />

        <div className="relative z-10 flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-blue-100 ring-1 ring-white/20">
              <ShieldCheck className="size-3.5" />
              {terms.dashboard.heroBadge}
            </div>
            <h1 className="mt-5 text-3xl leading-tight font-bold tracking-tight md:text-4xl">税智盾 TaxShield AI</h1>
            <p className="mt-3 max-w-xl text-base leading-7 text-blue-100">
              {terms.dashboard.heroLead}
            </p>
            <p className="mt-2 text-xs leading-6 text-blue-200">{terms.dashboard.heroSub}</p>

            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild className="gap-2 bg-white text-brand shadow-lg hover:bg-blue-50">
                <Link to="/upload">
                  <FileUp className="size-4" />
                  {terms.dashboard.primaryCta}
                </Link>
              </Button>
              <Button
                onClick={startDemo}
                disabled={demoRunning}
                variant="outline"
                className="gap-2 border-white/30 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 hover:text-white"
              >
                {demoRunning ? <Sparkles className="size-4 animate-pulse" /> : <PlayCircle className="size-4" />}
                {demoRunning ? '正在生成…' : terms.dashboard.demoCta}
              </Button>
            </div>
          </div>

          {/* 当前企业与检测时间 */}
          <div className="shrink-0 rounded-2xl border border-white/15 bg-white/[0.07] px-5 py-4 backdrop-blur-sm lg:min-w-[260px]">
            <p className="text-[11px] tracking-[0.14em] text-blue-200 uppercase">{terms.dashboard.entityCardLabel}</p>
            <p className="mt-2 flex items-center gap-2 text-lg leading-7 font-semibold">
              <Building2 className="size-4 shrink-0 text-blue-200" />
              <span className="truncate">{report?.profile.name ?? profile.name}</span>
            </p>
            <div className="mt-3.5 space-y-2 border-t border-white/15 pt-3.5 text-xs text-blue-100">
              <p className="flex items-center justify-between gap-4">
                <span className="text-blue-200">检测时间</span>
                <span className="ts-tabular font-medium">
                  {report ? new Date(report.createdAt).toLocaleString('zh-CN', { hour12: false }) : '尚未检测'}
                </span>
              </p>
              <p className="flex items-center justify-between gap-4">
                <span className="text-blue-200">数据来源</span>
                <span className="font-medium">
                  {!report ? '—' : report.dataSource === 'uploaded' ? '企业上传数据' : '演示数据'}
                </span>
              </p>
              <p className="flex items-center justify-between gap-4">
                <span className="text-blue-200">引擎版本</span>
                <span className="ts-tabular font-medium">{report?.engineVersion ?? '—'}</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ===== 首屏 30 秒案例切换条：2026 中国本土典型病历一键载入 ===== */}
      <DemoCaseSwitcherBar />

      {/* ===== 黄金交互区：2026《增值税法》500 万红线“税负断崖”动态试算器 ===== */}
      <VatCliffSimulator />

      {/* ===== M4 精简资金流水初筛摘要条（随案例切换与 dataRevision 实时刷新） ===== */}
      <section
        aria-label="资金流水初筛摘要"
        className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.14)] md:flex-row md:items-center md:justify-between md:px-5"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">
            <WalletCards className="size-3.5 text-brand-2" />
            {viewMode === 'firm' ? '资金流水实质性初筛（B-1 / C-1）' : '银行与平台流水合规初筛'}
          </span>

          {cashflowRecord ? (
            <div className="ts-tabular flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                已扫描流水 <strong className="text-slate-900">{cashflowRecord.result.summary.transactionCount} 笔</strong>
                （经营性流入 {formatCentsToWanString(cashflowRecord.result.summary.operatingInflowCents)} 万元）
              </span>
              <span className="text-slate-300">|</span>
              {cashflowRecord.result.summary.findingCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-risk-line bg-status-risk-soft px-2.5 py-0.5 font-semibold text-status-risk">
                  <ShieldAlert className="size-3" />
                  命中异常规则 {cashflowRecord.result.summary.findingCount} / 4 项
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-ok-line bg-status-ok-soft px-2.5 py-0.5 font-semibold text-status-ok">
                  <CheckCircle2 className="size-3" />
                  4 项规则全部无异常（零误报）
                </span>
              )}
              <span className="text-slate-300">|</span>
              <span>
                待抽凭样本{' '}
                <strong className="text-slate-900">{cashflowRecord.result.summary.flaggedSampleCount} 笔</strong>
              </span>
              {cashflowRecord.result.summary.totalTaxExposureCents > 0 && (
                <span className="font-semibold text-status-risk">
                  · 潜在个税敞口 {formatCentsToWanString(cashflowRecord.result.summary.totalTaxExposureCents)} 万元
                </span>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-500">
              尚未载入银行/平台流水：点击上方任一 2026 典型案例可秒级体验流水初筛，或上传对账单在浏览器本地扫描。
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {cashflowRecord ? (
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 border-brand-200 text-xs font-semibold text-brand hover:bg-brand-soft">
              <Link to="/risk-analysis">
                {viewMode === 'firm' ? '审阅抽凭清单与四维勾稽' : '查看流水自查明细'}
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 border-slate-200 text-xs text-slate-700 hover:text-brand">
              <Link to="/upload">
                <FileUp className="size-3.5" />
                本地扫描流水
              </Link>
            </Button>
          )}
        </div>
      </section>

      {/* ===== 健康指数主卡片 ===== */}
      {report ? (
        <section className="grid gap-5 lg:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center justify-center gap-5 rounded-2xl border border-slate-200/80 bg-white p-7 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_30px_-14px_rgba(15,23,42,0.14)]">
            <div className="flex w-full items-center justify-between gap-3">
              <p className="text-xs font-semibold tracking-[0.14em] text-slate-400 uppercase">{terms.dashboard.dialEyebrow}</p>
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand-2">{terms.dashboard.dialBadge}</span>
            </div>
            <HealthScoreDial score={report.healthIndex} tone={healthTone} size={212} />
            <div className="grid w-full grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center">
              <div><p className="ts-tabular text-xl font-semibold text-status-risk">{highCount}</p><p className="mt-1 text-xs text-slate-500">高风险</p></div>
              <div><p className="ts-tabular text-xl font-semibold text-status-warn">{mediumCount}</p><p className="mt-1 text-xs text-slate-500">中风险</p></div>
              <div><p className="ts-tabular text-xl font-semibold text-status-ok">{lowCount}</p><p className="mt-1 text-xs text-slate-500">低风险</p></div>
            </div>
            <div className="w-full border-t border-slate-100 pt-4">
              <RiskBadge level={report.overallLevel} withDescription />
            </div>
          </div>

          <div className="flex flex-col gap-5">
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                icon={ClipboardCheck}
                label={terms.dashboard.kpiRiskCountLabel}
                value={`${report.risks.length} 项`}
                detail={terms.dashboard.kpiRiskCountDetail(new Set(report.risks.map((risk) => risk.category)).size)}
              />
              <StatCard
                icon={TrendingUp}
                tone={highCount > 0 ? 'bad' : 'default'}
                label={terms.dashboard.kpiHighRiskLabel}
                value={`${highCount} 项`}
                detail={terms.dashboard.kpiHighRiskDetail(highCount)}
              />
              <StatCard
                icon={ShieldCheck}
                label={terms.dashboard.kpiImpactLabel}
                value={formatMoney(report.totalImpactAmount)}
                tone="brand"
                detail={terms.dashboard.kpiImpactDetail}
              />
              <StatCard
                icon={History}
                tone={viewMode === 'firm' && pbcMissingCount === 0 ? 'good' : 'default'}
                label={terms.dashboard.kpiFourthLabel}
                value={terms.dashboard.kpiFourthValue({
                  pbcReadyCount,
                  pbcTotalCount,
                  historyCount: history.length,
                  completedCount,
                  riskCount: report.risks.length,
                })}
                detail={terms.dashboard.kpiFourthDetail({ pbcMissingCount })}
              />
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_30px_-14px_rgba(15,23,42,0.14)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span className="ts-gradient-ai flex size-6 items-center justify-center rounded-lg text-white">
                    <Sparkles className="size-3.5" />
                  </span>
                  {terms.dashboard.priorityCardTitle}
                </h2>
                <span className="rounded-full bg-brand-soft px-3 py-1 text-xs text-brand">{terms.dashboard.priorityCardBadge}</span>
              </div>

              <p className="mt-3.5 text-sm leading-6 text-slate-600">
                {viewMode === 'firm' ? '当前账票税勾稽指数 ' : '企业当前税务健康总分 '}
                <strong className="ts-tabular text-slate-900">{report.healthIndex}</strong> 分（{scoreBandLabel(report.healthIndex)}），
                共识别 <strong className="ts-tabular text-slate-900">{report.risks.length}</strong> 项{viewMode === 'firm' ? '账票税勾稽差异与关注项' : '缺票与税负预警事项'}，
                其中{viewMode === 'firm' ? '重大错报/高风险 ' : '高风险 '}<strong className="ts-tabular text-status-risk">{highCount}</strong> 项。
                {topRisks[0] && <>建议优先处置「<strong className="text-slate-900">{topRisks[0].riskName}</strong>」，预计敞口/影响金额 {formatMoney(topRisks[0].impactAmount)}。</>}
              </p>

              <div className="mt-4 space-y-2.5">
                {topRisks.map((risk, index) => {
                  const explanation = report.aiExplanationSnapshot?.[risk.id];
                  const advice = explanation?.suggestion[0] ?? risk.suggestion.summary;
                  const wp = getWorkingPaperMeta(risk.id, index);
                  return (
                    <div key={risk.id} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                      <span className="ts-tabular mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-brand text-[11px] font-semibold text-white">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {viewMode === 'firm' && (
                            <span className="ts-tabular rounded bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                              {wp.code}
                            </span>
                          )}
                          <p className="text-sm font-medium text-slate-800">{risk.riskName}</p>
                          <RiskBadge level={risk.level} size="sm" />
                          <span className="ts-tabular text-xs text-slate-400">{formatMoney(risk.impactAmount)}</span>
                          {Array.from(
                            new Set(
                              risk.policyReferences
                                .map((p) => p.lawCategory)
                                .filter((cat): cat is PrcLawCategory => Boolean(cat)),
                            ),
                          ).map((cat) => (
                            <span
                              key={cat}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${PRC_LAW_CATEGORY_META[cat].badgeClass}`}
                            >
                              {PRC_LAW_CATEGORY_META[cat].shortLabel}
                            </span>
                          ))}
                          {risk.policyReferences.some((p) => p.id === 'PRC-AUD-LAW2021') && (
                            <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              《审计法》专项边界
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] font-medium text-brand-2">
                          {viewMode === 'firm' ? `审计底稿索引：${wp.firmLabel}` : `合规要点：${wp.enterpriseHint}`}
                        </p>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{advice}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button asChild className="gap-2 bg-brand hover:bg-brand-600">
                  <Link to="/risk-analysis">
                    {viewMode === 'firm' ? '进入勾稽与风险审阅' : '查看缺票与税负预警'}
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline" className="gap-2 border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-brand">
                  <Link to="/report">
                    <FileText className="size-4" />
                    {viewMode === 'firm' ? '打开审计审阅底稿' : '查看整改清单与报告'}
                  </Link>
                </Button>
              </div>
            </section>
          </div>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label={terms.dashboard.dialBadge} value="—" detail="完成首次检测后展示" />
          <StatCard label={terms.dashboard.kpiRiskCountLabel} value="—" detail="尚未导入台账，不代表无差异" />
          <StatCard label={terms.dashboard.kpiImpactLabel} value="—" detail={terms.dashboard.kpiImpactDetail} />
          <StatCard label={terms.dashboard.kpiFourthLabel} value={viewMode === 'firm' ? '待导入 PBC' : `${history.length} 次`} detail={viewMode === 'firm' ? '导入三类台账后核验齐备度' : '整改清单与融资合规自查记录'} />
        </section>
      )}

      <SectionCard title="AI 辅助工作台" icon={BrainCircuit} description="检测结论来自规则引擎；AI 只解释已有证据，不生成新的风险判断。">
        <div className="grid gap-3 md:grid-cols-3">
          {[
            { title: '风险解释', detail: report ? `已生成 ${report.risks.filter((risk) => report.aiExplanationSnapshot?.[risk.id]).length} / ${report.risks.length} 项解释` : '检测后按需生成', icon: BrainCircuit },
            { title: '政策依据', detail: report ? `${report.risks.filter((risk) => risk.policyReferences.length > 0).length} 项风险已关联本地政策` : '本地结构化政策库', icon: Scale },
            { title: '整改建议', detail: '进入健康报告生成方案与 Checklist', icon: ClipboardCheck },
          ].map(({ title, detail, icon: Icon }) => (
            <div key={title} className="rounded-xl border border-brand-100 bg-brand-soft/40 p-4">
              <Icon className="mb-3 size-5 text-brand-2" />
              <p className="text-sm font-semibold text-slate-900">{title}</p>
              <p className="mt-2 text-xs leading-5 text-slate-500">{detail}</p>
            </div>
          ))}
        </div>
      </SectionCard>

      {/* ===== 核心闭环叙事 ===== */}
      <SectionCard
        title={terms.dashboard.flowSectionTitle}
        icon={Scale}
        description={terms.dashboard.flowSectionDesc}
      >
        <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
          {terms.dashboard.flowSteps.map((label, index) => {
            const Icon = FLOW_ICONS[index];
            return (
              <div key={label} className="relative flex flex-col items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 px-2 py-4 text-center transition-colors hover:border-brand-100 hover:bg-brand-soft">
                <div className="flex size-9 items-center justify-center rounded-lg bg-white text-brand-2 shadow-sm ring-1 ring-slate-200/60">
                  <Icon className="size-4" />
                </div>
                <span className="text-xs font-medium text-slate-600">{label}</span>
                <span className="ts-tabular absolute top-2 right-2.5 text-[10px] font-semibold text-slate-300">{String(index + 1).padStart(2, '0')}</span>
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* ===== 检测摘要 + 趋势 ===== */}
      {report ? (
        <section className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
          <SectionCard
            title="最新检测摘要"
            icon={ClipboardCheck}
            description={`${new Date(report.createdAt).toLocaleDateString('zh-CN')} 生成 · ${report.profile.name}`}
            action={<RiskBadge level={report.overallLevel} size="sm" />}
          >
            <div className="space-y-2.5">
              {report.risks.slice(0, 4).map((risk) => (
                <div
                  key={risk.id}
                  className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 transition-colors hover:border-brand-100 hover:bg-brand-soft/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{risk.riskName}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {risk.category} · 影响 <span className="ts-tabular">{formatMoney(risk.impactAmount)}</span>
                    </p>
                  </div>
                  <RiskBadge level={risk.level} size="sm" />
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-4">
              <StatusDot tone="bad">高风险 {highCount}</StatusDot>
              <StatusDot tone="warn">中风险 {mediumCount}</StatusDot>
              <StatusDot tone="good">低风险 {lowCount}</StatusDot>
            </div>
            <Button asChild variant="outline" className="mt-5 gap-2 border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-brand">
              <Link to="/risk-analysis">
                查看全部风险分析
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </SectionCard>

          <SectionCard title="经营收入趋势" icon={TrendingUp} description="按当前报告的月份数据展示收入，不代表风险等级">
            <div className="flex h-40 items-end gap-3">
              {report.trend.map((item) => (
                <div key={item.month} className="group flex flex-1 flex-col items-center gap-2">
                  <div className="relative flex w-full flex-1 items-end">
                    <div
                      className="w-full rounded-t-md bg-gradient-to-t from-brand to-brand-2/85 transition-opacity group-hover:opacity-80"
                      style={{ height: `${Math.max(4, item.revenue / Math.max(1, ...report.trend.map((month) => month.revenue)) * 128)}px` }}
                      title={`${item.month} 收入 ${formatMoney(item.revenue)}`}
                    />
                  </div>
                  <span className="ts-tabular text-[10px] text-slate-400">{item.month.slice(5)}月</span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs leading-5 text-slate-500">收入与成本增幅差异已纳入趋势异常检测，偏离区间将触发对应规则。</p>
          </SectionCard>
        </section>
      ) : (
        <EmptyReport
          action={
            <>
              <Button asChild className="gap-2 bg-brand hover:bg-brand-600">
                <Link to="/upload">
                  <FileUp className="size-4" />
                  上传财务数据
                </Link>
              </Button>
              <Button onClick={startDemo} disabled={demoRunning} variant="outline" className="gap-2 border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-brand">
                <PlayCircle className="size-4" />
                {demoRunning ? '正在生成…' : '体验 Demo 企业'}
              </Button>
            </>
          }
        />
      )}

      {/* ===== 企业档案 + 历史检测 ===== */}
      <section className="grid gap-5 md:grid-cols-2">
        <SectionCard title={terms.dashboard.profileCardTitle} icon={Building2} description={terms.dashboard.profileCardDesc}>
          <p className="text-lg leading-7 font-semibold text-slate-800">{profile.name}</p>
          <p className="mt-1.5 text-sm leading-6 text-slate-500">
            {profile.region} · {profile.employeeCount} 人 · 年营收 {formatMoney(profile.annualRevenue)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {profile.mainTaxes.map((tax) => (
              <span key={tax} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                {tax}
              </span>
            ))}
          </div>
          <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <MetaItem label="纳税人类型" value={profile.taxpayerType === 'general' ? '一般纳税人' : '小规模纳税人'} icon={Building2} />
            <MetaItem label="历史审阅/检测次数" value={`${history.length} 次`} icon={History} />
          </div>
          <Button asChild variant="outline" className="mt-5 border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-brand">
            <Link to="/profile">{terms.dashboard.profileEditCta}</Link>
          </Button>
        </SectionCard>

        <SectionCard title={viewMode === 'firm' ? '期后复核与底稿存档' : '历史检测与融资准备记录'} icon={History} description="本地留存，支持修正台账前后对比">
          <p className="text-sm leading-6 text-slate-500">
            已保留 <strong className="ts-tabular text-slate-900">{history.length}</strong> 条本地记录。完成核查或整改后修改台账数据，再运行原有规则引擎，查看真实的前后变化；勾选清单不会改变评分。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {history.slice(0, 4).map((item) => (
              <span key={item.id} className="ts-tabular rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
                {new Date(item.createdAt).toLocaleDateString('zh-CN')} · {item.healthIndex} 分
              </span>
            ))}
            {history.length === 0 && <span className="text-xs text-slate-400">暂无历史记录</span>}
          </div>
          <Button asChild variant="outline" className="mt-5 border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-brand">
            <Link to="/history">查看历史记录</Link>
          </Button>
        </SectionCard>
      </section>

      <ComplianceNote>{terms.dashboard.complianceNote}</ComplianceNote>
    </main>
  );
}
