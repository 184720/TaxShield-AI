import { AlertTriangle, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { describeFallbackReason, getOnlineSourceLabel } from '@/modules/ai';

export interface AISourceBadgeProps {
  provider: 'qwen' | 'mock';
  model?: string;
  generatedAt?: string;
  fallbackReason?: string;
  kind?: 'explanation' | 'plan';
  className?: string;
}

function formatGeneratedAt(generatedAt?: string): string {
  if (!generatedAt) return '';
  const timestamp = Date.parse(generatedAt);
  if (Number.isNaN(timestamp)) return '';
  return new Date(timestamp).toLocaleString('zh-CN', { hour12: false });
}

export default function AISourceBadge({
  provider,
  model,
  generatedAt,
  fallbackReason,
  kind = 'explanation',
  className,
}: AISourceBadgeProps) {
  const formattedTime = formatGeneratedAt(generatedAt);

  if (provider === 'qwen') {
    const sourceLabel = getOnlineSourceLabel(model);
    return (
      <div className={cn('flex flex-wrap items-center gap-2 text-[11px]', className)}>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-status-ok-line bg-status-ok-soft px-2.5 py-1 font-semibold text-status-ok">
          <Sparkles className="size-3 shrink-0" />
          {sourceLabel}{model ? ` · ${model}` : ''}
        </span>
        {formattedTime && <span className="ts-tabular text-slate-400">{formattedTime}</span>}
      </div>
    );
  }

  const label =
    kind === 'plan'
      ? 'Mock 离线备用方案（固定模板，非大模型生成）'
      : 'Mock 离线备用解释（固定模板，非大模型生成）';

  return (
    <div
      role="status"
      className={cn(
        'rounded-xl border border-status-warn-line bg-status-warn-soft px-3.5 py-2.5 text-xs text-status-warn',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle className="size-3.5 shrink-0" />
          {label}
        </p>
        {formattedTime && <span className="ts-tabular text-[11px] opacity-80">{formattedTime}</span>}
      </div>
      <p className="mt-1 text-[11px] leading-5 opacity-90">
        降级原因：{describeFallbackReason(fallbackReason)}
      </p>
    </div>
  );
}
