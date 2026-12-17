import { formatMoney } from '@/components/TaxShieldPrimitives';
import { describeFallbackReason, getOnlineBrandName, getOnlineSourceLabel } from '@/modules/ai';
import { PRC_LAW_CATEGORY_META } from '@/modules/policy/prc-laws';
import { formatHealthScoreDelta, formatSignedMoneyDelta } from '@/modules/report/report-diff';
import { getWorkingPaperMeta, type ViewMode } from '@/modules/workbench/terminology';
import type {
  Industry,
  PolicyDocument,
  RemediationStatus,
  ReportDiff,
  RiskLevel,
  TaxHealthReport,
  TaxpayerType,
} from '@/modules/domain/types';
import type { ChecklistItem, RectificationPlan } from '@/modules/rectification';
import '../report-print.css';

const INDUSTRY_LABEL: Record<Industry, string> = {
  software: '软件和信息技术服务业',
  trade: '批发和零售业',
  manufacturing: '制造业',
  catering: '餐饮业',
};

const TAXPAYER_LABEL: Record<TaxpayerType, string> = {
  general: '一般纳税人',
  'small-scale': '小规模纳税人',
};

const LEVEL_LABEL: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
};

const OVERALL_LABEL: Record<RiskLevel, string> = {
  low: '低风险 · 健康',
  medium: '中风险 · 需关注',
  high: '高风险 · 需整改',
};

const REMEDIATION_LABEL: Record<RemediationStatus, string> = {
  pending: '待整改',
  'in-progress': '整改中',
  completed: '已完成',
};

const POLICY_STATUS_LABEL: Record<PolicyDocument['status'], string> = {
  current: '现行有效',
  superseded: '已失效',
  'review-required': '适用性待复核',
};

export interface TaxHealthReportDocumentProps {
  report: TaxHealthReport;
  plans: RectificationPlan[];
  checklists: ChecklistItem[];
  recheck?: { previous: TaxHealthReport; diff: ReportDiff };
  viewMode?: ViewMode;
}

