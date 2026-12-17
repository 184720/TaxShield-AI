import type { AIExplanation, RiskRecord } from '@/modules/domain/types';
import { aiClient } from './ai-client';
import { createLLMProvider } from './llm-provider';
import { createRiskExplanationPrompt } from './prompts';
import { validateAIExplanation } from './schema';
import { isDesensitizeEnabled } from '@/modules/privacy';

const recent = new Map<string, { value: AIExplanation; expiresAt: number }>();
const COOLDOWN_MS = 60_000;

/**
 * This service accepts only an existing risk-engine result. It never calls the
 * engine and cannot create a new risk record.
 */
export async function explainRisk(reportId: string, riskRecord: RiskRecord): Promise<AIExplanation> {
  const prompt = createRiskExplanationPrompt(riskRecord);
  const key = `${reportId}:${riskRecord.id}:${isDesensitizeEnabled() ? '1' : '0'}`;
  const cached = recent.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const request = { reportId, riskRecord, prompt };
  try {
    const rawExplanation = await aiClient.explainRisk(request);
    const value = validateAIExplanation(rawExplanation, reportId, riskRecord);
    if (value.provider === 'qwen') {
      recent.set(key, { value, expiresAt: Date.now() + COOLDOWN_MS });
    }
    return value;
  } catch {
    const mockResult = await createLLMProvider('mock').explainRisk(request);
    const value = validateAIExplanation(
      { ...(mockResult as Record<string, unknown>), fallbackReason: 'schema_invalid' },
      reportId,
      riskRecord,
    );
    return value;
  }
}

export const AI_GENERATION_COOLDOWN_MS = COOLDOWN_MS;

export function clearExplanationCache(): void {
  recent.clear();
}
