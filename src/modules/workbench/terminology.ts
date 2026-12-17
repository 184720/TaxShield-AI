export type ViewMode = 'firm' | 'enterprise';

export interface ViewModeTerminology {
  modeBadge: string;
  brandSubtitle: string;
  switcherSubtitle: string;
  nav: {
    dashboard: string;
    profile: string;
    upload: string;
    riskAnalysis: string;
    report: string;
    history: string;
  };
  dashboard: {
    heroBadge: string;
    heroLead: string;
    heroSub: string;
    primaryCta: string;
    demoCta: string;
    entityCardLabel: string;
    dialEyebrow: string;
    dialBadge: string;
    kpiRiskCountLabel: string;
    kpiRiskCountDetail: (categoryCount: number) => string;
    kpiHighRiskLabel: string;
    kpiHighRiskDetail: (highCount: number) => string;
    kpiImpactLabel: string;
    kpiImpactDetail: string;
    kpiFourthLabel: string;
    kpiFourthValue: (opts: { pbcReadyCount: number; pbcTotalCount: number; historyCount: number; completedCount: number; riskCount: number }) => string;
    kpiFourthDetail: (opts: { pbcMissingCount: number }) => string;
    priorityCardTitle: string;
    priorityCardBadge: string;
    flowSectionTitle: string;
    flowSectionDesc: string;
    flowSteps: readonly [string, string, string, string, string, string];
    profileCardTitle: string;
    profileCardDesc: string;
    profileEditCta: string;
    complianceNote: string;
  };
  report: {
    eyebrow: string;
    pageTitle: string;
    heroTitle: string;
    scoreTileLabel: string;
    riskTileLabel: string;
    radarCardTitle: string;
    radarCardDesc: string;
    progressCardTitle: string;
    progressCardDesc: string;
    progressSubLabel: string;
    section1Title: string;
    section2Title: string;
    complianceNote: string;
  };
  riskAnalysis: {
    eyebrow: string;
    pageTitle: string;
    dialLabel: string;
  };
}

const WORKING_PAPER_INDEX: Record<string, { code: string; firmLabel: string; enterpriseHint: string }> = {
  'revenue-consistency': {
    code: 'WP-REV-01',
    firmLabel: '账票税收入勾稽差异底稿',
    enterpriseHint: '跨期未开票收入与申报比对预警',
  },
  vat: {
    code: 'WP-VAT-02',
    firmLabel: '增值税销进项与税负勾稽底稿',
    enterpriseHint: '增值税税负偏离与抵扣合规预警',
  },
  cit: {
    code: 'WP-CIT-03',
    firmLabel: '损益结构与税前扣除凭证底稿',
    enterpriseHint: '成本费用缺票风险与税前扣除预警',
  },
  invoice: {
    code: 'WP-INV-04',
    firmLabel: '往来集中度与异常票据舞弊关注底稿',
    enterpriseHint: '缺票/异常发票与单一供应商集中预警',
  },
  industry: {
    code: 'WP-IND-05',
    firmLabel: '行业毛利率分析性复核底稿',
    enterpriseHint: '毛利率偏离行业均值与融资尽调解释点',
  },
  benefit: {
    code: 'WP-BEN-06',
    firmLabel: '研发费用加计扣除资格审阅底稿',
    enterpriseHint: '税收优惠漏享评估与研发辅助账准备',
  },
  'three-flow': {
    code: 'WP-FLW-07',
    firmLabel: '合同资金发票申报四流勾稽底稿',
    enterpriseHint: '合同收款与开票申报口径一致性预警',
  },
  trend: {
    code: 'WP-TRD-08',
    firmLabel: '收入成本跨期截止性测试底稿',
    enterpriseHint: '月度收入成本配比波动预警',
  },
};

export function getWorkingPaperMeta(riskId: string, indexFallback = 0) {
  return (
    WORKING_PAPER_INDEX[riskId] ?? {
      code: `WP-GEN-${String(indexFallback + 1).padStart(2, '0')}`,
      firmLabel: '涉税事项专项核查底稿',
      enterpriseHint: '企业税务合规自查关注项',
    }
  );
}

