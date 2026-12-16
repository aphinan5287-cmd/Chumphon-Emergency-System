import { and, asc, count, desc, eq, or, sql } from 'drizzle-orm';
import { CHUMPHON_DISTRICTS } from '../data/chumphonDistricts.ts';
import {
  formatSubdistrictShortTag,
  SUBDISTRICT_MAP,
} from '../data/chumphonSubdistricts.ts';
import { INITIAL_AED_DEVICES, INITIAL_INSPECTIONS } from '../data/sampleAeds.ts';
import type {
  AdminAlertSettings,
  AdminNotificationCategory,
  AdminNotificationItem,
  AdminNotificationsSummary,
  AedCreatorAuditRecord,
  AedDevice,
  AedInspection,
  AedIssueReport,
  AedStatus,
  AedStatusHistoryEntry,
  AlertThresholds,
  AppUsageStats,
  AuditLogEntry,
  BackupPayload,
  BackupSnapshotSummary,
  DistrictId,
  InspectionResult,
  IssueReportReviewStatus,
  IssueReportType,
  LocationCategory,
  PendingAedApprovalStatus,
  PendingAedSubmission,
  StatusChangeSource,
} from '../types/aed.ts';
import { getTodayIso } from '../utils/formatters.ts';
import { serverReadCache } from '../lib/serverCache.ts';
import { db, withDbRetry } from './index.ts';
import { ensureEmsStationsSeeded } from './emsData.ts';
import { ensureDatabaseSchemaReady } from './schemaBootstrap.ts';
import {
  adminNotifications,
  aedBackups,
  aedDevices,
  aedInspections,
  aedIssueReports,
  aedStatusHistory,
  alertSettings,
  appUsageCounters,
  auditLogs,
  districts,
  pendingAedSubmissions,
  pendingEmsSubmissions,
  users,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;
const DEFAULT_ALERT_SETTINGS_ID = 'default';
const PUBLIC_READ_CACHE_TTL_MS = 15000;

export function invalidateAedReadCaches(): void {
  serverReadCache.invalidatePrefix('aed:');
}

export class DuplicateAssetCodeError extends Error {
  readonly statusCode = 409;
  constructor(assetCode: string) {
    super(`รหัสอ้างอิงเครื่อง AED "${assetCode}" มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`);
    this.name = 'DuplicateAssetCodeError';
  }
}

export class DuplicateDeviceIdError extends Error {
  readonly statusCode = 409;
  constructor(deviceId: string) {
    super(`รหัสอ้างอิงภายใน (${deviceId}) มีอยู่ในระบบแล้ว กรุณาใช้โหมดแก้ไขข้อมูล`);
    this.name = 'DuplicateDeviceIdError';
  }
}

export class DuplicateInspectionError extends Error {
  readonly statusCode = 409;
  constructor() {
    super('รหัสรายการตรวจสอบนี้ถูกบันทึกในระบบแล้ว');
    this.name = 'DuplicateInspectionError';
  }
}

export class DeviceNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message = 'ไม่พบเครื่อง AED ที่ต้องการบันทึกผลการตรวจสอบ') {
    super(message);
    this.name = 'DeviceNotFoundError';
  }
}

export class PendingSubmissionNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message = 'ไม่พบคำขอเพิ่มเครื่อง AED ที่ต้องการตรวจสอบ') {
    super(message);
    this.name = 'PendingSubmissionNotFoundError';
  }
}

export class PendingSubmissionAlreadyReviewedError extends Error {
  readonly statusCode = 409;
  constructor(message = 'คำขอเพิ่มเครื่อง AED รายการนี้ได้รับการพิจารณาไปแล้ว') {
    super(message);
    this.name = 'PendingSubmissionAlreadyReviewedError';
  }
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; cause?: unknown };
  if (String(err.code || '') === '23505') return true;
  return err.cause ? isPgUniqueViolation(err.cause) : false;
}

export async function ensureSeededDatabase(): Promise<void> {
  if (seedPromise) {
    return seedPromise;
  }

  seedPromise = (async () => {
    try {
      await ensureDatabaseSchemaReady();
      const distCountRes = await withDbRetry(() =>
        db.select({ value: count() }).from(districts)
      );
      const distCount = Number(distCountRes[0]?.value ?? 0);

      if (distCount === 0) {
        await withDbRetry(() =>
          db
            .insert(districts)
            .values(
              CHUMPHON_DISTRICTS.map((d) => ({
                id: d.id,
                code: d.code,
                nameTh: d.nameTh,
                nameEn: d.nameEn,
                centerLat: d.centerLat,
                centerLng: d.centerLng,
              }))
            )
            .onConflictDoNothing()
        );
      }

      const devCountRes = await withDbRetry(() =>
        db.select({ value: count() }).from(aedDevices)
      );
      const devCount = Number(devCountRes[0]?.value ?? 0);

      if (devCount === 0) {
        await withDbRetry(() =>
          db
            .insert(aedDevices)
            .values(
              INITIAL_AED_DEVICES.map((d) => ({
                id: d.id,
                assetCode: d.assetCode,
                serialNumber: d.serialNumber,
                brandModel: d.brandModel,
                districtId: d.districtId,
                locationName: d.locationName,
                locationCategory: d.locationCategory,
                addressDetail: d.addressDetail,
                agencyName: d.agencyName,
                lat: d.lat,
                lng: d.lng,
                status: d.status,
                batteryExpiry: d.batteryExpiry,
                padExpiry: d.padExpiry,
                lastInspectionDate: d.lastInspectionDate,
                is24Hours: d.is24Hours,
                notes: d.notes,
                updatedAt: new Date(d.updatedAt),
              }))
            )
            .onConflictDoNothing()
        );

        await withDbRetry(() =>
          db
            .insert(aedInspections)
            .values(
              INITIAL_INSPECTIONS.map((insp) => ({
                id: insp.id,
                deviceId: insp.deviceId,
                assetCode: insp.assetCode,
                deviceLocation: insp.deviceLocation,
                districtId: insp.districtId,
                inspectedAt: insp.inspectedAt,
                inspectorRole: insp.inspectorRole,
                batteryOk: insp.batteryOk,
                padsOk: insp.padsOk,
                statusLightOk: insp.statusLightOk,
                cabinetAlarmOk: insp.cabinetAlarmOk,
                result: insp.result,
                notes: insp.notes,
              }))
            )
            .onConflictDoNothing()
        );
      }

      try {
        const alertCountRes = await withDbRetry(() =>
          db.select({ value: count() }).from(alertSettings)
        );
        if (alertCountRes && Number(alertCountRes[0]?.value ?? 0) === 0) {
          await withDbRetry(() =>
            db
              .insert(alertSettings)
              .values({
                id: DEFAULT_ALERT_SETTINGS_ID,
                expiryWarningDays: 60,
                inspectionOverdueDays: 30,
                webhookEnabled: false,
                webhookUrl: '',
              })
              .onConflictDoNothing()
          );
        }
      } catch (err) {
        console.warn('Alert settings seed skipped:', err);
      }

      try {
        const historyCountRes = await withDbRetry(() =>
          db.select({ value: count() }).from(aedStatusHistory)
        );
        if (Number(historyCountRes[0]?.value ?? 0) === 0) {
          const existingDevices = await withDbRetry(() => db.select().from(aedDevices));
          if (existingDevices.length > 0) {
            await withDbRetry(() =>
              db
                .insert(aedStatusHistory)
                .values(
                  existingDevices.map((d, idx) => ({
                    id: `sh-init-${d.id}-${idx}`,
                    deviceId: d.id,
                    assetCode: d.assetCode,
                    deviceLocation: d.locationName,
                    districtId: d.districtId,
                    previousStatus: null,
                    newStatus: d.status,
                    changeSource: 'create_device',
                    reason: 'สถานะเริ่มต้นในทะเบียนเครื่อง AED',
                    changedByRole: d.agencyName || 'ระบบทะเบียนกลาง',
                    changedByUid: 'system-seed',
                    changedAt: d.updatedAt || new Date(),
                  }))
                )
                .onConflictDoNothing()
            );
          }
        }
      } catch (err) {
        console.warn('Status history seed skipped:', err);
      }

      try {
        await ensureEmsStationsSeeded();
      } catch (err) {
        console.warn('EMS stations seed skipped:', err);
      }
    } catch (error) {
      seedPromise = null;
      console.error('Database seed error:', error);
      throw new Error('ไม่สามารถเตรียมข้อมูลเริ่มต้นในฐานข้อมูลได้', { cause: error });
    }
  })();

  return seedPromise;
}

