import { Link } from 'react-router-dom';
import { ArrowRight, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { PageTitle, RiskBadge, SectionCard, formatMoney } from '@/components/TaxShieldPrimitives';
import { loadHistory, loadReports, selectReport } from '@/lib/taxshield-store';
import { compareReports, formatHealthScoreDelta, formatSignedDelta, formatSignedMoneyDelta } from '@/modules/report/report-diff';
import type { TaxHealthReport } from '@/modules/domain/types';

function Comparison({ previous, current }: { previous: TaxHealthReport; current: TaxHealthReport }) {
  const diff = compareReports(previous, current);
  const name = (id: string) => current.risks.find((r) => r.id === id)?.riskName ?? previous.risks.find((r) => r.id === id)?.riskName ?? id;
  const metrics = [
    ['健康分', diff.healthIndexBefore, diff.healthIndexAfter],
    ['风险数量', diff.riskCountBefore, diff.riskCountAfter],
    ['高风险数量', diff.highRiskCountBefore, diff.highRiskCountAfter],
    ['潜在影响金额', diff.impactAmountBefore, diff.impactAmountAfter],
  ] as const;
  const isUp = diff.healthIndexDelta > 0;
  const isDown = diff.healthIndexDelta < 0;
  const TrendIcon = isDown ? TrendingDown : isUp ? TrendingUp : Minus;
  const cardTone = isDown ? 'border-rose-200 bg-rose-50/40' : isUp ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/60';
  const deltaColor = isDown ? 'text-rose-600' : isUp ? 'text-emerald-600' : 'text-slate-600';

  return (
    <section className={`mt-5 rounded-2xl border p-5 ${cardTone}`}>
      <h3 className="flex items-center gap-2 font-semibold text-slate-900"><TrendIcon className={`size-4 ${deltaColor}`} />整改闭环 · 报告对比</h3>

      {/* 大数字对比 */}
      <div className="mt-4 flex items-center justify-center gap-8 rounded-xl bg-white p-5">
        <div className="text-center">
          <p className="text-xs text-slate-500">整改前</p>
          <p className="mt-1 text-4xl font-bold text-slate-400">{diff.healthIndexBefore}</p>
        </div>
        <div className={`flex flex-col items-center ${deltaColor}`}>
          <TrendIcon className="size-6" />
          <span className="mt-1 text-sm font-bold">{formatHealthScoreDelta(diff.healthIndexDelta)}</span>
        </div>
        <div className="text-center">
          <p className="text-xs text-slate-500">整改后</p>
          <p className={`mt-1 text-4xl font-bold ${deltaColor}`}>{diff.healthIndexAfter}</p>
        </div>
      </div>

      <p className="mt-3 text-center text-sm text-slate-600">健康分{formatHealthScoreDelta(diff.healthIndexDelta)}，风险数量 {formatSignedDelta(diff.riskCountAfter - diff.riskCountBefore, ' 项')}</p>
      {current.engineVersion !== previous.engineVersion && <p className="mt-2 text-xs text-slate-500">两次检测引擎版本不同，请结合规则变更理解差异。</p>}
      {!!current.dataInsufficiencies?.length && <p className="mt-2 text-xs text-amber-800">本次部分规则数据不足。以下“已解除”仅表示未在当前结果中出现，数据不足的项目仍须补充资料复核。</p>}

      {/* 指标表 */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-slate-200 text-xs text-slate-500"><th className="py-2 font-medium">指标</th><th className="py-2 font-medium">整改前</th><th className="py-2 font-medium">整改后</th><th className="py-2 font-medium">变化</th></tr></thead>
          <tbody>
            {metrics.map(([label, before, after]) => (
              <tr key={label} className="border-b border-slate-100">
                <td className="py-2 text-slate-600">{label}</td>
                <td className="py-2">{label === '潜在影响金额' ? formatMoney(before) : before.toLocaleString('zh-CN')}</td>
                <td className="py-2">{label === '潜在影响金额' ? formatMoney(after) : after.toLocaleString('zh-CN')}</td>
                <td className="py-2 font-medium">{label === '潜在影响金额' ? formatSignedMoneyDelta(after - before) : label === '健康分' ? formatHealthScoreDelta(after - before) : formatSignedDelta(after - before, ' 项')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 风险变化 */}
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {([
          ['已解除风险', diff.resolvedRiskIds],
          ['仍存在风险', diff.remainingRiskIds],
          ['新增风险', diff.newRiskIds],
        ] as const).map(([label, ids]) => (
          <div key={label} className="rounded-xl bg-white p-3">
            <h4 className="font-semibold text-slate-800">{label}</h4>
            <ul className="mt-2 space-y-1.5 text-sm">
              {ids.length ? ids.map((id) => <li key={id} className="text-slate-600">{name(id)}{label === '仍存在风险' && previous.remediationStatus?.[id] === 'completed' && <span className="ml-1 text-amber-700">（整改已执行但仍存在）</span>}</li>) : <li className="text-slate-400">无</li>}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function HistoryPage() {
  const reports = loadReports().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const legacy = loadHistory().filter((item) => !reports.some((r) => r.reportId === item.reportId));

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 md:px-6 md:py-10">
      <PageTitle eyebrow="Assessment History" title="历史检测与复检对比" description="每次复检均基于输入数据重新计算，整改执行状态与检测结论分别保留。整改前后的健康分对比即比赛演示的完整闭环。" />

      {reports.map((report) => {
        const previous = reports.find((r) => r.reportId === report.previousReportId);
        const completed = Object.values(report.remediationStatus ?? {}).filter((s) => s === 'completed').length;
        const inProgress = Object.values(report.remediationStatus ?? {}).some((s) => s === 'in-progress');
        return (
          <article key={report.reportId} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-semibold text-slate-900">{report.profile.name}{report.recheckOfReportId ? <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-2">复检报告</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">首次检测</span>}</h2>
                <p className="mt-1 text-sm text-slate-500">{new Date(report.createdAt).toLocaleString('zh-CN')} · {report.reportId}</p>
              </div>
              <RiskBadge level={report.overallLevel} />
            </div>

            <p className="my-3 text-sm text-slate-700">健康分 <strong className="text-slate-900">{report.healthIndex}</strong>/100 · 风险 {report.risks.length} 项 · 高风险 {report.risks.filter((r) => r.level === 'high').length} 项 · 潜在影响 {formatMoney(report.totalImpactAmount)}</p>
            <p className="mb-3 text-sm text-slate-600">整改状态：{!report.risks.length ? '无需整改' : completed === report.risks.length ? '已完成' : completed || inProgress ? '整改中' : '待整改'}（{completed}/{report.risks.length}）</p>

            <div className="flex gap-4 text-brand-2">
              <Link className="inline-flex items-center gap-1 text-sm font-medium" to="/report" onClick={() => selectReport(report.reportId)}>查看报告<ArrowRight className="size-3.5" /></Link>
              {report.inputSnapshot && <Link className="inline-flex items-center gap-1 text-sm font-medium" to={'/recheck/' + encodeURIComponent(report.reportId)}>开始复检<ArrowRight className="size-3.5" /></Link>}
            </div>

            {previous && <Comparison previous={previous} current={report} />}
            {report.previousReportId && !previous && <p className="mt-3 text-sm text-slate-400">原报告不可用，暂无法对比。</p>}
          </article>
        );
      })}

      {legacy.map((item) => (
        <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">{item.enterpriseName} · {new Date(item.createdAt).toLocaleString('zh-CN')} · 健康分 {item.healthIndex} · 风险 {item.riskCount} 项<p className="mt-1 text-sm text-slate-400">旧版仅保存摘要，原始报告不可用，无法复检。</p></article>
      ))}

      {!reports.length && !legacy.length && (
        <SectionCard title="暂无历史检测记录">
          <p className="text-sm text-slate-500">完成首次检测后，检测记录与复检对比将在此展示。</p>
        </SectionCard>
      )}
    </main>
  );
}
