import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  EyeOff,
  RotateCcw,
  Scale,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { loadProfile, loadReport } from '@/lib/taxshield-store';
import { cn } from '@/lib/utils';
import { PRC_LAW_LIBRARY } from '@/modules/policy/prc-laws';
import {
  calculateVatCliff,
  deriveVatCliffPresetFromEnterprise,
  GENERAL_VAT_RATE_OPTIONS,
  VAT_CLIFF_INPUT_RATIO_MAX_PCT,
  VAT_CLIFF_INPUT_RATIO_MIN_PCT,
  VAT_CLIFF_INPUT_RATIO_STEP_PCT,
  VAT_CLIFF_REDLINE_WAN,
  VAT_CLIFF_SAFE_LIMIT_WAN,
  VAT_CLIFF_SALES_MAX_WAN,
  VAT_CLIFF_SALES_MIN_WAN,
  VAT_CLIFF_SALES_STEP_WAN,
  type GeneralVatRatePct,
  type VatCliffInput,
  type VatCliffZone,
} from '@/modules/risk-engine/vat-cliff';
import { useWorkbench } from '@/modules/workbench/workbench-context';

export interface VatCliffSimulatorProps {
  /** 是否以可折叠快捷面板形态渲染（如在风险分析页） */
  collapsible?: boolean;
  /** 可折叠模式下的初始收起状态 */
  defaultCollapsed?: boolean;
  className?: string;
}

const REDLINE_POSITION_PCT =
  ((VAT_CLIFF_REDLINE_WAN - VAT_CLIFF_SALES_MIN_WAN) /
    (VAT_CLIFF_SALES_MAX_WAN - VAT_CLIFF_SALES_MIN_WAN)) *
  100; // 25%

const WARNING_POSITION_PCT =
  ((VAT_CLIFF_SAFE_LIMIT_WAN - VAT_CLIFF_SALES_MIN_WAN) /
    (VAT_CLIFF_SALES_MAX_WAN - VAT_CLIFF_SALES_MIN_WAN)) *
  100; // 12.5%

const ZONE_META: Record<
  VatCliffZone,
  {
    badgeLabel: string;
    shortLabel: string;
    chipClass: string;
    accentBorderClass: string;
    panelBgClass: string;
  }
> = {
  safe: {
    badgeLabel: '安全区（< 450 万）· 适用小规模简易计税',
    shortLabel: '500万红线安全区',
    chipClass: 'border-status-ok-line bg-status-ok-soft text-status-ok',
    accentBorderClass: 'border-l-status-ok',
    panelBgClass: 'border-slate-200/90 bg-slate-50/70',
  },
  warning: {
    badgeLabel: '临界预警区（450 万–500 万）· 逼近强制转登记红线',
    shortLabel: '逼近500万红线预警',
    chipClass: 'border-status-warn-line bg-status-warn-soft text-status-warn',
    accentBorderClass: 'border-l-status-warn',
    panelBgClass: 'border-status-warn-line/80 bg-status-warn-soft/45',
  },
  cliff: {
    badgeLabel: '断崖触发区（> 500 万）· 触及《增值税法》强制转登记红线',
    shortLabel: '已破500万法定红线',
    chipClass: 'border-status-risk-line bg-status-risk-soft text-status-risk',
    accentBorderClass: 'border-l-status-risk',
    panelBgClass: 'border-status-risk-line/80 bg-status-risk-soft/40',
  },
};

const FIRM_AUDIT_POINTS = [
  '累计销售额全口径复核：查验连续 12 个月（或四个季度）销售额是否完整涵盖未开票收入、纳税评估查补销售额及互联网平台按季报送净流水（国务院令第 810 号口径）。',
  '拆店分流与资金混同排查：对销售额长期卡在 450 万–499 万区间的主体，重点核查同一实控人多主体拆分收入、第三方支付转个人卡等舞弊迹象（中国注册会计师审计准则第 1141 号）。',
  '无票采购与逾期转登记测算：逾期未办理一般纳税人登记的，须按适用税率全额计征销项税额且不得抵扣进项税额；需同步评估上游专票获取能力及混用进项次年 1 月年度清算义务。',
] as const;

