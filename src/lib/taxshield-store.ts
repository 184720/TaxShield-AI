import { scopedStorage } from '@lark-apaas/client-toolkit-lite';
import { WUHAN_ZHICHUANG_PROFILE } from '@/modules/domain/demo-data';
import type { AIExplanation, AssessmentHistoryItem, EnterpriseProfile, RemediationStatus, StoredCashflowAuditRecord, TaxHealthReport, UploadPreview } from '@/modules/domain/types';
import type { ChecklistItem, RectificationPlan } from '@/modules/rectification';

const KEYS = { profile: 'taxshield_v2_profile', report: 'taxshield_v2_report', history: 'taxshield_v2_history', uploads: 'taxshield_v2_uploads', rectificationPlans: 'taxshield_v2_rectification_plans', checklists: 'taxshield_v2_checklists', cashflowAudit: 'taxshield_v2_cashflow_audit' };
const REPORTS_KEY = 'taxshield_v2_reports';
const ALL_CLIENT_KEYS = [...Object.values(KEYS), REPORTS_KEY];
export const MAX_PERSISTED_CASHFLOW_SAMPLES = 30;

let incognitoModeState = false;
const inMemoryStore = new Map<string, string>();
/** 当前浏览器会话内存态：保留完整抽凭样本供实时审阅，持久化层仅存截断后前 30 条样本且绝不存原始流水全集 */
let sessionCashflowAuditMemory: StoredCashflowAuditRecord | null = null;

export function isIncognitoMode(): boolean {
  return incognitoModeState;
}

export function setIncognitoMode(enabled: boolean): void {
  incognitoModeState = Boolean(enabled);
  sessionCashflowAuditMemory = null;
  if (!incognitoModeState) {
    inMemoryStore.clear();
  }
}

/** 仅清空当前页面内存态缓存（用于模拟浏览器刷新后从持久化层恢复截断样本） */
export function resetSessionCashflowMemory(): void {
  sessionCashflowAuditMemory = null;
}

function load<T>(key: string, fallback: T): T {
  try {
    if (incognitoModeState) {
      const memRaw = inMemoryStore.get(key);
      return memRaw ? (JSON.parse(memRaw) as T) : fallback;
    }
    const raw = scopedStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    const serialized = JSON.stringify(value);
    if (incognitoModeState) {
      // 无痕审阅模式：严禁向 localStorage / scopedStorage 写入任何客户数据，仅驻留当前浏览器内存
      inMemoryStore.set(key, serialized);
      return;
    }
    scopedStorage.setItem(key, serialized);
  } catch {
    /* storage is optional in demo */
  }
}

