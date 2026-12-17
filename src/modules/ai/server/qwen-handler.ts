import { z } from 'zod';
import type { RiskRecord } from '../../domain/types';
import { isTimeoutError } from '../fallback-reason';
import { createChatMessages, createQwenMessages, createQwenRemediationMessages } from '../prompts';
import {
  assertSafeChatReply,
  groundQwenExplanationNumbers,
  QWEN_EXPLANATION_KEYS,
  QWEN_REMEDIATION_KEYS,
  validateQwenExplanation,
  validateQwenRemediation,
} from '../schema';

const UPSTREAM_TIMEOUT_MS = 8500;
const MAX_TOKENS = 1000;
const SERVER_COOLDOWN_MS = 60_000;

const short = z.string().min(1).max(2000);
const evidenceValue = z.union([short, z.number().finite()]);

const riskTaskSchema = z.object({
  task: z.enum(['explanation', 'remediation']),
  reportId: z.string().min(1).max(160),
  riskRecord: z.object({
    id: z.string().min(1).max(120),
    category: short,
    riskName: short,
    level: z.enum(['low', 'medium', 'high']),
    reason: short,
    evidence: z.array(z.object({
      label: short.optional(),
      value: evidenceValue.optional(),
      comparison: evidenceValue.optional(),
    })).min(1).max(100),
    policyReferences: z.array(z.object({
      id: short,
      title: short,
      documentNumber: short,
      issuer: short,
      effectiveDate: short,
      status: z.enum(['current', 'review-required', 'superseded']),
      articleNumber: short,
      content: short,
      riskTypes: z.array(short).max(20),
      industries: z.array(z.enum(['software', 'trade', 'manufacturing', 'catering'])).max(4),
      lawCategory: z.enum(['tax', 'accounting', 'audit', 'economic']).optional(),
      scopeBoundary: short.optional(),
    })).max(20),
  }),
}).strict();

const chatSchema = z.object({
  task: z.literal('chat'),
  messages: z.array(
    z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string().trim().min(1).max(1000),
    }).strict(),
  ).min(1).max(16),
  context: z.object({
    industry: z.string().max(40).optional(),
    taxpayerType: z.string().max(40).optional(),
    healthIndex: z.number().min(0).max(100).nullable().optional(),
    overallLevel: z.enum(['low', 'medium', 'high']).nullable().optional(),
    riskNames: z.array(z.string().max(80)).max(12).optional(),
    matchedLaws: z.array(z.string().max(120)).max(16).optional(),
  }).strict().optional(),
}).strict();

const requestSchema = z.union([riskTaskSchema, chatSchema]);

const reply = (status: number, error: string, cause?: string) =>
  Response.json(
    { error },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...(cause ? { 'X-TaxShield-Schema-Cause': cause } : {}),
      },
    },
  );

function classifySchemaError(error: unknown): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const path = (issue?.path?.map(String).join('_') || 'root')
      .replace(/[^a-z0-9_]/gi, '_')
      .toLowerCase();
    const code = String(issue?.code || 'invalid')
      .replace(/[^a-z0-9_]/gi, '_')
      .toLowerCase();
    return `zod_${path}_${code}`.slice(0, 64);
  }
  const msg = error instanceof Error ? error.message : '';
  if (msg.includes('Mismatched source identifiers')) return 'id_mismatch';
  if (msg.includes('Unknown evidence')) return 'unknown_evidence';
  if (msg.includes('Unknown policy')) return 'unknown_policy';
  if (msg.includes('Unsupported policy citation')) return 'unsupported_citation';
  if (msg.includes('Unsupported numeric evidence')) return 'unsupported_number';
  if (msg.includes('Model attempted a risk decision')) return 'risk_decision';
  if (msg.includes('Model attempted a legal determination')) return 'legal_determination';
  return 'unknown_validation_error';
}

const recentResponses = new Map<string, { expiresAt: number; body: unknown }>();

function isOriginAllowed(request: Request, env: Record<string, string | undefined>): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;

  const allowedList = (env.QWEN_ALLOWED_ORIGIN || '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  for (const item of allowedList) {
    try {
      if (new URL(item).origin === originUrl.origin) return true;
    } catch {
      // Ignore malformed configured origin entries.
    }
  }

  const candidateHosts = new Set<string>();
  try {
    const reqHost = new URL(request.url).host.trim().toLowerCase();
    if (reqHost) candidateHosts.add(reqHost);
  } catch {
    // Ignore malformed request URL.
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedHost) candidateHosts.add(forwardedHost);

  const hostHeader = request.headers.get('host')?.trim().toLowerCase();
  if (hostHeader) candidateHosts.add(hostHeader);

  return candidateHosts.has(originUrl.host.toLowerCase());
}

