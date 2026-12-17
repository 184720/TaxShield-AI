import type { EnterpriseProfile, Industry, PrcLawCategory, RiskRecord, TaxDataBundle } from '@/modules/domain/types';
import type { PolicyArticle } from './types';

export interface PrcLawEntry {
  id: string;
  category: PrcLawCategory;
  lawName: string;
  documentNumber: string;
  issuer: string;
  effectiveDate: string;
  articleRef: string;
  summary: string;
  scopeBoundary: string;
  relatedRiskTypes: string[];
  industries?: Industry[];
  status?: 'current' | 'review-required' | 'superseded';
  /** 严格边界：仅当涉及政府财政补贴/专项资金或国资参股时方可触发（专门约束《审计法》） */
  requiresGovSubsidy?: boolean;
}

export const PRC_LAW_CATEGORY_META: Record<
  PrcLawCategory,
  { label: string; shortLabel: string; badgeClass: string; borderLeftClass: string }
> = {
  tax: {
    label: '税法体系',
    shortLabel: '税法',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700',
    borderLeftClass: 'border-l-blue-600',
  },
  accounting: {
    label: '会计法与准则',
    shortLabel: '会计法',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    borderLeftClass: 'border-l-emerald-600',
  },
  audit: {
    label: '审计与注会准则',
    shortLabel: '审计准则',
    badgeClass: 'border-purple-200 bg-purple-50 text-purple-700',
    borderLeftClass: 'border-l-purple-600',
  },
  economic: {
    label: '经济法与数安',
    shortLabel: '经济法',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-800',
    borderLeftClass: 'border-l-amber-500',
  },
};

const ALL_INDUSTRIES: Industry[] = ['software', 'trade', 'manufacturing', 'catering'];

/**
 * 中国现行「四法」结构化知识库（100% 中国现行法律法规与国内执业准则）。
 */
