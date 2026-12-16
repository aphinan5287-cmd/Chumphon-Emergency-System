import { CHUMPHON_DISTRICTS, haversineDistanceKm } from '../data/chumphonDistricts.ts';
import type { AedDevice, DistrictId, LocationCategory } from '../types/aed.ts';

export const CHUMPHON_SEARCH_BOUNDS = {
  south: 9.55,
  west: 98.55,
  north: 11.05,
  east: 99.55,
} as const;

export interface GoogleMapsDiscoveredPlace {
  placeId: string;
  displayName: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  types: string[];
  googleMapsUri: string | null;
  inferredDistrictId: DistrictId;
  inferredCategory: LocationCategory;
  withinChumphon: boolean;
}

export function isWithinChumphonPlaceBounds(lat: number, lng: number): boolean {
  return lat >= 9.4 && lat <= 11.2 && lng >= 98.4 && lng <= 99.6;
}

const DISTRICT_KEYWORDS: { id: DistrictId; patterns: string[] }[] = [
  { id: 'thasae', patterns: ['ท่าแซะ', 'tha sae', 'thasae'] },
  { id: 'pathio', patterns: ['ปะทิว', 'pathio', 'pa thio'] },
  { id: 'thungtako', patterns: ['ทุ่งตะโก', 'thung tako', 'thungtako'] },
  { id: 'langsuan', patterns: ['หลังสวน', 'lang suan', 'langsuan'] },
  { id: 'lamae', patterns: ['ละแม', 'lamae'] },
  { id: 'phato', patterns: ['พะโต๊ะ', 'phato', 'pha to'] },
  { id: 'sawi', patterns: ['สวี', 'sawi'] },
  {
    id: 'mueang',
    patterns: ['เมืองชุมพร', 'อ.เมือง', 'อำเภอเมือง', 'mueang chumphon'],
  },
];

export function inferDistrictIdFromPlace(
  displayName: string,
  formattedAddress: string,
  lat: number,
  lng: number
): DistrictId {
  const combined = `${displayName} ${formattedAddress}`.toLowerCase();

  for (const entry of DISTRICT_KEYWORDS) {
    if (entry.patterns.some((kw) => combined.includes(kw))) {
      return entry.id;
    }
  }

  let bestDistrict: DistrictId = 'mueang';
  let minDistance = Number.POSITIVE_INFINITY;
  for (const dist of CHUMPHON_DISTRICTS) {
    const d = haversineDistanceKm(lat, lng, dist.centerLat, dist.centerLng);
    if (d < minDistance) {
      minDistance = d;
      bestDistrict = dist.id;
    }
  }
  return bestDistrict;
}

export function inferLocationCategoryFromTypes(
  types: string[],
  displayName: string
): LocationCategory {
  const typeSet = new Set(types.map((t) => t.toLowerCase()));
  const text = displayName.toLowerCase();

  if (
    typeSet.has('hospital') ||
    typeSet.has('medical_clinic') ||
    typeSet.has('clinic') ||
    typeSet.has('doctor') ||
    typeSet.has('pharmacy') ||
    typeSet.has('health') ||
    text.includes('โรงพยาบาล') ||
    text.includes('รพ.') ||
    text.includes('รพ.สต') ||
    text.includes('สาธารณสุข') ||
    text.includes('คลินิก')
  ) {
    return 'โรงพยาบาล/สาธารณสุข';
  }

  if (
    typeSet.has('airport') ||
    typeSet.has('bus_station') ||
    typeSet.has('train_station') ||
    typeSet.has('transit_station') ||
    typeSet.has('ferry_terminal') ||
    text.includes('สถานี') ||
    text.includes('ขนส่ง') ||
    text.includes('ท่าอากาศยาน') ||
    text.includes('สนามบิน') ||
    text.includes('ท่าเรือ')
  ) {
    return 'สถานีขนส่ง/ท่าเรือ/สนามบิน';
  }

  if (
    typeSet.has('school') ||
    typeSet.has('university') ||
    typeSet.has('secondary_school') ||
    typeSet.has('primary_school') ||
    text.includes('โรงเรียน') ||
    text.includes('วิทยาลัย') ||
    text.includes('มหาวิทยาลัย')
  ) {
    return 'สถานศึกษา';
  }

  if (
    typeSet.has('shopping_mall') ||
    typeSet.has('supermarket') ||
    typeSet.has('market') ||
    typeSet.has('department_store') ||
    text.includes('ตลาด') ||
    text.includes('โลตัส') ||
    text.includes('บิ๊กซี') ||
    text.includes('แม็คโคร') ||
    text.includes('ศูนย์การค้า') ||
    text.includes('เซ็นทรัล')
  ) {
    return 'ตลาด/ศูนย์การค้า';
  }

  if (
    typeSet.has('tourist_attraction') ||
    typeSet.has('park') ||
    typeSet.has('national_park') ||
    typeSet.has('beach') ||
    typeSet.has('museum') ||
    text.includes('อุทยาน') ||
    text.includes('หาด') ||
    text.includes('อ่าว') ||
    text.includes('จุดชมวิว') ||
    text.includes('น้ำตก') ||
    text.includes('สวนสาธารณะ')
  ) {
    return 'แหล่งท่องเที่ยว/อุทยาน';
  }

  if (
    text.includes('มูลนิธิ') ||
    text.includes('สมาคม') ||
    text.includes('กู้ภัย') ||
    text.includes('กู้ชีพ') ||
    text.includes('อาสาสมัคร') ||
    text.includes('foundation') ||
    text.includes('association')
  ) {
    return 'มูลนิธิ/สมาคม';
  }

  return 'สถานที่ราชการ';
}

export function formatPlaceAddressDetail(formattedAddress: string): string {
  if (!formattedAddress) return '';
  return formattedAddress
    .replace(/,?\s*ประเทศไทย\s*$/i, '')
    .replace(/,?\s*Thailand\s*$/i, '')
    .trim();
}

export function buildGmpNoteTag(placeId: string): string {
  return `[GMP:${placeId}]`;
}

export function extractGmpPlaceIdFromNotes(notes: string): string | null {
  const match = notes.match(/\[GMP:([^\]]+)\]/);
  return match?.[1] || null;
}

export function findDuplicateDeviceForPlace(
  place: Pick<GoogleMapsDiscoveredPlace, 'placeId' | 'displayName' | 'lat' | 'lng'>,
  existingDevices: AedDevice[]
): AedDevice | null {
  const normalizedName = place.displayName.trim().toLowerCase();

  for (const dev of existingDevices) {
    const taggedId = extractGmpPlaceIdFromNotes(dev.notes || '');
    if (taggedId && taggedId === place.placeId) {
      return dev;
    }

    const distKm = haversineDistanceKm(place.lat, place.lng, dev.lat, dev.lng);
    if (distKm < 0.045) {
      return dev;
    }

    if (distKm < 0.12) {
      const devName = dev.locationName.trim().toLowerCase();
      if (
        devName === normalizedName ||
        (normalizedName.length >= 5 && devName.includes(normalizedName)) ||
        (devName.length >= 5 && normalizedName.includes(devName))
      ) {
        return dev;
      }
    }
  }

  return null;
}
