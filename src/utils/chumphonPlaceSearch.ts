import { CHUMPHON_DISTRICTS, DISTRICT_MAP } from '../data/chumphonDistricts';
import { CHUMPHON_SUBDISTRICTS } from '../data/chumphonSubdistricts';
import type { AedDevice, EmsStation } from '../types/aed';
import {
  type GoogleMapsDiscoveredPlace,
  inferDistrictIdFromPlace,
  inferLocationCategoryFromTypes,
  isWithinChumphonPlaceBounds,
} from './chumphonPlaceMatcher';

export type SearchableAedDevice = Pick<
  AedDevice,
  'id' | 'assetCode' | 'locationName' | 'addressDetail' | 'agencyName' | 'districtId' | 'lat' | 'lng'
>;

export interface LocalChumphonSearchEntry {
  id: string;
  sourceLabel: 'จุดจอด EMS' | 'จุดติดตั้ง AED' | 'สถานที่สำคัญ/ตำบล' | 'อำเภอ' | 'พิกัดจากลิงก์';
  displayName: string;
  secondaryText: string;
  place: GoogleMapsDiscoveredPlace;
}

function buildPlaceFromCoords(
  lat: number,
  lng: number,
  displayName: string,
  formattedAddress: string,
  placeId: string,
  types: string[] = []
): GoogleMapsDiscoveredPlace {
  const roundedLat = Number(lat.toFixed(5));
  const roundedLng = Number(lng.toFixed(5));
  return {
    placeId,
    displayName,
    formattedAddress,
    lat: roundedLat,
    lng: roundedLng,
    types,
    googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${roundedLat},${roundedLng}`,
    inferredDistrictId: inferDistrictIdFromPlace(
      displayName,
      formattedAddress,
      roundedLat,
      roundedLng
    ),
    inferredCategory: inferLocationCategoryFromTypes(types, displayName),
    withinChumphon: isWithinChumphonPlaceBounds(roundedLat, roundedLng),
  };
}

/**
 * Extracts latitude/longitude from raw coordinates ("10.4932, 99.1806")
 * or Google Maps URLs ("@.../@10.4932,99.1806,17z", "?q=10.4932,99.1806", "!3d10.4932!4d99.1806").
 */
export function parseGoogleMapsCoordinatesInput(rawInput: string): GoogleMapsDiscoveredPlace | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let lat: number | null = null;
  let lng: number | null = null;

  // 1. !3dLAT!4dLNG format in Google Maps place URLs
  const bangMatch = trimmed.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (bangMatch) {
    lat = Number(bangMatch[1]);
    lng = Number(bangMatch[2]);
  }

  // 2. @LAT,LNG format in Google Maps URLs
  if (lat === null || lng === null) {
    const atMatch = trimmed.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
    if (atMatch) {
      lat = Number(atMatch[1]);
      lng = Number(atMatch[2]);
    }
  }

  // 3. ?q=LAT,LNG or ?ll=LAT,LNG or query=LAT,LNG
  if (lat === null || lng === null) {
    const queryMatch = trimmed.match(/(?:[?&](?:q|query|ll)=)(-?\d{1,2}\.\d+)(?:%2C|,)\s*(-?\d{1,3}\.\d+)/i);
    if (queryMatch) {
      lat = Number(queryMatch[1]);
      lng = Number(queryMatch[2]);
    }
  }

  // 4. Plain "LAT, LNG" or "LAT LNG"
  if (lat === null || lng === null) {
    const plainMatch = trimmed.match(/^(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)$/);
    if (plainMatch) {
      lat = Number(plainMatch[1]);
      lng = Number(plainMatch[2]);
    }
  }

  if (
    lat === null ||
    lng === null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  let extractedName = '';
  const placePathMatch = trimmed.match(/\/maps\/place\/([^/@?]+)/i);
  if (placePathMatch?.[1]) {
    try {
      extractedName = decodeURIComponent(placePathMatch[1].replace(/\+/g, ' ')).trim();
    } catch {
      extractedName = '';
    }
  }

  const distId = inferDistrictIdFromPlace(extractedName, '', lat, lng);
  const distName = DISTRICT_MAP[distId]?.nameTh ?? 'จังหวัดชุมพร';
  const displayName = extractedName || `พิกัด Google Maps (${lat.toFixed(5)}, ${lng.toFixed(5)})`;

  return buildPlaceFromCoords(
    lat,
    lng,
    displayName,
    `${distName} จังหวัดชุมพร`,
    `coords-${lat.toFixed(5)}-${lng.toFixed(5)}`
  );
}

/**
 * Searches existing EMS stations, AED devices, 70 Chumphon subdistricts/landmarks, and 8 districts.
 * Used seamlessly when Google Places JS SDK is offline, quota-limited, or returns no matches.
 */
export function searchChumphonProvincialPlaces(
  rawQuery: string,
  devices: SearchableAedDevice[] = [],
  emsStations: EmsStation[] = [],
  maxResults = 12
): LocalChumphonSearchEntry[] {
  const parsedCoords = parseGoogleMapsCoordinatesInput(rawQuery);
  const results: LocalChumphonSearchEntry[] = [];

  if (parsedCoords) {
    results.push({
      id: parsedCoords.placeId,
      sourceLabel: 'พิกัดจากลิงก์',
      displayName: parsedCoords.displayName,
      secondaryText: `${parsedCoords.lat.toFixed(5)}, ${parsedCoords.lng.toFixed(5)} · ${parsedCoords.formattedAddress}`,
      place: parsedCoords,
    });
  }

  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    // Provide immediate quick-pick provincial districts & EMS highlights when empty/focused
    for (const dist of CHUMPHON_DISTRICTS) {
      results.push({
        id: `dist-${dist.id}`,
        sourceLabel: 'อำเภอ',
        displayName: dist.nameTh,
        secondaryText: `ศูนย์กลาง${dist.nameTh} จ.ชุมพร (${dist.centerLat.toFixed(4)}, ${dist.centerLng.toFixed(4)})`,
        place: buildPlaceFromCoords(
          dist.centerLat,
          dist.centerLng,
          dist.nameTh,
          `${dist.nameTh} จังหวัดชุมพร`,
          `dist-${dist.id}`
        ),
      });
    }
    return results.slice(0, maxResults);
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: { score: number; entry: LocalChumphonSearchEntry }[] = [];

  const scoreText = (primary: string, extra: string): number => {
    const pLower = primary.toLowerCase();
    const allLower = `${primary} ${extra}`.toLowerCase();
    if (!tokens.every((t) => allLower.includes(t))) return 0;
    let score = 10;
    if (pLower.startsWith(q)) score += 40;
    else if (pLower.includes(q)) score += 25;
    return score;
  };

  for (const st of emsStations) {
    const distName = DISTRICT_MAP[st.districtId]?.nameTh ?? '';
    const s = scoreText(
      st.stationName,
      `${st.agencyName} ${st.addressDetail} ${distName} ${st.stationCode}`
    );
    if (s > 0) {
      scored.push({
        score: s + 8,
        entry: {
          id: `ems-${st.id}`,
          sourceLabel: 'จุดจอด EMS',
          displayName: st.stationName,
          secondaryText: `${st.agencyName} · ${distName}${st.addressDetail ? ` · ${st.addressDetail}` : ''}`,
          place: buildPlaceFromCoords(
            st.lat,
            st.lng,
            st.stationName,
            [st.addressDetail, distName, 'จังหวัดชุมพร'].filter(Boolean).join(' '),
            `ems-${st.id}`
          ),
        },
      });
    }
  }

  for (const dev of devices) {
    const distName = DISTRICT_MAP[dev.districtId]?.nameTh ?? '';
    const s = scoreText(
      dev.locationName,
      `${dev.agencyName} ${dev.addressDetail} ${distName} ${dev.assetCode}`
    );
    if (s > 0) {
      scored.push({
        score: s + 6,
        entry: {
          id: `aed-${dev.id}`,
          sourceLabel: 'จุดติดตั้ง AED',
          displayName: dev.locationName,
          secondaryText: `${dev.agencyName} · ${distName}${dev.addressDetail ? ` · ${dev.addressDetail}` : ''}`,
          place: buildPlaceFromCoords(
            dev.lat,
            dev.lng,
            dev.locationName,
            [dev.addressDetail, distName, 'จังหวัดชุมพร'].filter(Boolean).join(' '),
            `aed-${dev.id}`
          ),
        },
      });
    }
  }

  for (const sub of CHUMPHON_SUBDISTRICTS) {
    const distName = DISTRICT_MAP[sub.districtId]?.nameTh ?? '';
    const keywordMatches = sub.keywords.filter((kw) =>
      tokens.every((t) => `${kw} ${sub.nameTh} ${distName}`.toLowerCase().includes(t))
    );
    const primaryLabel =
      keywordMatches.length > 0 && !sub.nameTh.toLowerCase().includes(q)
        ? `${keywordMatches[0]} (${sub.nameTh})`
        : `${sub.nameTh} ${distName}`;
    const s = scoreText(primaryLabel, `${sub.nameTh} ${distName} ${sub.keywords.join(' ')}`);
    if (s > 0) {
      scored.push({
        score: s + (keywordMatches.length > 0 ? 5 : 0),
        entry: {
          id: `sub-${sub.id}`,
          sourceLabel: 'สถานที่สำคัญ/ตำบล',
          displayName: primaryLabel,
          secondaryText: `${sub.nameTh} ${distName} จังหวัดชุมพร (${sub.centerLat.toFixed(4)}, ${sub.centerLng.toFixed(4)})`,
          place: buildPlaceFromCoords(
            sub.centerLat,
            sub.centerLng,
            primaryLabel,
            `${sub.nameTh} ${distName} จังหวัดชุมพร`,
            `sub-${sub.id}`
          ),
        },
      });
    }
  }

  for (const dist of CHUMPHON_DISTRICTS) {
    const s = scoreText(dist.nameTh, `${dist.nameEn} อำเภอ ชุมพร`);
    if (s > 0) {
      scored.push({
        score: s + 4,
        entry: {
          id: `dist-${dist.id}`,
          sourceLabel: 'อำเภอ',
          displayName: dist.nameTh,
          secondaryText: `${dist.nameTh} (${dist.nameEn}) จังหวัดชุมพร`,
          place: buildPlaceFromCoords(
            dist.centerLat,
            dist.centerLng,
            dist.nameTh,
            `${dist.nameTh} จังหวัดชุมพร`,
            `dist-${dist.id}`
          ),
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const seenNames = new Set(results.map((r) => r.displayName.toLowerCase()));
  for (const item of scored) {
    const key = item.entry.displayName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    results.push(item.entry);
    if (results.length >= maxResults) break;
  }

  return results;
}
