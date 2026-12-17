import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  EyeOff,
  FileText,
  FileUp,
  History,
  LayoutDashboard,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { useWorkbench } from '@/modules/workbench/workbench-context';

export default function Header() {
  const {
    viewMode,
    setViewMode,
    terms,
    desensitizeEnabled,
    setDesensitizeEnabled,
    incognitoMode,
    setIncognitoMode,
    lastClearedAt,
    clearClientData,
  } = useWorkbench();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const navItems = [
    { path: '/dashboard', label: terms.nav.dashboard, icon: LayoutDashboard },
    { path: '/profile', label: terms.nav.profile, icon: Building2 },
    { path: '/upload', label: terms.nav.upload, icon: FileUp },
    { path: '/risk-analysis', label: terms.nav.riskAnalysis, icon: ShieldAlert },
    { path: '/report', label: terms.nav.report, icon: FileText },
    { path: '/history', label: terms.nav.history, icon: History },
  ];

  function handleConfirmClear() {
    clearClientData();
    setConfirmOpen(false);
    toast.success('已清空当前客户全部内存状态、上传台账、诊断结果与本地缓存');
  }

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full',
        'bg-white/92 backdrop-blur-xl',
        'border-b border-slate-200/80',
        'shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
      )}
    >
      {/* ===== 顶部显眼双视角分段切换栏 ===== */}
      <div className="border-b border-slate-200/70 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2.5 px-4 py-2.5 md:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="工作台视角切换"
              className="inline-flex items-center rounded-xl bg-slate-800 p-1 ring-1 ring-white/15"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'firm'}
                onClick={() => setViewMode('firm')}
                className={cn(
                  'ts-focus-ring inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all',
                  viewMode === 'firm'
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white',
                )}
              >
                <Briefcase className="size-3.5 shrink-0" />
                <span>{viewMode === 'firm' ? '事务所审计视图' : '切换至事务所审计视图'}</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'enterprise'}
                onClick={() => setViewMode('enterprise')}
                className={cn(
                  'ts-focus-ring inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all',
                  viewMode === 'enterprise'
                    ? 'bg-emerald-400 text-slate-950 shadow-sm'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white',
                )}
              >
                <Building2 className="size-3.5 shrink-0" />
                <span>{viewMode === 'firm' ? '切换至企业自查视图' : '企业自查视图'}</span>
              </button>
            </div>
            <p className="text-xs leading-5 text-slate-300">{terms.switcherSubtitle}</p>
          </div>

          {/* 一键清空当前客户数据（带二次确认） */}
          <div className="flex flex-wrap items-center gap-2.5">
            {lastClearedAt && (
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-200">
                已清除客户缓存 · {lastClearedAt}
              </span>
            )}
            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 border-rose-400/40 bg-rose-500/15 px-2.5 text-xs font-medium text-rose-100 hover:border-rose-300 hover:bg-rose-500/25 hover:text-white"
                >
                  <Trash2 className="size-3.5" />
                  一键清空当前客户数据
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>确认清空当前客户全部本地数据？</AlertDialogTitle>
                  <AlertDialogDescription className="leading-6">
                    确认后将立即清空当前浏览器内存状态、本次上传的 PBC / 财税台账、风险诊断结果、本地脱敏映射表以及
                    localStorage 中的全部客户缓存。该操作不可撤销。
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>取消</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={handleConfirmClear}
                    className="bg-rose-600 text-white hover:bg-rose-700"
                  >
                    确认立即清空
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>

      {/* ===== 主品牌与导航栏 ===== */}
      <div className="mx-auto max-w-6xl px-4 md:px-6">
        <div className="flex min-h-15 flex-col items-start justify-between gap-3 py-2.5 lg:flex-row lg:items-center">
          <NavLink to="/dashboard" className="ts-focus-ring group flex shrink-0 items-center gap-3 rounded-xl">
            <div
              className={cn(
                'ts-gradient-brand flex size-10 items-center justify-center rounded-xl',
                'text-white shadow-[0_6px_16px_-6px_rgba(26,54,93,0.6)]',
                'transition-transform duration-200 group-hover:scale-[1.04]',
              )}
            >
              <ShieldCheck className="size-5" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-[15px] font-semibold tracking-tight text-slate-900">
                税智盾 <span className="ts-tabular text-brand">TaxShield AI</span>
              </span>
              <span className="mt-0.5 hidden text-[11px] text-slate-500 sm:block">
                {terms.brandSubtitle}
              </span>
            </div>
          </NavLink>

          <nav
            aria-label="主导航"
            className="flex w-full min-w-0 items-center gap-1 overflow-x-auto rounded-xl bg-slate-100/70 p-1 lg:w-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  aria-label={item.label}
                  className={({ isActive }) =>
                    cn(
                      'ts-focus-ring flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-all md:px-3.5',
                      isActive
                        ? 'bg-white font-semibold text-brand shadow-[0_1px_2px_rgba(15,23,42,0.06),0_4px_10px_-6px_rgba(15,23,42,0.18)]'
                        : 'text-slate-500 hover:bg-white/60 hover:text-slate-800',
                    )
                  }
                >
                  <Icon className="size-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>

      {/* ===== 事务所级本地保密控制条（脱敏开关 + 无痕审阅模式） ===== */}
      <div className="border-t border-slate-100 bg-slate-50/90">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2 md:px-6 lg:flex-row lg:items-center lg:justify-between">
          {/* 手动脱敏开关（默认 ON） */}
          <div className="flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="header-desensitize-switch"
              className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
            >
              <Switch
                id="header-desensitize-switch"
                aria-label="本地 AI 脱敏开关"
                checked={desensitizeEnabled}
                onCheckedChange={setDesensitizeEnabled}
              />
              <span>AI 外发本地脱敏</span>
            </label>
            {desensitizeEnabled ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <ShieldCheck className="size-3.5" />
                本地脱敏已开启（合规）
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                <AlertTriangle className="size-3.5" />
                本地脱敏已关闭
              </span>
            )}
          </div>

          {/* 事务所「无痕审阅模式」开关 */}
          {(viewMode === 'firm' || incognitoMode) && (
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="header-incognito-switch"
                className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
              >
                <Switch
                  id="header-incognito-switch"
                  aria-label="无痕审阅模式"
                  checked={incognitoMode}
                  onCheckedChange={(checked) => {
                    setIncognitoMode(checked);
                    toast.info(
                      checked
                        ? '已开启无痕审阅模式：后续台账与分析结果仅驻留当前浏览器内存，不写入 localStorage'
                        : '已关闭无痕审阅模式：恢复常规本地存储',
                    );
                  }}
                />
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <EyeOff className="size-3.5 text-brand-2" />
                  无痕审阅模式
                </span>
              </label>
              <span
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px]',
                  incognitoMode
                    ? 'border border-indigo-200 bg-indigo-50 font-medium text-indigo-700'
                    : 'text-slate-500',
                )}
              >
                开启后所有台账与分析结果仅驻留当前浏览器内存，不写入 localStorage
              </span>
            </div>
          )}
        </div>

        {/* 关闭脱敏时的琥珀色风险提示条 */}
        {!desensitizeEnabled && (
          <div
            role="status"
            className="border-t border-amber-200 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-900"
          >
            <div className="mx-auto flex max-w-6xl items-center gap-2 md:px-2">
              <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
              <span>已关闭脱敏：仅建议企业内部测试使用，事务所审阅客户资料请保持开启</span>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
