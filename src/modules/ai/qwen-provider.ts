import { z } from 'zod';
import type { AIExplanationRequest, AIProvider } from './types';
import type { RiskLevel } from '@/modules/domain/types';
import type { RectificationPlan } from '@/modules/rectification';
import { AIProxyError, isTimeoutError } from './fallback-reason';
import { mockProvider } from './mock-provider';
import { assertSafeChatReply, validateQwenExplanation, validateQwenRemediation } from './schema';

const CLIENT_TIMEOUT_MS = 12000;
const SAFE_ERROR_CODE = /^[a-z0-9_]{1,64}$/;

type ProviderMeta = { provider: 'qwen'; model: string; generatedAt: string };

export interface ChatContext {
  industry?: string;
  taxpayerType?: string;
  healthIndex?: number | null;
  overallLevel?: RiskLevel | null;
  riskNames?: string[];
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
    const result = await postProxy({ task: 'explanation', reportId, riskRecord });
    try {
      return validateQwenExplanation(result.data, reportId, riskRecord, result.meta);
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
  const result = await postProxy({ task: 'remediation', reportId, riskRecord });
  try {
    const data = validateQwenRemediation(result.data, reportId, riskRecord);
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
  const result = await postProxy({ task: 'chat', messages, context });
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
