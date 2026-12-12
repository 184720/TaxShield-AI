import type { AIExplanation, RemediationPlan, RiskRecord } from '@/modules/domain/types';

export type { AIExplanation } from '@/modules/domain/types';

export interface AIExplanationRequest {
  reportId: string;
  riskRecord: RiskRecord;
  prompt: string;
}

export interface AIProvider {
  explainRisk(request: AIExplanationRequest): Promise<unknown>;
  generateRemediationPlan(risk: RiskRecord): Promise<RemediationPlan>;
}