function pickKeys(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const key of keys) {
    if (key in source) picked[key] = source[key];
  }
  return picked;
}

function normalizeChatMessages(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
): Array<{ role: 'user' | 'assistant'; content: string }> | null {
  const normalized: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const item of messages) {
    if (normalized.length === 0 && item.role === 'assistant') continue;
    const previous = normalized[normalized.length - 1];
    if (previous && previous.role === item.role) {
      previous.content = `${previous.content}\n${item.content}`;
    } else {
      normalized.push({ role: item.role, content: item.content });
    }
  }
  if (normalized.length === 0 || normalized[normalized.length - 1].role !== 'user') return null;
  return normalized;
}

type QwenCallResult =
  | { ok: true; content: string; model: string }
  | { ok: false; response: Response };

function isAliyunHostname(hostname: string): boolean {
  return (
    hostname === 'dashscope.aliyuncs.com' ||
    hostname.endsWith('.maas.aliyuncs.com') ||
    hostname === 'dashscope-intl.aliyuncs.com'
  );
}

function isDeepSeekHostname(hostname: string): boolean {
  return hostname === 'api.deepseek.com';
}

function resolveEndpoint(env: Record<string, string | undefined>, preferDeepSeek: boolean): string {
  const aiBase = env.AI_BASE_URL?.trim();
  if (aiBase) return aiBase;

  const qwenBase = env.QWEN_BASE_URL?.trim();
  if (qwenBase) {
    if (preferDeepSeek) {
      try {
        if (isAliyunHostname(new URL(qwenBase).hostname)) {
          return 'https://api.deepseek.com';
        }
      } catch {
        return qwenBase;
      }
    }
    return qwenBase;
  }

  return preferDeepSeek ? 'https://api.deepseek.com' : 'https://dashscope.aliyuncs.com/compatible-mode/v1';
}

function resolveModel(env: Record<string, string | undefined>, isDeepSeekHost: boolean): string {
  const aiModel = env.AI_MODEL?.trim();
  if (aiModel) return aiModel;

  const qwenModel = env.QWEN_MODEL?.trim();
  if (isDeepSeekHost) {
    if (qwenModel && !/^qwen/i.test(qwenModel)) return qwenModel;
    return 'deepseek-chat';
  }

  return qwenModel || 'qwen-plus';
}

