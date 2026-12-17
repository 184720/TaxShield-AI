import type { EnterpriseProfile, RiskEvidence, TaxDataBundle, TaxHealthReport } from './types';

export type DemoCaseId = 'ecommerce-2026' | 'trade-audit-2026' | 'hightech-subsidy-2026';

export interface DemoCasePreset {
  id: DemoCaseId;
  caseCode: string;
  shortTitle: string;
  industryTag: string;
  firmPainSummary: string;
  enterprisePainSummary: string;
  highlightBadges: string[];
  sampleCounterparties: string[];
  samplePersons: string[];
  profile: EnterpriseProfile;
  data: TaxDataBundle;
  clinicalEvidenceByRisk: Partial<Record<string, RiskEvidence[]>>;
  /** M4 预置高仿真银行/第三方平台流水表文件名 */
  demoCashflowFileName: string;
  /** M4 预置高仿真银行/第三方平台流水二维矩阵（首行为中文表头，走 parseCashflowMatrix 全链路解析） */
  demoCashflowMatrix: Array<Array<string | number | null>>;
}

export const WUHAN_ZHICHUANG_PROFILE: EnterpriseProfile = {
  id: 'wuhan-zhichuang',
  name: '武汉智创科技有限公司',
  industry: 'software',
  region: '湖北省武汉市',
  taxpayerType: 'general',
  employeeCount: 35,
  annualRevenue: 8_000_000,
  foundedYear: 2020,
  mainTaxes: ['增值税', '企业所得税', '附加税费'],
  isHighTechEnterprise: false,
  hasGovSubsidy: false,
};

export const WUHAN_ZHICHUANG_DATA: TaxDataBundle = {
  financial: {
    accountingRevenue: 2_100_000,
    operatingCost: 840_000,
    sellingExpenses: 390_000,
    adminExpenses: 540_000,
    rAndDExpenses: 620_000,
    totalProfit: 330_000,
  },
  invoice: {
    invoicedRevenue: 2_060_000,
    outputTax: 267_800,
    inputTax: 115_000,
    supplierConcentration: 0.72,
    redInvoiceAmount: 12_000,
    abnormalInvoiceAmount: 48_000,
  },
  declaration: {
    declaredRevenue: 1_880_000,
    vatPayable: 142_000,
    corporateIncomeTaxPayable: 42_000,
  },
  receivedAmount: 2_035_000,
  contractAmount: 2_160_000,
  monthlyTrend: [
    { month: '2026-01', revenue: 510_000, cost: 212_000, expenses: 160_000 },
    { month: '2026-02', revenue: 540_000, cost: 228_000, expenses: 168_000 },
    { month: '2026-03', revenue: 565_000, cost: 236_000, expenses: 172_000 },
    { month: '2026-04', revenue: 590_000, cost: 242_000, expenses: 180_000 },
    { month: '2026-05', revenue: 610_000, cost: 246_000, expenses: 194_000 },
    { month: '2026-06', revenue: 1_080_000, cost: 252_000, expenses: 556_000 },
  ],
  v2Benchmarks: {
    rolling12mSales: 8_000_000,
    inputInvoiceRatio: 0.78,
    vatRate: 0.13,
    platformReportedRevenue: 0,
    shareholderLoanAmount: 0,
    privateTransferCount: 0,
    hasGovSubsidy: false,
  },
};

/**
 * 3 套 2026 中国本土典型行业病历 Demo（一键切换，覆盖电商 810 号令、商贸股东借款红冲、高新补贴《审计法》边界）。
 */