const ENTERPRISE_PLANNING_POINTS = [
  '紧盯滚动 12 个月累计口径：500 万红线并非按自然年清零，而是连续不超过 12 个月滚动累计（不含税）；避免被动破线后从 1% 直接跳升至 13%/9%/6% 吞噬利润。',
  '提前优化带票供应链：在销售额进入 450 万预警区前，对照右侧“3% 税负安全线进项缺口”逐步切换可合规开具增值税专用发票的供应商，以合法进项抵扣缓冲税负跳变。',
  '坚守真实合规经营底线：平台交易流水已按季直报税务机关，切勿通过私卡隐匿收入或违规拆店逃避登记，否则将面临全额追缴、不得抵扣进项及按日万分之五滞纳金。',
] as const;

const VAT_2026_LAW = PRC_LAW_LIBRARY.find((entry) => entry.id === 'PRC-TAX-VAT2026-THRESHOLD');
const TAX_ADMIN_LAW = PRC_LAW_LIBRARY.find((entry) => entry.id === 'PRC-TAX-ADMIN');

export default function VatCliffSimulator({
  collapsible = false,
  defaultCollapsed = false,
  className,
}: VatCliffSimulatorProps) {
  const { viewMode, incognitoMode, dataRevision } = useWorkbench();
  const [collapsed, setCollapsed] = useState<boolean>(collapsible ? defaultCollapsed : false);

  // 监听当前激活的企业/Demo 台账（dataRevision 变化时自动重新读取，纯内存派生，零 localStorage 写入）
  const enterprisePreset = useMemo(() => {
    void dataRevision;
    const currentReport = loadReport();
    const currentProfile = currentReport?.profile ?? loadProfile();
    return deriveVatCliffPresetFromEnterprise(currentProfile, currentReport?.inputSnapshot ?? null);
  }, [dataRevision]);

  const syncSignature = `${dataRevision}:${enterprisePreset.enterpriseName}:${enterprisePreset.input.rolling12mSalesWan}:${enterprisePreset.input.inputInvoiceRatioPct}:${enterprisePreset.input.vatRatePct}`;

  const [manualOverride, setManualOverride] = useState<{
    signature: string;
    input: VatCliffInput;
  } | null>(null);

  const activeInput: VatCliffInput =
    manualOverride && manualOverride.signature === syncSignature
      ? manualOverride.input
      : enterprisePreset.input;

  const isManuallyAdjusted =
    Boolean(manualOverride && manualOverride.signature === syncSignature) &&
    (activeInput.rolling12mSalesWan !== enterprisePreset.input.rolling12mSalesWan ||
      activeInput.inputInvoiceRatioPct !== enterprisePreset.input.inputInvoiceRatioPct ||
      activeInput.vatRatePct !== enterprisePreset.input.vatRatePct);

  const result = useMemo(() => calculateVatCliff(activeInput), [activeInput]);
  const zoneMeta = ZONE_META[result.zone];
  const ZoneIcon =
    result.zone === 'cliff' ? ShieldAlert : result.zone === 'warning' ? AlertTriangle : CheckCircle2;

  function updateSimulation(patch: Partial<VatCliffInput>) {
    setManualOverride({
      signature: syncSignature,
      input: {
        ...activeInput,
        ...patch,
      },
    });
  }

  function handleSyncEnterpriseData() {
    setManualOverride(null);
    toast.success(
      `已同步「${enterprisePreset.enterpriseName}」基准参数：销售额 ${enterprisePreset.input.rolling12mSalesWan} 万 · 进项专票占比 ${enterprisePreset.input.inputInvoiceRatioPct}% · 适用税率 ${enterprisePreset.input.vatRatePct}%`,
    );
  }

  // 对比条形图最大刻度（保底 1 避免除零）
  const maxBarCents = Math.max(
    1,
    result.smallScaleVat1PctCents,
    result.smallScaleVat3PctCents,
    result.generalVatCents,
    result.outputVatCents,
  );
  const bar1WidthPct = Math.max(3, Math.min(100, (result.smallScaleVat1PctCents / maxBarCents) * 100));
  const bar3WidthPct = Math.max(5, Math.min(100, (result.smallScaleVat3PctCents / maxBarCents) * 100));
  const barGeneralWidthPct =
    result.generalVatCents === 0
      ? 2
      : Math.max(4, Math.min(100, (result.generalVatCents / maxBarCents) * 100));

  // 3% 安全税负线在进项专票滑块（0%–85%）上的相对刻度位置
  const safe3PctMarkerPos = Math.min(
    100,
    Math.max(0, (result.requiredInputRatioFor3PctBurden / VAT_CLIFF_INPUT_RATIO_MAX_PCT) * 100),
  );

  const distanceToRedlineWan = VAT_CLIFF_REDLINE_WAN - result.normalizedInput.rolling12mSalesWan;
  const hasPositiveCliffShock = result.cliffDeltaCents > 0;

  const titleText =
    viewMode === 'firm'
      ? '2026《增值税法》500 万红线复核与追溯补税测算'
      : '500 万红线税负断崖模拟器';

  const subtitleText =
    viewMode === 'firm'
      ? '按整数“分”与基点精确复核小规模转一般纳税人临界敞口、无票成本税负跳变及合规进项专票缺口'
      : '拖动滑块实时测算销售额跨过 500 万红线后，从 1% 小规模转为一般纳税人的真实税负跳变与进项票缺口';

  return (
    <section
      aria-label={titleText}
      className={cn(
        'overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-14px_rgba(15,23,42,0.16)]',
        className,
      )}
    >
      {/* ===== 顶部标题栏（支持可折叠快捷摘要） ===== */}
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/75 px-4 py-3.5 md:px-6 md:py-4',
          'border-l-4',
          zoneMeta.accentBorderClass,
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white">
              <Calculator className="size-3.5" />
              2026 增值税法新规试算
            </span>
            {viewMode === 'firm' && (
              <span className="ts-tabular rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                底稿索引 WP-VAT-02-CLIFF
              </span>
            )}
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                zoneMeta.chipClass,
              )}
            >
              <ZoneIcon className="size-3" />
              {zoneMeta.shortLabel}
            </span>
            {isManuallyAdjusted ? (
              <span className="rounded-full border border-brand-200 bg-brand-soft px-2.5 py-0.5 text-[11px] font-medium text-brand-2">
                手动沙盒试算中 · 不改动原始台账
              </span>
            ) : (
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                已联动：{enterprisePreset.enterpriseName}
              </span>
            )}
            {incognitoMode && (
              <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">
                <EyeOff className="size-3" />
                零存储无痕试算
              </span>
            )}
          </div>
          <h2 className="mt-2 text-base font-bold tracking-tight text-slate-900 md:text-lg">{titleText}</h2>
          {!collapsed && <p className="mt-0.5 text-xs leading-5 text-slate-500">{subtitleText}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {collapsed && (
            <div className="ts-tabular flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs">
              <span className="text-slate-500">
                销售额 <strong className="text-slate-900">{result.normalizedInput.rolling12mSalesWan} 万</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-500">
                进项占比 <strong className="text-slate-900">{result.normalizedInput.inputInvoiceRatioPct}%</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-500">
                断崖增量{' '}
                <strong
                  className={
                    hasPositiveCliffShock
                      ? result.zone === 'cliff'
                        ? 'text-status-risk'
                        : 'text-status-warn'
                      : 'text-status-ok'
                  }
                >
                  {result.formatted.cliffDeltaWanSigned} 万元
                </strong>
              </span>
            </div>
          )}

          {!collapsed && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSyncEnterpriseData}
              className="h-8 gap-1.5 border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-brand-200 hover:bg-brand-soft hover:text-brand"
            >
              <RotateCcw className="size-3.5 text-brand-2" />
              一键同步当前企业/案例数据
            </Button>
          )}

          {collapsible && (
            <Button
              type="button"
              size="sm"
              variant={collapsed ? 'default' : 'outline'}
              onClick={() => setCollapsed((prev) => !prev)}
              aria-expanded={!collapsed}
              className={cn(
                'h-8 gap-1.5 text-xs font-semibold',
                collapsed
                  ? 'bg-brand text-white hover:bg-brand-600'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100',
              )}
            >
              {collapsed ? '展开动态试算器' : '收起面板'}
              {collapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
            </Button>
          )}
        </div>
      </div>

      {/* ===== 主体双栏交互区 ===== */}
      {!collapsed && (
        <div className="space-y-5 p-4 md:p-6">
          <div className="grid gap-5 lg:grid-cols-[1.02fr_1.18fr]">
            {/* ---------------- 左栏：三个顺滑交互控件 ---------------- */}
            <div className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 md:p-5">
              <div className="space-y-6">
                {/* 控件 1：连续 12 个月不含税销售额滑块（400万–800万）+ 500 万红线刻度 */}
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label
                      htmlFor="vat-cliff-sales-slider"
                      className="text-xs font-semibold text-slate-800 md:text-sm"
                    >
                      1. 连续 12 个月不含税销售额
                    </label>
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={cn(
                          'ts-tabular text-2xl font-bold tracking-tight',
                          result.zone === 'cliff'
                            ? 'text-status-risk'
                            : result.zone === 'warning'
                              ? 'text-status-warn'
                              : 'text-brand',
                        )}
                      >
                        {result.normalizedInput.rolling12mSalesWan}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">万元（不含税）</span>
                    </div>
                  </div>

                  {enterprisePreset.isSalesClamped && !isManuallyAdjusted && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      注：当前企业台账连续 12 月销售额为{' '}
                      <span className="ts-tabular font-semibold text-slate-700">
                        {enterprisePreset.rawRolling12mSalesWan.toLocaleString('zh-CN')} 万元
                      </span>
                      ，已映射至试算滑块上限 800 万元档位。
                    </p>
                  )}

                  <div className="relative mt-4 pt-1 pb-6">
                    {/* 450万预警线与 500万法定红线背景参照竖线 */}
                    <div
                      aria-hidden="true"
                      style={{ left: `${WARNING_POSITION_PCT}%` }}
                      className="pointer-events-none absolute top-0 h-4 w-px bg-amber-400/80"
                    />
                    <div
                      aria-hidden="true"
                      style={{ left: `${REDLINE_POSITION_PCT}%` }}
                      className="pointer-events-none absolute -top-0.5 z-10 h-5 w-0.5 bg-status-risk"
                    />

                    <Slider
                      id="vat-cliff-sales-slider"
                      aria-label="连续 12 个月不含税销售额（万元）"
                      min={VAT_CLIFF_SALES_MIN_WAN}
                      max={VAT_CLIFF_SALES_MAX_WAN}
                      step={VAT_CLIFF_SALES_STEP_WAN}
                      value={[result.normalizedInput.rolling12mSalesWan]}
                      onValueChange={([nextVal]) => {
                        if (typeof nextVal === 'number') {
                          updateSimulation({ rolling12mSalesWan: nextVal });
                        }
                      }}
                      className="relative z-20 py-1.5"
                    />

                    {/* 底部刻度与 500 万红线快捷锚点 */}
                    <div className="ts-tabular relative mt-2 h-5 text-[11px] text-slate-400">
                      <button
                        type="button"
                        onClick={() => updateSimulation({ rolling12mSalesWan: 400 })}
                        className="ts-focus-ring absolute left-0 rounded px-0.5 hover:text-slate-700"
                      >
                        400万
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSimulation({ rolling12mSalesWan: 500 })}
                        style={{ left: `${REDLINE_POSITION_PCT}%` }}
                        className="ts-focus-ring absolute -translate-x-1/2 rounded border border-status-risk-line bg-status-risk-soft px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-status-risk transition-transform hover:scale-105"
                        title="点击定位至 500 万法定临界点"
                      >
                        ▲ 500万红线
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSimulation({ rolling12mSalesWan: 600 })}
                        className="ts-focus-ring absolute left-1/2 -translate-x-1/2 rounded px-0.5 hover:text-slate-700"
                      >
                        600万
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSimulation({ rolling12mSalesWan: 800 })}
                        className="ts-focus-ring absolute right-0 rounded px-0.5 hover:text-slate-700"
                      >
                        800万
                      </button>
                    </div>
                  </div>

                  {/* 快速临界点微调按钮（方便 1 秒对比 449 / 500 / 501 万断崖跳变） */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400">临界点速测：</span>
                    {[
                      { label: '449万 (安全)', value: 449 },
                      { label: '500万 (临界)', value: 500 },
                      { label: '501万 (破线)', value: 501 },
                      { label: '518万 (电商案)', value: 518 },
                    ].map((presetBtn) => {
                      const selected = result.normalizedInput.rolling12mSalesWan === presetBtn.value;
                      return (
                        <button
                          key={presetBtn.value}
                          type="button"
                          onClick={() => updateSimulation({ rolling12mSalesWan: presetBtn.value })}
                          className={cn(
                            'ts-focus-ring ts-tabular rounded-md border px-2 py-0.5 font-medium transition-colors',
                            selected
                              ? 'border-brand bg-brand text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-brand-200 hover:text-brand',
                          )}
                        >
                          {presetBtn.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 控件 2：合规进项专票占比滑块（0%–85%） */}
                <div className="border-t border-slate-200/70 pt-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label
                      htmlFor="vat-cliff-input-ratio-slider"
                      className="text-xs font-semibold text-slate-800 md:text-sm"
                    >
                      2. 合规可抵扣增值税专票占比
                    </label>
                    <div className="flex items-baseline gap-1.5">
                      <span className="ts-tabular text-2xl font-bold tracking-tight text-brand">
                        {result.normalizedInput.inputInvoiceRatioPct}%
                      </span>
                      <span className="ts-tabular text-xs text-slate-500">
                        （专票基数 {result.formatted.deductibleInputBaseWan} 万）
                      </span>
                    </div>
                  </div>

                  {enterprisePreset.isInputRatioClamped && !isManuallyAdjusted && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      注：当前企业台账合规进项覆盖率约{' '}
                      <span className="ts-tabular font-semibold text-slate-700">
                        {enterprisePreset.rawInputInvoiceRatioPct}%
                      </span>
                      ，已映射至试算滑块上限 85% 档位。
                    </p>
                  )}

                  <div className="relative mt-4 pt-1 pb-5">
                    {/* 3% 安全税负线刻度提示 */}
                    <div
                      aria-hidden="true"
                      style={{ left: `${safe3PctMarkerPos}%` }}
                      className="pointer-events-none absolute top-0 z-10 h-4 w-0.5 bg-emerald-600/80"
                    />

                    <Slider
                      id="vat-cliff-input-ratio-slider"
                      aria-label="合规进项专票覆盖比例（%）"
                      min={VAT_CLIFF_INPUT_RATIO_MIN_PCT}
                      max={VAT_CLIFF_INPUT_RATIO_MAX_PCT}
                      step={VAT_CLIFF_INPUT_RATIO_STEP_PCT}
                      value={[result.normalizedInput.inputInvoiceRatioPct]}
                      onValueChange={([nextVal]) => {
                        if (typeof nextVal === 'number') {
                          updateSimulation({ inputInvoiceRatioPct: nextVal });
                        }
                      }}
                      className="relative z-20 py-1.5"
                    />

                    <div className="ts-tabular mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <button
                        type="button"
                        onClick={() => updateSimulation({ inputInvoiceRatioPct: 0 })}
                        className="ts-focus-ring rounded px-0.5 hover:text-slate-700"
                      >
                        0%（全无票）
                      </button>
                      <span className="text-[10px] font-medium text-emerald-700">
                        ▲ 3%税负线 ≥ {result.formatted.requiredInputRatioFor3PctPct}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateSimulation({ inputInvoiceRatioPct: 85 })}
                        className="ts-focus-ring rounded px-0.5 hover:text-slate-700"
                      >
                        85%（高合规）
                      </button>
                    </div>
                  </div>
                </div>

                {/* 控件 3：行业一般计税适用税率（13% / 9% / 6%）分段切换 */}
                <div className="border-t border-slate-200/70 pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 md:text-sm">
                      3. 行业一般计税适用税率
                    </span>
                    <span className="ts-tabular text-[11px] text-slate-500">
                      1% 持平理论进项临界：{result.formatted.breakevenInputRatioPct}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="行业一般计税适用税率切换"
                    className="mt-3 grid grid-cols-3 gap-2"
                  >
                    {GENERAL_VAT_RATE_OPTIONS.map((option) => {
                      const active = result.normalizedInput.vatRatePct === option.ratePct;
                      return (
                        <button
                          key={option.ratePct}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            updateSimulation({ vatRatePct: option.ratePct as GeneralVatRatePct })
                          }
                          className={cn(
                            'ts-focus-ring flex flex-col items-center justify-center rounded-xl border px-2.5 py-2.5 text-center transition-all',
                            active
                              ? 'border-brand bg-brand text-white shadow-sm'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-brand-200 hover:bg-brand-soft/60',
                          )}
                        >
                          <span className="ts-tabular text-base font-bold">{option.label}</span>
                          <span
                            className={cn(
                              'mt-0.5 text-[10px] leading-4 font-medium',
                              active ? 'text-blue-100' : 'text-slate-500',
                            )}
                          >
                            {option.industryHint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 左栏底部当前同步企业说明 */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-[11px] text-slate-500">
                <span>
                  当前基准：<strong className="text-slate-800">{enterprisePreset.enterpriseName}</strong>（
                  {enterprisePreset.taxpayerTypeLabel}）
                </span>
                {isManuallyAdjusted && (
                  <button
                    type="button"
                    onClick={handleSyncEnterpriseData}
                    className="ts-focus-ring font-semibold text-brand-2 hover:underline"
                  >
                    恢复企业台账值
                  </button>
                )}
              </div>
            </div>

            {/* ---------------- 右栏：断崖冲击主卡 + 对比条形图 + 进项缺口反推 ---------------- */}
            <div className="flex flex-col justify-between gap-4">
              {/* 1. 核心断崖增量冲击面板 */}
              <div className={cn('rounded-xl border p-4 md:p-5', zoneMeta.panelBgClass)}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold',
                      zoneMeta.chipClass,
                    )}
                  >
                    <ZoneIcon className="size-3.5" />
                    {zoneMeta.badgeLabel}
                  </span>
                  <span className="ts-tabular text-xs font-medium text-slate-600">
                    {distanceToRedlineWan >= 0
                      ? `距 500 万红线余量：${distanceToRedlineWan} 万元`
                      : `已超 500 万红线：+${Math.abs(distanceToRedlineWan)} 万元`}
                  </span>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-[1.25fr_1fr] sm:items-end">
                  <div>
                    <p className="text-xs font-medium text-slate-600">
                      {result.zone === 'cliff'
                        ? '触发转登记后年增值税断崖增量（较 1% 小规模）'
                        : '若跨过 500 万红线转一般纳税人预计税负差额'}
                    </p>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span
                        className={cn(
                          'ts-tabular text-3xl font-extrabold tracking-tight md:text-4xl',
                          !hasPositiveCliffShock
                            ? 'text-status-ok'
                            : result.zone === 'cliff'
                              ? 'text-status-risk'
                              : 'text-status-warn',
                        )}
                      >
                        {result.formatted.cliffDeltaWanSigned}
                      </span>
                      <span className="text-sm font-semibold text-slate-700">万元 / 年</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 bg-white/90 p-3">
                    <div>
                      <p className="text-[11px] text-slate-400">实际增值税税负率</p>
                      <p className="ts-tabular mt-0.5 text-sm font-bold text-slate-900">
                        1.00% →{' '}
                        <span
                          className={
                            result.effectiveGeneralBurdenBps > 300
                              ? 'text-status-risk'
                              : 'text-status-ok'
                          }
                        >
                          {result.formatted.effectiveGeneralBurdenPct}
                        </span>
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">税负跳跃倍数</p>
                      <p className="ts-tabular mt-0.5 text-sm font-bold text-slate-900">
                        {result.formatted.burdenJumpMultiple}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. 小规模（1% 优惠 / 3% 法定）vs 转登记一般纳税人 税额直观对比条形图 */}
              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <TrendingUp className="size-3.5 text-brand-2" />
                    不同纳税人身份应纳增值税额对比（不含税销售额 {result.formatted.salesWan} 万元）
                  </p>
                  <span className="ts-tabular text-[11px] text-slate-400">单位：万元</span>
                </div>

                <div className="mt-3.5 space-y-3">
                  {/* 条形 1：小规模 1% 阶段性优惠 */}
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">
                        小规模纳税人（1% 优惠征收率）
                        {result.zone !== 'cliff' && (
                          <span className="ml-1.5 rounded bg-status-ok-soft px-1.5 py-0.5 text-[10px] font-semibold text-status-ok">
                            当前可适用
                          </span>
                        )}
                      </span>
                      <span className="ts-tabular font-bold text-slate-900">
                        {result.formatted.smallScaleVat1PctWan} 万元
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${bar1WidthPct}%` }}
                        className="h-full rounded-full bg-emerald-600 transition-[width] duration-150"
                      />
                    </div>
                  </div>

                  {/* 条形 2：小规模 3% 法定征收率对照 */}
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">小规模纳税人（3% 法定征收率专业对照）</span>
                      <span className="ts-tabular font-semibold text-slate-700">
                        {result.formatted.smallScaleVat3PctWan} 万元
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${bar3WidthPct}%` }}
                        className="h-full rounded-full bg-slate-400 transition-[width] duration-150"
                      />
                    </div>
                  </div>

                  {/* 条形 3：转登记一般纳税人 */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-medium text-slate-800">
                        一般纳税人（{result.normalizedInput.vatRatePct}% 计税：销项{' '}
                        <span className="ts-tabular">{result.formatted.outputVatWan}</span> 万 - 进项{' '}
                        <span className="ts-tabular">{result.formatted.inputVatWan}</span> 万）
                        {result.zone === 'cliff' && (
                          <span className="ml-1.5 rounded bg-status-risk-soft px-1.5 py-0.5 text-[10px] font-semibold text-status-risk">
                            强制适用
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          'ts-tabular font-bold',
                          hasPositiveCliffShock
                            ? result.zone === 'cliff'
                              ? 'text-status-risk'
                              : 'text-status-warn'
                            : 'text-status-ok',
                        )}
                      >
                        {result.formatted.generalVatWan} 万元
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${barGeneralWidthPct}%` }}
                        className={cn(
                          'h-full rounded-full transition-[width] duration-150',
                          !hasPositiveCliffShock
                            ? 'bg-emerald-600'
                            : result.zone === 'cliff'
                              ? 'bg-status-risk'
                              : 'bg-amber-500',
                        )}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. 缺口反推卡：补齐多少万元合规进项专票可将税负压回 3% 以内 */}
              <div
                className={cn(
                  'rounded-xl border p-4',
                  result.missingInputBaseCents > 0
                    ? 'border-brand-200 bg-brand-soft/55'
                    : 'border-status-ok-line bg-status-ok-soft/50',
                )}
              >
                {result.missingInputBaseCents > 0 ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-brand">
                        缺口测算：将一般纳税人增值税税负压回 3.00% 以内
                      </p>
                      <span className="ts-tabular rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-brand-2 ring-1 ring-brand-100">
                        目标进项占比 ≥ {result.formatted.requiredInputRatioFor3PctPct}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-6 text-slate-800">
                      至少还需补齐{' '}
                      <strong className="ts-tabular text-base font-extrabold text-brand-2">
                        {result.formatted.missingInputBaseWan} 万元
                      </strong>{' '}
                      合规增值税专用发票（不含税采购额），方可使实际增值税额降至{' '}
                      <span className="ts-tabular font-semibold">
                        {result.formatted.smallScaleVat3PctWan} 万元
                      </span>{' '}
                      以内。
                    </p>
                    <p className="ts-tabular mt-1 text-[11px] leading-5 text-slate-500">
                      测算明细：3% 税负上限对应最低专票总额 {result.formatted.requiredInputBaseFor3PctWan}{' '}
                      万元 - 当前已有专票基数 {result.formatted.deductibleInputBaseWan} 万元 = 缺口{' '}
                      {result.formatted.missingInputBaseWan} 万元。
                    </p>
                  </>
                ) : (
                  <>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-status-ok">
                      <CheckCircle2 className="size-3.5" />
                      进项覆盖达标：一般纳税人增值税实际税负已控制在 3.00% 以内（缺口 0.00 万元）
                    </p>
                    <p className="ts-tabular mt-1 text-xs leading-5 text-slate-600">
                      当前合规专票占比 {result.normalizedInput.inputInvoiceRatioPct}% 已高于{' '}
                      {result.normalizedInput.vatRatePct}% 税率档位的 3% 税负临界线（
                      {result.formatted.requiredInputRatioFor3PctPct}），实际增值税税负率为{' '}
                      <strong>{result.formatted.effectiveGeneralBurdenPct}</strong>。
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* ===== 底部：双视图自适应专业指引 + M2 中国现行法条挂载 ===== */}
          <div className="grid gap-4 border-t border-slate-100 pt-4 lg:grid-cols-[1.15fr_0.85fr]">
            {/* 双视图核查关注点 / 合规筹划建议 */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <p className="text-xs font-semibold text-slate-900">
                {viewMode === 'firm'
                  ? '事务所审计核查关注点（连续 12 个月红线与实质性测试）'
                  : '企业自查预警与供应链合规筹划建议'}
              </p>
              <ul className="mt-2.5 space-y-2 text-xs leading-5 text-slate-600">
                {(viewMode === 'firm' ? FIRM_AUDIT_POINTS : ENTERPRISE_PLANNING_POINTS).map(
                  (point, idx) => (
                    <li key={point} className="flex items-start gap-2">
                      <span className="ts-tabular mt-0.5 flex size-4 shrink-0 items-center justify-center rounded bg-brand text-[10px] font-semibold text-white">
                        {idx + 1}
                      </span>
                      <span>{point}</span>
                    </li>
                  ),
                )}
              </ul>
            </div>

            {/* 关联中国现行法条（精简挂载 2026《增值税法》与《税收征收管理法》日万分之五滞纳金） */}
            <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Scale className="size-3.5 text-brand-2" />
                关联中国现行法定依据
              </p>

              {VAT_2026_LAW && (
                <div className="rounded-lg border-l-[3px] border-y border-r border-slate-200/80 border-l-blue-600 bg-white p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900">
                      《{VAT_2026_LAW.lawName}》{VAT_2026_LAW.articleRef}
                    </span>
                    <span className="ts-tabular rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                      {VAT_2026_LAW.effectiveDate} 施行
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-4.5 text-slate-600">
                    年应征增值税销售额未超过 500 万元为小规模纳税人；超过规定标准的应当办理一般纳税人登记并按适用税率计税。
                  </p>
                </div>
              )}

              {TAX_ADMIN_LAW && (
                <div className="rounded-lg border-l-[3px] border-y border-r border-slate-200/80 border-l-amber-500 bg-white p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900">
                      《{TAX_ADMIN_LAW.lawName}》第三十二条、第六十三条
                    </span>
                    <span className="ts-tabular rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      滞纳金日万分之五
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-4.5 text-slate-600">
                    未按规定期限缴纳税款的，从滞纳税款之日起按日加收滞纳税款万分之五（年化约 18.25%）的滞纳金；严禁隐匿收入或拆店逃避纳税义务。
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
