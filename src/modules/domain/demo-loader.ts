import { saveCashflowAudit, saveProfile, saveReport } from '@/lib/taxshield-store';
import { clearExplanationCache } from '@/modules/ai/ai-service';
import { clearRemediationCache } from '@/modules/ai/remediation-service';
import { parseCashflowMatrix, registerCashflowEntities } from '@/modules/import/cashflow-parser';
import { setDesensitizerContext } from '@/modules/privacy';
import { buildCashflowAuditInput, runCashflowAudit, runRiskEngine } from '@/modules/risk-engine';
import {
  attachDemoClinicalEvidence,
  buildProfileDesensitizerContext,
  getDemoCasePreset,
  type DemoCaseId,
  type DemoCasePreset,
} from './demo-data';
import type { CashflowAuditResult, TaxHealthReport } from './types';

/**
 * 一键加载 2026 中国本土典型行业病历 Demo：
 * 1. 自动向 DesensitizerEngine 注册企业全称、主要交易对手、自然人姓名及预置流水中的对手/账号；
 * 2. 运行确定性风控规则引擎 + 中国现行四法条文匹配（含《审计法》专项补贴严格门控）；
 * 3. 自动解析预置银行/第三方平台流水并执行 4 条初筛规则（WP-CF-01~04）；
 * 4. 写入 taxshield-store（自动遵守 M1 的 incognitoMode 无痕审阅拦截，且普通模式仅存最多 30 条抽凭样本）。
 */
export function activateDemoCase(caseId: DemoCaseId): {
  preset: DemoCasePreset;
  report: TaxHealthReport;
  cashflowAudit: CashflowAuditResult;
} {
  const preset = getDemoCasePreset(caseId);
  if (!preset) {
    throw new Error(`未找到演示病历：${caseId}`);
  }

  setDesensitizerContext(buildProfileDesensitizerContext(preset.profile));
  clearExplanationCache();
  clearRemediationCache();

  const parsedCashflow = parseCashflowMatrix(preset.demoCashflowMatrix, {
    fileName: preset.demoCashflowFileName,
    auditedEnterpriseName: preset.profile.name,
  });
  registerCashflowEntities(parsedCashflow.transactions);

  const rawReport = runRiskEngine(preset.profile, preset.data, 'demo');
  const report = attachDemoClinicalEvidence(rawReport, preset);

  const cashflowAudit = runCashflowAudit(
    buildCashflowAuditInput(preset.profile, preset.data, parsedCashflow.transactions),
  );

  saveProfile(preset.profile);
  saveReport(report);
  saveCashflowAudit({
    profileId: preset.profile.id,
    enterpriseName: preset.profile.name,
    dataSource: 'demo',
    fileName: preset.demoCashflowFileName,
    analyzedAt: report.createdAt,
    headerMapping: parsedCashflow.headerMapping,
    result: cashflowAudit,
  });

  return { preset, report, cashflowAudit };
}
