import { and, asc, count, desc, eq, or } from 'drizzle-orm';
import { INITIAL_EMS_STATIONS } from '../data/sampleEmsStations.ts';
import { serverReadCache } from '../lib/serverCache.ts';
import type {
  DistrictId,
  EmsStation,
  EmsUnitLevel,
  EmsUnitStatus,
  PendingEmsApprovalStatus,
  PendingEmsSubmission,
} from '../types/aed.ts';
import { CHUMPHON_DISTRICTS } from '../data/chumphonDistricts.ts';
import { db, withDbRetry } from './index.ts';
import { districts, emsStations, pendingEmsSubmissions } from './schema.ts';
import { ensureDatabaseSchemaReady } from './schemaBootstrap.ts';

const EMS_CACHE_TTL_MS = 15000;
let emsSeedPromise: Promise<void> | null = null;

export function invalidateEmsReadCaches(): void {
  serverReadCache.invalidatePrefix('ems:');
}

export class DuplicateEmsStationCodeError extends Error {
  readonly statusCode = 409;
  constructor(stationCode: string) {
    super(`รหัสจุดจอดรถพยาบาล "${stationCode}" มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`);
    this.name = 'DuplicateEmsStationCodeError';
  }
}

export class DuplicateEmsStationIdError extends Error {
  readonly statusCode = 409;
  constructor(stationId: string) {
    super(`รหัสอ้างอิงภายใน (${stationId}) มีอยู่ในระบบแล้ว กรุณาใช้โหมดแก้ไขข้อมูล`);
    this.name = 'DuplicateEmsStationIdError';
  }
}

export class PendingEmsNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message = 'ไม่พบคำขอเพิ่มจุดจอดรถพยาบาลที่ต้องการตรวจสอบ') {
    super(message);
    this.name = 'PendingEmsNotFoundError';
  }
}

export class PendingEmsAlreadyReviewedError extends Error {
  readonly statusCode = 409;
  constructor(message = 'คำขอเพิ่มจุดจอดรถพยาบาลรายการนี้ได้รับการพิจารณาไปแล้ว') {
    super(message);
    this.name = 'PendingEmsAlreadyReviewedError';
  }
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; cause?: unknown };
  if (String(err.code || '') === '23505') return true;
  return err.cause ? isPgUniqueViolation(err.cause) : false;
}

