import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { clearAllClientStorage, isIncognitoMode, loadProfile, setIncognitoMode as setStoreIncognitoMode } from '@/lib/taxshield-store';
import { clearExplanationCache } from '@/modules/ai/ai-service';
import { clearRemediationCache } from '@/modules/ai/remediation-service';
import {
  isDesensitizeEnabled,
  resetDesensitizerSession,
  setDesensitizeEnabled as setPrivacyDesensitizeEnabled,
  setDesensitizerContext,
} from '@/modules/privacy';
import { TERMINOLOGY, type ViewMode, type ViewModeTerminology } from './terminology';

export interface WorkbenchContextValue {
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  terms: ViewModeTerminology;
  desensitizeEnabled: boolean;
  setDesensitizeEnabled: (enabled: boolean) => void;
  incognitoMode: boolean;
  setIncognitoMode: (enabled: boolean) => void;
  dataRevision: number;
  lastClearedAt: string | null;
  clearClientData: () => void;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  // 默认值为 'firm'（事务所审计视图）
  const [viewMode, setViewModeState] = useState<ViewMode>('firm');
  // 手动脱敏开关默认 ON
  const [desensitizeEnabled, setDesensitizeState] = useState<boolean>(() => isDesensitizeEnabled());
  // 无痕审阅模式开关默认 OFF，开启后拦截一切 localStorage 写入
  const [incognitoMode, setIncognitoState] = useState<boolean>(() => isIncognitoMode());
  const [dataRevision, setDataRevision] = useState(0);
  const [lastClearedAt, setLastClearedAt] = useState<string | null>(null);

  useEffect(() => {
    const profile = loadProfile();
    if (profile?.name) {
      setDesensitizerContext({ auditedEnterpriseName: profile.name });
    }
  }, [dataRevision]);

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
  }, []);

  const setDesensitizeEnabled = useCallback((enabled: boolean) => {
    setPrivacyDesensitizeEnabled(enabled);
    setDesensitizeState(Boolean(enabled));
  }, []);

  const setIncognitoMode = useCallback((enabled: boolean) => {
    setStoreIncognitoMode(enabled);
    setIncognitoState(Boolean(enabled));
    setDataRevision((rev) => rev + 1);
  }, []);

  const clearClientData = useCallback(() => {
    const keepDesensitize = isDesensitizeEnabled();
    clearAllClientStorage();
    resetDesensitizerSession();
    setPrivacyDesensitizeEnabled(keepDesensitize);
    clearExplanationCache();
    clearRemediationCache();
    setLastClearedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
    setDataRevision((rev) => rev + 1);
  }, []);

  const value = useMemo<WorkbenchContextValue>(
    () => ({
      viewMode,
      setViewMode,
      terms: TERMINOLOGY[viewMode],
      desensitizeEnabled,
      setDesensitizeEnabled,
      incognitoMode,
      setIncognitoMode,
      dataRevision,
      lastClearedAt,
      clearClientData,
    }),
    [
      viewMode,
      setViewMode,
      desensitizeEnabled,
      setDesensitizeEnabled,
      incognitoMode,
      setIncognitoMode,
      dataRevision,
      lastClearedAt,
      clearClientData,
    ],
  );

  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used within a WorkbenchProvider');
  }
  return ctx;
}