export async function listDevicesFromDb(): Promise<AedDevice[]> {
  try {
    return await serverReadCache.getOrLoad(
      'aed:devices',
      PUBLIC_READ_CACHE_TTL_MS,
      async () => {
        try {
          await ensureSeededDatabase();
        } catch (seedErr) {
          console.warn('ensureSeededDatabase warning before device query:', seedErr);
        }

        const rows = await withDbRetry(
          () => db.select().from(aedDevices).orderBy(asc(aedDevices.assetCode)),
          2
        );

        if (rows.length === 0) {
          return INITIAL_AED_DEVICES;
        }

        return rows.map((r) => ({
          id: r.id,
          assetCode: r.assetCode,
          serialNumber: r.serialNumber,
          brandModel: r.brandModel,
          districtId: r.districtId as DistrictId,
          locationName: r.locationName,
          locationCategory: r.locationCategory as LocationCategory,
          addressDetail: r.addressDetail,
          agencyName: r.agencyName,
          lat: r.lat,
          lng: r.lng,
          status: r.status as AedStatus,
          batteryExpiry: r.batteryExpiry,
          padExpiry: r.padExpiry,
          lastInspectionDate: r.lastInspectionDate,
          is24Hours: r.is24Hours,
          notes: r.notes,
          updatedAt: r.updatedAt.toISOString(),
        }));
      }
    );
  } catch (error) {
    console.error('Database query failed (listDevicesFromDb), serving verified 31-AED snapshot:', error);
    return INITIAL_AED_DEVICES;
  }
}

export async function getDeviceByIdFromDb(deviceId: string): Promise<AedDevice | null> {
  try {
    await ensureSeededDatabase();
    const rows = await withDbRetry(() =>
      db
        .select()
        .from(aedDevices)
        .where(eq(aedDevices.id, deviceId))
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      assetCode: r.assetCode,
      serialNumber: r.serialNumber,
      brandModel: r.brandModel,
      districtId: r.districtId as DistrictId,
      locationName: r.locationName,
      locationCategory: r.locationCategory as LocationCategory,
      addressDetail: r.addressDetail,
      agencyName: r.agencyName,
      lat: r.lat,
      lng: r.lng,
      status: r.status as AedStatus,
      batteryExpiry: r.batteryExpiry,
      padExpiry: r.padExpiry,
      lastInspectionDate: r.lastInspectionDate,
      is24Hours: r.is24Hours,
      notes: r.notes,
      updatedAt: r.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database query failed (getDeviceByIdFromDb):', error);
    throw new Error('ไม่สามารถตรวจสอบข้อมูลเครื่อง AED ได้', { cause: error });
  }
}

export interface UpsertDeviceResult {
  device: AedDevice;
  isNew: boolean;
  previousStatus: AedStatus | null;
  statusChanged: boolean;
}

export async function upsertDeviceInDb(
  device: AedDevice,
  actor?: {
    roleName: string;
    uid: string;
    source?: StatusChangeSource;
    reason?: string;
    createOnly?: boolean;
  }
): Promise<UpsertDeviceResult> {
  try {
    await ensureSeededDatabase();
    const now = new Date();
    const txResult = await withDbRetry(() =>
      db.transaction(async (tx) => {
        const existingRows = await tx
          .select({ status: aedDevices.status })
          .from(aedDevices)
          .where(eq(aedDevices.id, device.id))
          .limit(1);

        const isNew = existingRows.length === 0;
        if (actor?.createOnly && !isNew) {
          throw new DuplicateDeviceIdError(device.id);
        }
        const previousStatus = isNew ? null : (existingRows[0].status as AedStatus);
        const statusChanged = isNew || previousStatus !== device.status;

        const rows = await tx
          .insert(aedDevices)
          .values({
            id: device.id,
            assetCode: device.assetCode,
            serialNumber: device.serialNumber,
            brandModel: device.brandModel,
            districtId: device.districtId,
            locationName: device.locationName,
            locationCategory: device.locationCategory,
            addressDetail: device.addressDetail,
            agencyName: device.agencyName,
            lat: device.lat,
            lng: device.lng,
            status: device.status,
            batteryExpiry: device.batteryExpiry,
            padExpiry: device.padExpiry,
            lastInspectionDate: device.lastInspectionDate,
            is24Hours: device.is24Hours,
            notes: device.notes,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: aedDevices.id,
            set: {
              assetCode: device.assetCode,
              serialNumber: device.serialNumber,
              brandModel: device.brandModel,
              districtId: device.districtId,
              locationName: device.locationName,
              locationCategory: device.locationCategory,
              addressDetail: device.addressDetail,
              agencyName: device.agencyName,
              lat: device.lat,
              lng: device.lng,
              status: device.status,
              batteryExpiry: device.batteryExpiry,
              padExpiry: device.padExpiry,
              lastInspectionDate: device.lastInspectionDate,
              is24Hours: device.is24Hours,
              notes: device.notes,
              updatedAt: now,
            },
          })
          .returning();

        if (statusChanged) {
          const source: StatusChangeSource =
            actor?.source ?? (isNew ? 'create_device' : 'edit_device');
          const reason =
            actor?.reason ??
            (isNew
              ? 'ลงทะเบียนเครื่อง AED ใหม่เข้าสู่ระบบ'
              : 'ปรับปรุงสถานะเครื่อง AED จากหน้าแก้ไขข้อมูล');

          await tx.insert(aedStatusHistory).values({
            id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            deviceId: device.id,
            assetCode: device.assetCode,
            deviceLocation: device.locationName,
            districtId: device.districtId,
            previousStatus,
            newStatus: device.status,
            changeSource: source,
            reason,
            changedByRole: actor?.roleName || device.agencyName || 'เจ้าหน้าที่ระบบ',
            changedByUid: actor?.uid || 'system',
            changedAt: now,
          });
        }

        return {
          savedRow: rows[0],
          isNew,
          previousStatus,
          statusChanged,
        };
      })
    );

    invalidateAedReadCaches();
    return {
      device: {
        ...device,
        updatedAt: txResult.savedRow.updatedAt.toISOString(),
      },
      isNew: txResult.isNew,
      previousStatus: txResult.previousStatus,
      statusChanged: txResult.statusChanged,
    };
  } catch (error) {
    if (error instanceof DuplicateDeviceIdError) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      throw new DuplicateAssetCodeError(device.assetCode);
    }
    console.error('Database mutation failed (upsertDeviceInDb):', error);
    throw new Error('ไม่สามารถบันทึกข้อมูลเครื่อง AED ได้ กรุณาลองใหม่อีกครั้ง', {
      cause: error,
    });
  }
}

