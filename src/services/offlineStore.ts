import type {
  AedDevice,
  AedInspection,
  AlertDeviceItem,
  AlertsSummary,
  AlertThresholds,
} from '../types/aed';
import { daysSince, daysUntil, getTodayIso } from '../utils/formatters';

const OFFLINE_DEVICES_KEY = 'chumphon_aed_offline_devices_v1';
const OFFLINE_INSPECTIONS_KEY = 'chumphon_aed_offline_inspections_v1';
const OFFLINE_ALERTS_KEY = 'chumphon_aed_offline_alerts_v1';
const OFFLINE_SYNC_QUEUE_KEY = 'chumphon_aed_offline_sync_queue_v1';

export type OfflineMutation =
  | {
      queueId: string;
      type: 'create_device' | 'update_device';
      payload: AedDevice;
      statusReason?: string;
      createdAt: string;
    }
  | {
      queueId: string;
      type: 'create_inspection';
      payload: AedInspection;
      createdAt: string;
    };

export interface OfflineSyncState {
  pendingCount: number;
  isSyncing: boolean;
  lastSyncedAt: string | null;
}

const DEFAULT_THRESHOLDS: AlertThresholds = {
  expiryWarningDays: 60,
  inspectionOverdueDays: 30,
};

let isSyncingFlag = false;
let lastSyncedAtValue: string | null = null;
const listeners = new Set<(state: OfflineSyncState) => void>();

function readJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function notifySyncListeners(): void {
  const state = getOfflineSyncState();
  for (const fn of listeners) {
    fn(state);
  }
}

export function getPendingMutations(): OfflineMutation[] {
  const list = readJson<OfflineMutation[]>(OFFLINE_SYNC_QUEUE_KEY);
  return Array.isArray(list) ? list : [];
}

export function setPendingMutations(queue: OfflineMutation[]): void {
  writeJson(OFFLINE_SYNC_QUEUE_KEY, queue);
  notifySyncListeners();
}

export function getOfflineSyncState(): OfflineSyncState {
  return {
    pendingCount: getPendingMutations().length,
    isSyncing: isSyncingFlag,
    lastSyncedAt: lastSyncedAtValue,
  };
}

export function subscribeOfflineSyncState(
  listener: (state: OfflineSyncState) => void
): () => void {
  listeners.add(listener);
  listener(getOfflineSyncState());
  return () => {
    listeners.delete(listener);
  };
}

export function setSyncingStatus(syncing: boolean, syncedNow = false): void {
  isSyncingFlag = syncing;
  if (syncedNow) {
    lastSyncedAtValue = new Date().toISOString();
  }
  notifySyncListeners();
}

export function getCachedDevices(): AedDevice[] {
  const cached = readJson<AedDevice[]>(OFFLINE_DEVICES_KEY);
  if (cached && cached.length > 0) {
    return applyPendingDevicesToSnapshot(cached);
  }
  return applyPendingDevicesToSnapshot([]);
}

export function saveCachedDevices(devices: AedDevice[]): AedDevice[] {
  const merged = applyPendingDevicesToSnapshot(devices);
  writeJson(OFFLINE_DEVICES_KEY, merged);
  return merged;
}

export function getCachedInspections(): AedInspection[] {
  const cached = readJson<AedInspection[]>(OFFLINE_INSPECTIONS_KEY);
  if (cached && cached.length > 0) {
    return applyPendingInspectionsToSnapshot(cached);
  }
  return applyPendingInspectionsToSnapshot([]);
}

export function saveCachedInspections(inspections: AedInspection[]): AedInspection[] {
  const merged = applyPendingInspectionsToSnapshot(inspections);
  writeJson(OFFLINE_INSPECTIONS_KEY, merged);
  return merged;
}

export function saveCachedAlertsSummary(summary: AlertsSummary): void {
  writeJson(OFFLINE_ALERTS_KEY, summary);
}

