import { eq, inArray } from 'drizzle-orm';
import { haversineDistanceKm } from '../data/chumphonDistricts.ts';
import type {
  DispatcherCandidateItem,
  DispatcherEmsCandidateItem,
  DispatcherOverviewDevice,
  DispatcherOverviewResponse,
  DispatcherSearchResponse,
  DistrictId,
  LocationCategory,
} from '../types/aed.ts';
import { listReadyEmsStationsDirectFromDb } from './emsData.ts';
import { db, withDbRetry } from './index.ts';
import { aedDevices, aedIssueReports } from './schema.ts';

function isWithinChumphonBounds(lat: number, lng: number): boolean {
  return lat >= 9.4 && lat <= 11.15 && lng >= 98.5 && lng <= 99.65;
}

async function fetchEligibleReadyAedsFromDb(): Promise<{
  totalReadyCount: number;
  excludedByOpenIssueCount: number;
  eligibleDevices: DispatcherOverviewDevice[];
}> {
  const [readyRows, openIssueRows] = await withDbRetry(() =>
    Promise.all([
      db
        .select({
          id: aedDevices.id,
          assetCode: aedDevices.assetCode,
          locationName: aedDevices.locationName,
          locationCategory: aedDevices.locationCategory,
          addressDetail: aedDevices.addressDetail,
          agencyName: aedDevices.agencyName,
          districtId: aedDevices.districtId,
          lat: aedDevices.lat,
          lng: aedDevices.lng,
          status: aedDevices.status,
          is24Hours: aedDevices.is24Hours,
          notes: aedDevices.notes,
        })
        .from(aedDevices)
        .where(eq(aedDevices.status, 'ready')),
      db
        .selectDistinct({ deviceId: aedIssueReports.deviceId })
        .from(aedIssueReports)
        .where(inArray(aedIssueReports.reviewStatus, ['pending', 'reviewed'])),
    ])
  );

  const openIssueDeviceIds = new Set(openIssueRows.map((row) => row.deviceId));
  let excludedByOpenIssueCount = 0;
  const eligibleDevices: DispatcherOverviewDevice[] = [];

  for (const row of readyRows) {
    if (openIssueDeviceIds.has(row.id)) {
      excludedByOpenIssueCount += 1;
      continue;
    }

    eligibleDevices.push({
      id: row.id,
      assetCode: row.assetCode,
      locationName: row.locationName,
      locationCategory: row.locationCategory as LocationCategory,
      addressDetail: row.addressDetail,
      agencyName: row.agencyName,
      districtId: row.districtId as DistrictId,
      lat: row.lat,
      lng: row.lng,
      status: 'ready',
      is24Hours: Boolean(row.is24Hours),
      notes: row.notes,
    });
  }

  return {
    totalReadyCount: readyRows.length,
    excludedByOpenIssueCount,
    eligibleDevices,
  };
}

/**
 * Lists all eligible ready AED devices and ready EMS standby stations across Chumphon province for the Dispatcher overview map.
 * Strictly read-only: no expiry checks, no A/B/C grouping, no logging.
 */
export async function listReadyAedsOverviewForDispatcherInDb(): Promise<DispatcherOverviewResponse> {
  const [{ totalReadyCount, excludedByOpenIssueCount, eligibleDevices }, emsStations] =
    await Promise.all([fetchEligibleReadyAedsFromDb(), listReadyEmsStationsDirectFromDb()]);

  return {
    fetchedAt: new Date().toISOString(),
    totalReadyCount,
    excludedByOpenIssueCount,
    devices: eligibleDevices,
    totalReadyEmsCount: emsStations.length,
    emsStations,
  };
}

/**
 * Queries ready AED devices & ready EMS ambulance standby units directly from Cloud SQL PostgreSQL
 * (bypassing read cache) and excludes any AED device with open citizen issue reports ('pending' or 'reviewed').
 *
 * Strictly read-only:
 * - No expiry date validation
 * - No A/B/C grouping
 * - No search history, audit log, or usage counter writes
 */
export async function searchReadyAedsForDispatcherInDb(params: {
  lat: number;
  lng: number;
  candidateLimit?: number;
}): Promise<DispatcherSearchResponse> {
  const limit = Math.min(Math.max(Math.floor(params.candidateLimit ?? 30), 3), 50);
  const [{ totalReadyCount, excludedByOpenIssueCount, eligibleDevices }, readyEmsStations] =
    await Promise.all([fetchEligibleReadyAedsFromDb(), listReadyEmsStationsDirectFromDb()]);

  const eligible: DispatcherCandidateItem[] = eligibleDevices.map((dev) => ({
    ...dev,
    straightKm: Number(haversineDistanceKm(params.lat, params.lng, dev.lat, dev.lng).toFixed(3)),
  }));
  eligible.sort((a, b) => a.straightKm - b.straightKm);

  const emsCandidates: DispatcherEmsCandidateItem[] = readyEmsStations.map((station) => ({
    ...station,
    straightKm: Number(
      haversineDistanceKm(params.lat, params.lng, station.lat, station.lng).toFixed(3)
    ),
  }));
  emsCandidates.sort((a, b) => a.straightKm - b.straightKm);

  return {
    searchedAt: new Date().toISOString(),
    outsideChumphonBounds: !isWithinChumphonBounds(params.lat, params.lng),
    totalReadyCount,
    excludedByOpenIssueCount,
    eligibleCount: eligible.length,
    candidates: eligible.slice(0, limit),
    eligibleEmsCount: emsCandidates.length,
    emsCandidates: emsCandidates.slice(0, limit),
  };
}
