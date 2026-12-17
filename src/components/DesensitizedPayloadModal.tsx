import { useState } from 'react';
import { AlertTriangle, Check, Copy, FileCode2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { OutboundAIPayloadRecord } from '@/modules/privacy';

export interface DesensitizedPayloadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: OutboundAIPayloadRecord | null;
  title?: string;
}

export default function DesensitizedPayloadModal({
  open,
  onOpenChange,
  record,
  title = '发往云端 AI 代理的请求报文审计',
}: DesensitizedPayloadModalProps) {
  const [copied, setCopied] = useState(false);
  const formattedJson = record ? JSON.stringify(record.payload, null, 2) : '{}';
  const byteSize = new TextEncoder().encode(formattedJson).length;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard permission optional */
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="z-[100020] max-h-[85vh] max-w-2xl overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base text-slate-900">
            <FileCode2 className="size-4 text-brand-2" />
            <span>{title}</span>
            {record?.desensitized ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                <ShieldCheck className="size-3.5" />
                本地脱敏已开启（合规）
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                <AlertTriangle className="size-3.5" />
                文本脱敏已关闭（仍已剥离原始明细）
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-slate-500">
            以下为浏览器实际发往（或预检待发往）同源代理端点{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
              {record?.endpoint ?? 'POST /.netlify/functions/qwen-explain'}
            </code>{' '}
            的只读 JSON 请求体，支持直观核验“零敏感原件与零原始台账明细外发”。
          </DialogDescription>
        </DialogHeader>

        {record ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-600 sm:grid-cols-3">
              <div>
                <span className="text-slate-400">报文状态：</span>
                <strong className="text-slate-800">
                  {record.isPreview ? '发送前本地预检报文' : '本次实际已发报文'}
                </strong>
              </div>
              <div>
                <span className="text-slate-400">聚合任务：</span>
                <strong className="text-slate-800">
                  {record.task === 'explanation'
                    ? '风险结构化解释'
                    : record.task === 'remediation'
                      ? '整改步骤与清单'
                      : 'AI 税务小助手问答'}
                </strong>
              </div>
              <div>
                <span className="text-slate-400">载荷大小 / 脱敏代号：</span>
                <strong className="ts-tabular text-slate-800">
                  {byteSize.toLocaleString('zh-CN')} B · {record.replacedCount} 处代号
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800">
              <span>
                ✓ 已剥离原始 Excel/台账明细行（sourceRows） · ✓ 仅传输聚合指标与本地法规文号
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopy()}
                className="h-7 gap-1 border-emerald-200 bg-white px-2.5 text-xs text-emerald-700 hover:bg-emerald-50"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? '已复制' : '复制 JSON'}
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4">
              <pre className="text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-all font-mono">
                <code>{formattedJson}</code>
              </pre>
            </div>

            <p className="text-[11px] leading-5 text-slate-400">
              合规依据：依据《中华人民共和国注册会计师法》《中国注册会计师职业道德守则》《中华人民共和国数据安全法》《中华人民共和国个人信息保护法》，被审计单位及客户敏感标识均在本地完成替换与明细剥离。
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
            当前暂无已记录的外发请求报文。触发一次 AI 解释、整改方案或小助手提问后即可在此查看实际发出的 JSON 载荷。
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