export function clearAllClientStorage(): void {
  inMemoryStore.clear();
  sessionCashflowAuditMemory = null;
  for (const key of ALL_CLIENT_KEYS) {
    try {
      const adapter = scopedStorage as {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
        removeItem?: (k: string) => void;
      };
      if (typeof adapter.removeItem === 'function') {
        adapter.removeItem(key);
      } else {
        adapter.setItem(key, '');
      }
    } catch {
      /* ignore */
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
        for (const lsKey of Object.keys(window.localStorage)) {
          if (lsKey.includes(key)) {
            window.localStorage.removeItem(lsKey);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
}

export const loadProfile = () => load<EnterpriseProfile>(KEYS.profile, WUHAN_ZHICHUANG_PROFILE);
export const saveProfile = (profile: EnterpriseProfile) => save(KEYS.profile, profile);
// Migrate old Checklist-derived "resolved" flags without changing detection results.
function normalizeReport(report: TaxHealthReport): TaxHealthReport {
  return { ...report, risks: report.risks.map((risk) => ({ ...risk, status: 'detected' })) };
}
export function loadReport(): TaxHealthReport | null {
  const report = load<TaxHealthReport | null>(KEYS.report, null);
  return report ? normalizeReport(report) : null;
}
const MAX_STORED_REPORTS = 12;
const MAX_UPLOAD_PREVIEW_ROWS = 5;
export function loadReports(): TaxHealthReport[] {
  const reports = load<TaxHealthReport[]>(REPORTS_KEY, []).map(normalizeReport);
  const current = loadReport();
  return current && !reports.some((r) => r.reportId === current.reportId) ? [...reports, current] : reports;
}
export const loadReportById = (reportId: string) => loadReports().find((r) => r.reportId === reportId) ?? null;
export function selectReport(reportId: string) {
  const report = loadReportById(reportId);
  if (report) save(KEYS.report, report);
}
export const loadHistory = () => load<AssessmentHistoryItem[]>(KEYS.history, []);
export const loadUploads = () => load<UploadPreview[]>(KEYS.uploads, []);
export const saveUploads = (uploads: UploadPreview[]) =>
  save(
    KEYS.uploads,
    uploads.map((upload) => ({
      ...upload,
      rows: upload.rows.slice(0, MAX_UPLOAD_PREVIEW_ROWS),
      sourceRows: [],
    })),
  );
export const loadRectificationPlans = (reportId?: string) => load<RectificationPlan[]>(KEYS.rectificationPlans, []).filter((plan) => !reportId || plan.reportId === reportId);
export const loadChecklists = (reportId?: string) => load<ChecklistItem[]>(KEYS.checklists, []).filter((item) => !reportId || item.reportId === reportId);
export function saveReport(report: TaxHealthReport) {
  const reports = loadReports();
  save(REPORTS_KEY, [report, ...reports.filter((r) => r.reportId !== report.reportId)].slice(0, MAX_STORED_REPORTS));
  save(KEYS.report, report);
  const item: AssessmentHistoryItem = { id: report.id, createdAt: report.createdAt, enterpriseName: report.profile.name, healthIndex: report.healthIndex, riskCount: report.risks.length, totalImpactAmount: report.totalImpactAmount, reportId: report.id, dataSource: report.dataSource, remediationStatus: report.remediationStatus };
  const history = loadHistory().filter((entry) => entry.reportId !== report.id);
  save(KEYS.history, [item, ...history].slice(0, MAX_STORED_REPORTS));
}

export function updateRemediationStatus(riskId: string, status: RemediationStatus) {
  const report = loadReport();
  if (!report) return;
  saveReport({ ...report, remediationStatus: { ...report.remediationStatus, [riskId]: status } });
}

export function saveRectificationPlan(plan: RectificationPlan) {
  const plans = loadRectificationPlans();
  save(
    KEYS.rectificationPlans,
    [plan, ...plans.filter((item) => item.id !== plan.id && !(item.reportId === plan.reportId && item.riskId === plan.riskId))],
  );

  const createdAt = new Date().toISOString();
  const retainedItems = loadChecklists().filter(
    (item) => !(item.reportId === plan.reportId && item.riskId === plan.riskId),
  );
  const planKey = plan.id || `rectification-${plan.reportId}-${plan.riskId}`;
  const generated: ChecklistItem[] = plan.steps.map((content, index) => ({
    id: `check-${planKey}-${index + 1}`,
    riskId: plan.riskId,
    reportId: plan.reportId,
    content,
    done: false,
    createdAt,
  }));
  const nextChecklists = [...retainedItems, ...generated];
  save(KEYS.checklists, nextChecklists);
  updateRectificationState(plan.reportId, plan.riskId, nextChecklists);
}

export function toggleChecklistItem(itemId: string) {
  const items = loadChecklists();
  const item = items.find((entry) => entry.id === itemId);
  if (!item) return;
  const now = new Date().toISOString();
  const nextItems = items.map((entry) => entry.id === itemId ? { ...entry, done: !entry.done, completedAt: !entry.done ? now : undefined } : entry);
  save(KEYS.checklists, nextItems);
  updateRectificationState(item.reportId, item.riskId, nextItems);
}

function updateRectificationState(reportId: string, riskId: string, checklistItems = loadChecklists()) {
  const items = checklistItems.filter((item) => item.reportId === reportId && item.riskId === riskId);
  const status: RemediationStatus = !items.length
    ? 'pending'
    : items.every((item) => item.done)
      ? 'completed'
      : items.some((item) => item.done)
        ? 'in-progress'
        : 'pending';
  const plans = loadRectificationPlans();
  save(KEYS.rectificationPlans, plans.map((plan) => plan.reportId === reportId && plan.riskId === riskId ? { ...plan, status } : plan));

  const current = loadReport();
  if (current && current.reportId === reportId) {
    saveReport({
      ...current,
      remediationStatus: { ...current.remediationStatus, [riskId]: status },
    });
    return;
  }
  const archived = load<TaxHealthReport[]>(REPORTS_KEY, []);
  if (archived.some((entry) => entry.reportId === reportId)) {
    save(
      REPORTS_KEY,
      archived.map((entry) =>
        entry.reportId === reportId
          ? { ...entry, remediationStatus: { ...entry.remediationStatus, [riskId]: status } }
          : entry,
      ),
    );
  }
}

export function saveAIExplanation(explanation: AIExplanation) {
  const report = loadReport();
  if (!report || report.reportId !== explanation.reportId) return;
  saveReport({
    ...report,
    aiExplanationSnapshot: { ...report.aiExplanationSnapshot, [explanation.riskId]: explanation },
  });
}

/**
 * 保存银行/平台流水异常初筛结果：
 * - 当前会话内存态保留完整 CashflowAuditResult（不含原始流水行）；
 * - 普通模式写入 localStorage 时强制截断 flaggedSamples 至最多前 30 条，防止 5MB 配额溢出；
 * - 无痕审阅模式（incognitoMode）下零 localStorage 写入。
 */
export function saveCashflowAudit(
  input: Omit<StoredCashflowAuditRecord, 'persistedSampleCap' | 'isSampleTruncated'>,
): StoredCashflowAuditRecord {
  const fullClone = structuredClone(input);
  const totalSamples = fullClone.result.flaggedSamples.length;
  const isTruncated = totalSamples > MAX_PERSISTED_CASHFLOW_SAMPLES;

  const fullRecord: StoredCashflowAuditRecord = {
    ...fullClone,
    persistedSampleCap: MAX_PERSISTED_CASHFLOW_SAMPLES,
    isSampleTruncated: false,
  };
  sessionCashflowAuditMemory = fullRecord;

  const persistedRecord: StoredCashflowAuditRecord = {
    ...fullClone,
    result: {
      ...fullClone.result,
      flaggedSamples: fullClone.result.flaggedSamples.slice(0, MAX_PERSISTED_CASHFLOW_SAMPLES),
    },
    persistedSampleCap: MAX_PERSISTED_CASHFLOW_SAMPLES,
    isSampleTruncated: isTruncated,
  };
  save(KEYS.cashflowAudit, persistedRecord);

  return fullRecord;
}

export function loadCashflowAudit(): StoredCashflowAuditRecord | null {
  if (sessionCashflowAuditMemory) {
    return structuredClone(sessionCashflowAuditMemory);
  }
  return load<StoredCashflowAuditRecord | null>(KEYS.cashflowAudit, null);
}

export function clearCashflowAudit(): void {
  sessionCashflowAuditMemory = null;
  if (incognitoModeState) {
    inMemoryStore.delete(KEYS.cashflowAudit);
    return;
  }
  try {
    const adapter = scopedStorage as {
      setItem: (k: string, v: string) => void;
      removeItem?: (k: string) => void;
    };
    if (typeof adapter.removeItem === 'function') {
      adapter.removeItem(KEYS.cashflowAudit);
    } else {
      adapter.setItem(KEYS.cashflowAudit, '');
    }
  } catch {
    /* ignore */
  }
}
