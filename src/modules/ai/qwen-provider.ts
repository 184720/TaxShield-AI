import { z } from 'zod';
import type { AIExplanationRequest, AIProvider } from './types';
import type { RiskLevel } from '@/modules/domain/types';
import type { RectificationPlan } from '@/modules/rectification';
import { AIProxyError, isTimeoutError } from './fallback-reason';
import { mockProvider } from './mock-provider';
import { assertSafeChatReply, validateQwenExplanation, validateQwenRemediation } from './schema';
import {
  prepareChatAIPayload,
  prepareRiskAIPayload,
  recordOutboundAIPayload,
} from '@/modules/privacy';

const CLIENT_TIMEOUT_MS = 12000;
const SAFE_ERROR_CODE = /^[a-z0-9_]{1,64}$/;

type ProviderMeta = { provider: 'qwen'; model: string; generatedAt: string };

export interface ChatContext {
  industry?: string;
  taxpayerType?: string;
  healthIndex?: number | null;
  overallLevel?: RiskLevel | null;
  riskNames?: string[];
  matchedLaws?: string[];
}

const ChatResponseSchema = z.object({
  data: z.object({
    reply: z.string().min(1).max(4000),
  }),
  meta: z.object({
    provider: z.literal('qwen'),
    model: z.string().min(1),
    generatedAt: z.string().datetime(),
  }),
});

async function postProxy(body: unknown): Promise<{ data: unknown; meta: ProviderMeta }> {
  let response: Response;
  try {
    response = await fetch('/.netlify/functions/qwen-explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new AIProxyError(isTimeoutError(error) ? 'timeout' : 'network_error');
  }

  if (!response.ok) {
    let reason = `http_${response.status}`;
    try {
      const payload = (await response.json()) as { error?: unknown };
      if (typeof payload?.error === 'string' && SAFE_ERROR_CODE.test(payload.error)) {
        reason = payload.error;
      }
    } catch {
      // Fall back to http_<status> when response is not JSON.
    }
    throw new AIProxyError(reason);
  }

  try {
    return (await response.json()) as { data: unknown; meta: ProviderMeta };
  } catch {
    throw new AIProxyError('schema_invalid');
  }
}

export const qwenProvider: AIProvider = {
  async explainRisk({ reportId, riskRecord }: AIExplanationRequest) {
    const prepared = prepareRiskAIPayload('explanation', reportId, riskRecord);
    recordOutboundAIPayload({
      key: `explanation:${reportId}:${riskRecord.id}`,
      task: 'explanation',
      endpoint: 'POST /.netlify/functions/qwen-explain',
      sentAt: new Date().toISOString(),
      isPreview: false,
      desensitized: prepared.desensitized,
      replacedCount: prepared.replacedCount,
      payload: prepared.payload as unknown as Record<string, unknown>,
    });
    const result = await postProxy(prepared.payload);
    try {
      const validated = validateQwenExplanation(result.data, reportId, prepared.sanitizedRiskRecord, result.meta);
      return {
        ...validated,
        evidence: riskRecord.evidence.map((item) => ({ ...item })),
      };
    } catch (error) {
      if (error instanceof AIProxyError) throw error;
      throw new AIProxyError('schema_invalid');
    }
  },
  generateRemediationPlan: mockProvider.generateRemediationPlan,
};

export async function generateQwenRemediation(
  riskRecord: AIExplanationRequest['riskRecord'],
  reportId: string,
): Promise<RectificationPlan> {
  const prepared = prepareRiskAIPayload('remediation', reportId, riskRecord);
  recordOutboundAIPayload({
    key: `remediation:${reportId}:${riskRecord.id}`,
    task: 'remediation',
    endpoint: 'POST /.netlify/functions/qwen-explain',
    sentAt: new Date().toISOString(),
    isPreview: false,
    desensitized: prepared.desensitized,
    replacedCount: prepared.replacedCount,
    payload: prepared.payload as unknown as Record<string, unknown>,
  });
  const result = await postProxy(prepared.payload);
  try {
    const data = validateQwenRemediation(result.data, reportId, prepared.sanitizedRiskRecord);
    return {
      id: `rectification-${reportId}-${riskRecord.id}`,
      riskId: riskRecord.id,
      reportId,
      summary: data.summary,
      steps: data.steps,
      requiredMaterials: data.requiredMaterials,
      precautions: data.precautions,
      status: 'pending',
      ...result.meta,
    };
  } catch (error) {
    if (error instanceof AIProxyError) throw error;
    throw new AIProxyError('schema_invalid');
  }
}

export async function chatWithAssistant(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  context?: ChatContext,
): Promise<{ reply: string; provider: 'qwen'; model: string; generatedAt: string }> {
  const prepared = prepareChatAIPayload(messages, context);
  recordOutboundAIPayload({
    key: 'chat:latest',
    task: 'chat',
    endpoint: 'POST /.netlify/functions/qwen-explain',
    sentAt: new Date().toISOString(),
    isPreview: false,
    desensitized: prepared.desensitized,
    replacedCount: prepared.replacedCount,
    payload: prepared.payload as unknown as Record<string, unknown>,
  });
  const result = await postProxy(prepared.payload);
  try {
    const parsed = ChatResponseSchema.parse(result);
    assertSafeChatReply(parsed.data.reply);
    return {
      reply: parsed.data.reply,
      provider: parsed.meta.provider,
      model: parsed.meta.model,
      generatedAt: parsed.meta.generatedAt,
    };
  } catch (error) {
    if (error instanceof AIProxyError) throw error;
    throw new AIProxyError('schema_invalid');
  }
}