async function callQwen(
  env: Record<string, string | undefined>,
  key: string,
  preferDeepSeek: boolean,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  jsonMode: boolean,
): Promise<QwenCallResult> {
  const endpoint = resolveEndpoint(env, preferDeepSeek);
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, response: reply(503, 'invalid_provider_endpoint') };
  }
  const isAliyunHost = isAliyunHostname(url.hostname);
  const isDeepSeekHost = isDeepSeekHostname(url.hostname);
  // Configuration is server-only; constrain destinations to Alibaba DashScope and DeepSeek official endpoints.
  if (url.protocol !== 'https:' || !(isAliyunHost || isDeepSeekHost)) {
    return { ok: false, response: reply(503, 'invalid_provider_endpoint') };
  }

  const resolvedModel = resolveModel(env, isDeepSeekHost);
  const isAliyunDomain = url.hostname === 'aliyuncs.com' || url.hostname.endsWith('.aliyuncs.com');

  let response: Response;
  try {
    response = await fetch(`${endpoint.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: resolvedModel,
        messages,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        ...(isAliyunDomain ? { enable_thinking: false } : {}),
        temperature: jsonMode ? 0.1 : 0.3,
        max_tokens: MAX_TOKENS,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    });
  } catch (error) {
    if (isTimeoutError(error)) return { ok: false, response: reply(504, 'timeout') };
    console.error('QWEN API ERROR: unreachable');
    return { ok: false, response: reply(502, 'provider_unreachable') };
  }

  if (!response.ok) {
    console.error(`QWEN API ERROR: HTTP ${response.status}`);
    return { ok: false, response: reply(502, `provider_error_${response.status}`) };
  }

  let result: { model?: unknown; choices?: Array<{ finish_reason?: unknown; message?: { content?: unknown } }> };
  try {
    result = await response.json();
  } catch (error) {
    if (isTimeoutError(error)) return { ok: false, response: reply(504, 'timeout') };
    return { ok: false, response: reply(502, 'schema_invalid', 'upstream_json') };
  }

  if (result.choices?.[0]?.finish_reason !== 'stop') {
    return { ok: false, response: reply(502, 'incomplete_response') };
  }
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    return { ok: false, response: reply(502, 'schema_invalid', 'empty_content') };
  }

  return {
    ok: true,
    content,
    model: String(result.model || resolvedModel),
  };
}

export async function handleQwenRequest(request: Request, env: Record<string, string | undefined>): Promise<Response> {
  if (request.method !== 'POST') return reply(405, 'method_not_allowed');
  if (!isOriginAllowed(request, env)) return reply(403, 'origin_not_allowed');
  const origin = request.headers.get('origin') || '';

  // Prefer DeepSeek when configured, then DashScope's standard variable name,
  // while retaining the legacy QWEN_API_KEY variable for compatibility.
  const deepseekKey = env.DEEPSEEK_API_KEY?.trim();
  const dashscopeKey = env.DASHSCOPE_API_KEY?.trim();
  const qwenKey = env.QWEN_API_KEY?.trim();
  const key = deepseekKey || dashscopeKey || qwenKey;
  const preferDeepSeek = Boolean(deepseekKey);
  if (!key) return reply(503, 'provider_not_configured');
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, 'json_required');
  if (Number(request.headers.get('content-length')) > 32768) return reply(413, 'request_too_large');

  let input: z.infer<typeof requestSchema>;
  try {
    // Stream cap prevents an unbounded body allocation on the public endpoint.
    const reader = request.body?.getReader();
    if (!reader) return reply(400, 'invalid_request');
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32768) {
        await reader.cancel();
        return reply(413, 'request_too_large');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    input = requestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return reply(400, 'invalid_request');
  }

  if (input.task === 'chat') {
    const normalized = normalizeChatMessages(input.messages);
    if (!normalized) return reply(400, 'invalid_request');

    const callResult = await callQwen(env, key, preferDeepSeek, createChatMessages(normalized, input.context), false);
    if ('response' in callResult) return callResult.response;

    const replyText = callResult.content.trim().slice(0, 1200);
    if (!replyText) return reply(502, 'schema_invalid', 'chat_empty');
    try {
      assertSafeChatReply(replyText);
    } catch (error) {
      const cause = classifySchemaError(error);
      console.error('QWEN SCHEMA INVALID', cause, (error as Error)?.message?.slice(0, 300));
      return reply(502, 'schema_invalid', cause);
    }

    return Response.json(
      {
        data: { reply: replyText },
        meta: { provider: 'qwen', model: callResult.model, generatedAt: new Date().toISOString() },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const cacheKey = `${origin}:${input.task}:${input.reportId}:${input.riskRecord.id}`;
  const cached = recentResponses.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return Response.json(cached.body, { headers: { 'Cache-Control': 'no-store', 'X-TaxShield-Deduplicated': 'true' } });
  }

  const risk = {
    ...input.riskRecord,
    evidence: input.riskRecord.evidence.map((item, index) => ({
      label: item.label?.trim() || `证据${index + 1}`,
      value: item.value == null ? '未提供' : String(item.value),
      ...(item.comparison == null ? {} : { comparison: String(item.comparison) }),
    })),
  } as RiskRecord;

  const isRemediation = input.task === 'remediation';
  const callResult = await callQwen(
    env,
    key,
    preferDeepSeek,
    isRemediation ? createQwenRemediationMessages(input.reportId, risk) : createQwenMessages(input.reportId, risk),
    true,
  );
  if ('response' in callResult) return callResult.response;

  let parsed: unknown;
  try {
    parsed = JSON.parse(callResult.content);
  } catch {
    console.error('QWEN SCHEMA INVALID', 'invalid json');
    return reply(502, 'schema_invalid', 'bad_json');
  }

  const stamped = {
    ...pickKeys(parsed, isRemediation ? QWEN_REMEDIATION_KEYS : QWEN_EXPLANATION_KEYS),
    riskId: risk.id,
    reportId: input.reportId,
  };
  const generatedAt = new Date().toISOString();

  let data: unknown;
  try {
    if (isRemediation) {
      data = validateQwenRemediation(stamped, input.reportId, risk);
    } else {
      data = groundQwenExplanationNumbers(stamped, risk);
      validateQwenExplanation(data, input.reportId, risk, {
        provider: 'qwen',
        model: callResult.model,
        generatedAt,
      });
    }
  } catch (error) {
    const cause = classifySchemaError(error);
    console.error('QWEN SCHEMA INVALID', cause, (error as Error)?.message?.slice(0, 300));
    return reply(502, 'schema_invalid', cause);
  }

  const body = { data, meta: { provider: 'qwen', model: callResult.model, generatedAt } };
  recentResponses.set(cacheKey, { expiresAt: Date.now() + SERVER_COOLDOWN_MS, body });
  return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
}