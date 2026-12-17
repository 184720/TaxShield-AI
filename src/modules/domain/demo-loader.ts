import { saveProfile, saveReport } from '@/lib/taxshield-store';
import { clearExplanationCache } from '@/modules/ai/ai-service';
import { clearRemediationCache } from '@/modules/ai/remediation-service';
import { setDesensitizerContext } from '@/modules/privacy';
import { runRiskEngine } from '@/modules/risk-engine';
import {
  attachDemoClinicalEvidence,
  buildProfileDesensitizerContext,
  getDemoCasePreset,
  type DemoCaseId,
  type DemoCasePreset,
} from './demo-data';
import type { TaxHealthReport } from './types';

/**
 * 一键加载 2026 中国本土典型行业病历 Demo：
 * 1. 自动向 DesensitizerEngine 注册企业全称、主要交易对手及自然人姓名；
 * 2. 运行确定性风控规则引擎 + 中国现行四法条文匹配（含《审计法》专项补贴严格门控）；
 * 3. 写入 taxshield-store（自动遵守 M1 的 incognitoMode 无痕审阅拦截）。
 */
export function activateDemoCase(caseId: DemoCaseId): {
  preset: DemoCasePreset;
  report: TaxHealthReport;
} {
  const preset = getDemoCasePreset(caseId);
  if (!preset) {
    throw new Error(`未找到演示病历：${caseId}`);
  }

  setDesensitizerContext(buildProfileDesensitizerContext(preset.profile));
  clearExplanationCache();
  clearRemediationCache();

  const rawReport = runRiskEngine(preset.profile, preset.data, 'demo');
  const report = attachDemoClinicalEvidence(rawReport, preset);

  saveProfile(preset.profile);
  saveReport(report);

  return { preset, report };
}
