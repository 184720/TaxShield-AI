import { DEMO_CASES_2026, WUHAN_ZHICHUANG_DATA, WUHAN_ZHICHUANG_PROFILE } from '@/modules/domain/demo-data';
import type { EnterpriseProfile, Industry, TaxDataBundle, V2Benchmarks } from '@/modules/domain/types';

/**
 * 2026《中华人民共和国增值税法》（2026-01-01 施行）500 万红线“税负断崖”确定性试算引擎
 * ----------------------------------------------------------------------------
 * 精度约束：所有金额与比例运算全程采用 BigInt 整数“分”（1 元 = 100 分，1 万元 = 1,000,000 分）
 * 与整数基点（bps，1% = 100 bps，100% = 10,000 bps），彻底杜绝 IEEE-754 浮点尾差。
 */

export const VAT_CLIFF_SALES_MIN_WAN = 400;
export const VAT_CLIFF_SALES_MAX_WAN = 800;
export const VAT_CLIFF_SALES_STEP_WAN = 1;
export const VAT_CLIFF_SAFE_LIMIT_WAN = 450;
export const VAT_CLIFF_REDLINE_WAN = 500;

export const VAT_CLIFF_INPUT_RATIO_MIN_PCT = 0;
export const VAT_CLIFF_INPUT_RATIO_MAX_PCT = 85;
export const VAT_CLIFF_INPUT_RATIO_STEP_PCT = 1;

export const SUPPORTED_GENERAL_VAT_RATES = [13, 9, 6] as const;
export type GeneralVatRatePct = (typeof SUPPORTED_GENERAL_VAT_RATES)[number];

/**
 * 临界区状态判定：
 * - safe: < 450 万（安全区）
 * - warning: 450 万 <= x <= 500 万（逼近 500 万红线预警区）
 * - cliff: > 500 万（触发《增值税法》强制转登记一般纳税人红线）
 */
export type VatCliffZone = 'safe' | 'warning' | 'cliff';

export interface GeneralVatRateOption {
  ratePct: GeneralVatRatePct;
  label: string;
  industryHint: string;
}

export const GENERAL_VAT_RATE_OPTIONS: readonly GeneralVatRateOption[] = [
  { ratePct: 13, label: '13%', industryHint: '货物销售 / 电商商贸' },
  { ratePct: 9, label: '9%', industryHint: '建筑 / 交通运输' },
  { ratePct: 6, label: '6%', industryHint: '现代服务 / 软件科技' },
] as const;

export interface VatCliffInput {
  /** 连续 12 个月应征增值税不含税销售额（万元，滑块范围 400–800，步长 1） */
  rolling12mSalesWan: number;
  /** 合规可抵扣增值税专用发票覆盖比例（0%–85%，步长 1%，代表可抵扣进项不含税金额占不含税销售额比例） */
  inputInvoiceRatioPct: number;
  /** 行业一般计税适用税率：13 | 9 | 6（%） */
  vatRatePct: GeneralVatRatePct;
}

export interface VatCliffCalculationOptions {
  /** 是否将输入钳制在交互滑块法定区间内（默认 true：销售额 400–800 万，进项占比 0%–85%） */
  clampToSliderBounds?: boolean;
}