export async function insertGoogleMapsDevicesBatchInDb(
  devicesToInsert: AedDevice[],
  actor: {
    roleName: string;
    uid: string;
    reason?: string;
  }
): Promise<AedDevice[]> {
  if (devicesToInsert.length === 0) return [];
  try {
    await ensureSeededDatabase();
    const now = new Date();
    const insertedRows = await withDbRetry(() =>
      db.transaction(async (tx) => {
        const rows = await tx
          .insert(aedDevices)
          .values(
            devicesToInsert.map((d) => ({
              id: d.id,
              assetCode: d.assetCode,
              serialNumber: d.serialNumber,
              brandModel: d.brandModel,
              districtId: d.districtId,
              locationName: d.locationName,
              locationCategory: d.locationCategory,
              addressDetail: d.addressDetail,
              agencyName: d.agencyName,
              lat: d.lat,
              lng: d.lng,
              status: d.status,
              batteryExpiry: d.batteryExpiry,
              padExpiry: d.padExpiry,
              lastInspectionDate: d.lastInspectionDate,
              is24Hours: d.is24Hours,
              notes: d.notes,
              updatedAt: now,
            }))
          )
          .returning();

        await tx.insert(aedStatusHistory).values(
          devicesToInsert.map((d, idx) => ({
            id: `sh-gmp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            deviceId: d.id,
            assetCode: d.assetCode,
            deviceLocation: d.locationName,
            districtId: d.districtId,
            previousStatus: null,
            newStatus: d.status,
            changeSource: 'import_google_maps',
            reason: actor.reason || 'นำเข้าจุดติดตั้ง AED จาก Google Maps',
            changedByRole: actor.roleName || 'เจ้าหน้าที่ระบบ',
            changedByUid: actor.uid || 'system',
            changedAt: now,
          }))
        );

        return rows;
      })
    );

    invalidateAedReadCaches();
    return devicesToInsert.map((d, idx) => ({
      ...d,
      updatedAt: (insertedRows[idx]?.updatedAt ?? now).toISOString(),
    }));
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new DuplicateAssetCodeError(devicesToInsert[0]?.assetCode || 'AED-CPN');
    }
    console.error('Database batch insert failed (insertGoogleMapsDevicesBatchInDb):', error);
    throw new Error('ไม่สามารถนำเข้าข้อมูลจุดติดตั้ง AED จาก Google Maps ได้', {
      cause: error,
    });
  }
}

export async function deleteDeviceInDb(deviceId: string): Promise<void> {
  try {
    await withDbRetry(() =>
      db.delete(aedDevices).where(eq(aedDevices.id, deviceId))
    );
    invalidateAedReadCaches();
  } catch (error) {
    console.error('Database delete failed (deleteDeviceInDb):', error);
    throw new Error('ไม่สามารถลบข้อมูลเครื่อง AED ได้', { cause: error });
  }
}

export async function listInspectionsFromDb(): Promise<AedInspection[]> {
  try {
    return await serverReadCache.getOrLoad(
      'aed:inspections',
      PUBLIC_READ_CACHE_TTL_MS,
      async () => {
        try {
          await ensureSeededDatabase();
        } catch (seedErr) {
          console.warn('ensureSeededDatabase warning before inspections query:', seedErr);
        }

        const rows = await withDbRetry(
          () =>
            db
              .select()
              .from(aedInspections)
              .orderBy(desc(aedInspections.inspectedAt), desc(aedInspections.createdAt)),
          2
        );

        if (rows.length === 0) {
          return INITIAL_INSPECTIONS;
        }

        return rows.map((r) => ({
          id: r.id,
          deviceId: r.deviceId,
          assetCode: r.assetCode,
          deviceLocation: r.deviceLocation,
          districtId: r.districtId as DistrictId,
          inspectedAt: r.inspectedAt,
          inspectorRole: r.inspectorRole,
          batteryOk: r.batteryOk,
          padsOk: r.padsOk,
          statusLightOk: r.statusLightOk,
          cabinetAlarmOk: r.cabinetAlarmOk,
          result: r.result as InspectionResult,
          notes: r.notes,
        }));
      }
    );
  } catch (error) {
    console.error('Database query failed (listInspectionsFromDb), serving verified snapshot:', error);
    return INITIAL_INSPECTIONS;
  }
}

export interface CreateInspectionResult {
  inspection: AedInspection;
  previousStatus: AedStatus | null;
  newStatus: AedStatus;
  statusChanged: boolean;
}

export async function createInspectionInDb(
  inspection: AedInspection,
  actor?: { roleName: string; uid: string }
): Promise<CreateInspectionResult> {
  try {
    await ensureSeededDatabase();

    let nextStatus: AedStatus = 'ready';
    if (inspection.result === 'failed') nextStatus = 'out_of_service';
    else if (inspection.result === 'needs_attention') nextStatus = 'warning';

    const txResult = await withDbRetry(() =>
      db.transaction(async (tx) => {
        const existingRows = await tx
          .select({ status: aedDevices.status })
          .from(aedDevices)
          .where(eq(aedDevices.id, inspection.deviceId))
          .limit(1);

        if (existingRows.length === 0) {
          throw new DeviceNotFoundError();
        }
        const previousStatus = existingRows[0].status as AedStatus;
        const statusChanged = previousStatus !== nextStatus;
        const now = new Date();

        await tx.insert(aedInspections).values({
          id: inspection.id,
          deviceId: inspection.deviceId,
          assetCode: inspection.assetCode,
          deviceLocation: inspection.deviceLocation,
          districtId: inspection.districtId,
          inspectedAt: inspection.inspectedAt,
          inspectorRole: inspection.inspectorRole,
          batteryOk: inspection.batteryOk,
          padsOk: inspection.padsOk,
          statusLightOk: inspection.statusLightOk,
          cabinetAlarmOk: inspection.cabinetAlarmOk,
          result: inspection.result,
          notes: inspection.notes,
        });

        await tx
          .update(aedDevices)
          .set({
            lastInspectionDate: inspection.inspectedAt,
            status: nextStatus,
            updatedAt: now,
          })
          .where(eq(aedDevices.id, inspection.deviceId));

        if (statusChanged) {
          await tx.insert(aedStatusHistory).values({
            id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            deviceId: inspection.deviceId,
            assetCode: inspection.assetCode,
            deviceLocation: inspection.deviceLocation,
            districtId: inspection.districtId,
            previousStatus,
            newStatus: nextStatus,
            changeSource: 'inspection',
            reason: inspection.notes
              ? `ผลตรวจเช็ก: ${inspection.notes}`
              : 'เปลี่ยนสถานะจากการบันทึกผลตรวจเช็กเครื่อง',
            changedByRole: actor?.roleName || inspection.inspectorRole,
            changedByUid: actor?.uid || 'system',
            changedAt: now,
          });
        }

        return { previousStatus, statusChanged };
      })
    );

    invalidateAedReadCaches();
    return {
      inspection,
      previousStatus: txResult.previousStatus,
      newStatus: nextStatus,
      statusChanged: txResult.statusChanged,
    };
  } catch (error) {
    if (error instanceof DeviceNotFoundError) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      throw new DuplicateInspectionError();
    }
    console.error('Database mutation failed (createInspectionInDb):', error);
    throw new Error('ไม่สามารถบันทึกผลการตรวจสอบได้', { cause: error });
  }
}

export async function listStatusHistoryFromDb(
  deviceId?: string,
  limitCount = 120
): Promise<AedStatusHistoryEntry[]> {
  const cacheKey = deviceId ? `aed:status-history:${deviceId}` : 'aed:status-history:all';
  return serverReadCache.getOrLoad(cacheKey, PUBLIC_READ_CACHE_TTL_MS, async () => {
    try {
      await ensureSeededDatabase();
      const baseQuery = db
        .select({
          id: aedStatusHistory.id,
          deviceId: aedStatusHistory.deviceId,
          assetCode: aedStatusHistory.assetCode,
          deviceLocation: aedStatusHistory.deviceLocation,
          districtId: aedStatusHistory.districtId,
          previousStatus: aedStatusHistory.previousStatus,
          newStatus: aedStatusHistory.newStatus,
          changeSource: aedStatusHistory.changeSource,
          reason: aedStatusHistory.reason,
          changedByRole: aedStatusHistory.changedByRole,
          changedAt: aedStatusHistory.changedAt,
        })
        .from(aedStatusHistory);

      const rows = await withDbRetry(() =>
        (deviceId ? baseQuery.where(eq(aedStatusHistory.deviceId, deviceId)) : baseQuery)
          .orderBy(desc(aedStatusHistory.changedAt))
          .limit(limitCount)
      );

      return rows.map((r) => ({
        id: r.id,
        deviceId: r.deviceId,
        assetCode: r.assetCode,
        deviceLocation: r.deviceLocation,
        districtId: r.districtId as DistrictId,
        previousStatus: r.previousStatus ? (r.previousStatus as AedStatus) : null,
        newStatus: r.newStatus as AedStatus,
        changeSource: r.changeSource,
        reason: r.reason,
        changedByRole: r.changedByRole,
        changedAt: r.changedAt.toISOString(),
      }));
    } catch (error) {
      console.error('Database query failed (listStatusHistoryFromDb):', error);
      throw new Error('ไม่สามารถโหลดประวัติการเปลี่ยนสถานะเครื่อง AED ได้', { cause: error });
    }
  });
}

export async function recordAuditLog(entry: {
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  actorRole: string;
  actorUid: string;
  summary: string;
}): Promise<void> {
  try {
    await withDbRetry(() =>
      db.insert(auditLogs).values({
        id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        targetLabel: entry.targetLabel,
        actorRole: entry.actorRole,
        actorUid: entry.actorUid,
        summary: entry.summary,
      })
    );
  } catch (error) {
    console.error('Audit log insert warning:', error);
  }
}

export async function listAuditLogsFromDb(limitCount = 100): Promise<AuditLogEntry[]> {
  try {
    await ensureSeededDatabase();
    const rows = await withDbRetry(() =>
      db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limitCount)
    );

    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      targetLabel: r.targetLabel,
      actorRole: r.actorRole,
      actorUid: r.actorUid,
      summary: r.summary,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database query failed (listAuditLogsFromDb):', error);
    throw new Error('ไม่สามารถดึงประวัติการใช้งานระบบได้', { cause: error });
  }
}

function maskWebhookUrl(urlStr: string): string {
  const trimmed = urlStr.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const firstSeg = segments[0] ? `/${segments[0].slice(0, 6)}...` : '';
    return `${parsed.protocol}//${parsed.host}${firstSeg}`;
  } catch {
    return 'https://***';
  }
}

export async function getAlertThresholdsFromDb(): Promise<AlertThresholds> {
  try {
    return await serverReadCache.getOrLoad(
      'aed:alert-thresholds',
      PUBLIC_READ_CACHE_TTL_MS,
      async () => {
        try {
          await ensureSeededDatabase();
        } catch {
          // Continue to query alertSettings directly if seeding failed
        }
        const rows = await withDbRetry(
          () =>
            db
              .select()
              .from(alertSettings)
              .where(eq(alertSettings.id, DEFAULT_ALERT_SETTINGS_ID)),
          2
        );
        const row = rows[0];
        return {
          expiryWarningDays: row?.expiryWarningDays ?? 60,
          inspectionOverdueDays: row?.inspectionOverdueDays ?? 30,
        };
      }
    );
  } catch (error) {
    console.warn('Alert thresholds fallback to defaults:', error);
    return {
      expiryWarningDays: 60,
      inspectionOverdueDays: 30,
    };
  }
}

export async function getAlertSettingsRawFromDb(): Promise<{
  expiryWarningDays: number;
  inspectionOverdueDays: number;
  webhookEnabled: boolean;
  webhookUrl: string;
  updatedAt: string;
}> {
  await ensureSeededDatabase();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(alertSettings)
      .where(eq(alertSettings.id, DEFAULT_ALERT_SETTINGS_ID))
  );
  const row = rows[0];
  if (!row) {
    return {
      expiryWarningDays: 60,
      inspectionOverdueDays: 30,
      webhookEnabled: false,
      webhookUrl: '',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    expiryWarningDays: row.expiryWarningDays,
    inspectionOverdueDays: row.inspectionOverdueDays,
    webhookEnabled: row.webhookEnabled,
    webhookUrl: row.webhookUrl,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getAdminAlertSettingsFromDb(): Promise<AdminAlertSettings> {
  const raw = await getAlertSettingsRawFromDb();
  return {
    expiryWarningDays: raw.expiryWarningDays,
    inspectionOverdueDays: raw.inspectionOverdueDays,
    webhookEnabled: raw.webhookEnabled,
    hasWebhookUrl: Boolean(raw.webhookUrl.trim()),
    webhookPreview: maskWebhookUrl(raw.webhookUrl),
    updatedAt: raw.updatedAt,
  };
}

export async function updateAlertSettingsInDb(patch: {
  expiryWarningDays: number;
  inspectionOverdueDays: number;
  webhookEnabled: boolean;
  webhookUrl?: string;
}): Promise<AdminAlertSettings> {
  await ensureSeededDatabase();
  const existing = await getAlertSettingsRawFromDb();
  const nextUrl =
    typeof patch.webhookUrl === 'string' ? patch.webhookUrl : existing.webhookUrl;
  const now = new Date();

  await withDbRetry(() =>
    db
      .insert(alertSettings)
      .values({
        id: DEFAULT_ALERT_SETTINGS_ID,
        expiryWarningDays: patch.expiryWarningDays,
        inspectionOverdueDays: patch.inspectionOverdueDays,
        webhookEnabled: patch.webhookEnabled,
        webhookUrl: nextUrl,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: alertSettings.id,
        set: {
          expiryWarningDays: patch.expiryWarningDays,
          inspectionOverdueDays: patch.inspectionOverdueDays,
          webhookEnabled: patch.webhookEnabled,
          webhookUrl: nextUrl,
          updatedAt: now,
        },
      })
  );

  invalidateAedReadCaches();
  return getAdminAlertSettingsFromDb();
}

export async function resetDatabaseToSample(): Promise<{
  devices: AedDevice[];
  inspections: AedInspection[];
}> {
  try {
    await withDbRetry(() =>
      db.transaction(async (tx) => {
        await tx.delete(aedStatusHistory);
        await tx.delete(aedInspections);
        await tx.delete(aedDevices);

        await tx.insert(aedDevices).values(
          INITIAL_AED_DEVICES.map((d) => ({
            id: d.id,
            assetCode: d.assetCode,
            serialNumber: d.serialNumber,
            brandModel: d.brandModel,
            districtId: d.districtId,
            locationName: d.locationName,
            locationCategory: d.locationCategory,
            addressDetail: d.addressDetail,
            agencyName: d.agencyName,
            lat: d.lat,
            lng: d.lng,
            status: d.status,
            batteryExpiry: d.batteryExpiry,
            padExpiry: d.padExpiry,
            lastInspectionDate: d.lastInspectionDate,
            is24Hours: d.is24Hours,
            notes: d.notes,
            updatedAt: new Date(d.updatedAt),
          }))
        );

        await tx.insert(aedInspections).values(
          INITIAL_INSPECTIONS.map((insp) => ({
            id: insp.id,
            deviceId: insp.deviceId,
            assetCode: insp.assetCode,
            deviceLocation: insp.deviceLocation,
            districtId: insp.districtId,
            inspectedAt: insp.inspectedAt,
            inspectorRole: insp.inspectorRole,
            batteryOk: insp.batteryOk,
            padsOk: insp.padsOk,
            statusLightOk: insp.statusLightOk,
            cabinetAlarmOk: insp.cabinetAlarmOk,
            result: insp.result,
            notes: insp.notes,
          }))
        );

        await tx.insert(aedStatusHistory).values(
          INITIAL_AED_DEVICES.map((d, idx) => ({
            id: `sh-reset-${d.id}-${Date.now()}-${idx}`,
            deviceId: d.id,
            assetCode: d.assetCode,
            deviceLocation: d.locationName,
            districtId: d.districtId,
            previousStatus: null,
            newStatus: d.status,
            changeSource: 'reset_sample',
            reason: 'คืนค่าข้อมูลตัวอย่างเริ่มต้น 8 อำเภอ',
            changedByRole: d.agencyName,
            changedByUid: 'system-reset',
            changedAt: new Date(),
          }))
        );
      })
    );

    invalidateAedReadCaches();
    return {
      devices: await listDevicesFromDb(),
      inspections: await listInspectionsFromDb(),
    };
  } catch (error) {
    console.error('Database reset failed:', error);
    throw new Error('ไม่สามารถคืนค่าข้อมูลตัวอย่างได้', { cause: error });
  }
}

export async function buildLiveBackupPayloadFromDb(label?: string): Promise<BackupPayload> {
  await ensureSeededDatabase();
  const [devices, inspections, statusHistory, thresholds] = await Promise.all([
    listDevicesFromDb(),
    listInspectionsFromDb(),
    listStatusHistoryFromDb(undefined, 1000),
    getAlertThresholdsFromDb(),
  ]);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    label: label?.trim() || undefined,
    devices,
    inspections,
    statusHistory,
    alertThresholds: thresholds,
  };
}

export async function createBackupSnapshotInDb(opts: {
  label: string;
  actorRole: string;
  actorUid: string;
}): Promise<BackupSnapshotSummary> {
  const payload = await buildLiveBackupPayloadFromDb(opts.label);
  const id = `bak-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();
  const cleanLabel = opts.label.trim() || `สำรองข้อมูลระบบ (${now.toISOString().split('T')[0]})`;

  const rows = await withDbRetry(() =>
    db
      .insert(aedBackups)
      .values({
        id,
        label: cleanLabel,
        deviceCount: payload.devices.length,
        inspectionCount: payload.inspections.length,
        statusHistoryCount: payload.statusHistory.length,
        createdByRole: opts.actorRole,
        createdByUid: opts.actorUid,
        payloadJson: JSON.stringify(payload),
        createdAt: now,
      })
      .returning({
        id: aedBackups.id,
        label: aedBackups.label,
        deviceCount: aedBackups.deviceCount,
        inspectionCount: aedBackups.inspectionCount,
        statusHistoryCount: aedBackups.statusHistoryCount,
        createdByRole: aedBackups.createdByRole,
        createdAt: aedBackups.createdAt,
      })
  );

  const row = rows[0];
  return {
    id: row.id,
    label: row.label,
    deviceCount: row.deviceCount,
    inspectionCount: row.inspectionCount,
    statusHistoryCount: row.statusHistoryCount,
    createdByRole: row.createdByRole,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listBackupSnapshotsFromDb(limitCount = 30): Promise<BackupSnapshotSummary[]> {
  await ensureSeededDatabase();
  const rows = await withDbRetry(() =>
    db
      .select({
        id: aedBackups.id,
        label: aedBackups.label,
        deviceCount: aedBackups.deviceCount,
        inspectionCount: aedBackups.inspectionCount,
        statusHistoryCount: aedBackups.statusHistoryCount,
        createdByRole: aedBackups.createdByRole,
        createdAt: aedBackups.createdAt,
      })
      .from(aedBackups)
      .orderBy(desc(aedBackups.createdAt))
      .limit(limitCount)
  );

  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    deviceCount: r.deviceCount,
    inspectionCount: r.inspectionCount,
    statusHistoryCount: r.statusHistoryCount,
    createdByRole: r.createdByRole,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function getBackupSnapshotByIdFromDb(backupId: string): Promise<{
  summary: BackupSnapshotSummary;
  payload: BackupPayload;
} | null> {
  const rows = await withDbRetry(() =>
    db.select().from(aedBackups).where(eq(aedBackups.id, backupId)).limit(1)
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  const payload = JSON.parse(r.payloadJson) as BackupPayload;
  return {
    summary: {
      id: r.id,
      label: r.label,
      deviceCount: r.deviceCount,
      inspectionCount: r.inspectionCount,
      statusHistoryCount: r.statusHistoryCount,
      createdByRole: r.createdByRole,
      createdAt: r.createdAt.toISOString(),
    },
    payload,
  };
}

export async function deleteBackupSnapshotInDb(backupId: string): Promise<boolean> {
  const deleted = await withDbRetry(() =>
    db.delete(aedBackups).where(eq(aedBackups.id, backupId)).returning({ id: aedBackups.id })
  );
  return deleted.length > 0;
}

export async function restoreFromBackupPayloadInDb(
  payload: BackupPayload,
  actor: { roleName: string; uid: string; label: string }
): Promise<{
  safetyBackup: BackupSnapshotSummary;
  devices: AedDevice[];
  inspections: AedInspection[];
  statusHistoryCount: number;
}> {
  await ensureSeededDatabase();

  // Always capture an automatic pre-restore safety snapshot before overwriting live tables
  const safetyBackup = await createBackupSnapshotInDb({
    label: `สำรองอัตโนมัติก่อนกู้คืน (${actor.label})`,
    actorRole: actor.roleName,
    actorUid: actor.uid,
  });

  const validDeviceIds = new Set(payload.devices.map((d) => d.id));
  const safeInspections = payload.inspections.filter((i) => validDeviceIds.has(i.deviceId));
  const safeHistory = payload.statusHistory.filter((h) => validDeviceIds.has(h.deviceId));
  const now = new Date();

  await withDbRetry(() =>
    db.transaction(async (tx) => {
      await tx.delete(aedStatusHistory);
      await tx.delete(aedInspections);
      await tx.delete(aedDevices);

      if (payload.devices.length > 0) {
        await tx.insert(aedDevices).values(
          payload.devices.map((d) => ({
            id: d.id,
            assetCode: d.assetCode,
            serialNumber: d.serialNumber,
            brandModel: d.brandModel,
            districtId: d.districtId,
            locationName: d.locationName,
            locationCategory: d.locationCategory,
            addressDetail: d.addressDetail,
            agencyName: d.agencyName,
            lat: d.lat,
            lng: d.lng,
            status: d.status,
            batteryExpiry: d.batteryExpiry,
            padExpiry: d.padExpiry,
            lastInspectionDate: d.lastInspectionDate,
            is24Hours: d.is24Hours,
            notes: d.notes,
            updatedAt: d.updatedAt ? new Date(d.updatedAt) : now,
          }))
        );
      }

      if (safeInspections.length > 0) {
        await tx.insert(aedInspections).values(
          safeInspections.map((insp) => ({
            id: insp.id,
            deviceId: insp.deviceId,
            assetCode: insp.assetCode,
            deviceLocation: insp.deviceLocation,
            districtId: insp.districtId,
            inspectedAt: insp.inspectedAt,
            inspectorRole: insp.inspectorRole,
            batteryOk: insp.batteryOk,
            padsOk: insp.padsOk,
            statusLightOk: insp.statusLightOk,
            cabinetAlarmOk: insp.cabinetAlarmOk,
            result: insp.result,
            notes: insp.notes,
          }))
        );
      }

      if (safeHistory.length > 0) {
        await tx.insert(aedStatusHistory).values(
          safeHistory.map((h) => ({
            id: h.id,
            deviceId: h.deviceId,
            assetCode: h.assetCode,
            deviceLocation: h.deviceLocation,
            districtId: h.districtId,
            previousStatus: h.previousStatus,
            newStatus: h.newStatus,
            changeSource: h.changeSource,
            reason: h.reason,
            changedByRole: h.changedByRole,
            changedByUid: actor.uid,
            changedAt: h.changedAt ? new Date(h.changedAt) : now,
          }))
        );
      } else if (payload.devices.length > 0) {
        await tx.insert(aedStatusHistory).values(
          payload.devices.map((d, idx) => ({
            id: `sh-restored-${d.id}-${Date.now()}-${idx}`,
            deviceId: d.id,
            assetCode: d.assetCode,
            deviceLocation: d.locationName,
            districtId: d.districtId,
            previousStatus: null,
            newStatus: d.status,
            changeSource: 'restore_backup',
            reason: `กู้คืนข้อมูลจากชุดสำรอง (${actor.label})`,
            changedByRole: actor.roleName,
            changedByUid: actor.uid,
            changedAt: now,
          }))
        );
      }

      if (
        payload.alertThresholds &&
        Number.isInteger(payload.alertThresholds.expiryWarningDays) &&
        Number.isInteger(payload.alertThresholds.inspectionOverdueDays)
      ) {
        await tx
          .update(alertSettings)
          .set({
            expiryWarningDays: Math.min(365, Math.max(7, payload.alertThresholds.expiryWarningDays)),
            inspectionOverdueDays: Math.min(
              365,
              Math.max(7, payload.alertThresholds.inspectionOverdueDays)
            ),
            updatedAt: now,
          })
          .where(eq(alertSettings.id, DEFAULT_ALERT_SETTINGS_ID));
      }
    })
  );

  invalidateAedReadCaches();
  return {
    safetyBackup,
    devices: await listDevicesFromDb(),
    inspections: await listInspectionsFromDb(),
    statusHistoryCount: safeHistory.length > 0 ? safeHistory.length : payload.devices.length,
  };
}

const GLOBAL_USAGE_ROW_ID = 'global';

export async function incrementUsageStatInDb(
  metric: 'visit' | 'gps_search' | 'navigation'
): Promise<void> {
  await ensureSeededDatabase();
  const initialVisits = metric === 'visit' ? 1 : 0;
  const initialGps = metric === 'gps_search' ? 1 : 0;
  const initialNav = metric === 'navigation' ? 1 : 0;

  const updateFields: Record<string, unknown> = {
    lastVisitedAt: new Date(),
  };
  if (metric === 'visit') {
    updateFields.totalVisits = sql`${appUsageCounters.totalVisits} + 1`;
  } else if (metric === 'gps_search') {
    updateFields.gpsSearches = sql`${appUsageCounters.gpsSearches} + 1`;
  } else {
    updateFields.navigationClicks = sql`${appUsageCounters.navigationClicks} + 1`;
  }

  await withDbRetry(() =>
    db
      .insert(appUsageCounters)
      .values({
        id: GLOBAL_USAGE_ROW_ID,
        totalVisits: initialVisits,
        gpsSearches: initialGps,
        navigationClicks: initialNav,
        lastVisitedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appUsageCounters.id,
        set: updateFields,
      })
  );
}

export async function getUsageStatsFromDb(): Promise<AppUsageStats> {
  await ensureSeededDatabase();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(appUsageCounters)
      .where(eq(appUsageCounters.id, GLOBAL_USAGE_ROW_ID))
      .limit(1)
  );

  const row = rows[0];
  if (!row) {
    return {
      totalVisits: 0,
      gpsSearches: 0,
      navigationClicks: 0,
      lastVisitedAt: null,
    };
  }

  return {
    totalVisits: row.totalVisits,
    gpsSearches: row.gpsSearches,
    navigationClicks: row.navigationClicks,
    lastVisitedAt: row.lastVisitedAt ? row.lastVisitedAt.toISOString() : null,
  };
}

function mapIssueReportRow(
  r: typeof aedIssueReports.$inferSelect
): AedIssueReport {
  return {
    id: r.id,
    deviceId: r.deviceId,
    assetCode: r.assetCode,
    deviceLocation: r.deviceLocation,
    districtId: r.districtId as DistrictId,
    issueType: r.issueType as IssueReportType,
    description: r.description,
    reporterNote: r.reporterNote,
    reviewStatus: r.reviewStatus as IssueReportReviewStatus,
    reviewedByRole: r.reviewedByRole,
    resolutionNote: r.resolutionNote,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
  };
}

export async function createIssueReportInDb(input: {
  deviceId: string;
  issueType: IssueReportType;
  description: string;
  reporterNote?: string;
}): Promise<AedIssueReport> {
  await ensureSeededDatabase();
  const now = new Date();
  const reportId = `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const inserted = await withDbRetry(() =>
    db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: aedDevices.id,
          assetCode: aedDevices.assetCode,
          locationName: aedDevices.locationName,
          districtId: aedDevices.districtId,
        })
        .from(aedDevices)
        .where(eq(aedDevices.id, input.deviceId))
        .limit(1);

      if (targetRows.length === 0) {
        throw new DeviceNotFoundError('ไม่พบตู้/เครื่อง AED ที่ต้องการแจ้งปัญหา');
      }
      const dev = targetRows[0];

      const rows = await tx
        .insert(aedIssueReports)
        .values({
          id: reportId,
          deviceId: dev.id,
          assetCode: dev.assetCode,
          deviceLocation: dev.locationName,
          districtId: dev.districtId,
          issueType: input.issueType,
          description: input.description,
          reporterNote: input.reporterNote ?? '',
          reviewStatus: 'pending',
          reviewedByRole: '',
          reviewedByUid: '',
          resolutionNote: '',
          createdAt: now,
          reviewedAt: null,
        })
        .returning();

      return rows[0];
    })
  );

  return mapIssueReportRow(inserted);
}

export async function listIssueReportsFromDb(
  districtScope: DistrictId | 'all' = 'all',
  limitCount = 150
): Promise<AedIssueReport[]> {
  await ensureSeededDatabase();
  const baseQuery = db.select().from(aedIssueReports);
  const rows = await withDbRetry(() =>
    (districtScope !== 'all'
      ? baseQuery.where(eq(aedIssueReports.districtId, districtScope))
      : baseQuery
    )
      .orderBy(desc(aedIssueReports.createdAt))
      .limit(limitCount)
  );
  return rows.map(mapIssueReportRow);
}

export async function getIssueReportByIdFromDb(
  reportId: string
): Promise<AedIssueReport | null> {
  await ensureSeededDatabase();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(aedIssueReports)
      .where(eq(aedIssueReports.id, reportId))
      .limit(1)
  );
  if (rows.length === 0) return null;
  return mapIssueReportRow(rows[0]);
}

export async function updateIssueReportStatusInDb(
  reportId: string,
  patch: {
    reviewStatus: IssueReportReviewStatus;
    resolutionNote?: string;
  },
  actor: {
    roleName: string;
    uid: string;
  }
): Promise<AedIssueReport | null> {
  await ensureSeededDatabase();
  const existing = await getIssueReportByIdFromDb(reportId);
  if (!existing) return null;

  const now = new Date();
  const nextNote =
    typeof patch.resolutionNote === 'string'
      ? patch.resolutionNote
      : existing.resolutionNote;

  const updatedRows = await withDbRetry(() =>
    db
      .update(aedIssueReports)
      .set({
        reviewStatus: patch.reviewStatus,
        resolutionNote: nextNote,
        reviewedByRole: patch.reviewStatus === 'pending' ? '' : actor.roleName,
        reviewedByUid: patch.reviewStatus === 'pending' ? '' : actor.uid,
        reviewedAt: patch.reviewStatus === 'pending' ? null : now,
      })
      .where(eq(aedIssueReports.id, reportId))
      .returning()
  );

  if (updatedRows.length === 0) return null;
  return mapIssueReportRow(updatedRows[0]);
}

function mapPendingSubmissionRow(
  r: typeof pendingAedSubmissions.$inferSelect
): PendingAedSubmission {
  return {
    id: r.id,
    serialNumber: r.serialNumber,
    brandModel: r.brandModel,
    districtId: r.districtId as DistrictId,
    subdistrictId: r.subdistrictId,
    locationName: r.locationName,
    locationCategory: r.locationCategory as LocationCategory,
    addressDetail: r.addressDetail,
    agencyName: r.agencyName,
    lat: r.lat,
    lng: r.lng,
    requestedStatus: r.requestedStatus as AedStatus,
    batteryExpiry: r.batteryExpiry,
    padExpiry: r.padExpiry,
    lastInspectionDate: r.lastInspectionDate,
    is24Hours: r.is24Hours,
    notes: r.notes,
    submitSource: r.submitSource === 'import_google_maps' ? 'import_google_maps' : 'manual',
    submittedByRole: r.submittedByRole,
    submittedByUid: r.submittedByUid,
    approvalStatus: r.approvalStatus as PendingAedApprovalStatus,
    reviewNote: r.reviewNote,
    reviewedByRole: r.reviewedByRole,
    approvedDeviceId: r.approvedDeviceId,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
  };
}

function ensureAddressIncludesSubdistrictTag(
  addressDetail: string,
  districtId: DistrictId,
  subdistrictId: string
): string {
  const sub = subdistrictId ? SUBDISTRICT_MAP[subdistrictId] : undefined;
  if (!sub || sub.districtId !== districtId) {
    return addressDetail.trim().slice(0, 300);
  }
  const cleanName = sub.nameTh.replace(/^ตำบล/, '');
  const trimmed = addressDetail.trim();
  if (
    trimmed.includes(`ต.${cleanName}`) ||
    trimmed.includes(`ต. ${cleanName}`) ||
    trimmed.includes(`ตำบล${cleanName}`) ||
    trimmed.includes(`ตำบล ${cleanName}`)
  ) {
    return trimmed.slice(0, 300);
  }
  const shortTag = formatSubdistrictShortTag(sub);
  return (trimmed ? `${trimmed} (${shortTag})` : shortTag).slice(0, 300);
}

export async function createPendingAedSubmissionInDb(input: {
  serialNumber: string;
  brandModel: string;
  districtId: DistrictId;
  subdistrictId: string;
  locationName: string;
  locationCategory: LocationCategory;
  addressDetail: string;
  agencyName: string;
  lat: number;
  lng: number;
  requestedStatus: AedStatus;
  batteryExpiry: string;
  padExpiry: string;
  lastInspectionDate: string;
  is24Hours: boolean;
  notes: string;
  submitSource: 'manual' | 'import_google_maps';
  submittedByRole: string;
  submittedByUid: string;
}): Promise<PendingAedSubmission> {
  await ensureSeededDatabase();
  const id = `paed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();
  const normalizedAddr = ensureAddressIncludesSubdistrictTag(
    input.addressDetail,
    input.districtId,
    input.subdistrictId
  );

  const rows = await withDbRetry(() =>
    db
      .insert(pendingAedSubmissions)
      .values({
        id,
        serialNumber: input.serialNumber,
        brandModel: input.brandModel,
        districtId: input.districtId,
        subdistrictId: input.subdistrictId,
        locationName: input.locationName,
        locationCategory: input.locationCategory,
        addressDetail: normalizedAddr,
        agencyName: input.agencyName,
        lat: input.lat,
        lng: input.lng,
        requestedStatus: input.requestedStatus,
        batteryExpiry: input.batteryExpiry,
        padExpiry: input.padExpiry,
        lastInspectionDate: input.lastInspectionDate,
        is24Hours: input.is24Hours,
        notes: input.notes,
        submitSource: input.submitSource,
        submittedByRole: input.submittedByRole,
        submittedByUid: input.submittedByUid,
        approvalStatus: 'pending',
        reviewNote: '',
        reviewedByRole: '',
        reviewedByUid: '',
        approvedDeviceId: null,
        createdAt: now,
        reviewedAt: null,
      })
      .returning()
  );

  return mapPendingSubmissionRow(rows[0]);
}

export async function createPendingAedBatchInDb(
  inputs: Array<{
    serialNumber: string;
    brandModel: string;
    districtId: DistrictId;
    subdistrictId: string;
    locationName: string;
    locationCategory: LocationCategory;
    addressDetail: string;
    agencyName: string;
    lat: number;
    lng: number;
    requestedStatus: AedStatus;
    batteryExpiry: string;
    padExpiry: string;
    lastInspectionDate: string;
    is24Hours: boolean;
    notes: string;
    submitSource: 'manual' | 'import_google_maps';
    submittedByRole: string;
    submittedByUid: string;
  }>
): Promise<PendingAedSubmission[]> {
  if (inputs.length === 0) return [];
  await ensureSeededDatabase();
  const now = new Date();
  const rows = await withDbRetry(() =>
    db
      .insert(pendingAedSubmissions)
      .values(
        inputs.map((item, idx) => ({
          id: `paed-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          serialNumber: item.serialNumber,
          brandModel: item.brandModel,
          districtId: item.districtId,
          subdistrictId: item.subdistrictId,
          locationName: item.locationName,
          locationCategory: item.locationCategory,
          addressDetail: ensureAddressIncludesSubdistrictTag(
            item.addressDetail,
            item.districtId,
            item.subdistrictId
          ),
          agencyName: item.agencyName,
          lat: item.lat,
          lng: item.lng,
          requestedStatus: item.requestedStatus,
          batteryExpiry: item.batteryExpiry,
          padExpiry: item.padExpiry,
          lastInspectionDate: item.lastInspectionDate,
          is24Hours: item.is24Hours,
          notes: item.notes,
          submitSource: item.submitSource,
          submittedByRole: item.submittedByRole,
          submittedByUid: item.submittedByUid,
          approvalStatus: 'pending',
          reviewNote: '',
          reviewedByRole: '',
          reviewedByUid: '',
          approvedDeviceId: null,
          createdAt: now,
          reviewedAt: null,
        }))
      )
      .returning()
  );

  return rows.map(mapPendingSubmissionRow);
}

