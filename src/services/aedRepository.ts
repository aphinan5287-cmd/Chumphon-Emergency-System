import type {
  AdminAlertSettings,
  AdminNotificationsSummary,
  AdminUserSummary,
  AedCreatorAuditRecord,
  AedDevice,
  AedInspection,
  AedIssueReport,
  AedStatus,
  AedStatusHistoryEntry,
  AlertsSummary,
  AppUsageStats,
  AuditLogEntry,
  AuthUser,
  BackupPayload,
  BackupSnapshotSummary,
  DispatcherOverviewResponse,
  DispatcherSearchResponse,
  DistrictId,
  EmsStation,
  EmsUnitLevel,
  EmsUnitStatus,
  IssueReportReviewStatus,
  IssueReportType,
  PendingAedSubmission,
  PendingEmsSubmission,
} from '../types/aed';
import { INITIAL_AED_DEVICES, INITIAL_INSPECTIONS } from '../data/sampleAeds';
import { INITIAL_EMS_STATIONS } from '../data/sampleEmsStations';
import {
  computeLocalAlertsSummary,
  getCachedDevices,
  getCachedInspections,
  getPendingMutations,
  type OfflineMutation,
  queueOfflineDeviceSave,
  queueOfflineInspection,
  saveCachedAlertsSummary,
  saveCachedDevices,
  saveCachedInspections,
  setPendingMutations,
  setSyncingStatus,
} from './offlineStore';

class HttpResponseError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'HttpResponseError';
  }
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isNetworkOrServerUnavailableError(err: unknown): boolean {
  if (err instanceof HttpResponseError) {
    return err.status >= 500;
  }
  return true;
}

export class ApiAedRepository {
  private getToken: (forceRefresh?: boolean) => Promise<string | null>;
  private syncPromise: Promise<{
    syncedCount: number;
    remainingCount: number;
    droppedCount: number;
    lastError?: string;
  }> | null = null;

  constructor(getToken: (forceRefresh?: boolean) => Promise<string | null>) {
    this.getToken = getToken;
  }