export async function ensureEmsStationsSeeded(): Promise<void> {
  if (emsSeedPromise) {
    return emsSeedPromise;
  }

  emsSeedPromise = (async () => {
    try {
      await ensureDatabaseSchemaReady();
      const distCountRes = await withDbRetry(() =>
        db.select({ value: count() }).from(districts)
      );
      if (Number(distCountRes[0]?.value ?? 0) === 0) {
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
      const countRes = await withDbRetry(() =>
        db.select({ value: count() }).from(emsStations)
      );
      const total = Number(countRes[0]?.value ?? 0);
      if (total === 0) {
        await withDbRetry(() =>
          db
            .insert(emsStations)
            .values(
              INITIAL_EMS_STATIONS.map((s) => ({
                id: s.id,
                stationCode: s.stationCode,
                stationName: s.stationName,
                unitLevel: s.unitLevel,
                districtId: s.districtId,
                subdistrictId: s.subdistrictId || '',
                agencyName: s.agencyName,
                addressDetail: s.addressDetail,
                contactPhone: s.contactPhone,
                radioChannel: s.radioChannel,
                vehicleCount: s.vehicleCount,
                lat: s.lat,
                lng: s.lng,
                status: s.status,
                is24Hours: s.is24Hours,
                dutyHours: s.dutyHours || (s.is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น.'),
                hasAed: Boolean(s.hasAed),
                notes: s.notes,
                updatedAt: new Date(s.updatedAt),
              }))
            )
            .onConflictDoNothing()
        );
      }
    } catch (error) {
      emsSeedPromise = null;
      console.error('EMS stations seed error:', error);
      throw new Error('ไม่สามารถเตรียมข้อมูลจุดจอดรถพยาบาลเริ่มต้นได้', { cause: error });
    }
  })();

  return emsSeedPromise;
}

function mapEmsRow(r: typeof emsStations.$inferSelect): EmsStation {
  return {
    id: r.id,
    stationCode: r.stationCode,
    stationName: r.stationName,
    unitLevel: (r.unitLevel as EmsUnitLevel) || 'BLS',
    districtId: r.districtId as DistrictId,
    subdistrictId: r.subdistrictId || undefined,
    agencyName: r.agencyName,
    addressDetail: r.addressDetail,
    contactPhone: r.contactPhone,
    radioChannel: r.radioChannel,
    vehicleCount: r.vehicleCount,
    lat: r.lat,
    lng: r.lng,
    status: (r.status as EmsUnitStatus) || 'ready',
    is24Hours: Boolean(r.is24Hours),
    dutyHours:
      r.dutyHours?.trim() ||
      (r.is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น. (เวลาทำการ)'),
    hasAed: Boolean(r.hasAed),
    notes: r.notes,
    updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : new Date().toISOString(),
  };
}

export async function listEmsStationsFromDb(): Promise<EmsStation[]> {
  try {
    return await serverReadCache.getOrLoad('ems:stations', EMS_CACHE_TTL_MS, async () => {
      try {
        await ensureEmsStationsSeeded();
      } catch (seedErr) {
        console.warn('ensureEmsStationsSeeded warning before EMS query:', seedErr);
      }
      const rows = await withDbRetry(
        () => db.select().from(emsStations).orderBy(asc(emsStations.stationCode)),
        2
      );
      if (rows.length === 0) {
        return INITIAL_EMS_STATIONS;
      }
      return rows.map(mapEmsRow);
    });
  } catch (error) {
    console.error('Database query failed (listEmsStationsFromDb), serving verified 40-station snapshot:', error);
    return INITIAL_EMS_STATIONS;
  }
}

export async function listReadyEmsStationsDirectFromDb(): Promise<EmsStation[]> {
  await ensureEmsStationsSeeded();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(emsStations)
      .where(eq(emsStations.status, 'ready'))
      .orderBy(asc(emsStations.stationCode))
  );
  return rows.map(mapEmsRow);
}

export async function getEmsStationByIdFromDb(id: string): Promise<EmsStation | null> {
  await ensureEmsStationsSeeded();
  const rows = await withDbRetry(() =>
    db.select().from(emsStations).where(eq(emsStations.id, id)).limit(1)
  );
  return rows[0] ? mapEmsRow(rows[0]) : null;
}

export async function upsertEmsStationInDb(
  station: EmsStation,
  createOnly = false
): Promise<EmsStation> {
  await ensureEmsStationsSeeded();
  const now = new Date();
  const normalizedDutyHours =
    station.dutyHours?.trim() ||
    (station.is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น. (เวลาทำการ)');
  try {
    if (createOnly) {
      await withDbRetry(() =>
        db.insert(emsStations).values({
          id: station.id,
          stationCode: station.stationCode,
          stationName: station.stationName,
          unitLevel: station.unitLevel,
          districtId: station.districtId,
          subdistrictId: station.subdistrictId || '',
          agencyName: station.agencyName,
          addressDetail: station.addressDetail,
          contactPhone: station.contactPhone,
          radioChannel: station.radioChannel,
          vehicleCount: station.vehicleCount,
          lat: station.lat,
          lng: station.lng,
          status: station.status,
          is24Hours: station.is24Hours,
          dutyHours: normalizedDutyHours,
          hasAed: Boolean(station.hasAed),
          notes: station.notes,
          updatedAt: now,
        })
      );
    } else {
      await withDbRetry(() =>
        db
          .insert(emsStations)
          .values({
            id: station.id,
            stationCode: station.stationCode,
            stationName: station.stationName,
            unitLevel: station.unitLevel,
            districtId: station.districtId,
            subdistrictId: station.subdistrictId || '',
            agencyName: station.agencyName,
            addressDetail: station.addressDetail,
            contactPhone: station.contactPhone,
            radioChannel: station.radioChannel,
            vehicleCount: station.vehicleCount,
            lat: station.lat,
            lng: station.lng,
            status: station.status,
            is24Hours: station.is24Hours,
            dutyHours: normalizedDutyHours,
            hasAed: Boolean(station.hasAed),
            notes: station.notes,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: emsStations.id,
            set: {
              stationCode: station.stationCode,
              stationName: station.stationName,
              unitLevel: station.unitLevel,
              districtId: station.districtId,
              subdistrictId: station.subdistrictId || '',
              agencyName: station.agencyName,
              addressDetail: station.addressDetail,
              contactPhone: station.contactPhone,
              radioChannel: station.radioChannel,
              vehicleCount: station.vehicleCount,
              lat: station.lat,
              lng: station.lng,
              status: station.status,
              is24Hours: station.is24Hours,
              dutyHours: normalizedDutyHours,
              hasAed: Boolean(station.hasAed),
              notes: station.notes,
              updatedAt: now,
            },
          })
      );
    }
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      const msg = String((error as { message?: string }).message || '').toLowerCase();
      if (msg.includes('station_code')) {
        throw new DuplicateEmsStationCodeError(station.stationCode);
      }
      throw new DuplicateEmsStationIdError(station.id);
    }
    throw error;
  }

  invalidateEmsReadCaches();
  return {
    ...station,
    updatedAt: now.toISOString(),
  };
}

export async function deleteEmsStationInDb(stationId: string): Promise<boolean> {
  await ensureEmsStationsSeeded();
  const deleted = await withDbRetry(() =>
    db.delete(emsStations).where(eq(emsStations.id, stationId)).returning({ id: emsStations.id })
  );
  invalidateEmsReadCaches();
  return deleted.length > 0;
}

function mapPendingEmsRow(
  r: typeof pendingEmsSubmissions.$inferSelect
): PendingEmsSubmission {
  return {
    id: r.id,
    stationCode: r.stationCode,
    stationName: r.stationName,
    unitLevel: (r.unitLevel as EmsUnitLevel) || 'BLS',
    districtId: r.districtId as DistrictId,
    subdistrictId: r.subdistrictId,
    agencyName: r.agencyName,
    addressDetail: r.addressDetail,
    contactPhone: r.contactPhone,
    radioChannel: r.radioChannel,
    vehicleCount: r.vehicleCount,
    lat: r.lat,
    lng: r.lng,
    requestedStatus: (r.requestedStatus as EmsUnitStatus) || 'ready',
    is24Hours: Boolean(r.is24Hours),
    dutyHours:
      r.dutyHours?.trim() ||
      (r.is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น. (เวลาทำการ)'),
    hasAed: Boolean(r.hasAed),
    notes: r.notes,
    submittedByRole: r.submittedByRole,
    submittedByUid: r.submittedByUid,
    approvalStatus: (r.approvalStatus as PendingEmsApprovalStatus) || 'pending',
    reviewNote: r.reviewNote,
    reviewedByRole: r.reviewedByRole,
    approvedStationId: r.approvedStationId,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
  };
}

export async function createPendingEmsSubmissionInDb(input: {
  stationCode: string;
  stationName: string;
  unitLevel: EmsUnitLevel;
  districtId: DistrictId;
  subdistrictId: string;
  agencyName: string;
  addressDetail: string;
  contactPhone: string;
  radioChannel: string;
  vehicleCount: number;
  lat: number;
  lng: number;
  requestedStatus: EmsUnitStatus;
  is24Hours: boolean;
  dutyHours: string;
  hasAed: boolean;
  notes: string;
  submittedByRole: string;
  submittedByUid: string;
}): Promise<PendingEmsSubmission> {
  await ensureEmsStationsSeeded();
  const id = `pems-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();
  const normalizedDutyHours =
    input.dutyHours?.trim() ||
    (input.is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น. (เวลาทำการ)');

  const rows = await withDbRetry(() =>
    db
      .insert(pendingEmsSubmissions)
      .values({
        id,
        stationCode: input.stationCode,
        stationName: input.stationName,
        unitLevel: input.unitLevel,
        districtId: input.districtId,
        subdistrictId: input.subdistrictId,
        agencyName: input.agencyName,
        addressDetail: input.addressDetail,
        contactPhone: input.contactPhone,
        radioChannel: input.radioChannel,
        vehicleCount: input.vehicleCount,
        lat: input.lat,
        lng: input.lng,
        requestedStatus: input.requestedStatus,
        is24Hours: input.is24Hours,
        dutyHours: normalizedDutyHours,
        hasAed: input.hasAed,
        notes: input.notes,
        submittedByRole: input.submittedByRole,
        submittedByUid: input.submittedByUid,
        approvalStatus: 'pending',
        reviewNote: '',
        reviewedByRole: '',
        reviewedByUid: '',
        approvedStationId: null,
        createdAt: now,
        reviewedAt: null,
      })
      .returning()
  );

  return mapPendingEmsRow(rows[0]);
}

export async function listPendingEmsSubmissionsFromDb(opts: {
  districtScope: DistrictId | 'all';
  submittedByUid?: string;
  isAdmin: boolean;
  limitCount?: number;
}): Promise<PendingEmsSubmission[]> {
  await ensureEmsStationsSeeded();
  const limitCount = opts.limitCount ?? 150;
  const baseQuery = db.select().from(pendingEmsSubmissions);

  const rows = await withDbRetry(() => {
    if (opts.isAdmin || opts.districtScope === 'all') {
      return baseQuery.orderBy(desc(pendingEmsSubmissions.createdAt)).limit(limitCount);
    }
    const condition = opts.submittedByUid
      ? or(
          eq(pendingEmsSubmissions.districtId, opts.districtScope),
          eq(pendingEmsSubmissions.submittedByUid, opts.submittedByUid)
        )
      : eq(pendingEmsSubmissions.districtId, opts.districtScope);
    return baseQuery
      .where(condition)
      .orderBy(desc(pendingEmsSubmissions.createdAt))
      .limit(limitCount);
  });

  const mapped = rows.map(mapPendingEmsRow);
  const rank: Record<PendingEmsApprovalStatus, number> = {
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

export async function approvePendingEmsSubmissionInDb(
  submissionId: string,
  actor: { roleName: string; uid: string },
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
  await ensureEmsStationsSeeded();
  const now = new Date();

  const txResult = await withDbRetry(() =>
    db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(pendingEmsSubmissions)
        .where(eq(pendingEmsSubmissions.id, submissionId))
        .limit(1);

      if (existingRows.length === 0) {
        throw new PendingEmsNotFoundError();
      }
      const row = existingRows[0];
      if (row.approvalStatus !== 'pending') {
        throw new PendingEmsAlreadyReviewedError();
      }

      const finalDistrictId = (overrides?.districtId ?? row.districtId) as DistrictId;
      const finalSubdistrictId = overrides?.subdistrictId ?? row.subdistrictId;
      const finalStationName = (overrides?.stationName ?? row.stationName).trim();
      const finalUnitLevel = (overrides?.unitLevel ?? row.unitLevel) as EmsUnitLevel;
      const finalAddressDetail = (overrides?.addressDetail ?? row.addressDetail).trim();
      const finalIs24Hours = overrides?.is24Hours ?? row.is24Hours;
      const finalHasAed = overrides?.hasAed ?? row.hasAed;
      const finalStatus = (overrides?.status ?? row.requestedStatus ?? 'ready') as EmsUnitStatus;
      const cleanReviewNote = (overrides?.reviewNote ?? '').trim().slice(0, 400);

      let finalStationCode = row.stationCode.trim();
      const existingStations = await tx
        .select({ stationCode: emsStations.stationCode })
        .from(emsStations);
      const existingCodeSet = new Set(existingStations.map((s) => s.stationCode));
      if (!finalStationCode || existingCodeSet.has(finalStationCode)) {
        let maxNum = 0;
        for (const item of existingStations) {
          const m = item.stationCode.match(/(\d+)$/);
          if (m) {
            const n = Number(m[1]);
            if (!Number.isNaN(n) && n > maxNum) maxNum = n;
          }
        }
        finalStationCode = `EMS-CPN-${String(maxNum + 1).padStart(3, '0')}`;
      }

      const newStationId = `ems-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const normalizedDutyHours =
        row.dutyHours?.trim() ||
        (finalIs24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น. (เวลาทำการ)');

      const [insertedStation] = await tx
        .insert(emsStations)
        .values({
          id: newStationId,
          stationCode: finalStationCode,
          stationName: finalStationName,
          unitLevel: finalUnitLevel,
          districtId: finalDistrictId,
          subdistrictId: finalSubdistrictId,
          agencyName: row.agencyName,
          addressDetail: finalAddressDetail,
          contactPhone: row.contactPhone || '1669',
          radioChannel: row.radioChannel || '',
          vehicleCount: row.vehicleCount || 1,
          lat: row.lat,
          lng: row.lng,
          status: finalStatus,
          is24Hours: finalIs24Hours,
          dutyHours: normalizedDutyHours,
          hasAed: finalHasAed,
          notes: row.notes || '',
          updatedAt: now,
        })
        .returning();

      const [updatedSubmission] = await tx
        .update(pendingEmsSubmissions)
        .set({
          stationCode: finalStationCode,
          districtId: finalDistrictId,
          subdistrictId: finalSubdistrictId,
          stationName: finalStationName,
          unitLevel: finalUnitLevel,
          addressDetail: finalAddressDetail,
          is24Hours: finalIs24Hours,
          hasAed: finalHasAed,
          approvalStatus: 'approved',
          reviewNote: cleanReviewNote,
          reviewedByRole: actor.roleName,
          reviewedByUid: actor.uid,
          approvedStationId: insertedStation.id,
          reviewedAt: now,
        })
        .where(
          and(
            eq(pendingEmsSubmissions.id, submissionId),
            eq(pendingEmsSubmissions.approvalStatus, 'pending')
          )
        )
        .returning();

      return { insertedStation, updatedSubmission };
    })
  );

  invalidateEmsReadCaches();
  return {
    submission: mapPendingEmsRow(txResult.updatedSubmission),
    station: mapEmsRow(txResult.insertedStation),
  };
}

export async function rejectPendingEmsSubmissionInDb(
  submissionId: string,
  actor: { roleName: string; uid: string },
  reviewNote: string
): Promise<PendingEmsSubmission> {
  await ensureEmsStationsSeeded();
  const now = new Date();
  const cleanNote = reviewNote.trim().slice(0, 400);

  const updated = await withDbRetry(() =>
    db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(pendingEmsSubmissions)
        .where(eq(pendingEmsSubmissions.id, submissionId))
        .limit(1);

      if (existingRows.length === 0) {
        throw new PendingEmsNotFoundError();
      }
      if (existingRows[0].approvalStatus !== 'pending') {
        throw new PendingEmsAlreadyReviewedError();
      }

      const [row] = await tx
        .update(pendingEmsSubmissions)
        .set({
          approvalStatus: 'rejected',
          reviewNote: cleanNote,
          reviewedByRole: actor.roleName,
          reviewedByUid: actor.uid,
          reviewedAt: now,
        })
        .where(
          and(
            eq(pendingEmsSubmissions.id, submissionId),
            eq(pendingEmsSubmissions.approvalStatus, 'pending')
          )
        )
        .returning();

      return row;
    })
  );

  return mapPendingEmsRow(updated);
}

