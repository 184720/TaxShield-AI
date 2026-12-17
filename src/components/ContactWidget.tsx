import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  Calendar,
  FileCode2,
  FileSearch,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import DesensitizedPayloadModal from '@/components/DesensitizedPayloadModal';
import { cn } from '@/lib/utils';
import { loadProfile, loadReport } from '@/lib/taxshield-store';
import { chatWithAssistant, describeFallbackReason, getOnlineBrandName, type ChatContext } from '@/modules/ai';
import { getFallbackReason } from '@/modules/ai/fallback-reason';
import { buildProfileDesensitizerContext } from '@/modules/domain/demo-data';
import type { Industry, TaxpayerType } from '@/modules/domain/types';
import {
  getOutboundAIPayload,
  prepareChatAIPayload,
  setDesensitizerContext,
  type OutboundAIPayloadRecord,
} from '@/modules/privacy';
import { useWorkbench } from '@/modules/workbench/workbench-context';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  source?: 'qwen' | 'offline' | 'system';
  model?: string;
  fallbackReason?: string;
}

const INDUSTRY_LABELS: Record<Industry, string> = {
  software: '软件和信息技术服务业',
  trade: '批发和零售业',
  manufacturing: '制造业',
  catering: '餐饮业',
};

const TAXPAYER_LABELS: Record<TaxpayerType, string> = {
  general: '一般纳税人',
  'small-scale': '小规模纳税人',
};

const FAQ_ITEMS = [
  {
    label: '小规模优惠政策',
    question: '小规模纳税人目前可以享受哪些增值税和所得税优惠？',
  },
  {
    label: '开票收入差异',
    question: '开票收入和申报收入不一致怎么处理？',
  },
  {
    label: '毛利率异常',
    question: '毛利率明显低于行业水平会有什么风险？',
  },
  {
    label: '费用占比过高',
    question: '销售/管理费用占比过高需要准备哪些资料？',
  },
];

function createMessageId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function buildContext(): ChatContext {
  const profile = loadProfile();
  const report = loadReport();
  const matchedLaws = report
    ? Array.from(
      new Set(
        report.risks.flatMap((risk) =>
          risk.policyReferences.map((policy) => `《${policy.title}》（${policy.articleNumber}）`.slice(0, 120)),
        ),
      ),
    ).slice(0, 10)
    : [];
  return {
    industry: INDUSTRY_LABELS[profile.industry],
    taxpayerType: TAXPAYER_LABELS[profile.taxpayerType],
    healthIndex: report ? report.healthIndex : null,
    overallLevel: report ? report.overallLevel : null,
    riskNames: report ? report.risks.slice(0, 12).map((risk) => risk.riskName.slice(0, 80)) : [],
    ...(matchedLaws.length ? { matchedLaws } : {}),
  };
}