  private async authHeaders(forceRefresh = false): Promise<Record<string, string>> {
    const token = await this.getToken(forceRefresh).catch(() => null);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit = {},
    timeoutMs = 15000
  ): Promise<Response> {
    if (isBrowserOffline()) {
      throw new Error('OFFLINE_MODE');
    }

    const isReadMethod = !init.method || init.method.toUpperCase() === 'GET';
    const maxAttempts = isReadMethod ? 2 : 1;
    let retriedAuth = false;

    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        if (res.status === 401 && !retriedAuth && init.headers) {
          const hdrs = init.headers as Record<string, string>;
          const hasAuthHeader =
            typeof hdrs.Authorization === 'string' ||
            typeof hdrs.authorization === 'string';
          if (hasAuthHeader) {
            const refreshedToken = await this.getToken(true).catch(() => null);
            if (refreshedToken) {
              retriedAuth = true;
              init = {
                ...init,
                headers: {
                  ...hdrs,
                  Authorization: `Bearer ${refreshedToken}`,
                },
              };
              attempt -= 1;
              continue;
            }
          }
        }
        if (isReadMethod && attempt < maxAttempts && res.status >= 502 && res.status <= 504) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        return res;
      } catch (err) {
        lastError = err;
        if (isReadMethod && attempt < maxAttempts && !isBrowserOffline()) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error('การเชื่อมต่อเซิร์ฟเวอร์ใช้เวลานานเกินกำหนด กรุณาลองใหม่อีกครั้ง');
        }
        throw new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบสัญญาณอินเทอร์เน็ต');
      } finally {
        globalThis.clearTimeout(timer);
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบสัญญาณอินเทอร์เน็ต');
  }

  private async readJsonOrThrow<T>(res: Response, fallbackError: string): Promise<T> {
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new HttpResponseError(res.status, data.error || fallbackError);
    }
    return (await res.json()) as T;
  }

  async getDevices(bypassCache = false): Promise<AedDevice[]> {
    if (isBrowserOffline()) {
      const cached = getCachedDevices();
      return cached.length > 0 ? cached : INITIAL_AED_DEVICES;
    }
    try {
      const res = await this.fetchWithTimeout(
        '/api/devices',
        bypassCache ? { cache: 'no-store' } : {},
        20000
      );
      const list = await this.readJsonOrThrow<AedDevice[]>(res, 'ไม่สามารถโหลดข้อมูลเครื่อง AED ได้');
      return saveCachedDevices(list);
    } catch {
      const cached = getCachedDevices();
      if (cached.length > 0) {
        return cached;
      }
      return saveCachedDevices(INITIAL_AED_DEVICES);
    }
  }

  async saveDevice(
    device: AedDevice,
    isEdit: boolean,
    statusReason?: string,
    bypassApproval?: boolean
  ): Promise<{
    device: AedDevice;
    queuedOffline: boolean;
    pendingApproval?: boolean;
    submission?: PendingAedSubmission;
  }> {
    const token = await this.getToken().catch(() => null);
    if (isEdit && !token) {
      throw new HttpResponseError(
        401,
        'กรุณาเข้าสู่ระบบเจ้าหน้าที่ที่ได้รับอนุญาตก่อนแก้ไขข้อมูล พิกัด หรือสถานะอุปกรณ์'
      );
    }

    if (isBrowserOffline()) {
      if (!token) {
        throw new HttpResponseError(
          503,
          'ขณะนี้เครื่องอยู่ในโหมดออฟไลน์ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนส่งข้อมูลแนะนำจุดติดตั้งเครื่อง AED'
        );
      }
      const queued = queueOfflineDeviceSave(device, isEdit, statusReason);
      return { device: queued, queuedOffline: true };
    }

    try {
      const headers = await this.authHeaders();
      const url = isEdit ? `/api/devices/${encodeURIComponent(device.id)}` : '/api/devices';
      const method = isEdit ? 'PUT' : 'POST';
      const bodyPayload = {
        ...device,
        ...(statusReason ? { statusReason } : {}),
        ...(bypassApproval ? { bypassApproval: true } : {}),
      };
      const res = await this.fetchWithTimeout(url, {
        method,
        headers,
        body: JSON.stringify(bodyPayload),
      });

      if (!isEdit && res.status === 202) {
        const queuedData = await this.readJsonOrThrow<{
          pendingApproval: boolean;
          submission: PendingAedSubmission;
        }>(res, 'ไม่สามารถส่งคำขอเพิ่มเครื่อง AED เข้าคิวอนุมัติได้');
        return {
          device,
          queuedOffline: false,
          pendingApproval: true,
          submission: queuedData.submission,
        };
      }

      const saved = await this.readJsonOrThrow<AedDevice>(res, 'ไม่สามารถบันทึกข้อมูลเครื่อง AED ได้');
      const current = getCachedDevices().filter((d) => d.id !== saved.id);
      saveCachedDevices([saved, ...current]);
      return { device: saved, queuedOffline: false, pendingApproval: false };
    } catch (err) {
      if (isNetworkOrServerUnavailableError(err) && token) {
        const queued = queueOfflineDeviceSave(device, isEdit, statusReason);
        return { device: queued, queuedOffline: true };
      }
      throw err;
    }
  }

  async importGoogleMapsPlaces(
    places: {
      placeId: string;
      displayName: string;
      formattedAddress: string;
      lat: number;
      lng: number;
      types: string[];
      googleMapsUri: string | null;
      inferredDistrictId: DistrictId;
      inferredCategory: AedDevice['locationCategory'];
    }[]
  ): Promise<{
    added: number;
    pendingAdded?: number;
    skippedDuplicates: number;
    skippedOutOfScope: number;
    devices: AedDevice[];
    pendingSubmissions?: PendingAedSubmission[];
  }> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/devices/import-google-maps',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ places }),
      },
      45000
    );
    const result = await this.readJsonOrThrow<{
      added: number;
      pendingAdded?: number;
      skippedDuplicates: number;
      skippedOutOfScope: number;
      devices: AedDevice[];
      pendingSubmissions?: PendingAedSubmission[];
    }>(res, 'ไม่สามารถนำเข้าข้อมูลจุดติดตั้ง AED จาก Google Maps ได้');
    saveCachedDevices(result.devices);
    return result;
  }

  async deleteDevice(deviceId: string): Promise<void> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(`/api/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
      headers,
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'ไม่สามารถลบข้อมูลเครื่อง AED ได้');
    }
    saveCachedDevices(getCachedDevices().filter((d) => d.id !== deviceId));
  }

  async getInspections(bypassCache = false): Promise<AedInspection[]> {
    if (isBrowserOffline()) {
      const cached = getCachedInspections();
      return cached.length > 0 ? cached : INITIAL_INSPECTIONS;
    }
    try {
      const res = await this.fetchWithTimeout(
        '/api/inspections',
        bypassCache ? { cache: 'no-store' } : {},
        20000
      );
      const list = await this.readJsonOrThrow<AedInspection[]>(
        res,
        'ไม่สามารถโหลดประวัติการตรวจสอบได้'
      );
      return saveCachedInspections(list);
    } catch {
      const cached = getCachedInspections();
      return cached.length > 0 ? cached : INITIAL_INSPECTIONS;
    }
  }

  async addInspection(
    inspection: AedInspection
  ): Promise<{ inspection: AedInspection; queuedOffline: boolean }> {
    const token = await this.getToken().catch(() => null);
    if (!token) {
      throw new HttpResponseError(
        401,
        'กรุณาเข้าสู่ระบบเจ้าหน้าที่ที่ได้รับอนุญาตก่อนบันทึกผลการตรวจสอบ'
      );
    }

    if (isBrowserOffline()) {
      const queued = queueOfflineInspection(inspection);
      return { inspection: queued, queuedOffline: true };
    }

    try {
      const headers = await this.authHeaders();
      const res = await this.fetchWithTimeout('/api/inspections', {
        method: 'POST',
        headers,
        body: JSON.stringify(inspection),
      });
      const saved = await this.readJsonOrThrow<AedInspection>(
        res,
        'ไม่สามารถบันทึกผลการตรวจสอบได้'
      );
      const current = getCachedInspections().filter((i) => i.id !== saved.id);
      saveCachedInspections([saved, ...current]);
      return { inspection: saved, queuedOffline: false };
    } catch (err) {
      if (isNetworkOrServerUnavailableError(err)) {
        const queued = queueOfflineInspection(inspection);
        return { inspection: queued, queuedOffline: true };
      }
      throw err;
    }
  }

  async getStatusHistory(deviceId?: string, limit = 120): Promise<AedStatusHistoryEntry[]> {
    if (isBrowserOffline()) {
      return [];
    }
    try {
      const url = deviceId
        ? `/api/devices/${encodeURIComponent(deviceId)}/status-history`
        : `/api/status-history?limit=${encodeURIComponent(String(limit))}`;
      const res = await this.fetchWithTimeout(url, { cache: 'no-store' }, 10000);
      return await this.readJsonOrThrow<AedStatusHistoryEntry[]>(
        res,
        'ไม่สามารถโหลดประวัติการเปลี่ยนสถานะได้'
      );
    } catch {
      return [];
    }
  }

  async getAlertsSummary(bypassCache = false): Promise<AlertsSummary> {
    if (isBrowserOffline()) {
      return computeLocalAlertsSummary(getCachedDevices());
    }
    try {
      const res = await this.fetchWithTimeout(
        '/api/alerts/summary',
        bypassCache ? { cache: 'no-store' } : {},
        20000
      );
      const summary = await this.readJsonOrThrow<AlertsSummary>(
        res,
        'ไม่สามารถโหลดสรุปการแจ้งเตือนได้'
      );
      saveCachedAlertsSummary(summary);
      return summary;
    } catch {
      return computeLocalAlertsSummary(getCachedDevices());
    }
  }

  async syncPendingMutations(): Promise<{
    syncedCount: number;
    remainingCount: number;
    droppedCount: number;
    lastError?: string;
  }> {
    if (isBrowserOffline()) {
      const pending = getPendingMutations();
      return { syncedCount: 0, remainingCount: pending.length, droppedCount: 0 };
    }
    if (this.syncPromise) {
      return this.syncPromise;
    }

    this.syncPromise = (async () => {
      const queue = getPendingMutations();
      if (queue.length === 0) {
        return { syncedCount: 0, remainingCount: 0, droppedCount: 0 };
      }

      const token = await this.getToken().catch(() => null);
      if (!token) {
        return { syncedCount: 0, remainingCount: queue.length, droppedCount: 0 };
      }

      setSyncingStatus(true);
      let syncedCount = 0;
      let droppedCount = 0;
      let lastError: string | undefined;
      const remaining: OfflineMutation[] = [];

      try {
        for (let i = 0; i < queue.length; i++) {
          const item = queue[i];
          try {
            const headers = await this.authHeaders();
            if (item.type === 'create_device' || item.type === 'update_device') {
              const isEdit = item.type === 'update_device';
              const url = isEdit
                ? `/api/devices/${encodeURIComponent(item.payload.id)}`
                : '/api/devices';
              const bodyPayload = item.statusReason
                ? { ...item.payload, statusReason: item.statusReason }
                : item.payload;
              const res = await this.fetchWithTimeout(url, {
                method: isEdit ? 'PUT' : 'POST',
                headers,
                body: JSON.stringify(bodyPayload),
              });
              if (res.status === 409 && !isEdit) {
                const nextAssetCode = `${item.payload.assetCode}-${item.queueId.slice(-3).toUpperCase()}`;
                const suffixed: AedDevice = {
                  ...item.payload,
                  assetCode: nextAssetCode,
                };
                const retryPayload = item.statusReason
                  ? { ...suffixed, statusReason: item.statusReason }
                  : suffixed;
                const retryRes = await this.fetchWithTimeout('/api/devices', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify(retryPayload),
                });
                await this.readJsonOrThrow<AedDevice>(
                  retryRes,
                  'ไม่สามารถซิงค์เครื่อง AED ออฟไลน์ได้'
                );
                for (let j = i + 1; j < queue.length; j++) {
                  const nextItem = queue[j];
                  if (
                    nextItem.type === 'create_inspection' &&
                    nextItem.payload.deviceId === item.payload.id
                  ) {
                    queue[j] = {
                      ...nextItem,
                      payload: { ...nextItem.payload, assetCode: nextAssetCode },
                    };
                  }
                }
              } else {
                await this.readJsonOrThrow<AedDevice | { pendingApproval?: boolean }>(
                  res,
                  'ไม่สามารถซิงค์ข้อมูลเครื่อง AED ได้'
                );
              }
              syncedCount++;
            } else if (item.type === 'create_inspection') {
              const res = await this.fetchWithTimeout('/api/inspections', {
                method: 'POST',
                headers,
                body: JSON.stringify(item.payload),
              });
              if (res.status === 409) {
                // Already synced previously; treat idempotently
                syncedCount++;
              } else {
                await this.readJsonOrThrow<AedInspection>(
                  res,
                  'ไม่สามารถซิงค์ประวัติการตรวจสอบได้'
                );
                syncedCount++;
              }
            }
          } catch (err) {
            if (
              err instanceof HttpResponseError &&
              err.status >= 400 &&
              err.status < 500 &&
              err.status !== 401
            ) {
              droppedCount++;
              lastError = err.message;
              continue;
            }
            if (err instanceof HttpResponseError) {
              lastError = err.message;
            }
            remaining.push(...queue.slice(i));
            break;
          }
        }

        setPendingMutations(remaining);
        if (syncedCount > 0) {
          setSyncingStatus(false, true);
        }
        return { syncedCount, remainingCount: remaining.length, droppedCount, lastError };
      } finally {
        setSyncingStatus(false);
        this.syncPromise = null;
      }
    })();

    return this.syncPromise;
  }

  async fetchSessionProfile(): Promise<AuthUser> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/auth/me', {
      method: 'POST',
      headers,
    });
    return this.readJsonOrThrow<AuthUser>(res, 'ไม่สามารถยืนยันสิทธิ์ผู้ใช้งานได้');
  }

  async updateAgencyProfile(displayName: string, agencyName: string): Promise<AuthUser> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/auth/profile', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ displayName, agencyName }),
    });
    return this.readJsonOrThrow<AuthUser>(res, 'ไม่สามารถอัปเดตข้อมูลหน่วยงานได้');
  }

  async getAdminUsers(): Promise<AdminUserSummary[]> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/users', { headers });
    return this.readJsonOrThrow<AdminUserSummary[]>(res, 'ไม่สามารถโหลดรายชื่อผู้ใช้งานได้');
  }

  async updateAdminUser(
    uid: string,
    patch: {
      role?: 'admin' | 'agency' | 'viewer';
      districtScope?: DistrictId | 'all';
      isActive?: boolean;
      isDispatcher?: boolean;
      displayName?: string;
      agencyName?: string;
    }
  ): Promise<AdminUserSummary> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(`/api/admin/users/${encodeURIComponent(uid)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(patch),
    });
    return this.readJsonOrThrow<AdminUserSummary>(res, 'ไม่สามารถอัปเดตสิทธิ์ผู้ใช้งานได้');
  }

  async getDispatcherOverview(): Promise<DispatcherOverviewResponse> {
    const token = await this.getToken().catch(() => null);
    if (!token) {
      throw new HttpResponseError(401, 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ศูนย์สั่งการ 1669 ก่อนดำเนินการ');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/dispatcher/overview',
      {
        method: 'GET',
        headers,
        cache: 'no-store',
      },
      12000
    );
    return this.readJsonOrThrow<DispatcherOverviewResponse>(
      res,
      'ไม่สามารถโหลดภาพรวมเครื่อง AED ในจังหวัดได้'
    );
  }

  async searchDispatcherAeds(
    lat: number,
    lng: number,
    candidateLimit = 30
  ): Promise<DispatcherSearchResponse> {
    const token = await this.getToken().catch(() => null);
    if (!token) {
      throw new HttpResponseError(401, 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ศูนย์สั่งการ 1669 ก่อนค้นหา');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/dispatcher/search',
      {
        method: 'POST',
        headers,
        cache: 'no-store',
        body: JSON.stringify({ lat, lng, candidateLimit }),
      },
      12000
    );
    return this.readJsonOrThrow<DispatcherSearchResponse>(
      res,
      'ไม่สามารถค้นหาเครื่อง AED สำหรับศูนย์ 1669 ได้'
    );
  }

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/audit-logs', { headers });
    return this.readJsonOrThrow<AuditLogEntry[]>(res, 'ไม่สามารถโหลดประวัติการใช้งานระบบได้');
  }

  async getAdminAlertSettings(): Promise<AdminAlertSettings> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/alert-settings', { headers });
    return this.readJsonOrThrow<AdminAlertSettings>(res, 'ไม่สามารถโหลดตั้งค่าการแจ้งเตือนได้');
  }

  async updateAdminAlertSettings(payload: {
    expiryWarningDays: number;
    inspectionOverdueDays: number;
    webhookEnabled: boolean;
    webhookUrl?: string;
    clearWebhookUrl?: boolean;
  }): Promise<AdminAlertSettings> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/alert-settings', {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    return this.readJsonOrThrow<AdminAlertSettings>(res, 'ไม่สามารถบันทึกตั้งค่าการแจ้งเตือนได้');
  }

  async dispatchAlertWebhook(): Promise<{ ok: boolean; httpStatus: number; alertCount: number }> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/admin/alerts/dispatch',
      {
        method: 'POST',
        headers,
      },
      20000
    );
    return this.readJsonOrThrow<{ ok: boolean; httpStatus: number; alertCount: number }>(
      res,
      'ไม่สามารถส่งแจ้งเตือนไปยัง Webhook ได้'
    );
  }

  async getAdminBackups(): Promise<BackupSnapshotSummary[]> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/backups', { headers });
    return this.readJsonOrThrow<BackupSnapshotSummary[]>(
      res,
      'ไม่สามารถโหลดรายการชุดสำรองข้อมูลได้'
    );
  }

  async createAdminBackup(label: string): Promise<BackupSnapshotSummary> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/backups', {
      method: 'POST',
      headers,
      body: JSON.stringify({ label }),
    });
    return this.readJsonOrThrow<BackupSnapshotSummary>(res, 'ไม่สามารถสร้างชุดสำรองข้อมูลได้');
  }

  async exportLiveBackupJson(): Promise<BackupPayload> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/backup/export', { headers });
    return this.readJsonOrThrow<BackupPayload>(res, 'ไม่สามารถส่งออกไฟล์สำรองข้อมูลได้');
  }

  async downloadBackupSnapshotJson(backupId: string): Promise<BackupPayload> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/backups/${encodeURIComponent(backupId)}/download`,
      { headers }
    );
    return this.readJsonOrThrow<BackupPayload>(res, 'ไม่สามารถดาวน์โหลดไฟล์สำรองข้อมูลได้');
  }

  async restoreBackupSnapshot(backupId: string): Promise<{
    safetyBackup: BackupSnapshotSummary;
    devices: AedDevice[];
    inspections: AedInspection[];
    statusHistoryCount: number;
  }> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/backups/${encodeURIComponent(backupId)}/restore`,
      {
        method: 'POST',
        headers,
      },
      30000
    );
    const result = await this.readJsonOrThrow<{
      safetyBackup: BackupSnapshotSummary;
      devices: AedDevice[];
      inspections: AedInspection[];
      statusHistoryCount: number;
    }>(res, 'ไม่สามารถกู้คืนข้อมูลจากชุดสำรองได้');
    saveCachedDevices(result.devices);
    saveCachedInspections(result.inspections);
    return result;
  }

  async restoreBackupFromJson(payload: BackupPayload): Promise<{
    safetyBackup: BackupSnapshotSummary;
    devices: AedDevice[];
    inspections: AedInspection[];
    statusHistoryCount: number;
  }> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/admin/backup/restore-json',
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      },
      30000
    );
    const result = await this.readJsonOrThrow<{
      safetyBackup: BackupSnapshotSummary;
      devices: AedDevice[];
      inspections: AedInspection[];
      statusHistoryCount: number;
    }>(res, 'ไม่สามารถกู้คืนข้อมูลจากไฟล์ JSON ได้');
    saveCachedDevices(result.devices);
    saveCachedInspections(result.inspections);
    return result;
  }

  async deleteBackupSnapshot(backupId: string): Promise<void> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/backups/${encodeURIComponent(backupId)}`,
      {
        method: 'DELETE',
        headers,
      }
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'ไม่สามารถลบชุดสำรองข้อมูลได้');
    }
  }

  async resetToSampleData(): Promise<{ devices: AedDevice[]; inspections: AedInspection[] }> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/reset-sample', {
      method: 'POST',
      headers,
    });
    const result = await this.readJsonOrThrow<{
      devices: AedDevice[];
      inspections: AedInspection[];
    }>(res, 'ไม่สามารถคืนค่าข้อมูลเริ่มต้นได้');
    saveCachedDevices(result.devices);
    saveCachedInspections(result.inspections);
    return result;
  }

  async trackUsageEvent(type: 'visit' | 'gps_search' | 'navigation'): Promise<void> {
    if (isBrowserOffline()) return;
    try {
      await fetch('/api/metrics/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
        keepalive: true,
      });
    } catch {
      // Non-critical telemetry; silently ignore offline failures
    }
  }

  async getAdminUsageStats(): Promise<AppUsageStats> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/usage-stats', { headers });
    return this.readJsonOrThrow<AppUsageStats>(res, 'ไม่สามารถโหลดสถิติการเข้าชมระบบได้');
  }

  async submitIssueReport(input: {
    deviceId: string;
    issueType: IssueReportType;
    description: string;
    reporterNote?: string;
  }): Promise<{
    id: string;
    deviceId: string;
    assetCode: string;
    deviceLocation: string;
    districtId: DistrictId;
    issueType: IssueReportType;
    reviewStatus: IssueReportReviewStatus;
    createdAt: string;
  }> {
    if (isBrowserOffline()) {
      throw new Error('ขณะนี้เครื่องอยู่ในโหมดออฟไลน์ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนส่งแจ้งปัญหาตู้ AED');
    }
    const res = await this.fetchWithTimeout('/api/issue-reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return this.readJsonOrThrow(res, 'ไม่สามารถส่งแจ้งปัญหาตู้ AED ได้');
  }

  async getIssueReports(): Promise<AedIssueReport[]> {
    if (isBrowserOffline()) {
      return [];
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/issue-reports',
      { headers, cache: 'no-store' },
      10000
    );
    return this.readJsonOrThrow<AedIssueReport[]>(res, 'ไม่สามารถโหลดกล่องรับแจ้งปัญหาตู้ AED ได้');
  }

  async updateIssueReportStatus(
    reportId: string,
    patch: {
      reviewStatus: IssueReportReviewStatus;
      resolutionNote?: string;
    }
  ): Promise<AedIssueReport> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนอัปเดตสถานะเรื่องแจ้งปัญหา');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(`/api/issue-reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(patch),
    });
    return this.readJsonOrThrow<AedIssueReport>(res, 'ไม่สามารถอัปเดตสถานะเรื่องแจ้งปัญหาได้');
  }

  async getPendingAedSubmissions(): Promise<PendingAedSubmission[]> {
    if (isBrowserOffline()) {
      return [];
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/pending-aeds',
      { headers, cache: 'no-store' },
      10000
    );
    return this.readJsonOrThrow<PendingAedSubmission[]>(
      res,
      'ไม่สามารถโหลดรายการคำขอเพิ่มเครื่อง AED รออนุมัติได้'
    );
  }

  async approvePendingAedSubmission(
    submissionId: string,
    overrides?: {
      districtId?: DistrictId;
      subdistrictId?: string;
      locationName?: string;
      addressDetail?: string;
      is24Hours?: boolean;
      status?: AedStatus;
      reviewNote?: string;
    }
  ): Promise<{ submission: PendingAedSubmission; device: AedDevice }> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนอนุมัติคำขอเพิ่มเครื่อง AED');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/pending-aeds/${encodeURIComponent(submissionId)}/approve`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(overrides ?? { status: 'ready' }),
      }
    );
    const result = await this.readJsonOrThrow<{
      submission: PendingAedSubmission;
      device: AedDevice;
    }>(res, 'ไม่สามารถอนุมัติคำขอเพิ่มเครื่อง AED ได้');
    const current = getCachedDevices().filter((d) => d.id !== result.device.id);
    saveCachedDevices([result.device, ...current]);
    return result;
  }

  async rejectPendingAedSubmission(
    submissionId: string,
    reviewNote?: string
  ): Promise<{ submission: PendingAedSubmission }> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนปฏิเสธคำขอเพิ่มเครื่อง AED');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/pending-aeds/${encodeURIComponent(submissionId)}/reject`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ reviewNote: reviewNote ?? '' }),
      }
    );
    return this.readJsonOrThrow<{ submission: PendingAedSubmission }>(
      res,
      'ไม่สามารถปฏิเสธคำขอเพิ่มเครื่อง AED ได้'
    );
  }

  async getEmsStations(): Promise<EmsStation[]> {
    if (isBrowserOffline()) {
      return INITIAL_EMS_STATIONS;
    }
    try {
      const res = await this.fetchWithTimeout(
        '/api/ems-stations',
        { cache: 'no-store' },
        20000
      );
      return await this.readJsonOrThrow<EmsStation[]>(
        res,
        'ไม่สามารถโหลดข้อมูลจุดจอดรถพยาบาล EMS ได้'
      );
    } catch {
      return INITIAL_EMS_STATIONS;
    }
  }

  async saveEmsStation(
    station: EmsStation,
    isEdit: boolean,
    bypassApproval?: boolean
  ): Promise<{
    station: EmsStation;
    pendingApproval?: boolean;
    submission?: PendingEmsSubmission;
  }> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนบันทึกข้อมูลจุดจอดรถพยาบาล EMS');
    }
    const token = await this.getToken().catch(() => null);
    if (isEdit && !token) {
      throw new HttpResponseError(
        401,
        'กรุณาเข้าสู่ระบบเจ้าหน้าที่ที่ได้รับอนุญาตก่อนแก้ไขข้อมูลจุดจอดรถพยาบาล EMS'
      );
    }
    const headers = await this.authHeaders();
    const url = isEdit
      ? `/api/ems-stations/${encodeURIComponent(station.id)}`
      : '/api/ems-stations';
    const bodyPayload = {
      ...station,
      ...(bypassApproval ? { bypassApproval: true } : {}),
    };
    const res = await this.fetchWithTimeout(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
    });

    if (!isEdit && res.status === 202) {
      const queuedData = await this.readJsonOrThrow<{
        pendingApproval: boolean;
        submission: PendingEmsSubmission;
      }>(res, 'ไม่สามารถส่งคำขอเพิ่มจุดจอดรถพยาบาลเข้าคิวอนุมัติได้');
      return {
        station,
        pendingApproval: true,
        submission: queuedData.submission,
      };
    }

    const saved = await this.readJsonOrThrow<EmsStation>(
      res,
      'ไม่สามารถบันทึกข้อมูลจุดจอดรถพยาบาล EMS ได้'
    );
    return { station: saved, pendingApproval: false };
  }

  async getPendingEmsSubmissions(): Promise<PendingEmsSubmission[]> {
    if (isBrowserOffline()) {
      return [];
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/pending-ems',
      { headers, cache: 'no-store' },
      10000
    );
    return this.readJsonOrThrow<PendingEmsSubmission[]>(
      res,
      'ไม่สามารถโหลดรายการคำขอเพิ่มจุดจอดรถพยาบาลรออนุมัติได้'
    );
  }

  async approvePendingEmsSubmission(
    submissionId: string,
    overrides?: {
      districtId?: DistrictId;
      subdistrictId?: string;
      stationName?: string;
      unitLevel?: EmsUnitLevel;
      addressDetail?: string;
      is24Hours?: boolean;
      hasAed?: boolean;
      status?: EmsUnitStatus;
      reviewNote?: string;
    }
  ): Promise<{ submission: PendingEmsSubmission; station: EmsStation }> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนอนุมัติคำขอเพิ่มจุดจอดรถพยาบาล');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/pending-ems/${encodeURIComponent(submissionId)}/approve`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(overrides ?? { status: 'ready' }),
      }
    );
    return this.readJsonOrThrow<{ submission: PendingEmsSubmission; station: EmsStation }>(
      res,
      'ไม่สามารถอนุมัติคำขอเพิ่มจุดจอดรถพยาบาลได้'
    );
  }

  async rejectPendingEmsSubmission(
    submissionId: string,
    reviewNote?: string
  ): Promise<{ submission: PendingEmsSubmission }> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนปฏิเสธคำขอเพิ่มจุดจอดรถพยาบาล');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      `/api/admin/pending-ems/${encodeURIComponent(submissionId)}/reject`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ reviewNote: reviewNote ?? '' }),
      }
    );
    return this.readJsonOrThrow<{ submission: PendingEmsSubmission }>(
      res,
      'ไม่สามารถปฏิเสธคำขอเพิ่มจุดจอดรถพยาบาลได้'
    );
  }

  async getAdminNotifications(): Promise<AdminNotificationsSummary> {
    if (isBrowserOffline()) {
      return {
        unreadCount: 0,
        pendingAedCount: 0,
        pendingEmsCount: 0,
        openIssueCount: 0,
        notifications: [],
      };
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/admin/notifications',
      { headers, cache: 'no-store' },
      10000
    );
    return this.readJsonOrThrow<AdminNotificationsSummary>(
      res,
      'ไม่สามารถโหลดการแจ้งเตือนผู้ดูแลระบบได้'
    );
  }

  async markAdminNotificationsRead(notificationId?: string): Promise<AdminNotificationsSummary> {
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout('/api/admin/notifications/read', {
      method: 'POST',
      headers,
      body: JSON.stringify(notificationId ? { notificationId } : {}),
    });
    return this.readJsonOrThrow<AdminNotificationsSummary>(
      res,
      'ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้'
    );
  }

  async getDeviceCreatorsAudit(): Promise<AedCreatorAuditRecord[]> {
    if (isBrowserOffline()) {
      return [];
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(
      '/api/admin/device-creators',
      { headers, cache: 'no-store' },
      10000
    );
    return this.readJsonOrThrow<AedCreatorAuditRecord[]>(
      res,
      'ไม่สามารถโหลดประวัติผู้เพิ่มเครื่อง AED ได้'
    );
  }

  async deleteEmsStation(stationId: string): Promise<void> {
    if (isBrowserOffline()) {
      throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนลบจุดจอดรถพยาบาล EMS');
    }
    const headers = await this.authHeaders();
    const res = await this.fetchWithTimeout(`/api/ems-stations/${encodeURIComponent(stationId)}`, {
      method: 'DELETE',
      headers,
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'ไม่สามารถลบจุดจอดรถพยาบาล EMS ได้');
    }
  }
}