export const DEMO_CASES_2026: DemoCasePreset[] = [
  // ==================== 案例一：直播/电商小微（2026 新规高频雷区） ====================
  {
    id: 'ecommerce-2026',
    caseCode: '案例一',
    shortTitle: '直播/电商小微',
    industryTag: '电商零售 · 小规模纳税人',
    firmPainSummary: '年销 518 万触及一般纳税人红线，810 号令平台报送流水高于申报，存在 47 笔第三方支付转私卡公私混同。',
    enterprisePainSummary: '销售额破 500 万面临税负跳变，平台报送数据与纳税申报不符，上游档口缺进项票且私卡收款触发连带责任风险。',
    highlightBadges: ['518万破红线', '810号令平台穿透', '私卡回款47笔'],
    sampleCounterparties: ['杭州织锦服饰供应链有限公司', '义乌聚源百货商行'],
    samplePersons: ['林星辰', '周晓雯'],
    profile: {
      id: 'demo-xingchen-ecommerce',
      name: '星辰优选电商有限公司（演示）',
      industry: 'trade',
      region: '浙江省杭州市',
      taxpayerType: 'small-scale',
      employeeCount: 18,
      annualRevenue: 5_180_000,
      foundedYear: 2023,
      mainTaxes: ['增值税', '企业所得税', '附加税费'],
      isHighTechEnterprise: false,
      hasGovSubsidy: false,
    },
    data: {
      financial: {
        accountingRevenue: 5_180_000,
        operatingCost: 3_720_000,
        sellingExpenses: 860_000,
        adminExpenses: 240_000,
        rAndDExpenses: 0,
        totalProfit: 360_000,
      },
      invoice: {
        invoicedRevenue: 3_420_000,
        outputTax: 34_200,
        inputTax: 0,
        supplierConcentration: 0.64,
        redInvoiceAmount: 185_000,
        abnormalInvoiceAmount: 36_000,
      },
      declaration: {
        declaredRevenue: 3_450_000,
        vatPayable: 34_500,
        corporateIncomeTaxPayable: 18_000,
      },
      receivedAmount: 5_260_000,
      contractAmount: 5_260_000,
      monthlyTrend: [
        { month: '2026-01', revenue: 680_000, cost: 495_000, expenses: 145_000 },
        { month: '2026-02', revenue: 640_000, cost: 470_000, expenses: 138_000 },
        { month: '2026-03', revenue: 890_000, cost: 650_000, expenses: 182_000 },
        { month: '2026-04', revenue: 970_000, cost: 710_000, expenses: 195_000 },
        { month: '2026-05', revenue: 720_000, cost: 520_000, expenses: 158_000 },
        { month: '2026-06', revenue: 1_280_000, cost: 545_000, expenses: 282_000 },
      ],
      v2Benchmarks: {
        rolling12mSales: 5_180_000,
        inputInvoiceRatio: 0.22,
        vatRate: 0.01,
        platformReportedRevenue: 5_260_000,
        shareholderLoanAmount: 0,
        privateTransferCount: 47,
        hasGovSubsidy: false,
      },
    },
    clinicalEvidenceByRisk: {
      'revenue-consistency': [
        {
          label: '被审计主体与平台报送流水',
          value: '星辰优选电商有限公司（演示） · 实控人林星辰 · 平台报送 ¥5,260,000',
          comparison: '连续12月累计销售 ¥5,180,000（已超500万红线） · 首大供货方杭州织锦服饰供应链有限公司',
        },
      ],
      'three-flow': [
        {
          label: '第三方支付转私卡及主要供货商',
          value: '实控人林星辰私卡提现 47 笔 · 杭州织锦服饰供应链有限公司',
          comparison: '上游合规进项票占比仅 22%（公私财产混同高风险）',
        },
      ],
    },
    demoCashflowFileName: '星辰优选_2026上半年银行及抖音微信结算流水.xlsx',
    demoCashflowMatrix: [
      ['交易日期', '对方户名', '对方账号', '收入金额', '支出金额', '摘要', '交易渠道'],
      ['2026-01-18', '抖音电商平台结算专户', '6228480019283746', '864,200.00', '', '1月直播带货订单结算提现', '抖音电商'],
      ['2026-02-19', '财付通支付科技有限公司', '1600293847', '742,600.00', '', '微信小店商户号货款提现', '微信商户'],
      ['2026-03-21', '抖音电商平台结算专户', '6228480019283746', '938,500.00', '', '3月春季服饰专场平台结算款', '抖音电商'],
      ['2026-04-22', '支付宝（中国）网络技术有限公司', '2088102938475612', '816,300.00', '', '天猫旗舰店月度货款结算', '支付宝商户'],
      ['2026-05-20', '财付通支付科技有限公司', '1600293847', '785,900.00', '', '视频号直播商户货款提现', '微信商户'],
      ['2026-06-24', '抖音电商平台结算专户', '6228480019283746', '1,112,500.00', '', '618大促直播订单平台结算提现', '抖音电商'],
      ['2026-03-26', '星辰优选电商有限公司（演示）', '6222021202009988123', '180,000.00', '', '基本户与一般户同名账户内部调拨', '企业网银'],
      ['2026-04-28', '杭州织锦服饰供应链有限公司', '330101882900112233', '24,600.00', '', '次品面料采购退货退款', '企业网银'],
      ['2026-02-08', '杭州织锦服饰供应链有限公司', '330101882900112233', '', '1,186,400.00', '支付春装成衣采购货款（含专票）', '企业网银'],
      ['2026-04-12', '义乌聚源百货商行', '330701992800445566', '', '624,500.00', '支付直播赠品与包装辅料货款', '企业网银'],
      ['2026-02-25', '林星辰', '6228480033889911223', '', '138,600.00', '经营回款转实控人私卡日常周转', '企业网银'],
      ['2026-03-27', '周晓雯（个人微信）', 'wxid_zxw882190', '', '76,400.00', '转个人微信支付档口零散拿货款', '微信转账'],
      ['2026-04-26', '林星辰', '6228480033889911223', '', '164,800.00', '网银转实控人私卡无摘要支出', '企业网银'],
      ['2026-05-25', '陈阿强（个人支付宝）', '13858129901', '', '92,500.00', '转个人支付宝结算无票档口尾款', '支付宝转账'],
      ['2026-06-25', '林星辰', '6228480033889911223', '', '147,700.00', '大促回款分流转入个人卡', '企业网银'],
      ['2026-05-10', '周晓雯', '6217001540008877665', '', '68,500.00', '5月员工工资发放及绩效薪酬', '企业网银'],
      ['2026-06-10', '周晓雯', '6217001540008877665', '', '71,200.00', '6月员工工资发放', '企业网银'],
    ],
  },

  // ==================== 案例二：传统商贸小企业（事务所年审经典案） ====================
  {
    id: 'trade-audit-2026',
    caseCode: '案例二',
    shortTitle: '传统商贸小企业',
    industryTag: '批发商贸 · 一般纳税人',
    firmPainSummary: '大额红字发票冲红 68 万且首大供应商净额集中度达 78%，末端砂石成本缺票，实控人股东借款 160 万跨年挂账。',
    enterprisePainSummary: '单一钢材供应商占比过高且年末大额红冲，部分采购无合规发票面临所得税调增，老板跨年借款触发 20% 分红个税风险。',
    highlightBadges: ['红冲68万+集中度78%', '成本无票列支', '股东跨年借款160万'],
    sampleCounterparties: ['江苏鸿鑫钢铁集团有限公司', '苏州盛达砂石经营部'],
    samplePersons: ['王建通', '刘梅'],
    profile: {
      id: 'demo-huatong-trade',
      name: '华通建材商贸有限公司（演示）',
      industry: 'trade',
      region: '江苏省苏州市',
      taxpayerType: 'general',
      employeeCount: 42,
      annualRevenue: 12_600_000,
      foundedYear: 2018,
      mainTaxes: ['增值税', '企业所得税', '附加税费', '个人所得税'],
      isHighTechEnterprise: false,
      hasGovSubsidy: false,
    },
    data: {
      financial: {
        accountingRevenue: 12_600_000,
        operatingCost: 10_580_000,
        sellingExpenses: 1_120_000,
        adminExpenses: 1_560_000,
        rAndDExpenses: 0,
        totalProfit: 180_000,
      },
      invoice: {
        invoicedRevenue: 12_520_000,
        outputTax: 1_627_600,
        inputTax: 1_540_000,
        supplierConcentration: 0.78,
        redInvoiceAmount: 680_000,
        abnormalInvoiceAmount: 145_000,
      },
      declaration: {
        declaredRevenue: 12_550_000,
        vatPayable: 87_600,
        corporateIncomeTaxPayable: 9_000,
      },
      receivedAmount: 10_950_000,
      contractAmount: 12_600_000,
      monthlyTrend: [
        { month: '2026-01', revenue: 1_950_000, cost: 1_640_000, expenses: 410_000 },
        { month: '2026-02', revenue: 1_820_000, cost: 1_530_000, expenses: 395_000 },
        { month: '2026-03', revenue: 2_180_000, cost: 1_830_000, expenses: 455_000 },
        { month: '2026-04', revenue: 2_360_000, cost: 1_980_000, expenses: 480_000 },
        { month: '2026-05', revenue: 2_050_000, cost: 1_720_000, expenses: 460_000 },
        { month: '2026-06', revenue: 2_240_000, cost: 1_880_000, expenses: 480_000 },
      ],
      v2Benchmarks: {
        rolling12mSales: 12_600_000,
        inputInvoiceRatio: 0.58,
        vatRate: 0.13,
        platformReportedRevenue: 0,
        shareholderLoanAmount: 1_600_000,
        privateTransferCount: 8,
        hasGovSubsidy: false,
      },
    },
    clinicalEvidenceByRisk: {
      vat: [
        {
          label: '被审计主体与进销项大额冲红对手',
          value: '华通建材商贸有限公司（演示） · 首大供应商江苏鸿鑫钢铁集团有限公司',
          comparison: '实控人王建通经手跨期红冲 ¥680,000 · 净额采购集中度 78%',
        },
      ],
      invoice: [
        {
          label: '被审计主体与首大钢材供应商',
          value: '华通建材商贸有限公司（演示） · 江苏鸿鑫钢铁集团有限公司',
          comparison: '跨期红冲 ¥680,000 · 末端辅料无票比例 42%',
        },
      ],
      'three-flow': [
        {
          label: '自然人股东跨年借款挂账',
          value: '实控人王建通其他应收款挂账 ¥1,600,000',
          comparison: '纳税年度终了未归还且非经营用途（财税158号 20%个税风险）',
        },
      ],
      cit: [
        {
          label: '无票成本与股东资金占用',
          value: '苏州盛达砂石经营部白条入账 · 财务负责人刘梅待补票',
          comparison: '汇算清缴前未补开合规发票须做纳税调增',
        },
      ],
    },
    demoCashflowFileName: '华通建材_基本户2025至2026银行对账单.xlsx',
    demoCashflowMatrix: [
      ['记账日期', '交易对方', '对方账号', '贷方发生额', '借方发生额', '业务摘要', '交易渠道'],
      ['2025-08-18', '王建通', '6226091234567890123', '', '450,000.00', '实控人股东借款（协议暂借）', '企业网银'],
      ['2026-01-16', '中建华东市政工程有限公司', '320501881100223344', '2,468,500.00', '', '收到一期螺纹钢建材供应结算款', '企业网银'],
      ['2026-02-20', '苏州园区城投建设发展有限公司', '320501882200556677', '2,184,300.00', '', '收到管材与水泥材料货款', '企业网银'],
      ['2026-04-10', '无锡恒隆装饰工程有限公司', '320201773300889900', '2,642,800.00', '', '收到二季度钢材合同进度款', '企业网银'],
      ['2026-06-18', '中建华东市政工程有限公司', '320501881100223344', '3,054,400.00', '', '收到上半年建材结算尾款', '企业网银'],
      ['2026-02-24', '江苏鸿鑫钢铁集团有限公司', '320101664400119988', '', '3,426,800.00', '支付热轧卷板采购货款', '企业网银'],
      ['2026-05-15', '江苏鸿鑫钢铁集团有限公司', '320101664400119988', '', '2,964,500.00', '支付螺纹钢批次采购款', '企业网银'],
      ['2026-04-14', '苏州宏远建材贸易有限公司', '320501994400776655', '', '600,000.00', '支付辅材采购预付款', '企业网银'],
      ['2026-04-16', '苏州宏远建材贸易有限公司', '320501994400776655', '600,000.00', '', '往来结算款项转回', '企业网银'],
      ['2026-03-30', '苏州盛达砂石经营部', '320501552200334411', '', '300,000.00', '月末支付砂石辅料整额货款', '企业网银'],
      ['2026-06-29', '苏州盛达砂石经营部', '320501552200334411', '', '500,000.00', '月末支付河砂采购整额结算款', '企业网银'],
      ['2026-12-30', '苏州盛达砂石经营部', '320501552200334411', '', '400,000.00', '年末集中支付砂石辅料款', '企业网银'],
      ['2026-06-10', '刘梅', '6222021205003344556', '', '148,600.00', '6月员工工资薪酬批量代发', '企业网银'],
      ['2026-07-14', '国家税务总局苏州市相城区税务局', '3205000000102938', '', '96,600.00', '缴纳二季度增值税及企业所得税税款', '税库银联网'],
      ['2026-12-10', '刘梅', '6222021205003344556', '', '152,400.00', '12月员工工资薪酬发放', '企业网银'],
    ],
  },

  // ==================== 案例三：高新科技初创企业（政策口径与法律边界案） ====================
  {
    id: 'hightech-subsidy-2026',
    caseCode: '案例三',
    shortTitle: '高新科技初创企业',
    industryTag: '软件服务 · 高新企业 · 含财政补贴',
    firmPainSummary: '账面亏损 181 万适用高新 10 年结转弥补，租入研发设备混用进项待按月转出与次年 1 月清算，含科研财政补贴触发《审计法》边界提示。',
    enterprisePainSummary: '已开启高新资质享 10 年亏损结转，需按 2026 增值税法拆分混用设备进项并于次年 1 月清算，120 万政府科研专项补贴须独立专账核算。',
    highlightBadges: ['高新亏损10年弥补', '混用进项次年1月清算', '财政补贴《审计法》边界'],
    sampleCounterparties: ['武汉光谷云算力科技有限公司', '北京智芯半导体有限公司'],
    samplePersons: ['顾智元', '何静'],
    profile: {
      id: 'demo-zhiyuan-hightech',
      name: '智元算法科技有限公司（演示）',
      industry: 'software',
      region: '湖北省武汉市',
      taxpayerType: 'general',
      employeeCount: 56,
      annualRevenue: 6_400_000,
      foundedYear: 2022,
      mainTaxes: ['增值税', '企业所得税', '附加税费'],
      isHighTechEnterprise: true,
      hasGovSubsidy: true,
    },
    data: {
      financial: {
        accountingRevenue: 6_400_000,
        operatingCost: 2_880_000,
        sellingExpenses: 920_000,
        adminExpenses: 1_960_000,
        rAndDExpenses: 2_450_000,
        totalProfit: -1_810_000,
      },
      invoice: {
        invoicedRevenue: 6_360_000,
        outputTax: 381_600,
        inputTax: 348_000,
        supplierConcentration: 0.42,
        redInvoiceAmount: 0,
        abnormalInvoiceAmount: 0,
      },
      declaration: {
        declaredRevenue: 6_400_000,
        vatPayable: 33_600,
        corporateIncomeTaxPayable: 0,
      },
      receivedAmount: 7_600_000,
      contractAmount: 6_400_000,
      monthlyTrend: [
        { month: '2026-01', revenue: 880_000, cost: 430_000, expenses: 450_000 },
        { month: '2026-02', revenue: 910_000, cost: 445_000, expenses: 465_000 },
        { month: '2026-03', revenue: 1_120_000, cost: 530_000, expenses: 475_000 },
        { month: '2026-04', revenue: 1_160_000, cost: 670_000, expenses: 490_000 },
        { month: '2026-05', revenue: 850_000, cost: 390_000, expenses: 480_000 },
        { month: '2026-06', revenue: 1_480_000, cost: 415_000, expenses: 520_000 },
      ],
      v2Benchmarks: {
        rolling12mSales: 6_400_000,
        inputInvoiceRatio: 0.91,
        vatRate: 0.06,
        platformReportedRevenue: 0,
        shareholderLoanAmount: 0,
        privateTransferCount: 0,
        hasGovSubsidy: true,
        mixedInputTaxPendingAmount: 68_400,
      },
    },
    clinicalEvidenceByRisk: {
      vat: [
        {
          label: '被审计主体与混用算力进项',
          value: '智元算法科技有限公司（演示） · 武汉光谷云算力科技有限公司（课题负责人顾智元）',
          comparison: '租入算力混用待按月比例转出/次年1月清算 ¥68,400',
        },
      ],
      cit: [
        {
          label: '高新企业亏损弥补年限核验',
          value: '年度账面亏损 ¥-1,810,000（高新技术企业资质有效）',
          comparison: '准予结转以后年度弥补年限由 5 年延长至 10 年',
        },
      ],
      'three-flow': [
        {
          label: '政府科技研发专项补贴专账边界',
          value: '收款含财政科研专项补贴 ¥1,200,000（课题负责人顾智元）',
          comparison: '须单独设账核算 · 触发《审计法》专项资金延伸监督提示',
        },
      ],
    },
    demoCashflowFileName: '智元算法_基本户及科研专户2026对公流水.csv',
    demoCashflowMatrix: [
      ['交易日期', '对方账户名称', '对方账号', '交易金额', '交易摘要', '交易渠道'],
      ['2026-01-20', '华中智能网联汽车研究院有限公司', '420101880011223344', '+1,272,000.00', '收到自动驾驶感知算法技术开发首期款（6%专票）', '企业网银'],
      ['2026-02-24', '光谷精密光电股份有限公司', '420101880055667788', '+954,000.00', '收到工业视觉缺陷检测软件授权费', '企业网银'],
      ['2026-03-18', '武汉东湖新技术开发区财政和国资监管局', '4201000000889900', '+1,200,000.00', '拨付2026年度政府科技研发专项补贴资金', '国库集中支付'],
      ['2026-03-25', '上海智驾未来科技有限公司', '310101770033445566', '+1,166,000.00', '收到多模态大模型推理优化服务结算款', '企业网银'],
      ['2026-04-22', '深圳云端机器人技术有限公司', '440301660077889911', '+848,000.00', '收到嵌入式视觉SDK年度订阅服务费', '企业网银'],
      ['2026-05-19', '华中智能网联汽车研究院有限公司', '420101880011223344', '+1,325,000.00', '收到自动驾驶算法二期里程碑验收款', '企业网银'],
      ['2026-06-18', '光谷精密光电股份有限公司', '420101880055667788', '+835,000.00', '收到视觉算法定制开发尾款', '企业网银'],
      ['2026-02-12', '武汉光谷云算力科技有限公司', '420101990022334455', '-349,800.00', '支付GPU算力集群及研发办公设备租赁费', '企业网银'],
      ['2026-04-15', '北京智芯半导体有限公司', '110101550066778899', '-413,400.00', '采购边缘端AI推理测试芯片及开发板', '企业网银'],
      ['2026-05-14', '武汉光谷科技港物业管理有限公司', '420101990099887766', '-169,600.00', '支付研发中心办公场地及实验室租赁费', '企业网银'],
      ['2026-03-10', '何静', '6214830270001122', '-386,500.00', '3月研发及管理团队员工工资薪酬代发', '企业网银'],
      ['2026-06-10', '何静', '6214830270001122', '-392,800.00', '6月研发及管理团队员工工资薪酬代发', '企业网银'],
      ['2026-06-15', '武汉市社会保险基金结算中心', '4201000000556677', '-118,400.00', '缴纳员工基本养老医疗社保费', '社保扣缴'],
      ['2026-06-16', '武汉住房公积金管理中心', '4201000000334455', '-84,000.00', '汇缴研发团队住房公积金', '公积金扣缴'],
      ['2026-05-22', '顾智元', '6214830270009988', '-12,680.00', '课题负责人学术会议及客户现场联调差旅报销', '企业网银'],
      ['2026-04-16', '国家税务总局武汉东湖新技术开发区税务局', '4201000000112233', '-33,600.00', '申报缴纳增值税及附加税费', '税库银联网'],
    ],
  },
];