function buildOfflineReply(question: string, context: ChatContext): string {
  if (/小规模|优惠|减免/.test(question)) {
    return [
      '1. 增值税优惠：小规模纳税人月销售额 10 万元以下（按季 30 万元以下）免征增值税；适用 3% 征收率的应税销售收入减按 1% 征收。',
      '2. 企业所得税优惠：小型微利企业（年应纳税所得额不超过 300 万元、从业人数不超过 300 人、资产总额不超过 5000 万元）减按 25% 计入应纳税所得额，按 20% 税率缴纳（实际税负 5%）。',
      '上述政策执行至 2027 年底，具体适用口径以主管税务机关最新通知为准。',
    ].join('\n');
  }

  if (/开票|未开票|收入差异/.test(question)) {
    return [
      '未开票收入同样需要按纳税义务发生时间如实申报：',
      '1. 分别导出开票明细、账载收入台账与增值税/所得税申报表，逐笔比对差异。',
      '2. 核实是否存在跨期开票、预收款、红字冲销或未开票收入漏报情形。',
      '3. 整理差异说明并留存合同、收款流水备查；如需更正申报请由专业财务人员复核。',
    ].join('\n');
  }

  if (/毛利率/.test(question)) {
    return [
      '毛利率偏离行业基准本身不构成违法结论，但易触发税务预警：',
      '1. 核对收入确认与成本结转是否匹配，检查存货盘点、暂估入库及跨期成本。',
      '2. 结合促销降价、原材料涨价或新业务结构变化，准备可追溯的业务说明。',
      '3. 留存采购合同、入库单与定价记录，便于后续解释。',
    ].join('\n');
  }

  if (/费用|占比/.test(question)) {
    return [
      '销售/管理费用占比偏高时，建议重点核查：',
      '1. 费用的真实性与经营相关性，排除与生产经营无关的支出。',
      '2. 发票、合同、付款凭证及审批单据是否齐全合规，注意业务招待费、广宣费等限额扣除项目。',
      '3. 整理大额费用明细及业务背景说明，汇算清缴前由专业人员复核纳税调整项。',
    ].join('\n');
  }

  if (/报告|风险|健康/.test(question)) {
    if (typeof context.healthIndex === 'number') {
      const risksText = context.riskNames?.length ? context.riskNames.join('、') : '暂无已检出风险';
      return [
        `当前报告健康分为 ${context.healthIndex}/100，已检出风险：${risksText}。`,
        '建议按以下顺序推进：',
        '1. 前往「风险分析」页，优先查看高风险事项并点击生成风险解释；',
        '2. 前往「健康报告」页生成整改方案与 Checklist，核对凭证后复检。',
      ].join('\n');
    }
    return '当前尚未生成税务健康报告。请先前往「驾驶舱」点击「体验 Demo 企业」，或在「数据上传」页导入财税数据完成检测。';
  }

  return '在线问答暂不可用，当前已切换为离线快捷回复模式。您可以点击上方常见问题快速查看合规要点，或稍后点击「重试」重新连接在线问答。';
}