export default function TaxHealthReportDocument({
  report,
  plans,
  checklists,
  recheck,
  viewMode = 'firm',
}: TaxHealthReportDocumentProps) {
  const explanations = report.aiExplanationSnapshot ?? {};
  const explanationList = Object.values(explanations);
  const onlineExplanations = explanationList.filter((item) => item.provider === 'qwen');
  const onlineExplanationCount = onlineExplanations.length;
  const mockExplanationCount = explanationList.length - onlineExplanationCount;
  const onlineBrands = new Set(onlineExplanations.map((item) => getOnlineBrandName(item.model)));
  const singleOnlineBrand = onlineExplanationCount > 0 && onlineBrands.size === 1 ? [...onlineBrands][0] : null;
  const onlineExplanationPrefix =
    singleOnlineBrand === 'DeepSeek'
      ? 'DeepSeek 在线解释'
      : singleOnlineBrand === 'Qwen'
        ? 'Qwen 在线解释'
        : '在线大模型解释';
  const createdAt = new Date(report.createdAt).toLocaleString('zh-CN', { hour12: false });

  const statusOf = (riskId: string): RemediationStatus =>
    plans.find((plan) => plan.riskId === riskId)?.status ??
    report.remediationStatus?.[riskId] ??
    'pending';

  const riskNameById = (id: string) =>
    report.risks.find((risk) => risk.id === id)?.riskName ??
    recheck?.previous.risks.find((risk) => risk.id === id)?.riskName ??
    id;

  const doneItems = checklists.filter((item) => item.done).length;
  const resolvedNames = (recheck?.diff.resolvedRiskIds ?? []).map(riskNameById).join('、');
  const newNames = (recheck?.diff.newRiskIds ?? []).map(riskNameById).join('、');

  return (
    <div className="ts-report">
      {/* 封面 */}
      <section className="ts-page ts-cover">
        <div className="ts-brand">税智盾 TaxShield AI</div>
        <div className="ts-cover-title">
          {viewMode === 'firm' ? '被审计单位涉税勾稽审阅与底稿报告' : '企业税务健康体检与融资合规准备报告'}
        </div>
        <div className="ts-cover-sub">
          {viewMode === 'firm' ? '会计师事务所涉税勾稽审阅与本地保密底稿工作台' : '面向中小企业的 AI 税务健康自查与整改闭环系统'}
        </div>
        <div className="ts-cover-meta">
          <div><span>企业名称</span><strong>{report.profile.name}</strong></div>
          <div><span>检测时间</span><strong>{createdAt}</strong></div>
          <div><span>健康指数</span><strong>{report.healthIndex} / 100</strong></div>
          <div><span>风险等级</span><strong>{OVERALL_LABEL[report.overallLevel]}</strong></div>
          <div><span>数据来源</span><strong>{report.dataSource === 'uploaded' ? '企业上传数据' : '内置演示数据'}</strong></div>
          <div><span>风险事项</span><strong>{report.risks.length} 项 · 影响 {formatMoney(report.totalImpactAmount)}</strong></div>
        </div>
        <div className="ts-cover-ai">
          <span className="ts-ai-tag"><span className="ts-ai-dot" />AI 辅助分析</span>
          <span className="ts-cover-ai-text">
            风险结论由规则引擎判定 · AI 负责解释、政策溯源与整改建议 · 政策依据来自本地知识库 ·{' '}
            {explanationList.length > 0
              ? `含${onlineExplanationPrefix} ${onlineExplanationCount} 条、Mock 离线备用 ${mockExplanationCount} 条`
              : '暂未生成风险解释'}
          </span>
        </div>
        <div className="ts-cover-foot">报告编号：{report.reportId} · 引擎版本：{report.engineVersion} · 规则版本：{report.ruleVersion}</div>
      </section>

      {/* 企业画像 */}
      <section className="ts-page">
        <h2 className="ts-h2">一、企业画像</h2>
        <table className="ts-kv">
          <tbody>
            <tr><th>企业名称</th><td>{report.profile.name}</td><th>所属行业</th><td>{INDUSTRY_LABEL[report.profile.industry]}</td></tr>
            <tr><th>所在地区</th><td>{report.profile.region}</td><th>纳税人类型</th><td>{TAXPAYER_LABEL[report.profile.taxpayerType]}</td></tr>
            <tr><th>成立年份</th><td>{report.profile.foundedYear}</td><th>员工人数</th><td>{report.profile.employeeCount} 人</td></tr>
            <tr><th>年营业收入</th><td>{formatMoney(report.profile.annualRevenue)}</td><th>主要税种</th><td>{report.profile.mainTaxes.join('、')}</td></tr>
            <tr><th>高新技术企业</th><td>{report.profile.isHighTechEnterprise ? '是' : '否'}</td><th>数据来源</th><td>{report.dataSource === 'uploaded' ? '企业上传数据' : '演示数据'}</td></tr>
            <tr><th>检测范围</th><td colSpan={3}>财务数据 / 发票数据 / 申报数据 / 月度趋势</td></tr>
          </tbody>
        </table>
      </section>

      {/* 健康评分 */}
      <section className="ts-page">
        <h2 className="ts-h2">二、健康评分</h2>
        <div className="ts-score">
          <div className="ts-score-big">{report.healthIndex}<span> / 100</span></div>
          <div className="ts-score-grid">
            <div><span>总体等级</span><strong>{OVERALL_LABEL[report.overallLevel]}</strong></div>
            <div><span>风险数量</span><strong>{report.risks.length} 项</strong></div>
            <div><span>潜在影响金额</span><strong>{formatMoney(report.totalImpactAmount)}</strong></div>
          </div>
        </div>
        {report.dataInsufficiencies.length > 0 && (
          <>
            <h3 className="ts-h3">数据不足说明</h3>
            {report.dataInsufficiencies.map((item) => (
              <p key={item.ruleId}>· {item.category}：缺少 {item.requiredFields.join('、')}，未生成风险结论</p>
            ))}
          </>
        )}
      </section>

      {/* 风险清单 */}
      <section className="ts-page">
        <h2 className="ts-h2">三、风险清单</h2>
        <table className="ts-table">
          <thead>
            <tr>
              <th style={{ width: '8%' }}>序号</th>
              <th>风险名称</th>
              <th style={{ width: '13%' }}>风险等级</th>
              <th style={{ width: '13%' }}>风险状态</th>
              <th className="num" style={{ width: '17%' }}>影响金额</th>
            </tr>
          </thead>
          <tbody>
            {report.risks.map((risk, index) => (
              <tr key={risk.id}>
                <td>{viewMode === 'firm' ? getWorkingPaperMeta(risk.id, index).code : String(index + 1).padStart(2, '0')}</td>
                <td>{risk.riskName}</td>
                <td><span className={`ts-level ts-level-${risk.level}`}>{LEVEL_LABEL[risk.level]}</span></td>
                <td>{REMEDIATION_LABEL[statusOf(risk.id)]}</td>
                <td className="num">{formatMoney(risk.impactAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ts-page-foot">本表风险结论由 Risk Engine 生成，仅作自检参考，具体以主管税务机关为准。</p>
      </section>

      {/* 风险详情（每个风险独立一页） */}
      {report.risks.map((risk, index) => {
        const explanation = explanations[risk.id];
        const plan = plans.find((item) => item.riskId === risk.id);
        return (
          <section className="ts-page" key={risk.id}>
            <h2 className="ts-h2">四、风险详情 · {String(index + 1).padStart(2, '0')}</h2>
            <div className="ts-risk-head">
              <span className={`ts-level ts-level-${risk.level}`}>{LEVEL_LABEL[risk.level]}</span>
              <span className="ts-cat">{risk.category}</span>
              <span className="ts-impact">影响金额 {formatMoney(risk.impactAmount)}</span>
            </div>
            <h3 className="ts-h3" style={{ marginTop: 0 }}>{risk.riskName}</h3>

            <h3 className="ts-h3">风险原因</h3>
            <p>{risk.reason}</p>

            <h3 className="ts-h3">数据证据</h3>
            <table className="ts-table">
              <thead><tr><th>指标</th><th>数值</th><th>对比基准</th></tr></thead>
              <tbody>
                {risk.evidence.map((item) => (
                  <tr key={item.label}><td>{item.label}</td><td>{item.value}</td><td>{item.comparison ?? '—'}</td></tr>
                ))}
              </tbody>
            </table>

            {explanation && (
              <>
                {explanation.provider === 'qwen' ? (
                  <h3 className="ts-h3">
                    AI 智能解释{' '}
                    <span className="ts-ai-tag">
                      <span className="ts-ai-dot" />
                      {getOnlineSourceLabel(explanation.model)}{explanation.model ? ` · ${explanation.model}` : ''}
                    </span>
                  </h3>
                ) : (
                  <h3 className="ts-h3">
                    风险解释（Mock 离线备用）{' '}
                    <span
                      style={{
                        background: '#fff7ed',
                        color: '#9a3412',
                        border: '1px solid #fdba74',
                        borderRadius: 999,
                        padding: '1px 8px',
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      Mock 离线备用解释 · 非大模型生成
                    </span>
                  </h3>
                )}
                <p><strong>风险是什么：</strong>{explanation.summary}</p>
                <p><strong>为什么产生：</strong>{explanation.reasonAnalysis}</p>
                <p><strong>数据证据：</strong>{explanation.evidence.map((item) => `${item.label} ${item.value}${item.comparison ? `（${item.comparison}）` : ''}`).join('；')}</p>
                <p><strong>可能影响：</strong>{explanation.impact}</p>
                <p><strong>建议动作：</strong>{explanation.suggestion.join('；')}</p>
                {explanation.provider === 'qwen' ? (
                  <p className="ts-ai-note">
                    <strong>置信度 {Math.round(explanation.confidence * 100)}%</strong> · 风险结论由规则引擎判定，AI 不参与风险定级；本节内容由{getOnlineSourceLabel(explanation.model)}，需税务专业人员复核。
                  </p>
                ) : (
                  <p className="ts-ai-note">
                    <strong>降级原因：</strong>{describeFallbackReason(explanation.fallbackReason)}。本节为固定模板离线备用解释，非大模型生成；风险结论由规则引擎判定。
                  </p>
                )}
                <p className="ts-disclaimer">
                  {explanation.provider === 'qwen' ? 'AI 生成免责声明：' : '离线备用说明：'}{explanation.disclaimer}
                </p>
              </>
            )}

            <h3 className="ts-h3">中国现行四法依据</h3>
            {risk.policyReferences.map((policy) => {
              const catLabel = policy.lawCategory ? `[${PRC_LAW_CATEGORY_META[policy.lawCategory].shortLabel}] ` : '';
              return (
                <div className="ts-policy" key={policy.id}>
                  <p className="ts-policy-doc">
                    {catLabel}《{policy.title}》 · 文号 {policy.documentNumber} · 施行 {policy.effectiveDate} · {POLICY_STATUS_LABEL[policy.status]}
                  </p>
                  <p><strong>条款：</strong>{policy.articleNumber}</p>
                  {policy.scopeBoundary && <p><strong>适用边界：</strong>{policy.scopeBoundary}</p>}
                  <p>{policy.content}</p>
                </div>
              );
            })}
            {risk.policyReferences.length === 0 && <p>本地中国现行四法知识库暂未匹配到对应条款。</p>}

            <h3 className="ts-h3">整改建议</h3>
            {plan && (
              <p>
                <strong>整改方案来源：</strong>
                {plan.provider === 'qwen'
                  ? `${getOnlineSourceLabel(plan.model)}${plan.model ? ` · ${plan.model}` : ''}`
                  : `Mock 离线备用模板（${describeFallbackReason(plan.fallbackReason)}）`}
              </p>
            )}
            <p>{risk.suggestion.summary}</p>
            <p><strong>操作步骤：</strong>{risk.suggestion.steps.join('；')}</p>
            <p><strong>所需材料：</strong>{risk.suggestion.requiredMaterials.join('、')}</p>
            <p><strong>注意事项：</strong>{risk.suggestion.precautions.join('；')}</p>
          </section>
        );
      })}

      {/* 整改 Checklist */}
      <section className="ts-page">
        <h2 className="ts-h2">五、整改 Checklist</h2>
        {report.risks.map((risk) => {
          const items = checklists.filter((item) => item.riskId === risk.id);
          if (items.length === 0) return null;
          return (
            <div className="ts-check-risk" key={risk.id}>
              <p className="ts-check-title">{risk.riskName}</p>
              <ul>
                {items.map((item) => (
                  <li key={item.id} className={item.done ? 'done' : ''}>{item.done ? '✓' : '○'} {item.content}</li>
                ))}
              </ul>
            </div>
          );
        })}
        {checklists.length === 0 && <p>尚未生成整改 Checklist，可在报告中点击「生成整改方案」后再导出。</p>}
        {checklists.length > 0 && <p className="ts-summary">整改进度：已完成 {doneItems} / {checklists.length} 项</p>}
      </section>

      {/* 复检对比（若为复检报告） */}
      {recheck && (
        <section className="ts-page">
          <h2 className="ts-h2">六、复检对比</h2>
          <div className="ts-recheck">
            <div className="ts-recheck-num">整改前<strong>{recheck.diff.healthIndexBefore}</strong></div>
            <div className="ts-recheck-arrow">→</div>
            <div className={`ts-recheck-num ${recheck.diff.healthIndexDelta > 0 ? 'up' : recheck.diff.healthIndexDelta < 0 ? 'down' : ''}`}>整改后<strong>{recheck.diff.healthIndexAfter}</strong></div>
            <div className={`ts-recheck-delta ${recheck.diff.healthIndexDelta > 0 ? 'up' : recheck.diff.healthIndexDelta < 0 ? 'down' : 'flat'}`}>
              健康分变化<strong>{formatHealthScoreDelta(recheck.diff.healthIndexDelta)}</strong>
            </div>
          </div>
          <p><strong>已解除风险：</strong>{resolvedNames || '无'}</p>
          <p><strong>新增风险：</strong>{newNames || '无'}</p>
          <p><strong>影响金额变化：</strong>{formatMoney(recheck.diff.impactAmountBefore)} → {formatMoney(recheck.diff.impactAmountAfter)}（{formatSignedMoneyDelta(recheck.diff.impactAmountAfter - recheck.diff.impactAmountBefore)}）</p>
        </section>
      )}

      {/* 尾页声明 */}
      <p className="ts-page-foot">
        税智盾 TaxShield AI · 本报告遵循《中华人民共和国注册会计师法》《中国注册会计师职业道德守则》《中华人民共和国数据安全法》《中华人民共和国个人信息保护法》基于本地确定性规则引擎生成，仅供涉税审阅与企业合规自查参考，不构成法定鉴证或主管税务机关认定结论。
      </p>
    </div>
  );
}