export interface VatCliffResult {
  /** 规范化后的试算输入参数 */
  normalizedInput: VatCliffInput;
  /** 500 万红线三区状态 */
  zone: VatCliffZone;
  /** 连续 12 个月不含税销售额（整数分） */
  salesCents: number;
  /** 小规模纳税人 1% 优惠征收率应纳税额（整数分） */
  smallScaleVat1PctCents: number;
  /** 小规模纳税人 3% 法定征收率应纳税额（整数分，专业对照） */
  smallScaleVat3PctCents: number;
  /** 一般纳税人销项税额（整数分） */
  outputVatCents: number;
  /** 当前合规可抵扣进项专票不含税金额（整数分） */
  deductibleInputBaseCents: number;
  /** 一般纳税人可抵扣进项税额（整数分） */
  inputVatCents: number;
  /** 一般纳税人实际应纳增值税额（整数分） */
  generalVatCents: number;
  /** 税负断崖增量：generalVatCents - smallScaleVat1PctCents（整数分） */
  cliffDeltaCents: number;
  /** 相较 3% 法定征收率的税额差：generalVatCents - smallScaleVat3PctCents（整数分） */
  deltaVsStatutory3PctCents: number;
  /** 一般纳税人实际增值税税负率 = generalVatCents / salesCents（整数基点 bps，100 bps = 1.00%） */
  effectiveGeneralBurdenBps: number;
  /** 一般纳税人实际增值税税负率（百分比，如 13 或 10.14） */
  effectiveGeneralBurdenPct: number;
  /** 小规模纳税人 1% 优惠口径税负率（固定 100 bps） */
  smallScaleBurden1PctBps: number;
  /** 税负跳跃倍数（×100 整数，如 1300 代表 13.00 倍） */
  burdenJumpMultipleX100: number;
  /** 税负跳跃倍数（如 13 代表 13.00 倍） */
  burdenJumpMultiple: number;
  /** 将一般纳税人增值税税负控制在 3% 以内所需的最低合规进项专票比例（整数 bps） */
  requiredInputRatioFor3PctBurdenBps: number;
  /** 将一般纳税人增值税税负控制在 3% 以内所需的最低合规进项专票比例（%，如 76.92） */
  requiredInputRatioFor3PctBurden: number;
  /** 将一般纳税人增值税税负控制在 3% 以内所需的最低合规进项专票不含税金额（整数分） */
  requiredInputBaseFor3PctCents: number;
  /** 距离将税负压回 3% 以内还需补齐的合规进项专票不含税缺口（整数分，已达标为 0） */
  missingInputBaseCents: number;
  /** 一般纳税人与小规模（1%）税负持平的理论进项票占比临界值（整数 bps，如 13% 档为 9231） */
  breakevenInputRatioBps: number;
  /** 一般纳税人与小规模（1%）税负持平的理论进项票占比临界值（%，如 13% 档为 92.31） */
  breakevenInputRatioPct: number;
  /** 基于整数分精确推导的万元数值（保留两位小数，无浮点减法尾差） */
  wan: {
    sales: number;
    smallScaleVat1Pct: number;
    smallScaleVat3Pct: number;
    outputVat: number;
    deductibleInputBase: number;
    inputVat: number;
    generalVat: number;
    cliffDelta: number;
    requiredInputBaseFor3Pct: number;
    missingInputBase: number;
  };
  /** 纯整数字符串格式化输出（用于 UI 展示，零浮点参与） */
  formatted: {
    salesWan: string;
    smallScaleVat1PctWan: string;
    smallScaleVat3PctWan: string;
    outputVatWan: string;
    deductibleInputBaseWan: string;
    inputVatWan: string;
    generalVatWan: string;
    cliffDeltaWanSigned: string;
    cliffDeltaWanAbs: string;
    requiredInputBaseFor3PctWan: string;
    missingInputBaseWan: string;
    effectiveGeneralBurdenPct: string;
    burdenJumpMultiple: string;
    requiredInputRatioFor3PctPct: string;
    breakevenInputRatioPct: string;
  };
}

export interface EnterpriseVatCliffPreset {
  input: VatCliffInput;
  enterpriseName: string;
  taxpayerTypeLabel: string;
  rawRolling12mSalesWan: number;
  rawInputInvoiceRatioPct: number;
  isSalesClamped: boolean;
  isInputRatioClamped: boolean;
  sourceKind: 'v2-benchmarks' | 'ledger-derived' | 'profile-fallback';
}

const CENTS_PER_WAN_BIG = 1_000_000n; // 1 万元 = 10,000 元 = 1,000,000 分
const CENTS_PER_HUNDREDTH_WAN_BIG = 10_000n; // 0.01 万元 = 100 元 = 10,000 分
const BPS_PER_PCT_BIG = 100n; // 1% = 100 bps
const BPS_BASE_BIG = 10_000n; // 100% = 10,000 bps

const SMALL_SCALE_PREF_BPS = 100n; // 1% 小规模阶段性优惠征收率
const SMALL_SCALE_STATUTORY_BPS = 300n; // 3% 小规模法定征收率 & 一般纳税人安全税负目标线