export const TERMINOLOGY: Record<ViewMode, ViewModeTerminology> = {
  firm: {
    modeBadge: '事务所审计视图',
    brandSubtitle: '会计师事务所涉税审阅与底稿工作台',
    switcherSubtitle: '适用场景：CPA 进场审阅、PBC 资料核验、账票税勾稽复核与审计底稿索引留痕',
    nav: {
      dashboard: '审计概览',
      profile: '被审计单位',
      upload: 'PBC 台账导入',
      riskAnalysis: '勾稽与风险审阅',
      report: '审计审阅底稿',
      history: '期后复核对比',
    },
    dashboard: {
      heroBadge: '事务所级涉税审阅与本地保密底稿工作台',
      heroLead: '在进场前精准锁定账票税勾稽差异与重大错报线索。',
      heroSub: 'PBC 资料齐备度核验 · 账票税勾稽引擎 · 本地脱敏 AI 底稿摘录',
      primaryCta: '导入 PBC 台账审阅',
      demoCta: '载入演示被审计单位',
      entityCardLabel: '当前被审计单位',
      dialEyebrow: 'Audit Reconciliation Index',
      dialBadge: '账票税勾稽健康度',
      kpiRiskCountLabel: '账票税勾稽差异',
      kpiRiskCountDetail: (n) => `涉及 ${n} 个审计循环与税种维度`,
      kpiHighRiskLabel: '重大错报与舞弊关注',
      kpiHighRiskDetail: (n) => (n > 0 ? '建议列入重点实质性测试程序' : '暂未检出高优舞弊风险信号'),
      kpiImpactLabel: '潜在涉税调整敞口',
      kpiImpactDetail: '审计抽样与纳税调整参考测算值',
      kpiFourthLabel: 'PBC 资料齐备度',
      kpiFourthValue: ({ pbcReadyCount, pbcTotalCount }) =>
        `${Math.round((pbcReadyCount / Math.max(1, pbcTotalCount)) * 100)}% (${pbcReadyCount}/${pbcTotalCount})`,
      kpiFourthDetail: ({ pbcMissingCount }) =>
        pbcMissingCount > 0 ? `待被审计单位补交 ${pbcMissingCount} 类资料` : '8 类核心核算资料域齐备',
      priorityCardTitle: '重点审计关注事项与底稿索引',
      priorityCardBadge: '按重大错报风险等级与调整敞口排序',
      flowSectionTitle: '从 PBC 采集到底稿归档的六步审阅闭环',
      flowSectionDesc: '勾稽差异全程由确定性规则引擎计算，AI 仅在本地脱敏后辅助生成底稿说明与核查程序。',
      flowSteps: ['PBC 资料采集', '账票税勾稽', '脱敏底稿说明', '国内法规索引', '核查程序清单', '期后复核归档'],
      profileCardTitle: '被审计单位基本档案',
      profileCardDesc: '用于匹配行业分析性复核基准与适用税率口径',
      profileEditCta: '维护被审计单位档案',
      complianceNote:
        '本工作台严格遵循《中华人民共和国注册会计师法》《中国注册会计师职业道德守则》《中华人民共和国数据安全法》及《中华人民共和国个人信息保护法》关于客户保密与数据处理的要求；勾稽结论由本地确定性规则引擎生成，不替代注册会计师职业判断。',
    },
    report: {
      eyebrow: 'Audit Working Paper',
      pageTitle: '被审计单位涉税勾稽审阅与底稿报告',
      heroTitle: '涉税勾稽审阅与审计底稿汇总表',
      scoreTileLabel: '账票税勾稽指数',
      riskTileLabel: '勾稽差异与关注项',
      radarCardTitle: '重大错报与舞弊风险雷达',
      radarCardDesc: '展示各业务循环错报概率与严重度乘积分布，辅助识别高风险审计领域',
      progressCardTitle: '审计底稿索引与核查程序进度',
      progressCardDesc: '核查程序执行完毕后可导入修正台账触发期后复核对比',
      progressSubLabel: '已完成实质性核查程序（非风险自动销项）',
      section1Title: '一、被审计单位概况与 PBC 资料齐备度',
      section2Title: '二、账票税勾稽差异、审计底稿索引与核查程序',
      complianceNote:
        '本底稿遵循《中华人民共和国注册会计师法》《中国注册会计师职业道德守则》《中华人民共和国数据安全法》《中华人民共和国个人信息保护法》编制；客户敏感标识外发前均经本地脱敏并剥离原始台账明细行，所有分析结论须经签字注册会计师复核。',
    },
    riskAnalysis: {
      eyebrow: 'Audit Reconciliation Engine V2',
      pageTitle: '账票税勾稽差异与风险审阅',
      dialLabel: '勾稽健康指数',
    },
  },
  enterprise: {
    modeBadge: '企业自查视图',
    brandSubtitle: '企业税务健康体检与融资合规自查中心',
    switcherSubtitle: '适用场景：企业季报/年报前内部自查、缺票与税负预警排查、整改清单跟进与融资尽调准备',
    nav: {
      dashboard: '驾驶舱',
      profile: '企业画像',
      upload: '数据上传',
      riskAnalysis: '风险分析',
      report: '健康报告',
      history: '历史检测',
    },
    dashboard: {
      heroBadge: 'AI 驱动的中小企业税务健康自查与融资合规系统',
      heroLead: '让企业在申报与融资尽调前主动发现缺票与税负隐患。',
      heroSub: '企业税务健康总分 · 缺票与税负预警 · 整改清单与融资准备',
      primaryCta: '上传数据并自查',
      demoCta: '体验 Demo 企业',
      entityCardLabel: '当前自查企业',
      dialEyebrow: 'Enterprise Tax Health Score',
      dialBadge: '企业税务健康总分',
      kpiRiskCountLabel: '缺票与税负预警',
      kpiRiskCountDetail: (n) => `覆盖 ${n} 个经营涉税合规类别`,
      kpiHighRiskLabel: '高优整改预警',
      kpiHighRiskDetail: (n) => (n > 0 ? '建议申报或融资尽调前优先整改' : '暂无高风险涉税预警'),
      kpiImpactLabel: '预计涉税影响金额',
      kpiImpactDetail: '补税或优惠漏享潜在测算值',
      kpiFourthLabel: '整改清单与融资准备',
      kpiFourthValue: ({ completedCount, riskCount, historyCount }) =>
        riskCount > 0 ? `${completedCount}/${riskCount} 已整改` : `${historyCount} 次自查`,
      kpiFourthDetail: () => '规范票据链条以支撑合规申报与融资准备',
      priorityCardTitle: '缺票与税负优先整改事项',
      priorityCardBadge: '按预警等级与预计影响金额排序',
      flowSectionTitle: '从台账自查到融资合规准备的六步闭环',
      flowSectionDesc: '预警判定全程由规则引擎完成，AI 仅负责通俗解读、政策溯源与整改清单生成。',
      flowSteps: ['财务数据', '缺票税负预警', 'AI 通俗解读', '税收政策依据', '整改清单执行', '复检与融资准备'],
      profileCardTitle: '企业税务档案',
      profileCardDesc: '用于匹配所属行业税负基准与小微/高新税收优惠政策',
      profileEditCta: '编辑企业画像',
      complianceNote:
        '本页企业税务健康总分与预警结论均由本地规则引擎计算，数据处理严格遵循《中华人民共和国数据安全法》《中华人民共和国个人信息保护法》，仅供企业内部税务自查与融资合规准备参考，具体以主管税务机关认定为准。',
    },
    report: {
      eyebrow: 'Enterprise Tax Health Report',
      pageTitle: '企业税务健康体检与融资合规准备报告',
      heroTitle: '企业税务健康总分与整改清单报告',
      scoreTileLabel: '企业税务健康总分',
      riskTileLabel: '缺票与税负预警项',
      radarCardTitle: '缺票与税负预警分布雷达',
      radarCardDesc: '展示各涉税维度预警概率与严重度乘积，不代表应补税额',
      progressCardTitle: '整改清单与融资准备进度',
      progressCardDesc: '完成票据补齐与账务规范后建议触发复检，留存融资尽调合规记录',
      progressSubLabel: '已执行企业内部整改清单（需复检验证解除）',
      section1Title: '一、企业画像与自查数据来源',
      section2Title: '二、缺票与税负预警、政策依据与整改清单',
      complianceNote:
        '本报告遵循《中华人民共和国数据安全法》《中华人民共和国个人信息保护法》在本地生成，支持开启本地脱敏保护商业秘密；整改清单完成后建议结合复检确认健康总分提升情况，并在正式申报或融资尽调前由专业财税人员复核。',
    },
    riskAnalysis: {
      eyebrow: 'Enterprise Self-Check V2',
      pageTitle: '缺票与税负预警分析',
      dialLabel: '企业税务健康总分',
    },
  },
};