export function getDemoCasePreset(caseId: DemoCaseId): DemoCasePreset | undefined {
  return DEMO_CASES_2026.find((item) => item.id === caseId);
}

export function getDemoCaseByProfileId(profileId: string): DemoCasePreset | undefined {
  return DEMO_CASES_2026.find((item) => item.profile.id === profileId);
}

/**
 * 构建当前企业档案对应的脱敏上下文；若命中 2026 典型病历 Demo，一并注入预置交易对手与自然人姓名。
 */
export function buildProfileDesensitizerContext(
  profile: EnterpriseProfile,
  extraCounterparties?: string[],
): {
  auditedEnterpriseName: string;
  counterparties?: string[];
  personNames?: string[];
} {
  const preset = getDemoCaseByProfileId(profile.id);
  const counterparties = [
    ...(preset?.sampleCounterparties ?? []),
    ...(extraCounterparties ?? []),
  ].filter(Boolean);

  return {
    auditedEnterpriseName: profile.name,
    ...(counterparties.length ? { counterparties } : {}),
    ...(preset?.samplePersons.length ? { personNames: [...preset.samplePersons] } : {}),
  };
}

/**
 * 将典型行业病历的临床业务证据附加到规则引擎已产出的风险记录上（不改变任何风险判定、分值或等级）。
 */