const SAFE_ZONE_UPPER_EXCLUSIVE_CENTS = 450n * CENTS_PER_WAN_BIG; // 450.00 万元
const CLIFF_REDLINE_CENTS = 500n * CENTS_PER_WAN_BIG; // 500.00 万元

/**
 * 纯整数四舍五入除法（Half-Up）：完全基于 BigInt 余数比较，零浮点数运算。
 */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError('Denominator must be greater than 0');
  }
  const isNegative = numerator < 0n;
  const absNumerator = isNegative ? -numerator : numerator;
  const quotient = absNumerator / denominator;
  const remainder = absNumerator % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return isNegative ? -rounded : rounded;
}

/**
 * 非负纯整数向上取整除法：用于反推“至少需要多少分合规进项不含税金额”方可使应纳税额不超 3% 上限。
 */
function divCeilNonNegative(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError('Denominator must be greater than 0');
  }
  if (numerator <= 0n) {
    return 0n;
  }
  return (numerator + denominator - 1n) / denominator;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return Math.min(max, Math.max(min, rounded));
}

export function isSupportedGeneralVatRate(rate: number): rate is GeneralVatRatePct {
  return rate === 13 || rate === 9 || rate === 6;
}

export function inferGeneralVatRateFromIndustry(industry?: Industry): GeneralVatRatePct {
  if (industry === 'software' || industry === 'catering') {
    return 6;
  }
  return 13;
}

export function resolveGeneralVatRatePct(rawVatRate?: number, industry?: Industry): GeneralVatRatePct {
  if (typeof rawVatRate === 'number' && Number.isFinite(rawVatRate)) {
    const asPct = rawVatRate <= 1 ? Math.round(rawVatRate * 100) : Math.round(rawVatRate);
    if (isSupportedGeneralVatRate(asPct)) {
      return asPct;
    }
  }
  return inferGeneralVatRateFromIndustry(industry);
}

/**
 * 将整数“分”格式化为“XX.XX”万元字符串（纯整数商余拼接，零浮点除法）。
 */
export function formatCentsToWanString(cents: number | bigint, options?: { signed?: boolean }): string {
  const bigCents = typeof cents === 'bigint' ? cents : BigInt(Math.round(cents));
  const hundredthsWan = divRoundHalfUp(bigCents, CENTS_PER_HUNDREDTH_WAN_BIG);
  const isNeg = hundredthsWan < 0n;
  const absHundredths = isNeg ? -hundredthsWan : hundredthsWan;
  const intPart = absHundredths / 100n;
  const fracPart = String(absHundredths % 100n).padStart(2, '0');
  const signPrefix = isNeg ? '-' : options?.signed && hundredthsWan > 0n ? '+' : '';
  return `${signPrefix}${intPart.toString()}.${fracPart}`;
}

/**
 * 将整数“分”转换为保留两位小数的万元数值（先经整数百万元分位四舍五入，消除减法尾差）。
 */
export function centsToWanNumber(cents: number | bigint): number {
  const bigCents = typeof cents === 'bigint' ? cents : BigInt(Math.round(cents));
  const hundredthsWan = Number(divRoundHalfUp(bigCents, CENTS_PER_HUNDREDTH_WAN_BIG));
  return hundredthsWan / 100;
}

/**
 * 将整数基点（bps）格式化为保留两位小数的百分比字符串（如 1300 -> "13.00%"，9231 -> "92.31%"）。
 */
export function formatBpsToPctString(bps: number | bigint): string {
  const bigBps = typeof bps === 'bigint' ? bps : BigInt(Math.round(bps));
  const isNeg = bigBps < 0n;
  const absBps = isNeg ? -bigBps : bigBps;
  const intPart = absBps / 100n;
  const fracPart = String(absBps % 100n).padStart(2, '0');
  return `${isNeg ? '-' : ''}${intPart.toString()}.${fracPart}%`;
}