export async function listPendingAedSubmissionsFromDb(opts: {
  districtScope: DistrictId | 'all';
  submittedByUid?: string;
  isAdmin: boolean;
  limitCount?: number;
}): Promise<PendingAedSubmission[]> {
  await ensureSeededDatabase();
  const limitCount = opts.limitCount ?? 150;
  const baseQuery = db.select().from(pendingAedSubmissions);

  const rows = await withDbRetry(() => {
    if (opts.isAdmin || opts.districtScope === 'all') {
      return baseQuery.orderBy(desc(pendingAedSubmissions.createdAt)).limit(limitCount);
    }
    const condition = opts.submittedByUid
      ? or(
          eq(pendingAedSubmissions.districtId, opts.districtScope),
          eq(pendingAedSubmissions.submittedByUid, opts.submittedByUid)
        )
      : eq(pendingAedSubmissions.districtId, opts.districtScope);
    return baseQuery
      .where(condition)
      .orderBy(desc(pendingAedSubmissions.createdAt))
      .limit(limitCount);
  });

  const mapped = rows.map(mapPendingSubmissionRow);
  const rank: Record<PendingAedApprovalStatus, number> = {
    pending: 0,
    approved: 1,
    rejected: 2,
  };
  mapped.sort((a, b) => {
    if (rank[a.approvalStatus] !== rank[b.approvalStatus]) {
      return rank[a.approvalStatus] - rank[b.approvalStatus];
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return mapped;
}

export async function getPendingAedSubmissionByIdFromDb(
  id: string
): Promise<PendingAedSubmission | null> {
  await ensureSeededDatabase();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(pendingAedSubmissions)
      .where(eq(pendingAedSubmissions.id, id))
      .limit(1)
  );
  if (rows.length === 0) return null;
  return mapPendingSubmissionRow(rows[0]);
}

export async function approvePendingAedSubmissionInDb(
  submissionId: string,
  actor: { roleName: string; uid: string },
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
  await ensureSeededDatabase();
  const now = new Date();

  const txResult = await withDbRetry(() =>
    db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(pendingAedSubmissions)
        .where(eq(pendingAedSubmissions.id, submissionId))
        .limit(1);

      if (existingRows.length === 0) {
        throw new PendingSubmissionNotFoundError();
      }
      const row = existingRows[0];
      if (row.approvalStatus !== 'pending') {
        throw new PendingSubmissionAlreadyReviewedError();
      }

      const finalDistrictId = (overrides?.districtId ?? row.districtId) as DistrictId;
      const finalSubdistrictId = overrides?.subdistrictId ?? row.subdistrictId;
      const finalLocationName = (overrides?.locationName ?? row.locationName).trim();
      const rawAddressDetail = (overrides?.addressDetail ?? row.addressDetail).trim();
      const finalAddressDetail = ensureAddressIncludesSubdistrictTag(
        rawAddressDetail,
        finalDistrictId,
        finalSubdistrictId
      );
      const finalIs24Hours = overrides?.is24Hours ?? row.is24Hours;
      const finalStatus: AedStatus = overrides?.status ?? 'ready';
      const cleanReviewNote = (overrides?.reviewNote ?? '').trim().slice(0, 400);

      // Compute next asset code inside transaction to stay sequential & conflict-free
      const existingCodes = await tx
        .select({ assetCode: aedDevices.assetCode })
        .from(aedDevices);
      let maxNum = 0;
      for (const item of existingCodes) {
        const m = item.assetCode.match(/(\d+)$/);
        if (m) {
          const n = Number(m[1]);
          if (!Number.isNaN(n) && n > maxNum) maxNum = n;
        }
      }
      const nextAssetCode = `AED-CPN-${String(maxNum + 1).padStart(3, '0')}`;
      const newDeviceId = `aed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const [insertedDevice] = await tx
        .insert(aedDevices)
        .values({
          id: newDeviceId,
          assetCode: nextAssetCode,
          serialNumber: row.serialNumber || '-',
          brandModel: row.brandModel || '-',
          districtId: finalDistrictId,
          locationName: finalLocationName,
          locationCategory: row.locationCategory,
          addressDetail: finalAddressDetail,
          agencyName: row.agencyName,
          lat: row.lat,
          lng: row.lng,
          status: finalStatus,
          batteryExpiry: row.batteryExpiry || '2099-12-31',
          padExpiry: row.padExpiry || '2099-12-31',
          lastInspectionDate: row.lastInspectionDate || getTodayIso(),
          is24Hours: finalIs24Hours,
          notes: row.notes || '',
          updatedAt: now,
        })
        .returning();

      await tx.insert(aedStatusHistory).values({
        id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        deviceId: insertedDevice.id,
        assetCode: insertedDevice.assetCode,
        deviceLocation: insertedDevice.locationName,
        districtId: insertedDevice.districtId,
        previousStatus: null,
        newStatus: finalStatus,
        changeSource:
          row.submitSource === 'import_google_maps' ? 'import_google_maps' : 'create_device',
        reason: cleanReviewNote
          ? `แอดมินอนุมัติขึ้นทะเบียนเครื่อง AED ใหม่: ${cleanReviewNote}`
          : 'แอดมินอนุมัติขึ้นทะเบียนเครื่อง AED ใหม่ (พร้อมใช้งาน)',
        changedByRole: actor.roleName,
        changedByUid: actor.uid,
        changedAt: now,
      });

      const [updatedSubmission] = await tx
        .update(pendingAedSubmissions)
        .set({
          districtId: finalDistrictId,
          subdistrictId: finalSubdistrictId,
          locationName: finalLocationName,
          addressDetail: finalAddressDetail,
          is24Hours: finalIs24Hours,
          approvalStatus: 'approved',
          reviewNote: cleanReviewNote,
          reviewedByRole: actor.roleName,
          reviewedByUid: actor.uid,
          approvedDeviceId: insertedDevice.id,
          reviewedAt: now,
        })
        .where(
          and(
            eq(pendingAedSubmissions.id, submissionId),
            eq(pendingAedSubmissions.approvalStatus, 'pending')
          )
        )
        .returning();

      return { insertedDevice, updatedSubmission };
    })
  );

  invalidateAedReadCaches();

  const d = txResult.insertedDevice;
  return {
    submission: mapPendingSubmissionRow(txResult.updatedSubmission),
    device: {
      id: d.id,
      assetCode: d.assetCode,
      serialNumber: d.serialNumber,
      brandModel: d.brandModel,
      districtId: d.districtId as DistrictId,
      subdistrictId: txResult.updatedSubmission.subdistrictId || undefined,
      locationName: d.locationName,
      locationCategory: d.locationCategory as LocationCategory,
      addressDetail: d.addressDetail,
      agencyName: d.agencyName,
      lat: d.lat,
      lng: d.lng,
      status: d.status as AedStatus,
      batteryExpiry: d.batteryExpiry,
      padExpiry: d.padExpiry,
      lastInspectionDate: d.lastInspectionDate,
      is24Hours: d.is24Hours,
      notes: d.notes,
      updatedAt: d.updatedAt.toISOString(),
    },
  };
}

export async function rejectPendingAedSubmissionInDb(
  submissionId: string,
  actor: { roleName: string; uid: string },
  reviewNote: string
): Promise<PendingAedSubmission> {
  await ensureSeededDatabase();
  const now = new Date();
  const cleanNote = reviewNote.trim().slice(0, 400);

  const updated = await withDbRetry(() =>
    db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(pendingAedSubmissions)
        .where(eq(pendingAedSubmissions.id, submissionId))
        .limit(1);

      if (existingRows.length === 0) {
        throw new PendingSubmissionNotFoundError();
      }
      if (existingRows[0].approvalStatus !== 'pending') {
        throw new PendingSubmissionAlreadyReviewedError();
      }

      const [row] = await tx
        .update(pendingAedSubmissions)
        .set({
          approvalStatus: 'rejected',
          reviewNote: cleanNote,
          reviewedByRole: actor.roleName,
          reviewedByUid: actor.uid,
          reviewedAt: now,
        })
        .where(
          and(
            eq(pendingAedSubmissions.id, submissionId),
            eq(pendingAedSubmissions.approvalStatus, 'pending')
          )
        )
        .returning();

      return row;
    })
  );

  return mapPendingSubmissionRow(updated);
}

function maskEmailAddress(email: string): string {
  const trimmed = (email || '').trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return 'บัญชีระบบกลาง';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export async function createAdminNotificationInDb(input: {
  category: AdminNotificationCategory;
  title: string;
  message: string;
  targetType: string;
  targetId: string;
  districtId: DistrictId | 'all';
  actorRole: string;
  actorUid?: string;
}): Promise<AdminNotificationItem> {
  await ensureSeededDatabase();
  const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();
  const rows = await withDbRetry(() =>
    db
      .insert(adminNotifications)
      .values({
        id,
        category: input.category,
        title: input.title.slice(0, 180),
        message: input.message.slice(0, 500),
        targetType: input.targetType,
        targetId: input.targetId,
        districtId: input.districtId,
        actorRole: input.actorRole.slice(0, 120),
        actorUid: input.actorUid || '',
        isRead: false,
        createdAt: now,
      })
      .returning()
  );

  const r = rows[0];
  return {
    id: r.id,
    category: r.category as AdminNotificationCategory,
    title: r.title,
    message: r.message,
    targetType: r.targetType,
    targetId: r.targetId,
    districtId: r.districtId as DistrictId | 'all',
    actorRole: r.actorRole,
    isRead: r.isRead,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function listAdminNotificationsFromDb(
  limitCount = 40
): Promise<AdminNotificationsSummary> {
  await ensureSeededDatabase();
  const [rows, unreadRes, pendingAedRes, pendingEmsRes, openIssueRes] = await Promise.all([
    withDbRetry(() =>
      db
        .select()
        .from(adminNotifications)
        .orderBy(desc(adminNotifications.createdAt))
        .limit(limitCount)
    ),
    withDbRetry(() =>
      db
        .select({ value: count() })
        .from(adminNotifications)
        .where(eq(adminNotifications.isRead, false))
    ),
    withDbRetry(() =>
      db
        .select({ value: count() })
        .from(pendingAedSubmissions)
        .where(eq(pendingAedSubmissions.approvalStatus, 'pending'))
    ),
    withDbRetry(() =>
      db
        .select({ value: count() })
        .from(pendingEmsSubmissions)
        .where(eq(pendingEmsSubmissions.approvalStatus, 'pending'))
    ),
    withDbRetry(() =>
      db
        .select({ value: count() })
        .from(aedIssueReports)
        .where(eq(aedIssueReports.reviewStatus, 'pending'))
    ),
  ]);

  return {
    unreadCount: Number(unreadRes[0]?.value ?? 0),
    pendingAedCount: Number(pendingAedRes[0]?.value ?? 0),
    pendingEmsCount: Number(pendingEmsRes[0]?.value ?? 0),
    openIssueCount: Number(openIssueRes[0]?.value ?? 0),
    notifications: rows.map((r) => ({
      id: r.id,
      category: r.category as AdminNotificationCategory,
      title: r.title,
      message: r.message,
      targetType: r.targetType,
      targetId: r.targetId,
      districtId: r.districtId as DistrictId | 'all',
      actorRole: r.actorRole,
      isRead: r.isRead,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function markAdminNotificationsReadInDb(notificationId?: string): Promise<void> {
  await ensureSeededDatabase();
  if (notificationId) {
    await withDbRetry(() =>
      db
        .update(adminNotifications)
        .set({ isRead: true })
        .where(eq(adminNotifications.id, notificationId))
    );
    return;
  }
  await withDbRetry(() =>
    db
      .update(adminNotifications)
      .set({ isRead: true })
      .where(eq(adminNotifications.isRead, false))
  );
}

export async function listDeviceCreatorsAuditFromDb(): Promise<AedCreatorAuditRecord[]> {
  await ensureSeededDatabase();
  const [devices, historyRows, userRows] = await Promise.all([
    withDbRetry(() =>
      db
        .select()
        .from(aedDevices)
        .orderBy(asc(aedDevices.assetCode))
    ),
    withDbRetry(() =>
      db
        .select()
        .from(aedStatusHistory)
        .orderBy(asc(aedStatusHistory.changedAt))
    ),
    withDbRetry(() =>
      db
        .select({
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
        })
        .from(users)
    ),
  ]);

  const userMap = new Map<string, { email: string; displayName: string }>();
  for (const u of userRows) {
    userMap.set(u.uid, { email: u.email, displayName: u.displayName });
  }

  const earliestHistoryByDevice = new Map<string, typeof historyRows[number]>();
  for (const h of historyRows) {
    if (!earliestHistoryByDevice.has(h.deviceId)) {
      earliestHistoryByDevice.set(h.deviceId, h);
    }
  }

  return devices.map((d) => {
    const first = earliestHistoryByDevice.get(d.id);
    const userInfo = first?.changedByUid ? userMap.get(first.changedByUid) : undefined;
    return {
      deviceId: d.id,
      assetCode: d.assetCode,
      locationName: d.locationName,
      districtId: d.districtId as DistrictId,
      agencyName: d.agencyName,
      status: d.status as AedStatus,
      createdByRole: first?.changedByRole || userInfo?.displayName || d.agencyName || 'ระบบทะเบียนกลาง',
      createdByEmailMasked: userInfo?.email ? maskEmailAddress(userInfo.email) : 'ระบบทะเบียนกลาง',
      createdAt: (first?.changedAt ?? d.updatedAt).toISOString(),
      changeSource: first?.changeSource || 'create_device',
    };
  });
}
