export { aiClient, aiMode } from './ai-client';
export { explainRisk } from './ai-service';
export { generateRemediationPlan } from './remediation-service';
export { describeFallbackReason, getOnlineBrandName, getOnlineSourceLabel } from './fallback-reason';
export { chatWithAssistant } from './qwen-provider';
export type { ChatContext } from './qwen-provider';
export type { AIExplanation, AIProvider } from './types';