export function attachDemoClinicalEvidence(report: TaxHealthReport, preset: DemoCasePreset): TaxHealthReport {
  return {
    ...report,
    risks: report.risks.map((risk) => {
      const extra = preset.clinicalEvidenceByRisk[risk.id];
      if (!extra?.length) return risk;
      const existingLabels = new Set(risk.evidence.map((e) => e.label));
      const appended = extra.filter((e) => !existingLabels.has(e.label));
      return appended.length ? { ...risk, evidence: [...risk.evidence, ...appended] } : risk;
    }),
  };
}

// Fixed demo input, not a prescription for changing real financial records.
export function createRectifiedDemoData(profileId?: string): TaxDataBundle {
  const matchedPreset = profileId ? getDemoCaseByProfileId(profileId) : undefined;
  const baseData = matchedPreset ? matchedPreset.data : WUHAN_ZHICHUANG_DATA;
  const data = structuredClone(baseData);

  data.declaration.declaredRevenue = data.financial.accountingRevenue;
  data.invoice.invoicedRevenue = data.financial.accountingRevenue;
  data.receivedAmount = data.financial.accountingRevenue;
  data.contractAmount = data.financial.accountingRevenue;
  data.invoice.supplierConcentration = Math.min(0.4, data.invoice.supplierConcentration);
  data.invoice.redInvoiceAmount = 0;
  data.invoice.abnormalInvoiceAmount = 0;

  if (!matchedPreset) {
    // 严格保持原有武汉智创回归测试数值一字不改
    data.financial.sellingExpenses = 250_000;
    data.financial.adminExpenses = 400_000;
    data.invoice.inputTax = data.invoice.outputTax - data.declaration.vatPayable;
    data.monthlyTrend[data.monthlyTrend.length - 1] = {
      month: '2026-06',
      revenue: 650_000,
      cost: 270_000,
      expenses: 200_000,
    };
    return data;
  }

  if (matchedPreset.id === 'ecommerce-2026') {
    data.financial.operatingCost = 4_144_000; // 毛利率回归商贸 20%
    data.financial.sellingExpenses = 520_000;
    data.financial.adminExpenses = 210_000; // 费用率回归 14.1% <= 18%
    data.declaration.vatPayable = Math.round(data.financial.accountingRevenue * 0.01);
    data.invoice.outputTax = data.declaration.vatPayable;
    data.invoice.inputTax = 0;
    data.monthlyTrend[data.monthlyTrend.length - 1] = {
      month: '2026-06',
      revenue: 820_000,
      cost: 640_000,
      expenses: 130_000,
    };
  } else if (matchedPreset.id === 'trade-audit-2026') {
    data.financial.sellingExpenses = 880_000;
    data.financial.adminExpenses = 1_100_000; // 费用率回归 15.7% <= 18%
    data.declaration.vatPayable = 260_000; // 税负率回归 ~2.06%（商贸 1%–5%）
    data.invoice.inputTax = Math.max(0, data.invoice.outputTax - data.declaration.vatPayable);
  } else if (matchedPreset.id === 'hightech-subsidy-2026') {
    data.financial.sellingExpenses = 760_000;
    data.financial.adminExpenses = 1_420_000; // 费用率回归 34.1% <= 38%
    data.declaration.vatPayable = 224_000; // 税负率回归 3.5%（软件 3%–8%）
    data.invoice.inputTax = Math.max(0, data.invoice.outputTax - data.declaration.vatPayable);
    data.monthlyTrend[data.monthlyTrend.length - 1] = {
      month: '2026-06',
      revenue: 1_020_000,
      cost: 460_000,
      expenses: 380_000,
    };
  }

  return data;
}