export default function ContactWidget() {
  const { desensitizeEnabled, setDesensitizeEnabled } = useWorkbench();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ question: string; reason: string } | null>(null);
  const [payloadModalOpen, setPayloadModalOpen] = useState(false);
  const [inspectedRecord, setInspectedRecord] = useState<OutboundAIPayloadRecord | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  function openChatPayloadInspector() {
    const profile = loadProfile();
    const entityContext = buildProfileDesensitizerContext(profile);
    setDesensitizerContext(entityContext);
    const sent = getOutboundAIPayload('chat:latest');
    if (sent && sent.desensitized === desensitizeEnabled && !input.trim()) {
      setInspectedRecord(sent);
    } else {
      const sampleHistory = [
        ...messages
          .filter((item) => item.role === 'user' || item.source === 'qwen')
          .slice(-11)
          .map((item) => ({ role: item.role, content: item.content.slice(0, 600) })),
        ...(input.trim()
          ? [{ role: 'user' as const, content: input.trim().slice(0, 500) }]
          : messages.length === 0
            ? [{ role: 'user' as const, content: `请结合${profile.name}当前报告说明重点核查程序` }]
            : []),
      ];
      const preview = prepareChatAIPayload(sampleHistory, buildContext(), {
        desensitize: desensitizeEnabled,
        context: entityContext,
      });
      setInspectedRecord({
        key: 'chat:latest',
        task: 'chat',
        endpoint: 'POST /.netlify/functions/qwen-explain',
        sentAt: new Date().toISOString(),
        isPreview: !sent || Boolean(input.trim()),
        desensitized: preview.desensitized,
        replacedCount: preview.replacedCount,
        payload: preview.payload as unknown as Record<string, unknown>,
      });
    }
    setPayloadModalOpen(true);
  }

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, pending, isOpen]);

  const lastAiMessage = [...messages].reverse().find((item) => item.source === 'qwen' || item.source === 'offline');
  const isOfflineMode = lastAiMessage?.source === 'offline';
  const onlineHeaderLabel =
    lastAiMessage?.source === 'qwen'
      ? getOnlineBrandName(lastAiMessage.model) === '在线大模型'
        ? '在线大模型问答'
        : `${getOnlineBrandName(lastAiMessage.model)} 在线问答`
      : 'AI 在线问答';

  async function sendQuestion(rawQuestion: string, options: { appendUser?: boolean } = {}) {
    const question = rawQuestion.trim().slice(0, 500);
    if (!question || pending) return;
    const { appendUser = true } = options;

    const userMsg: ChatMessage = {
      id: createMessageId('user'),
      role: 'user',
      content: question,
    };
    const base = appendUser ? [...messages, userMsg] : messages;
    if (appendUser) {
      setMessages(base);
    }

    const history = base
      .filter((item) => item.role === 'user' || item.source === 'qwen')
      .slice(-12)
      .map((item) => ({
        role: item.role,
        content: item.content.slice(0, 600),
      }));

    const profile = loadProfile();
    setDesensitizerContext(buildProfileDesensitizerContext(profile));
    const context = buildContext();
    setPending(true);
    setError(null);

    try {
      const response = await chatWithAssistant(history, context);
      setMessages((current) => [
        ...current,
        {
          id: createMessageId('qwen'),
          role: 'assistant',
          content: response.reply,
          source: 'qwen',
          model: response.model,
        },
      ]);
    } catch (err) {
      const reason = getFallbackReason(err);
      setError({ question, reason });
      setMessages((current) => [
        ...current,
        {
          id: createMessageId('offline'),
          role: 'assistant',
          content: buildOfflineReply(question, context),
          source: 'offline',
          fallbackReason: reason,
        },
      ]);
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || pending) return;
    const question = input;
    setInput('');
    void sendQuestion(question);
  }

  function handleBookConsultation() {
    setMessages((current) => [
      ...current,
      {
        id: createMessageId('sys'),
        role: 'assistant',
        content:
          '已记录您的预约意向（演示）：顾问服务时间为工作日 9:00-18:00。本演示版本不收集联系方式，正式版将对接顾问排期；您也可以直接描述问题，我先为您解答。',
        source: 'system',
      },
    ]);
  }

  function handleAskWithReport() {
    const report = loadReport();
    if (!report) {
      setMessages((current) => [
        ...current,
        {
          id: createMessageId('sys'),
          role: 'assistant',
          content:
            '当前还没有已生成的税务健康报告。请先前往「驾驶舱」点击「体验 Demo 企业」，或前往「数据上传」页导入财税数据完成检测后再提问。',
          source: 'system',
        },
      ]);
      return;
    }

    const riskList = report.risks.slice(0, 8).map((risk) => risk.riskName).join('、') || '暂无';
    void sendQuestion(
      `请根据我当前的税务健康报告（健康分 ${report.healthIndex}，已检出：${riskList}），说明应优先处理哪些风险以及下一步怎么做？`,
    );
  }

  function handleClearChat() {
    setMessages([]);
    setError(null);
  }

  return (
    <>
      <div
        className="fixed bottom-4 right-4 z-40 flex flex-col-reverse items-end gap-3"
        aria-live="polite"
      >
      {/* 面板 */}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="panel"
            initial={{ opacity: 0, scale: 0.92, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 10 }}
            transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
            style={{ transformOrigin: 'bottom right' }}
            className={cn(
              'w-[380px] h-[560px] max-h-[calc(100vh-120px)] overflow-hidden bg-white rounded-[20px]',
              'border border-slate-200/80 shadow-[0_12px_48px_rgba(15,23,42,0.16)]',
              'flex flex-col',
              'max-[420px]:w-[calc(100vw-32px)]',
            )}
          >
            {/* 头部深海蓝底 */}
            <div className="relative bg-brand text-white overflow-hidden shrink-0">
              <div
                className="absolute -right-12 -top-16 w-[180px] h-[180px] rounded-full"
                style={{ backgroundColor: 'rgba(255,255,255,0.07)' }}
              />
              <div className="relative px-5 pt-4 pb-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="size-9 rounded-full flex items-center justify-center font-semibold text-sm shrink-0"
                      style={{ backgroundColor: 'rgba(255,255,255,0.18)' }}
                    >
                      税
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">AI 税务小助手</p>
                      <p
                        className={cn(
                          'text-[11px] font-medium',
                          isOfflineMode ? 'text-amber-200' : 'text-blue-100',
                        )}
                      >
                        {isOfflineMode ? '离线快捷回复模式' : onlineHeaderLabel}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearChat}
                        disabled={pending}
                        className="ts-focus-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-white/90 transition-colors hover:bg-white/20 disabled:opacity-50"
                        style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}
                        aria-label="清空对话"
                      >
                        <Trash2 className="size-3" />
                        清空对话
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      className="ts-focus-ring size-7 rounded-full flex items-center justify-center transition-colors hover:bg-white/25"
                      style={{ backgroundColor: 'rgba(255,255,255,0.15)' }}
                      aria-label="关闭联系面板"
                    >
                      <X className="size-3.5 text-white" />
                    </button>
                  </div>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-white/85">
                  可结合当前被审计单位/企业画像与聚合风险指标解答财税合规问题（原始台账明细不出端）。
                </p>
              </div>
            </div>

            {/* 本地脱敏开关 + 查看脱敏报文栏 */}
            <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3.5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Switch
                    id="chat-desensitize-switch"
                    aria-label="小助手本地脱敏开关"
                    checked={desensitizeEnabled}
                    onCheckedChange={setDesensitizeEnabled}
                  />
                  {desensitizeEnabled ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      <ShieldCheck className="size-3" />
                      本地脱敏已开启（合规）
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      <AlertTriangle className="size-3" />
                      本地脱敏已关闭
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={openChatPayloadInspector}
                  className="ts-focus-ring inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <FileCode2 className="size-3 text-brand-2" />
                  查看发给 AI 的脱敏报文
                </button>
              </div>
              {!desensitizeEnabled && (
                <p
                  role="status"
                  className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[10px] font-medium leading-4 text-amber-900"
                >
                  <AlertTriangle className="mt-0.5 size-3 shrink-0 text-amber-600" />
                  <span>已关闭脱敏：仅建议企业内部测试使用，事务所审阅客户资料请保持开启</span>
                </p>
              )}
            </div>

            {/* 主体滚动区 */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3 bg-slate-50/50">
              {/* 快捷操作 */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleAskWithReport}
                  disabled={pending}
                  className={cn(
                    'ts-focus-ring w-full flex items-center justify-between px-3.5 py-2.5',
                    'rounded-xl border border-brand-100 bg-brand-soft/70 text-brand',
                    'hover:bg-brand-soft transition-colors disabled:opacity-50',
                  )}
                >
                  <span className="flex items-center gap-2 text-xs font-semibold">
                    <FileSearch className="size-4 shrink-0" />
                    基于当前报告提问
                  </span>
                  <span className="text-[11px] text-brand-2">结合健康分与风险</span>
                </button>

                <button
                  type="button"
                  onClick={handleBookConsultation}
                  disabled={pending}
                  className={cn(
                    'ts-focus-ring w-full flex items-center justify-between px-3.5 py-2.5',
                    'rounded-xl border border-slate-200 bg-white text-slate-700',
                    'hover:bg-slate-50 transition-colors disabled:opacity-50',
                  )}
                >
                  <span className="flex items-center gap-2 text-xs font-medium">
                    <Calendar className="size-4 text-slate-500 shrink-0" />
                    预约税务咨询
                  </span>
                  <span className="text-[11px] text-slate-400">工作日 9:00-18:00</span>
                </button>
              </div>

              {/* 常见问题 */}
              <div>
                <p className="text-[11px] font-medium text-slate-500 mb-2">常见问题（点击直接提问）</p>
                <div className="flex flex-wrap gap-1.5">
                  {FAQ_ITEMS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={pending}
                      onClick={() => void sendQuestion(item.question)}
                      className={cn(
                        'ts-focus-ring px-2.5 py-1.5 text-xs rounded-md',
                        'border border-slate-200 bg-white text-slate-700',
                        'hover:border-brand-100 hover:bg-brand-soft hover:text-brand transition-colors',
                        'disabled:opacity-50',
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 消息列表 */}
              {messages.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  {messages.map((msg) => {
                    if (msg.role === 'user') {
                      return (
                        <div key={msg.id} className="flex justify-end">
                          <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-3.5 py-2.5 text-xs leading-5 text-white whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className="flex justify-start">
                        <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2.5 text-xs leading-5 text-slate-700 shadow-xs">
                          {msg.source === 'qwen' && (() => {
                            const brand = getOnlineBrandName(msg.model);
                            const chatLabel = brand === '在线大模型' ? '在线大模型回答' : `${brand} 在线回答`;
                            return (
                              <p className="mb-1.5 inline-flex items-center gap-1 rounded-full border border-status-ok-line bg-status-ok-soft px-2 py-0.5 text-[10px] font-semibold text-status-ok">
                                <Sparkles className="size-3" />
                                {chatLabel}{msg.model ? ` · ${msg.model}` : ''}
                              </p>
                            );
                          })()}
                          {msg.source === 'offline' && (
                            <div className="mb-1.5 rounded-lg border border-status-warn-line bg-status-warn-soft px-2 py-1 text-[10px] text-status-warn">
                              <p className="flex items-center gap-1 font-semibold">
                                <AlertTriangle className="size-3 shrink-0" />
                                离线快捷回复 · 非 AI 生成
                              </p>
                              <p className="mt-0.5 opacity-90">
                                降级原因：{describeFallbackReason(msg.fallbackReason)}
                              </p>
                            </div>
                          )}
                          {msg.source === 'system' && (
                            <p className="mb-1.5 inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                              系统提示
                            </p>
                          )}
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 加载中气泡 */}
              {pending && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-500">
                    <Loader2 className="size-3.5 animate-spin text-brand" />
                    正在思考…
                  </div>
                </div>
              )}

              {/* 错误提示与重试 */}
              {error && !pending && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 rounded-xl border border-status-warn-line bg-status-warn-soft px-3 py-2 text-[11px] text-status-warn"
                >
                  <p className="leading-4">
                    在线问答暂不可用：{describeFallbackReason(error.reason)}
                  </p>
                  <button
                    type="button"
                    onClick={() => void sendQuestion(error.question, { appendUser: false })}
                    className="ts-focus-ring inline-flex shrink-0 items-center gap-1 rounded-md border border-status-warn-line bg-white px-2 py-1 text-[11px] font-semibold text-status-warn hover:bg-amber-50"
                  >
                    <RefreshCw className="size-3" />
                    重试
                  </button>
                </div>
              )}
            </div>

            {/* 输入区 */}
            <form onSubmit={handleSubmit} className="shrink-0 border-t border-slate-100 bg-white px-4 pt-3 pb-2.5">
              <div
                className={cn(
                  'flex items-center gap-2 px-3 py-2',
                  'border border-slate-200 rounded-xl',
                  'focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15',
                  'transition-all',
                )}
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={pending}
                  placeholder="输入您的税务问题..."
                  className={cn(
                    'flex-1 bg-transparent outline-none text-xs text-slate-800',
                    'placeholder:text-slate-400 disabled:opacity-50',
                  )}
                />
                <button
                  type="submit"
                  disabled={pending || !input.trim()}
                  className={cn(
                    'ts-focus-ring size-8 rounded-full bg-brand flex items-center justify-center shrink-0 text-white',
                    'hover:bg-brand-600 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none',
                  )}
                  aria-label="发送"
                >
                  <Send className="size-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-center text-[10px] text-slate-400">
                AI 回答仅供参考，不构成税务意见；风险结论以规则引擎为准
              </p>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 气泡按钮 */}
      <motion.button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        className={cn(
          'ts-focus-ring size-14 rounded-full bg-brand text-white',
          'flex items-center justify-center',
          'shadow-[0_4px_16px_rgba(26,54,93,0.35)]',
          'hover:bg-brand-600',
          'transition-colors',
        )}
        aria-label={isOpen ? '关闭联系面板' : '打开联系面板'}
      >
        {isOpen ? <X className="size-5" /> : <MessageCircle className="size-5" />}
      </motion.button>
      </div>
      <DesensitizedPayloadModal
        open={payloadModalOpen}
        onOpenChange={setPayloadModalOpen}
        record={inspectedRecord}
        title="AI 税务小助手 · 外发脱敏请求报文"
      />
    </>
  );
}