function formatX100ToDecimalString(x100: number | bigint): string {
  const bigVal = typeof x100 === 'bigint' ? x100 : BigInt(Math.round(x100));
  const absVal = bigVal < 0n ? -bigVal : bigVal;
  const intPart = absVal / 100n;
  const fracPart = String(absVal % 100n).padStart(2, '0');
  return `${bigVal < 0n ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function determineVatCliffZone(salesCents: number | bigint): VatCliffZone {
  const bigCents = typeof salesCents === 'bigint' ? salesCents : BigInt(Math.round(salesCents));
  if (bigCents < SAFE_ZONE_UPPER_EXCLUSIVE_CENTS) {
    return 'safe';
  }
  if (bigCents <= CLIFF_REDLINE_CENTS) {
    return 'warning';
  }
  return 'cliff';
}

/**
 * 核心确定性试算函数：输入销售额（万元）、合规进项专票占比（%）、行业一般计税税率（%），输出完整断崖测算结果。
 */
export function calculateVatCliff(
  input: VatCliffInput,
  options?: VatCliffCalculationOptions,
): VatCliffResult {
  const shouldClamp = options?.clampToSliderBounds !== false;

  const normalizedSalesWan = shouldClamp
    ? clampInt(input.rolling12mSalesWan, VAT_CLIFF_SALES_MIN_WAN, VAT_CLIFF_SALES_MAX_WAN, VAT_CLIFF_REDLINE_WAN)
    : Math.max(0, Number.isFinite(input.rolling12mSalesWan) ? input.rolling12mSalesWan : VAT_CLIFF_REDLINE_WAN);

  const normalizedInputRatioPct = shouldClamp
    ? clampInt(
        input.inputInvoiceRatioPct,
        VAT_CLIFF_INPUT_RATIO_MIN_PCT,
        VAT_CLIFF_INPUT_RATIO_MAX_PCT,
        0,
      )
    : Math.min(100, Math.max(0, Number.isFinite(input.inputInvoiceRatioPct) ? input.inputInvoiceRatioPct : 0));

  const normalizedVatRatePct: GeneralVatRatePct = isSupportedGeneralVatRate(input.vatRatePct)
    ? input.vatRatePct
    : 13;

  // 全部转为 BigInt 整数分与整数 bps
  const salesCentsBig = Number.isInteger(normalizedSalesWan)
    ? BigInt(normalizedSalesWan) * CENTS_PER_WAN_BIG
    : BigInt(Math.round(normalizedSalesWan * 1_000_000));

  const inputRatioBpsBig = Number.isInteger(normalizedInputRatioPct)
    ? BigInt(normalizedInputRatioPct) * BPS_PER_PCT_BIG
    : BigInt(Math.round(normalizedInputRatioPct * 100));

  const vatRateBpsBig = BigInt(normalizedVatRatePct) * BPS_PER_PCT_BIG;

  // 1. 临界区判定
  const zone = determineVatCliffZone(salesCentsBig);

  // 2. 小规模纳税人应纳税额（1% 阶段性优惠 vs 3% 法定征收率）
  const smallScaleVat1PctCentsBig = divRoundHalfUp(salesCentsBig * SMALL_SCALE_PREF_BPS, BPS_BASE_BIG);
  const smallScaleVat3PctCentsBig = divRoundHalfUp(salesCentsBig * SMALL_SCALE_STATUTORY_BPS, BPS_BASE_BIG);

  // 3. 一般纳税人销项税额、可抵扣进项不含税基数、进项税额与实际应纳税额
  const outputVatCentsBig = divRoundHalfUp(salesCentsBig * vatRateBpsBig, BPS_BASE_BIG);
  const deductibleInputBaseCentsBig = divRoundHalfUp(salesCentsBig * inputRatioBpsBig, BPS_BASE_BIG);
  const inputVatCentsBig = divRoundHalfUp(deductibleInputBaseCentsBig * vatRateBpsBig, BPS_BASE_BIG);
  const rawGeneralVatCentsBig = outputVatCentsBig - inputVatCentsBig;
  const generalVatCentsBig = rawGeneralVatCentsBig > 0n ? rawGeneralVatCentsBig : 0n;

  // 4. 税负断崖增量、实际税负率（bps）与跳跃倍数
  const cliffDeltaCentsBig = generalVatCentsBig - smallScaleVat1PctCentsBig;
  const deltaVsStatutory3PctCentsBig = generalVatCentsBig - smallScaleVat3PctCentsBig;

  const effectiveGeneralBurdenBpsBig =
    salesCentsBig > 0n ? divRoundHalfUp(generalVatCentsBig * BPS_BASE_BIG, salesCentsBig) : 0n;

  const burdenJumpMultipleX100Big =
    smallScaleVat1PctCentsBig > 0n
      ? divRoundHalfUp(generalVatCentsBig * 100n, smallScaleVat1PctCentsBig)
      : 0n;

  // 5. 反推将一般纳税人增值税税负压回 3% 以内所需的合规进项专票比例与不含税金额缺口
  const requiredInputRatioFor3PctBurdenBpsBig =
    vatRateBpsBig > SMALL_SCALE_STATUTORY_BPS
      ? divRoundHalfUp((vatRateBpsBig - SMALL_SCALE_STATUTORY_BPS) * BPS_BASE_BIG, vatRateBpsBig)
      : 0n;

  const requiredInputVatFor3PctCentsBig =
    outputVatCentsBig > smallScaleVat3PctCentsBig ? outputVatCentsBig - smallScaleVat3PctCentsBig : 0n;

  const requiredInputBaseFor3PctCentsBig = divCeilNonNegative(
    requiredInputVatFor3PctCentsBig * BPS_BASE_BIG,
    vatRateBpsBig,
  );

  const missingInputBaseCentsBig =
    requiredInputBaseFor3PctCentsBig > deductibleInputBaseCentsBig
      ? requiredInputBaseFor3PctCentsBig - deductibleInputBaseCentsBig
      : 0n;

  // 6. 一般纳税人与小规模（1%）税负持平的理论进项票占比临界值（如 13% -> 92.31%，9% -> 88.89%，6% -> 83.33%）
  const breakevenInputRatioBpsBig =
    vatRateBpsBig > SMALL_SCALE_PREF_BPS
      ? divRoundHalfUp((vatRateBpsBig - SMALL_SCALE_PREF_BPS) * BPS_BASE_BIG, vatRateBpsBig)
      : 0n;

  const salesCents = Number(salesCentsBig);
  const smallScaleVat1PctCents = Number(smallScaleVat1PctCentsBig);
  const smallScaleVat3PctCents = Number(smallScaleVat3PctCentsBig);
  const outputVatCents = Number(outputVatCentsBig);
  const deductibleInputBaseCents = Number(deductibleInputBaseCentsBig);
  const inputVatCents = Number(inputVatCentsBig);
  const generalVatCents = Number(generalVatCentsBig);
  const cliffDeltaCents = Number(cliffDeltaCentsBig);
  const deltaVsStatutory3PctCents = Number(deltaVsStatutory3PctCentsBig);

  const effectiveGeneralBurdenBps = Number(effectiveGeneralBurdenBpsBig);
  const smallScaleBurden1PctBps = Number(SMALL_SCALE_PREF_BPS);
  const burdenJumpMultipleX100 = Number(burdenJumpMultipleX100Big);
  const requiredInputRatioFor3PctBurdenBps = Number(requiredInputRatioFor3PctBurdenBpsBig);
  const requiredInputBaseFor3PctCents = Number(requiredInputBaseFor3PctCentsBig);
  const missingInputBaseCents = Number(missingInputBaseCentsBig);
  const breakevenInputRatioBps = Number(breakevenInputRatioBpsBig);

  const absCliffDeltaCentsBig = cliffDeltaCentsBig < 0n ? -cliffDeltaCentsBig : cliffDeltaCentsBig;

  return {
    normalizedInput: {
      rolling12mSalesWan: normalizedSalesWan,
      inputInvoiceRatioPct: normalizedInputRatioPct,
      vatRatePct: normalizedVatRatePct,
    },
    zone,
    salesCents,
    smallScaleVat1PctCents,
    smallScaleVat3PctCents,
    outputVatCents,
    deductibleInputBaseCents,
    inputVatCents,
    generalVatCents,
    cliffDeltaCents,
    deltaVsStatutory3PctCents,
    effectiveGeneralBurdenBps,
    effectiveGeneralBurdenPct: effectiveGeneralBurdenBps / 100,
    smallScaleBurden1PctBps,
    burdenJumpMultipleX100,
    burdenJumpMultiple: burdenJumpMultipleX100 / 100,
    requiredInputRatioFor3PctBurdenBps,
    requiredInputRatioFor3PctBurden: requiredInputRatioFor3PctBurdenBps / 100,
    requiredInputBaseFor3PctCents,
    missingInputBaseCents,
    breakevenInputRatioBps,
    breakevenInputRatioPct: breakevenInputRatioBps / 100,
    wan: {
      sales: centsToWanNumber(salesCentsBig),
      smallScaleVat1Pct: centsToWanNumber(smallScaleVat1PctCentsBig),
      smallScaleVat3Pct: centsToWanNumber(smallScaleVat3PctCentsBig),
      outputVat: centsToWanNumber(outputVatCentsBig),
      deductibleInputBase: centsToWanNumber(deductibleInputBaseCentsBig),
      inputVat: centsToWanNumber(inputVatCentsBig),
      generalVat: centsToWanNumber(generalVatCentsBig),
      cliffDelta: centsToWanNumber(cliffDeltaCentsBig),
      requiredInputBaseFor3Pct: centsToWanNumber(requiredInputBaseFor3PctCentsBig),
      missingInputBase: centsToWanNumber(missingInputBaseCentsBig),
    },
    formatted: {
      salesWan: formatCentsToWanString(salesCentsBig),
      smallScaleVat1PctWan: formatCentsToWanString(smallScaleVat1PctCentsBig),
      smallScaleVat3PctWan: formatCentsToWanString(smallScaleVat3PctCentsBig),
      outputVatWan: formatCentsToWanString(outputVatCentsBig),
      deductibleInputBaseWan: formatCentsToWanString(deductibleInputBaseCentsBig),
      inputVatWan: formatCentsToWanString(inputVatCentsBig),
      generalVatWan: formatCentsToWanString(generalVatCentsBig),
      cliffDeltaWanSigned: formatCentsToWanString(cliffDeltaCentsBig, { signed: true }),
      cliffDeltaWanAbs: formatCentsToWanString(absCliffDeltaCentsBig),
      requiredInputBaseFor3PctWan: formatCentsToWanString(requiredInputBaseFor3PctCentsBig),
      missingInputBaseWan: formatCentsToWanString(missingInputBaseCentsBig),
      effectiveGeneralBurdenPct: formatBpsToPctString(effectiveGeneralBurdenBpsBig),
      burdenJumpMultiple: `${formatX100ToDecimalString(burdenJumpMultipleX100Big)}x`,
      requiredInputRatioFor3PctPct: formatBpsToPctString(requiredInputRatioFor3PctBurdenBpsBig),
      breakevenInputRatioPct: formatBpsToPctString(breakevenInputRatioBpsBig),
    },
  };
}

/**
 * 从当前激活的企业档案与台账快照（优先读取 M2 v2Benchmarks）推导试算器初始参数。
 * 纯内存派生函数，绝不修改原报告或向 localStorage 写入任何状态。
 */
export function deriveVatCliffPresetFromEnterprise(
  profile?: EnterpriseProfile | null,
  data?: TaxDataBundle | null,
): EnterpriseVatCliffPreset {
  const resolvedProfile = profile ?? WUHAN_ZHICHUANG_PROFILE;
  const matchedDemo = DEMO_CASES_2026.find((item) => item.profile.id === resolvedProfile.id);

  const resolvedData: TaxDataBundle | null =
    data ??
    (matchedDemo
      ? matchedDemo.data
      : resolvedProfile.id === WUHAN_ZHICHUANG_PROFILE.id
        ? WUHAN_ZHICHUANG_DATA
        : null);

  const benchmarks: V2Benchmarks | undefined = resolvedData?.v2Benchmarks;
  const taxpayerTypeLabel = resolvedProfile.taxpayerType === 'small-scale' ? '小规模纳税人' : '一般纳税人';

  if (benchmarks) {
    const rawSalesWan = Math.round(benchmarks.rolling12mSales / 10_000);
    const rawInputPct = Math.round(benchmarks.inputInvoiceRatio * 100);
    const clampedSalesWan = clampInt(
      rawSalesWan,
      VAT_CLIFF_SALES_MIN_WAN,
      VAT_CLIFF_SALES_MAX_WAN,
      VAT_CLIFF_REDLINE_WAN,
    );
    const clampedInputPct = clampInt(
      rawInputPct,
      VAT_CLIFF_INPUT_RATIO_MIN_PCT,
      VAT_CLIFF_INPUT_RATIO_MAX_PCT,
      0,
    );
    const vatRatePct = resolveGeneralVatRatePct(benchmarks.vatRate, resolvedProfile.industry);

    return {
      input: {
        rolling12mSalesWan: clampedSalesWan,
        inputInvoiceRatioPct: clampedInputPct,
        vatRatePct,
      },
      enterpriseName: resolvedProfile.name,
      taxpayerTypeLabel,
      rawRolling12mSalesWan: rawSalesWan,
      rawInputInvoiceRatioPct: rawInputPct,
      isSalesClamped: rawSalesWan !== clampedSalesWan,
      isInputRatioClamped: rawInputPct !== clampedInputPct,
      sourceKind: 'v2-benchmarks',
    };
  }

  if (resolvedData) {
    const maxRevenueYuan = Math.max(
      resolvedData.financial.accountingRevenue || 0,
      resolvedData.declaration.declaredRevenue || 0,
      resolvedData.invoice.invoicedRevenue || 0,
      resolvedProfile.annualRevenue || 0,
    );
    const rawSalesWan = Math.round(maxRevenueYuan / 10_000);
    const vatRatePct = inferGeneralVatRateFromIndustry(resolvedProfile.industry);
    const estimatedInputPct =
      resolvedData.invoice.outputTax > 0
        ? Math.round((resolvedData.invoice.inputTax / resolvedData.invoice.outputTax) * 100)
        : maxRevenueYuan > 0 && resolvedData.invoice.inputTax > 0
          ? Math.round(((resolvedData.invoice.inputTax / (vatRatePct / 100)) / maxRevenueYuan) * 100)
          : 30;

    const clampedSalesWan = clampInt(
      rawSalesWan,
      VAT_CLIFF_SALES_MIN_WAN,
      VAT_CLIFF_SALES_MAX_WAN,
      VAT_CLIFF_REDLINE_WAN,
    );
    const clampedInputPct = clampInt(
      estimatedInputPct,
      VAT_CLIFF_INPUT_RATIO_MIN_PCT,
      VAT_CLIFF_INPUT_RATIO_MAX_PCT,
      30,
    );

    return {
      input: {
        rolling12mSalesWan: clampedSalesWan,
        inputInvoiceRatioPct: clampedInputPct,
        vatRatePct,
      },
      enterpriseName: resolvedProfile.name,
      taxpayerTypeLabel,
      rawRolling12mSalesWan: rawSalesWan,
      rawInputInvoiceRatioPct: estimatedInputPct,
      isSalesClamped: rawSalesWan !== clampedSalesWan,
      isInputRatioClamped: estimatedInputPct !== clampedInputPct,
      sourceKind: 'ledger-derived',
    };
  }

  const rawSalesWan = Math.round((resolvedProfile.annualRevenue || 5_000_000) / 10_000);
  const clampedSalesWan = clampInt(
    rawSalesWan,
    VAT_CLIFF_SALES_MIN_WAN,
    VAT_CLIFF_SALES_MAX_WAN,
    VAT_CLIFF_REDLINE_WAN,
  );
  const defaultInputPct = resolvedProfile.taxpayerType === 'small-scale' ? 20 : 60;

  return {
    input: {
      rolling12mSalesWan: clampedSalesWan,
      inputInvoiceRatioPct: defaultInputPct,
      vatRatePct: inferGeneralVatRateFromIndustry(resolvedProfile.industry),
    },
    enterpriseName: resolvedProfile.name,
    taxpayerTypeLabel,
    rawRolling12mSalesWan: rawSalesWan,
    rawInputInvoiceRatioPct: defaultInputPct,
    isSalesClamped: rawSalesWan !== clampedSalesWan,
    isInputRatioClamped: false,
    sourceKind: 'profile-fallback',
  };
}
