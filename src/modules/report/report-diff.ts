import type { ReportDiff, TaxHealthReport } from '@/modules/domain/types';

export function compareReports(previous: TaxHealthReport, current: TaxHealthReport): ReportDiff {
  const before = new Set(previous.risks.map(r => r.id));
  const after = new Set(current.risks.map(r => r.id));
  return {
    previousReportId: previous.reportId, currentReportId: current.reportId,
    healthIndexBefore: previous.healthIndex, healthIndexAfter: current.healthIndex,
    healthIndexDelta: current.healthIndex - previous.healthIndex,
    riskCountBefore: before.size, riskCountAfter: after.size,
    highRiskCountBefore: previous.risks.filter(r => r.level === 'high').length,
    highRiskCountAfter: current.risks.filter(r => r.level === 'high').length,
    impactAmountBefore: previous.totalImpactAmount, impactAmountAfter: current.totalImpactAmount,
    resolvedRiskIds: [...before].filter(id => !after.has(id)),
    remainingRiskIds: [...before].filter(id => after.has(id)),
    newRiskIds: [...after].filter(id => !before.has(id)),
  };
}

export function formatHealthScoreDelta(delta: number): string {
  const clean = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (clean > 0) return `提升 +${clean} 分`;
  if (clean < 0) return `下降 ${Math.abs(clean)} 分`;
  return '持平 0 分';
}

export function formatSignedDelta(delta: number, unit = ''): string {
  const clean = Number.isFinite(delta) ? (Object.is(delta, -0) ? 0 : delta) : 0;
  if (clean > 0) return `+${clean.toLocaleString('zh-CN')}${unit}`;
  if (clean < 0) return `-${Math.abs(clean).toLocaleString('zh-CN')}${unit}`;
  return `0${unit}`;
}

export function formatSignedMoneyDelta(delta: number): string {
  const clean = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (clean > 0) return `+¥${clean.toLocaleString('zh-CN')}`;
  if (clean < 0) return `-¥${Math.abs(clean).toLocaleString('zh-CN')}`;
  return '¥0';
}


