import { ArrowRight, CheckCircle2, EyeOff, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { loadProfile, loadReport } from '@/lib/taxshield-store';
import { DEMO_CASES_2026, type DemoCaseId, type DemoCasePreset } from '@/modules/domain/demo-data';
import { useWorkbench } from '@/modules/workbench/workbench-context';

export interface DemoCaseSwitcherBarProps {
  /** 若传入路由路径（如在导入页传入 "/risk-analysis"），点击案例后直接跳转审阅页；不传则原地秒级刷新当前页 */
  navigateOnSelect?: string;
}

const CASE_ACCENT_STYLES: Record<
  DemoCaseId,
  { badge: string; activeRing: string; pill: string }
> = {
  'ecommerce-2026': {
    badge: 'bg-blue-600 text-white',
    activeRing: 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/20',
    pill: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  'trade-audit-2026': {
    badge: 'bg-amber-600 text-white',
    activeRing: 'border-amber-500 bg-amber-50/50 ring-2 ring-amber-500/20',
    pill: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  'hightech-subsidy-2026': {
    badge: 'bg-purple-600 text-white',
    activeRing: 'border-purple-500 bg-purple-50/50 ring-2 ring-purple-500/20',
    pill: 'border-purple-200 bg-purple-50 text-purple-700',
  },
};

export default function DemoCaseSwitcherBar({ navigateOnSelect }: DemoCaseSwitcherBarProps) {
  const navigate = useNavigate();
  const { viewMode, incognitoMode, desensitizeEnabled, loadDemoCase } = useWorkbench();
  const currentProfile = loadProfile();
  const currentReport = loadReport();
  const activeProfileId = currentReport?.profile.id ?? currentProfile.id;

  function handleSelectCase(preset: DemoCasePreset) {
    const nextReport = loadDemoCase(preset.id);
    const modeHint = incognitoMode ? '（无痕内存模式，未写 localStorage）' : '';
    const privacyHint = desensitizeEnabled ? ' · 已自动注册脱敏代号（被审计单位_A / 供应商_S01 / 自然人_P01）' : '';
    toast.success(
      `已载入${preset.caseCode}「${preset.profile.name}」：检出 ${nextReport.risks.length} 项关注事项，健康指数 ${nextReport.healthIndex} 分${modeHint}${privacyHint}`,
    );
    if (navigateOnSelect) {
      navigate(navigateOnSelect);
    }
  }

  return (
    <section
      aria-label="2026 典型案例一键载入"
      className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.14)] md:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white">
            <Sparkles className="size-3.5" />
            2026 典型案例一键载入
          </span>
          <span className="text-xs font-medium text-slate-600">
            {viewMode === 'firm'
              ? '30 秒切换三类本土审计病历，秒级刷新账票税勾稽、中国四法依据与底稿索引'
              : '无需上传 Excel，一键切换三类典型行业案例体验风险预警与四法合规指引'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {desensitizeEnabled && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
              <ShieldCheck className="size-3" />
              自动注入脱敏映射
            </span>
          )}
          {incognitoMode && (
            <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 font-medium text-purple-700">
              <EyeOff className="size-3" />
              无痕内存保护中
            </span>
          )}
          {!navigateOnSelect && currentReport && (
            <Link
              to="/risk-analysis"
              className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-soft px-2.5 py-0.5 font-semibold text-brand-2 transition-colors hover:bg-brand hover:text-white"
            >
              <Layers className="size-3" />
              查看四法条文详情
              <ArrowRight className="size-3" />
            </Link>
          )}
        </div>
      </div>

      <div className="mt-3.5 grid gap-3 lg:grid-cols-3">
        {DEMO_CASES_2026.map((preset) => {
          const isActive = Boolean(currentReport) && activeProfileId === preset.profile.id;
          const accent = CASE_ACCENT_STYLES[preset.id];
          const summary = viewMode === 'firm' ? preset.firmPainSummary : preset.enterprisePainSummary;

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectCase(preset)}
              aria-pressed={isActive}
              className={`ts-focus-ring group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all duration-150 ${
                isActive
                  ? accent.activeRing
                  : 'border-slate-200/90 bg-slate-50/55 hover:border-brand-200 hover:bg-white hover:shadow-md'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${accent.badge}`}>
                      {preset.caseCode}
                    </span>
                    <span className="text-xs font-semibold text-slate-900">{preset.shortTitle}</span>
                  </div>
                  {isActive ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <CheckCircle2 className="size-3" />
                      当前载入
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-brand-2 opacity-80 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100">
                      一键载入
                      <ArrowRight className="size-3" />
                    </span>
                  )}
                </div>

                <p className="mt-2 truncate text-sm font-semibold text-slate-900">{preset.profile.name}</p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-500">{preset.industryTag}</p>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {preset.highlightBadges.map((tag) => (
                    <span
                      key={tag}
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${accent.pill}`}
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                <p className="mt-2.5 text-xs leading-5 text-slate-600">{summary}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
