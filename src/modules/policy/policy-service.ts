import type { Industry, RiskRecord } from '@/modules/domain/types';
import { matchPrcLawsForRisk, type PolicyMatchContext } from './prc-laws';
import { POLICY_LIBRARY } from './policy-store';
import type { PolicyArticle } from './types';

function keywordsForRisk(risk: RiskRecord) {
  return `${risk.riskName} ${risk.category} ${risk.reason}`
    .toLowerCase()
    .split(/[，。、\s]+/)
    .filter((item) => item.length >= 2);
}

/** Policy matching is post-detection explanation only; it cannot change a risk decision. */
export function getPoliciesForRisk(
  riskRecord: RiskRecord,
  industry?: Industry,
  context?: PolicyMatchContext,
): PolicyArticle[] {
  const matched = matchPrcLawsForRisk(riskRecord, industry, context);
  if (matched.length) return matched;

  const nonConditionalLibrary = POLICY_LIBRARY.filter((policy) => policy.id !== 'PRC-AUD-LAW2021');
  const byCategory = nonConditionalLibrary.filter((policy) => policy.riskTypes.includes(riskRecord.category));
  if (byCategory.length) return byCategory.slice(0, 5);

  const keywords = keywordsForRisk(riskRecord);
  return nonConditionalLibrary
    .filter((policy) => {
      const content = `${policy.title} ${policy.content}`.toLowerCase();
      return (!industry || policy.industries.includes(industry)) && keywords.some((keyword) => content.includes(keyword));
    })
    .slice(0, 4);
}
