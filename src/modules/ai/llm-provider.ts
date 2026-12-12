import type { AIProvider } from './types';
import { describeFallbackReason, getFallbackReason } from './fallback-reason';
import { mockProvider } from './mock-provider';
import { qwenProvider } from './qwen-provider';
import { validateAIExplanation } from './schema';

export function createLLMProvider(provider?: string): AIProvider {
  return {
    async explainRisk(request) {
      if (provider === 'qwen') {
        try {
          return validateAIExplanation(await qwenProvider.explainRisk(request), request.reportId, request.riskRecord);
        } catch (error) {
          // Do not log financial data, prompts, provider responses, or credentials.
          const fallbackReason = getFallbackReason(error);
          const result = validateAIExplanation(await mockProvider.explainRisk(request), request.reportId, request.riskRecord);
          return {
            ...result,
            fallbackReason,
            disclaimer: `当前为 Mock 离线备用解释（在线模型未成功返回：${describeFallbackReason(fallbackReason)}）。${result.disclaimer}`,
          };
        }
      }
      const result = validateAIExplanation(await mockProvider.explainRisk(request), request.reportId, request.riskRecord);
      return {
        ...result,
        fallbackReason: 'mock_mode',
        disclaimer: `当前为 Mock 离线演示解释。${result.disclaimer}`,
      };
    },
    generateRemediationPlan: mockProvider.generateRemediationPlan,
  };
}