export const PRC_LAW_LIBRARY: PrcLawEntry[] = [
  // ==================== 1. 税法体系 (tax) ====================
  {
    id: 'PRC-TAX-VAT2026-THRESHOLD',
    category: 'tax',
    lawName: '中华人民共和国增值税法',
    documentNumber: '中华人民共和国主席令第四十一号',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2026-01-01',
    articleRef: '第九条、第十条、第十二条',
    summary:
      '年应征增值税销售额未超过五百万元的纳税人为小规模纳税人，适用简易计税方法；连续经营期应税销售额超过五百万元规定红线的，应当办理一般纳税人登记并按适用税率计税，需重点防范跨过 500 万元门槛而上游缺票引发的税负断崖跳变。',
    scopeBoundary:
      '自 2026 年 1 月 1 日起施行；适用于境内发生应税交易的单位和个人，重点约束连续 12 个月或四个季度销售额逼近或突破 500 万元的小规模纳税人身份转换与计税衔接。',
    relatedRiskTypes: ['vat', 'revenue-consistency'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-VAT2026-INPUT',
    category: 'tax',
    lawName: '中华人民共和国增值税法',
    documentNumber: '中华人民共和国主席令第四十一号',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2026-01-01',
    articleRef: '第五条、第十六条、第二十二条',
    summary:
      '购进货物、服务用于简易计税项目、免征增值税项目或个人消费的进项税额不得从销项税额中抵扣；租入固定资产或研发办公混用且无法划分不得抵扣进项税额的，须按月依比例计算进项税额转出，并于次年 1 月纳税申报期依据全年实际占比办理年度清算；特定无偿转让视同应税交易。',
    scopeBoundary:
      '自 2026 年 1 月 1 日起施行；适用于一般纳税人进项税额抵扣、混用资产/费用按月比例转出与次年 1 月清算、视同应税交易核定；小规模纳税人不得抵扣进项税额。',
    relatedRiskTypes: ['vat', 'invoice', 'three-flow'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-CIT-CORE',
    category: 'tax',
    lawName: '中华人民共和国企业所得税法及实施条例',
    documentNumber: '中华人民共和国主席令第六十三号 / 财税〔2018〕76号',
    issuer: '全国人民代表大会常务委员会、财政部、国家税务总局',
    effectiveDate: '2018-12-29',
    articleRef: '企业所得税法第八条、第十八条、第二十八条',
    summary:
      '企业实际发生的与取得收入有关的、合理的支出准予税前扣除；符合条件的小型微利企业按规定享受优惠税负；企业纳税年度发生的亏损准予向以后年度结转弥补，一般企业结转年限最长不超过 5 年，具备高新技术企业或科技型中小企业资格的结转年限延长至最长 10 年。',
    scopeBoundary:
      '适用于居民企业查账征收企业所得税核算、小型微利企业优惠判定及账面亏损企业结转弥补年限（一般企业 5 年 vs 高新技术企业 10 年）审阅。',
    relatedRiskTypes: ['cit', 'benefit', 'industry', 'trend'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-CIT-VOUCHER',
    category: 'tax',
    lawName: '企业所得税税前扣除凭证管理办法',
    documentNumber: '国家税务总局公告2018年第28号',
    issuer: '国家税务总局',
    effectiveDate: '2018-07-01',
    articleRef: '第五条、第九条、第十二条',
    summary:
      '企业发生境内应税项目支出且对方为已办理税务登记的增值税纳税人的，其支出以发票作为税前扣除凭证；成本无票列支或取得不合规发票、异常凭证且在汇算清缴期结束前未能补开换开的，对应支出不得在当年企业所得税税前扣除。',
    scopeBoundary:
      '适用于企业所得税成本费用税前扣除凭证的真实性、合法性与关联性核验，重点约束商贸采购缺票、白条入账及异常发票列支。',
    relatedRiskTypes: ['cit', 'invoice'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-ADMIN',
    category: 'tax',
    lawName: '中华人民共和国税收征收管理法',
    documentNumber: '中华人民共和国主席令第四十九号（2015修正）',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2015-04-24',
    articleRef: '第二十四条、第二十五条、第三十二条、第六十三条',
    summary:
      '纳税人必须依照规定期限如实办理纳税申报并妥善保管账簿、记账凭证和完税凭证；未按照规定期限缴纳税款的，从滞纳税款之日起按日加收滞纳税款万分之五的滞纳金；严禁伪造账簿、隐匿收入、多列支出少缴税款或虚开发票。',
    scopeBoundary:
      '适用于所有纳税人纳税申报合规性、账证保管、日万分之五滞纳金敞口测算及涉税行政/刑事法律红线警示。',
    relatedRiskTypes: ['revenue-consistency', 'vat', 'cit', 'invoice', 'three-flow'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-810',
    category: 'tax',
    lawName: '互联网平台企业涉税信息报送规定',
    documentNumber: '国务院令第810号',
    issuer: '国务院',
    effectiveDate: '2025-06-20',
    articleRef: '第四条、第六条、第九条',
    summary:
      '互联网电商、直播带货与网络交易平台企业应当按季度向主管税务机关报送平台内经营者身份信息、交易订单金额、退款净额及关联店铺流水数据，税务机关据此开展“账载收入、开票金额、申报销售额与平台报送流水”四维穿透比对。',
    scopeBoundary:
      '重点适用于通过电商、直播、团购及第三方网络平台开展经营的企业与店铺；纯线下无互联网平台交易主体仅作线上渠道拓展合规参考。',
    relatedRiskTypes: ['revenue-consistency', 'three-flow'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-158',
    category: 'tax',
    lawName: '关于规范个人投资者个人所得税征收管理的通知',
    documentNumber: '财税〔2003〕158号',
    issuer: '财政部、国家税务总局',
    effectiveDate: '2003-07-11',
    articleRef: '第二条',
    summary:
      '纳税年度内个人投资者从其投资企业（个人独资企业、合伙企业除外）借款，在该纳税年度终了后既不归还，又未用于企业生产经营的，其未归还的借款可视为企业对个人投资者的红利分配，依照“利息、股息、红利所得”项目按 20% 税率计征个人所得税。',
    scopeBoundary:
      '适用于有限责任公司与股份有限公司自然人股东、实控人跨纳税年度大额其他应收款/借款挂账且无真实经营用途凭证的个税扣缴风险审阅。',
    relatedRiskTypes: ['three-flow', 'cit'],
    status: 'current',
  },
  {
    id: 'PRC-TAX-RND',
    category: 'tax',
    lawName: '关于进一步完善研发费用税前加计扣除政策的公告',
    documentNumber: '财政部 税务总局公告2023年第7号',
    issuer: '财政部、国家税务总局',
    effectiveDate: '2023-01-01',
    articleRef: '第一条、第二条',
    summary:
      '企业开展研发活动中实际发生的研发费用，未形成无形资产计入当期损益的，在按规定据实扣除的基础上再按照实际发生额的 100% 在税前加计扣除；企业须按项目设置研发支出辅助账并留存立项决议与工时分配记录备查。',
    scopeBoundary:
      '适用于会计核算健全、实行查账征收并能准确归集研发费用的居民企业（烟草、批发零售、餐饮住宿等负面清单行业除外）。',
    relatedRiskTypes: ['benefit'],
    industries: ['software', 'manufacturing', 'trade'],
    status: 'current',
  },

  // ==================== 2. 会计法与会计准则体系 (accounting) ====================
  {
    id: 'PRC-ACC-LAW2024',
    category: 'accounting',
    lawName: '中华人民共和国会计法',
    documentNumber: '中华人民共和国主席令第二十八号（2024修正）',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2024-07-01',
    articleRef: '第四条、第九条、第十三条、第四十二条',
    summary:
      '单位负责人对本单位的会计工作和会计资料的真实性、完整性负责；各单位必须根据实际发生的经济业务事项进行会计核算、填制会计凭证、登记会计账簿，严禁伪造或变造会计凭证与账簿、编制虚假财务会计报告或私设账外账。',
    scopeBoundary:
      '自 2024 年 7 月 1 日起施行，显著上调不依法设置账簿与财务造假的法定罚则；适用于境内全部企业与组织法定会计核算合规性审阅。',
    relatedRiskTypes: ['revenue-consistency', 'cit', 'invoice', 'three-flow', 'trend'],
    status: 'current',
  },
  {
    id: 'PRC-ACC-CAS',
    category: 'accounting',
    lawName: '企业会计准则第14号——收入 / 小企业会计准则',
    documentNumber: '财会〔2017〕22号 / 财会〔2011〕17号',
    issuer: '财政部',
    effectiveDate: '2018-01-01',
    articleRef: '企业会计准则第14号第四条、第五条；小企业会计准则第五十九条',
    summary:
      '企业应当在履行合同履约义务（客户取得商品控制权）或发出商品取得收款权利时按权责发生制确认营业收入并配比结转营业成本；当会计确认时点与增值税/所得税纳税义务发生时间存在跨期差异时，应设置税会差异调节台账。',
    scopeBoundary:
      '适用于执行中国企业会计准则（CAS）或小企业会计准则的境内企业收入确认截止性、收入成本配比及税会差异核对。',
    relatedRiskTypes: ['revenue-consistency', 'industry', 'trend', 'three-flow'],
    status: 'current',
  },

  // ==================== 3. 审计法与注会执业准则体系 (audit) ====================
  {
    id: 'PRC-AUD-CPA',
    category: 'audit',
    lawName: '中华人民共和国注册会计师法 / 中国注册会计师职业道德守则',
    documentNumber: '中华人民共和国主席令第二十二号 / 中注协（2020修订）',
    issuer: '全国人民代表大会常务委员会、中国注册会计师协会',
    effectiveDate: '2021-07-01',
    articleRef: '注册会计师法第十九条、第二十一条；职业道德守则保密原则',
    summary:
      '注册会计师执行社会审计与涉税审阅业务，必须严格恪守独立、客观、公正原则，对执行业务中知悉的商业秘密及被审计单位原始财务台账负有法定保密义务，不得未经脱敏或越权外传客户非公开财务明细。',
    scopeBoundary:
      '会计师事务所与注册会计师执行社会审计、专项审阅及税务合规咨询的法定执业准绳，与国家审计机关行政监督分属不同法律体系。',
    relatedRiskTypes: ['vat', 'cit', 'benefit', 'industry'],
    status: 'current',
  },
  {
    id: 'PRC-AUD-CSA1131',
    category: 'audit',
    lawName: '中国注册会计师审计准则第1131号——审计工作底稿',
    documentNumber: '财会〔2022〕1号（CSA 1131）',
    issuer: '财政部',
    effectiveDate: '2022-01-05',
    articleRef: '第八条、第九条、第十四条',
    summary:
      '注册会计师编制的审计工作底稿应当完整记录实施审计程序的性质、时间安排和范围、获取的审计证据及审计结论，建立清晰的底稿索引编码（如账票税勾稽表与 PBC 资料核验索引），确保审计轨迹可复核、可追溯。',
    scopeBoundary:
      '适用于会计师事务所社会审计与专项审阅底稿编制、底稿索引号规范及证据归档管理。',
    relatedRiskTypes: ['vat', 'benefit'],
    status: 'current',
  },
  {
    id: 'PRC-AUD-CSA1141',
    category: 'audit',
    lawName: '中国注册会计师审计准则第1141号——财务报表审计中与舞弊相关的责任',
    documentNumber: '财会〔2019〕5号（CSA 1141）',
    issuer: '财政部',
    effectiveDate: '2019-07-01',
    articleRef: '第十三条、第二十七条、第三十三条',
    summary:
      '注册会计师在评估由于舞弊导致的重大错报风险时，应当假定收入确认存在舞弊风险，并对期末大额红字发票冲红、单一供应商采购占比畸高、异常票据及第三方支付回款转入个人私卡/公私混同等迹象保持高度职业怀疑并实施延伸函证与流水穿透核查。',
    scopeBoundary:
      '适用于会计师事务所针对收入隐匿、虚构采购、异常红冲与公私账户资金混同实施舞弊风险识别与实质性应对程序。',
    relatedRiskTypes: ['revenue-consistency', 'invoice', 'three-flow'],
    status: 'current',
  },
  {
    id: 'PRC-AUD-CSA1313',
    category: 'audit',
    lawName: '中国注册会计师审计准则第1313号——分析程序',
    documentNumber: '财会〔2010〕21号（CSA 1313）',
    issuer: '财政部',
    effectiveDate: '2012-01-01',
    articleRef: '第五条、第七条',
    summary:
      '注册会计师应当运用分析程序研究财务数据之间以及财务与业务/申报数据之间的内在勾稽关系（如增值税实际税负率、毛利率、期间费用率较行业基准的重大偏离及跨月收入成本增速背离），对识别出的异常波动获取佐证证据。',
    scopeBoundary:
      '适用于会计师事务所风险评估程序与完成审计前总体复核中的税负率、毛利率、费用率及月度波动分析性复核。',
    relatedRiskTypes: ['vat', 'cit', 'industry', 'trend'],
    status: 'current',
  },
  {
    id: 'PRC-AUD-LAW2021',
    category: 'audit',
    lawName: '中华人民共和国审计法',
    documentNumber: '中华人民共和国主席令第一〇一号（2021修正）',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2022-01-01',
    articleRef: '第二条、第二十二条、第二十三条',
    summary:
      '国家审计机关依法对财政收支、国有金融机构和企事业组织财务收支进行审计监督；对非国有企业接受的政府财政补贴、科技研发专项扶持资金或国有资本参股建设项目，国家审计机关有权就专项资金的真实合规使用与专款专用情况开展延伸审计监督。',
    scopeBoundary:
      '【严格法律边界】本法专门规范国家审计机关行政审计监督，严禁与普通民营企业常规社会审计混用；民营/小微企业仅在涉及政府财政补贴、科研专项资金或国资参股时触发专项资金独立核算与结题备查补充提示。',
    relatedRiskTypes: ['vat', 'cit', 'benefit', 'three-flow'],
    requiresGovSubsidy: true,
    status: 'current',
  },

  // ==================== 4. 经济法与数据安全体系 (economic) ====================
  {
    id: 'PRC-ECO-COMP2024',
    category: 'economic',
    lawName: '中华人民共和国公司法',
    documentNumber: '中华人民共和国主席令第十五号（2024-07-01施行）',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2024-07-01',
    articleRef: '第二十三条、第四十七条、第五十三条',
    summary:
      '公司股东滥用公司法人独立地位和股东有限责任（如公私账户收付款混同、个人卡代收经营款造成财产混同）严重损害债权人利益的，应当对公司债务承担连带责任；有限责任公司股东认缴出资额须自成立之日起五年内缴足，严禁抽逃出资或违规长期占用公司资金。',
    scopeBoundary:
      '自 2024 年 7 月 1 日起施行；适用于公司治理与股东责任边界审阅，重点警示经营回款入私卡引发法人人格否认（股东连带责任）、五年认缴期限及股东大额借款涉嫌抽逃出资风险。',
    relatedRiskTypes: ['three-flow', 'cit', 'invoice', 'revenue-consistency'],
    status: 'current',
  },
  {
    id: 'PRC-ECO-DATASEC',
    category: 'economic',
    lawName: '中华人民共和国数据安全法 / 中华人民共和国个人信息保护法',
    documentNumber: '中华人民共和国主席令第八十四号 / 第九十一号',
    issuer: '全国人民代表大会常务委员会',
    effectiveDate: '2021-11-01',
    articleRef: '数据安全法第二十七条；个人信息保护法第六条、第五十一条',
    summary:
      '处理企业经营财税数据与自然人个人信息应当遵循合法、正当、最小必要原则，采取去标识化、加密与本地访问控制措施；向外部大模型服务发起辅助分析前，必须剥离原始台账明细行并对企业名称、自然人姓名、银行账号、手机号完成本地脱敏。',
    scopeBoundary:
      '适用于财税数字化工具与事务所智能审阅平台的数据安全合规，构成税智盾本地解析、默认脱敏与无痕审阅的直接法律依据。',
    relatedRiskTypes: ['invoice', 'three-flow'],
    status: 'current',
  },
];

export function prcLawToPolicyArticle(entry: PrcLawEntry): PolicyArticle {
  return {
    id: entry.id,
    title: entry.lawName,
    documentNumber: entry.documentNumber,
    issuer: entry.issuer,
    effectiveDate: entry.effectiveDate,
    status: entry.status ?? 'current',
    articleNumber: entry.articleRef,
    content: `条款摘要：${entry.summary}`,
    riskTypes: [...entry.relatedRiskTypes],
    industries: entry.industries ? [...entry.industries] : [...ALL_INDUSTRIES],
    lawCategory: entry.category,
    scopeBoundary: entry.scopeBoundary,
  };
}

export interface PolicyMatchContext {
  profile?: EnterpriseProfile;
  data?: TaxDataBundle;
}

/**
 * 基于已判定的风险记录、行业及企业特征上下文匹配中国现行四法依据。
 * 严格遵守《审计法》适用边界：仅当 hasGovSubsidy === true 时才纳入《审计法》补充合规提示。
 */
export function matchPrcLawsForRisk(
  riskRecord: RiskRecord,
  industry?: Industry,
  context?: PolicyMatchContext,
): PolicyArticle[] {
  const hasGovSubsidy = Boolean(
    context?.profile?.hasGovSubsidy || context?.data?.v2Benchmarks?.hasGovSubsidy,
  );
  const hasPlatformRevenue = (context?.data?.v2Benchmarks?.platformReportedRevenue ?? 0) > 0;
  const hasShareholderLoan = (context?.data?.v2Benchmarks?.shareholderLoanAmount ?? 0) > 0;
  const isSmallScale = context?.profile?.taxpayerType === 'small-scale';
  const near500wThreshold = (context?.data?.v2Benchmarks?.rolling12mSales ?? 0) >= 4_500_000;

  const eligible = PRC_LAW_LIBRARY.filter((entry) => {
    // 严格门控《审计法》：普通无财政专项补贴民营/小微企业绝不触发
    if (entry.requiresGovSubsidy && !hasGovSubsidy) return false;
    if (industry && entry.industries && !entry.industries.includes(industry)) return false;
    return entry.relatedRiskTypes.includes(riskRecord.id);
  });

  // 按场景相关性排序，确保最贴合当前病历特征的法条排在前列（并限制在合理条数内）
  const hasPrivateTransfers = (context?.data?.v2Benchmarks?.privateTransferCount ?? 0) > 0;
  const isLossMaking = (context?.data?.financial?.totalProfit ?? 0) < 0;
  const scoreOf = (entry: PrcLawEntry): number => {
    let score = 0;
    if (entry.id === 'PRC-AUD-LAW2021' && hasGovSubsidy) score += 30;
    if (entry.id === 'PRC-TAX-810') score += hasPlatformRevenue ? 28 : -8;
    if (entry.id === 'PRC-TAX-158') score += hasShareholderLoan ? 28 : -8;
    if (entry.id === 'PRC-TAX-VAT2026-THRESHOLD' && (isSmallScale || near500wThreshold)) score += 25;
    if (entry.id === 'PRC-TAX-VAT2026-INPUT' && !isSmallScale) score += 20;
    if (entry.id === 'PRC-TAX-CIT-CORE' && (isLossMaking || context?.profile?.isHighTechEnterprise)) score += 18;
    if (entry.id === 'PRC-ECO-COMP2024' && (hasShareholderLoan || hasPrivateTransfers)) {
      score += 22;
    }
    if (entry.id === 'PRC-AUD-CSA1141' && (hasPrivateTransfers || hasShareholderLoan || riskRecord.id === 'three-flow')) {
      score += 19;
    }
    if (entry.category === 'tax') score += 10;
    if (entry.category === 'accounting') score += 7;
    if (entry.category === 'audit') score += 6;
    if (entry.category === 'economic') score += 5;
    return score;
  };

  return eligible
    .sort((a, b) => scoreOf(b) - scoreOf(a))
    .slice(0, 6)
    .map(prcLawToPolicyArticle);
}