export function computeLocalAlertsSummary(devices: AedDevice[]): AlertsSummary {
  const cachedAlerts = readJson<AlertsSummary>(OFFLINE_ALERTS_KEY);
  const thresholds = cachedAlerts?.thresholds ?? DEFAULT_THRESHOLDS;
  const today = getTodayIso();
  const items: AlertDeviceItem[] = [];
  let outOfServiceCount = 0;
  let expiringCount = 0;
  let overdueInspectionCount = 0;

  for (const d of devices) {
    const batDays = daysUntil(d.batteryExpiry, today);
    const padDays = daysUntil(d.padExpiry, today);
    const sinceInspection = daysSince(d.lastInspectionDate, today);

    const reasons: AlertDeviceItem['reasons'] = [];
    if (d.status === 'out_of_service') {
      reasons.push('out_of_service');
      outOfServiceCount++;
    } else if (d.status === 'warning') {
      reasons.push('warning_status');
    }

    if (batDays <= thresholds.expiryWarningDays) {
      reasons.push('battery_expiring');
    }
    if (padDays <= thresholds.expiryWarningDays) {
      reasons.push('pad_expiring');
    }
    if (
      batDays <= thresholds.expiryWarningDays ||
      padDays <= thresholds.expiryWarningDays
    ) {
      expiringCount++;
    }

    if (sinceInspection >= thresholds.inspectionOverdueDays) {
      reasons.push('inspection_overdue');
      overdueInspectionCount++;
    }

    if (reasons.length > 0) {
      items.push({
        id: d.id,
        assetCode: d.assetCode,
        locationName: d.locationName,
        districtId: d.districtId,
        agencyName: d.agencyName,
        status: d.status,
        batteryExpiry: d.batteryExpiry,
        padExpiry: d.padExpiry,
        lastInspectionDate: d.lastInspectionDate,
        batteryDaysLeft: batDays,
        padDaysLeft: padDays,
        daysSinceInspection: sinceInspection,
        reasons,
      });
    }
  }

  return {
    thresholds,
    totalAlertDevices: items.length,
    outOfServiceCount,
    expiringCount,
    overdueInspectionCount,
    items,
  };
}

function applyPendingDevicesToSnapshot(baseDevices: AedDevice[]): AedDevice[] {
  const queue = getPendingMutations();
  if (queue.length === 0) return baseDevices;

  const map = new Map<string, AedDevice>();
  for (const d of baseDevices) {
    map.set(d.id, d);
  }

  for (const item of queue) {
    if (item.type === 'create_device' || item.type === 'update_device') {
      map.set(item.payload.id, item.payload);
    } else if (item.type === 'create_inspection') {
      const target = map.get(item.payload.deviceId);
      if (target) {
        let nextStatus = target.status;
        if (item.payload.result === 'failed') nextStatus = 'out_of_service';
        else if (item.payload.result === 'needs_attention') nextStatus = 'warning';
        else if (item.payload.result === 'normal') nextStatus = 'ready';

        map.set(target.id, {
          ...target,
          lastInspectionDate: item.payload.inspectedAt,
          status: nextStatus,
          updatedAt: item.createdAt,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.assetCode.localeCompare(b.assetCode));
}

function applyPendingInspectionsToSnapshot(baseInspections: AedInspection[]): AedInspection[] {
  const queue = getPendingMutations();
  if (queue.length === 0) return baseInspections;

  const map = new Map<string, AedInspection>();
  for (const insp of baseInspections) {
    map.set(insp.id, insp);
  }
  for (const item of queue) {
    if (item.type === 'create_inspection') {
      map.set(item.payload.id, item.payload);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.inspectedAt.localeCompare(a.inspectedAt));
}

export function queueOfflineDeviceSave(
  device: AedDevice,
  isEdit: boolean,
  statusReason?: string
): AedDevice {
  const currentDevices = getCachedDevices();
  const duplicateCode = currentDevices.find(
    (d) => d.id !== device.id && d.assetCode.trim().toLowerCase() === device.assetCode.trim().toLowerCase()
  );
  if (duplicateCode) {
    throw new Error(`รหัสอ้างอิงเครื่อง AED "${device.assetCode}" มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`);
  }

  const queue = getPendingMutations();
  const existingIdx = queue.findIndex(
    (q) => (q.type === 'create_device' || q.type === 'update_device') && q.payload.id === device.id
  );

  if (existingIdx >= 0) {
    const existing = queue[existingIdx];
    if (existing.type === 'create_device' || existing.type === 'update_device') {
      queue[existingIdx] = {
        ...existing,
        type: existing.type === 'create_device' ? 'create_device' : 'update_device',
        payload: device,
        statusReason: statusReason ?? existing.statusReason,
        createdAt: new Date().toISOString(),
      };
    }
  } else {
    queue.push({
      queueId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: isEdit ? 'update_device' : 'create_device',
      payload: device,
      statusReason,
      createdAt: new Date().toISOString(),
    });
  }

  setPendingMutations(queue);
  saveCachedDevices(currentDevices);
  return device;
}

export function queueOfflineInspection(inspection: AedInspection): AedInspection {
  const queue = getPendingMutations();
  queue.push({
    queueId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'create_inspection',
    payload: inspection,
    createdAt: new Date().toISOString(),
  });

  setPendingMutations(queue);
  saveCachedDevices(getCachedDevices());
  saveCachedInspections(getCachedInspections());
  return inspection;
}
