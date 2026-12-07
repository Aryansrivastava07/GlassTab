import {
  checkCloudSyncStatus,
  pullFromAccount,
  pushToAccount,
} from './databaseService';

export const AUTO_SYNC_EVENT = 'landing_auto_sync_config_changed';
const AUTO_SYNC_KEY = (uid) => `landing_auto_sync_config_${uid || 'local_guest'}`;

export const AUTO_SYNC_OPTIONS = [
  { id: 'auto', label: 'Auto (On Change)', shortLabel: 'Auto', minutes: 0 },
  { id: '300m', label: 'Every 5 hours', shortLabel: '5h', minutes: 300 },
  { id: '180m', label: 'Every 3 hours', shortLabel: '3h', minutes: 180 },
  { id: '120m', label: 'Every 2 hours', shortLabel: '2h', minutes: 120 },
  { id: '60m', label: 'Every 1 hour', shortLabel: '1h', minutes: 60 },
  { id: '30m', label: 'Every 30 mins', shortLabel: '30m', minutes: 30 },
  { id: '15m', label: 'Every 15 mins', shortLabel: '15m', minutes: 15 },
  { id: '10m', label: 'Every 10 mins', shortLabel: '10m', minutes: 10 },
  { id: '5m', label: 'Every 5 mins', shortLabel: '5m', minutes: 5 },
  { id: '3m', label: 'Every 3 mins', shortLabel: '3m', minutes: 3 },
  { id: '2m', label: 'Every 2 mins', shortLabel: '2m', minutes: 2 },
  { id: '1m', label: 'Every 1 min', shortLabel: '1m', minutes: 1 },
];

const DEFAULT_CONFIG = {
  enabled: false,
  stepIndex: 0,
  lastAutoSyncAt: null,
};

export function getAutoSyncConfig(uid) {
  if (!uid || uid === 'local_guest') return { ...DEFAULT_CONFIG };
  try {
    const raw = localStorage.getItem(AUTO_SYNC_KEY(uid));
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    const stepIndex = Number.isInteger(parsed?.stepIndex)
      ? Math.max(0, Math.min(AUTO_SYNC_OPTIONS.length - 1, parsed.stepIndex))
      : 0;
    return {
      enabled: Boolean(parsed?.enabled),
      stepIndex,
      lastAutoSyncAt: typeof parsed?.lastAutoSyncAt === 'number' ? parsed.lastAutoSyncAt : null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveAutoSyncConfig(uid, partial) {
  if (!uid || uid === 'local_guest') return { ...DEFAULT_CONFIG };
  const next = { ...getAutoSyncConfig(uid), ...partial };
  next.stepIndex = Math.max(0, Math.min(AUTO_SYNC_OPTIONS.length - 1, Number(next.stepIndex) || 0));
  try {
    localStorage.setItem(AUTO_SYNC_KEY(uid), JSON.stringify(next));
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTO_SYNC_EVENT, { detail: { userId: uid, config: next } }));
  }
  return next;
}

const inFlightByUid = new Map();
const activeSyncFlags = new Set();

export const isAutoSyncRunningFor = (uid) => activeSyncFlags.has(uid);

export async function runAutoSyncCycle(uid) {
  if (!uid || uid === 'local_guest') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (inFlightByUid.has(uid)) return inFlightByUid.get(uid);

  const task = (async () => {
    activeSyncFlags.add(uid);
    try {
      const status = await checkCloudSyncStatus(uid);
      let action = 'none';
      if (status.status === 'cloud_newer') {
        await pullFromAccount(uid);
        action = 'pulled';
      } else if (status.status === 'local_newer' || status.status === 'cloud_empty') {
        await pushToAccount(uid);
        action = 'pushed';
      } else if (status.status === 'diverged') {
        const localMs = Date.parse(status.localUpdatedAt || '') || 0;
        const remoteMs = Date.parse(status.remoteUpdatedAt || '') || 0;
        if (remoteMs > localMs) {
          await pullFromAccount(uid);
          action = 'pulled';
        } else {
          await pushToAccount(uid);
          action = 'pushed';
        }
      }
      saveAutoSyncConfig(uid, { lastAutoSyncAt: Date.now() });
      return { action, status: status.status };
    } catch (err) {
      console.warn('Auto-sync cycle warning:', err?.message || err);
      return null;
    } finally {
      activeSyncFlags.delete(uid);
      inFlightByUid.delete(uid);
    }
  })();

  inFlightByUid.set(uid, task);
  return task;
}
