import { useState } from 'react';
import { ChevronDown, ChevronUp, Info, ShieldAlert } from 'lucide-react';
import type { PolicyDocument } from '@/modules/domain/types';
import { PRC_LAW_CATEGORY_META } from '@/modules/policy/prc-laws';

function policyStatusLabel(status: 'current' | 'review-required' | 'superseded') {
  if (status === 'current') return '现行有效';
  if (status === 'superseded') return '已失效';
  return '适用性待复核';
}

function policyStatusTone(status: 'current' | 'review-required' | 'superseded') {
  if (status === 'current') return 'border-status-ok-line bg-status-ok-soft text-status-ok';
  if (status === 'superseded') return 'border-status-risk-line bg-status-risk-soft text-status-risk';
  return 'border-status-warn-line bg-status-warn-soft text-status-warn';
}

export interface PrcLawBasisListProps {
  policies: PolicyDocument[];
  compact?: boolean;
  defaultExpandFirst?: boolean;
}

export default function PrcLawBasisList({
  policies,
  compact = false,
  defaultExpandFirst = true,
}: PrcLawBasisListProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    if (!defaultExpandFirst || policies.length === 0) return {};
    return { [policies[0].id]: true };
  });

  if (policies.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-3.5 text-xs leading-5 text-slate-500">
        本地中国现行四法知识库暂未匹配到对应条款，请由注册会计师或专业财税人员补充复核。系统不会以模型记忆替代法定条文。
      </p>
    );
  }

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className={compact ? 'mt-2.5 space-y-2.5' : 'mt-3 space-y-3'}>
      {policies.map((policy) => {
        const categoryMeta = policy.lawCategory ? PRC_LAW_CATEGORY_META[policy.lawCategory] : null;
        const isStateAuditLaw = policy.id === 'PRC-AUD-LAW2021';
        const isExpanded = Boolean(expandedIds[policy.id]);

        return (
          <div
            key={policy.id}
            title={`${policy.articleNumber} — ${policy.content}`}
            className={`rounded-xl border-l-[3px] ${
              categoryMeta ? categoryMeta.borderLeftClass : 'border-l-brand-2'
            } border-y border-r border-y-slate-200/80 border-r-slate-200/80 bg-slate-50/75 transition-colors hover:bg-slate-50 ${
              compact ? 'p-3.5' : 'p-4'
            }`}
          >
            {/* 顶部标签行：四法分类 + 法名 + 现行有效状态 */}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {categoryMeta && (
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${categoryMeta.badgeClass}`}
                    >
                      {categoryMeta.shortLabel}
                    </span>
                  )}
                  {isStateAuditLaw && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                      <ShieldAlert className="size-3" />
                      财政专项资金边界提示
                    </span>
                  )}
                  <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-slate-900`}>
                    《{policy.title}》
                  </p>
                </div>

                <p className="ts-tabular mt-1.5 text-[11px] leading-5 text-slate-500">
                  文号：<span className="font-medium text-slate-700">{policy.documentNumber}</span>
                  {' · '}
                  <span className="font-semibold text-brand-2">{policy.articleNumber}</span>
                  {' · '}
                  施行：{policy.effectiveDate}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${policyStatusTone(policy.status)}`}
                >
                  {policyStatusLabel(policy.status)}
                </span>
                <button
                  type="button"
                  onClick={() => toggleExpand(policy.id)}
                  aria-expanded={isExpanded}
                  className="ts-focus-ring inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-brand-200 hover:text-brand-2"
                >
                  {isExpanded ? '收起条款' : '条款摘要'}
                  {isExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                </button>
              </div>
            </div>

            {/* 适用边界提示（常驻展示，确保审计法/公司法/新增值税法边界清晰不混用） */}
            {policy.scopeBoundary && (
              <p
                className={`mt-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-5 ${
                  isStateAuditLaw
                    ? 'border-rose-200/80 bg-rose-50/70 text-rose-800'
                    : 'border-slate-200/70 bg-white/80 text-slate-600'
                }`}
              >
                <Info className="mt-0.5 size-3.5 shrink-0 text-brand-2" />
                <span>
                  <strong className="font-semibold text-slate-800">适用边界：</strong>
                  {policy.scopeBoundary}
                </span>
              </p>
            )}

            {/* 可点击展开的条款摘要（未展开时亦可直接悬停卡片查看完整 tooltip） */}
            {isExpanded && (
              <div className="mt-2.5 rounded-lg border border-slate-200/60 bg-white px-3 py-2.5 text-xs leading-6 text-slate-700">
                {policy.content}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
