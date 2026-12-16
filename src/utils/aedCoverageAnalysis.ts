import {
  CHUMPHON_DISTRICTS,
  DISTRICT_MAP,
  estimateTravelTime,
  haversineDistanceKm,
} from '../data/chumphonDistricts.ts';
import {
  CHUMPHON_SUBDISTRICTS,
  type ChumphonSubdistrict,
  inferSubdistrictFromText,
  SUBDISTRICT_MAP,
} from '../data/chumphonSubdistricts.ts';
import type { AedDevice, DistrictId, DistrictInfo } from '../types/aed.ts';

export type CoverageUrgencyTier = 'critical' | 'high' | 'moderate' | 'adequate';

export interface SubdistrictCoverageReport {
  subdistrict: ChumphonSubdistrict;
  districtNameTh: string;
  totalDevices: number;
  readyDevices: number;
  ready24hDevices: number;
  warningDevices: number;
  outDevices: number;
  nearestReadyKm: number | null;
  nearestReady24hKm: number | null;
  estimatedDriveMin: number | null;
  nearestReadyDevice: AedDevice | null;
  urgencyTier: CoverageUrgencyTier;
  urgencyRankNumber: 1 | 2 | 3 | 4;
  gapScore: number;
  reasonSummary: string;
  recommendation: string;
}

export interface DistrictUrgencySummary {
  district: DistrictInfo;
  subdistrictCount: number;
  criticalCount: number;
  highCount: number;
  moderateCount: number;
  adequateCount: number;
  totalDevices: number;
  readyDevices: number;
  ready24hDevices: number;
  avgNearestReadyKm: number;
  maxNearestReadyKm: number;
  districtUrgencyScore: number;
  overallTier: CoverageUrgencyTier;
}

export interface ProvincialCoverageSummary {
  totalSubdistricts: number;
  tierCounts: Record<CoverageUrgencyTier, number>;
  subdistricts: SubdistrictCoverageReport[];
  districts: DistrictUrgencySummary[];
}

export const URGENCY_TIER_META: Record<
  CoverageUrgencyTier,
  {
    rank: 1 | 2 | 3 | 4;
    label: string;
    shortLabel: string;
    description: string;
    textClass: string;
    surfaceClass: string;
    barClass: string;
  }
> = {
  critical: {
    rank: 1,
    label: 'ระดับ 1 · เร่งด่วนสูงสุด',
    shortLabel: 'เร่งด่วนสูงสุด',
    description: 'ยังไม่มีเครื่อง AED พร้อมใช้ในตำบล และอยู่ห่างจุดที่ใกล้สุดเกินระยะปลอดภัย',
    textClass: 'text-rose-800',
    surfaceClass: 'bg-rose-50/70',
    barClass: 'bg-rose-600',
  },
  high: {
    rank: 2,
    label: 'ระดับ 2 · เร่งด่วนสูง',
    shortLabel: 'เร่งด่วนสูง',
    description: 'ไม่มีเครื่องพร้อมใช้ 24 ชม. ในตำบล หรือมีเฉพาะเครื่องเปิดตามเวลาทำการ/รอซ่อม',
    textClass: 'text-amber-800',
    surfaceClass: 'bg-amber-50/70',
    barClass: 'bg-amber-500',
  },
  moderate: {
    rank: 3,
    label: 'ระดับ 3 · ควรเสริมเพิ่ม',
    shortLabel: 'ควรเสริมเพิ่ม',
    description: 'มีเครื่องพร้อมใช้ในพื้นที่ใกล้เคียงแล้ว แต่ควรเพิ่มจุดบริการ 24 ชม. หรือเครื่องสำรอง',
    textClass: 'text-sky-800',
    surfaceClass: 'bg-sky-50/60',
    barClass: 'bg-sky-600',
  },
  adequate: {
    rank: 4,
    label: 'ระดับ 4 · ครอบคลุมเหมาะสม',
    shortLabel: 'ครอบคลุมดี',
    description: 'มีเครื่อง AED พร้อมใช้ 24 ชม. ในตำบล และไม่มีปัญหาชำรุดค้างซ่อม',
    textClass: 'text-emerald-800',
    surfaceClass: 'bg-emerald-50/60',
    barClass: 'bg-emerald-600',
  },
};

const SUBDISTRICTS_BY_DISTRICT = CHUMPHON_SUBDISTRICTS.reduce<Record<DistrictId, ChumphonSubdistrict[]>>(
  (acc, item) => {
    if (!acc[item.districtId]) {
      acc[item.districtId] = [];
    }
    acc[item.districtId].push(item);
    return acc;
  },
  {} as Record<DistrictId, ChumphonSubdistrict[]>
);

export function matchDeviceToSubdistrictId(device: AedDevice): string | null {
  if (device.subdistrictId && SUBDISTRICT_MAP[device.subdistrictId]?.districtId === device.districtId) {
    return device.subdistrictId;
  }

  const candidates = SUBDISTRICTS_BY_DISTRICT[device.districtId] || [];
  if (candidates.length === 0) return null;

  const text = `${device.addressDetail} ${device.locationName} ${device.notes}`;
  const textMatch = inferSubdistrictFromText(text, device.districtId);
  if (textMatch) {
    return textMatch.id;
  }

  // Fallback to geographically nearest subdistrict center inside the device's district
  let closest = candidates[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const sub of candidates) {
    const dist = haversineDistanceKm(device.lat, device.lng, sub.centerLat, sub.centerLng);
    if (dist < bestDist) {
      bestDist = dist;
      closest = sub;
    }
  }
  return closest.id;
}

/**
 * ประเมินความยาก-ง่ายในการเข้าถึงเครื่อง AED รายตำบลและรายอำเภอ (70 ตำบล 8 อำเภอ)
 * ใช้ข้อมูลจริงในฐานข้อมูลปัจจุบัน คำนวณฟรี 100% โดยไม่ใช้บริการ API เสียค่าใช้จ่าย
 */
export function analyzeProvincialAedCoverage(devices: AedDevice[]): ProvincialCoverageSummary {
  const devicesBySubdistrict = new Map<string, AedDevice[]>();
  for (const d of devices) {
    const subId = matchDeviceToSubdistrictId(d);
    if (!subId) continue;
    const list = devicesBySubdistrict.get(subId) || [];
    list.push(d);
    devicesBySubdistrict.set(subId, list);
  }

  const readyDevicesAll = devices.filter((d) => d.status === 'ready');
  const ready24hDevicesAll = readyDevicesAll.filter((d) => d.is24Hours);

  const subdistrictReports: SubdistrictCoverageReport[] = CHUMPHON_SUBDISTRICTS.map((sub) => {
    const localDevices = devicesBySubdistrict.get(sub.id) || [];
    const readyDevices = localDevices.filter((d) => d.status === 'ready').length;
    const ready24hDevices = localDevices.filter((d) => d.status === 'ready' && d.is24Hours).length;
    const warningDevices = localDevices.filter((d) => d.status === 'warning').length;
    const outDevices = localDevices.filter((d) => d.status === 'out_of_service').length;

    let nearestReadyKm: number | null = null;
    let nearestReadyDevice: AedDevice | null = null;
    for (const dev of readyDevicesAll) {
      const dist = haversineDistanceKm(sub.centerLat, sub.centerLng, dev.lat, dev.lng);
      if (nearestReadyKm === null || dist < nearestReadyKm) {
        nearestReadyKm = dist;
        nearestReadyDevice = dev;
      }
    }

    let nearestReady24hKm: number | null = null;
    for (const dev of ready24hDevicesAll) {
      const dist = haversineDistanceKm(sub.centerLat, sub.centerLng, dev.lat, dev.lng);
      if (nearestReady24hKm === null || dist < nearestReady24hKm) {
        nearestReady24hKm = dist;
      }
    }

    const estimatedDriveMin =
      nearestReadyKm !== null ? estimateTravelTime(nearestReadyKm * 1.25).driveMin : null;

    // Score calculation (0 = no gap, 100 = highest emergency access urgency)
    let gapScore = 0;
    if (readyDevices === 0) gapScore += 36;
    if (ready24hDevices === 0) gapScore += 22;
    if (outDevices > 0) gapScore += 10;
    else if (warningDevices > 0) gapScore += 6;

    const distFactor = nearestReadyKm ?? 25;
    gapScore += Math.min(26, Math.round(distFactor * 2.4));

    if (sub.riskFactors.includes('highway_corridor')) gapScore += 5;
    if (sub.riskFactors.includes('coastal_tourism')) gapScore += 4;
    if (sub.riskFactors.includes('remote_rural')) gapScore += 4;
    if (sub.riskFactors.includes('urban_community')) gapScore += 3;

    // If covered inside subdistrict with 24h ready device, cap gap score lower
    if (ready24hDevices > 0 && outDevices === 0 && (nearestReadyKm ?? 0) <= 3) {
      gapScore = Math.min(gapScore, 24);
    }
    gapScore = Math.max(0, Math.min(100, gapScore));

    // 4-tier urgency classification
    let urgencyTier: CoverageUrgencyTier;
    if (
      readyDevices === 0 &&
      (nearestReadyKm === null || nearestReadyKm > 5 || (nearestReady24hKm ?? 99) > 8)
    ) {
      urgencyTier = 'critical';
    } else if (
      ready24hDevices === 0 ||
      (nearestReadyKm !== null && nearestReadyKm > 3.5) ||
      (readyDevices === 0 && outDevices > 0)
    ) {
      urgencyTier = 'high';
    } else if (
      ready24hDevices === 0 ||
      warningDevices > 0 ||
      outDevices > 0 ||
      (nearestReady24hKm ?? 99) > 3.5 ||
      (readyDevices === 1 && sub.riskFactors.length >= 2)
    ) {
      urgencyTier = 'moderate';
    } else {
      urgencyTier = 'adequate';
    }

    // Build clear Thai rationale & recommendation
    let reasonSummary = '';
    let recommendation = '';
    const distText = nearestReadyKm !== null ? `${nearestReadyKm.toFixed(1)} กม.` : 'ไม่พบเครื่องพร้อมใช้';
    const timeText = estimatedDriveMin !== null ? ` (~${estimatedDriveMin} นาที)` : '';

    if (urgencyTier === 'critical') {
      reasonSummary = `ยังไม่มีเครื่องพร้อมใช้งานในตำบล · ห่างเครื่องพร้อมใช้ใกล้สุด ${distText}${timeText}`;
      recommendation =
        'เสนอติดตั้งตู้ AED สาธารณะแบบเข้าถึงได้ 24 ชม. เป็นลำดับแรก (เช่น รพ.สต. ตลาดชุมชน หรือจุดบริการประชาชนหลัก)';
    } else if (urgencyTier === 'high') {
      if (readyDevices > 0 && ready24hDevices === 0) {
        reasonSummary = `มีเครื่องพร้อมใช้ ${readyDevices} เครื่อง แต่เปิดเฉพาะเวลาทำการ (กลางคืน/วันหยุดยังไม่มีจุด 24 ชม.)`;
        recommendation =
          'ควรปรับจุดติดตั้งเป็นตู้ภายนอกอาคารที่เปิดได้ 24 ชม. หรือเสริมตู้สาธารณะ 24 ชม. เพิ่มเติม 1 จุด';
      } else if (outDevices > 0 && readyDevices === 0) {
        reasonSummary = `เครื่องในตำบลชำรุด/งดใช้งาน ${outDevices} เครื่อง · ต้องพึ่งจุดห่างออกไป ${distText}${timeText}`;
        recommendation =
          'เร่งซ่อมบำรุงเครื่องที่ชำรุดให้กลับมาพร้อมใช้งาน และพิจารณามีเครื่องสำรองในตำบล';
      } else {
        reasonSummary = `ยังไม่มีเครื่องพร้อมใช้ 24 ชม. ในตำบล · ห่างเครื่องใกล้สุด ${distText}${timeText}`;
        recommendation =
          'จัดลำดับติดตั้งเครื่อง AED 24 ชม. ในระยะต่อไป โดยเฉพาะจุดชุมชนหลักหรือทางแยกสำคัญ';
      }
    } else if (urgencyTier === 'moderate') {
      reasonSummary =
        outDevices > 0 || warningDevices > 0
          ? `มีเครื่องพร้อมใช้ ${readyDevices} เครื่อง แต่มีจุดรอตรวจ/ชำรุด ${warningDevices + outDevices} เครื่อง`
          : `มีเครื่องพร้อมใช้ในพื้นที่ใกล้เคียง (${distText}) แต่พื้นที่เสี่ยงหลายด้านควรมีจุดเสริม 24 ชม.`;
      recommendation =
        outDevices > 0 || warningDevices > 0
          ? 'ติดตามซ่อมบำรุง/เปลี่ยนแบตฯ-แผ่นนำไฟฟ้าให้พร้อมใช้ครบทุกจุด และเสริมจุดสำรองในโซนรอง'
          : 'พิจารณากระจายเครื่องเพิ่มในแหล่งท่องเที่ยวหรือชุมชนห่างจุดศูนย์กลางตำบล';
    } else {
      reasonSummary = `มีเครื่องพร้อมใช้งาน 24 ชม. ในตำบล (${ready24hDevices} เครื่อง · รวม ${totalDevicesLabel(localDevices.length)})`;
      recommendation = 'รักษามาตรฐานการตรวจเช็กรายเดือนและเตรียมพร้อมใช้งานต่อเนื่อง';
    }

    return {
      subdistrict: sub,
      districtNameTh: DISTRICT_MAP[sub.districtId]?.nameTh ?? sub.districtId,
      totalDevices: localDevices.length,
      readyDevices,
      ready24hDevices,
      warningDevices,
      outDevices,
      nearestReadyKm,
      nearestReady24hKm,
      estimatedDriveMin,
      nearestReadyDevice,
      urgencyTier,
      urgencyRankNumber: URGENCY_TIER_META[urgencyTier].rank,
      gapScore,
      reasonSummary,
      recommendation,
    };
  });

  // Sort subdistricts: Tier 1 -> Tier 2 -> Tier 3 -> Tier 4, then highest gapScore, then farthest nearestReadyKm
  subdistrictReports.sort((a, b) => {
    if (a.urgencyRankNumber !== b.urgencyRankNumber) {
      return a.urgencyRankNumber - b.urgencyRankNumber;
    }
    if (b.gapScore !== a.gapScore) {
      return b.gapScore - a.gapScore;
    }
    return (b.nearestReadyKm ?? 999) - (a.nearestReadyKm ?? 999);
  });

  const tierCounts: Record<CoverageUrgencyTier, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    adequate: 0,
  };
  for (const r of subdistrictReports) {
    tierCounts[r.urgencyTier] += 1;
  }

  const districtSummaries: DistrictUrgencySummary[] = CHUMPHON_DISTRICTS.map((dist) => {
    const subs = subdistrictReports.filter((r) => r.subdistrict.districtId === dist.id);
    const criticalCount = subs.filter((r) => r.urgencyTier === 'critical').length;
    const highCount = subs.filter((r) => r.urgencyTier === 'high').length;
    const moderateCount = subs.filter((r) => r.urgencyTier === 'moderate').length;
    const adequateCount = subs.filter((r) => r.urgencyTier === 'adequate').length;

    const totalDevices = subs.reduce((acc, s) => acc + s.totalDevices, 0);
    const readyDevices = subs.reduce((acc, s) => acc + s.readyDevices, 0);
    const ready24hDevices = subs.reduce((acc, s) => acc + s.ready24hDevices, 0);

    const distances = subs
      .map((s) => s.nearestReadyKm)
      .filter((v): v is number => v !== null);
    const avgNearestReadyKm =
      distances.length > 0
        ? Number((distances.reduce((sum, v) => sum + v, 0) / distances.length).toFixed(1))
        : 0;
    const maxNearestReadyKm =
      distances.length > 0 ? Number(Math.max(...distances).toFixed(1)) : 0;

    const avgGapScore =
      subs.length > 0
        ? Math.round(subs.reduce((sum, s) => sum + s.gapScore, 0) / subs.length)
        : 0;

    let overallTier: CoverageUrgencyTier = 'adequate';
    if (criticalCount >= Math.max(2, Math.ceil(subs.length * 0.35))) {
      overallTier = 'critical';
    } else if (criticalCount + highCount >= Math.ceil(subs.length * 0.5)) {
      overallTier = 'high';
    } else if (adequateCount < subs.length) {
      overallTier = 'moderate';
    }

    return {
      district: dist,
      subdistrictCount: subs.length,
      criticalCount,
      highCount,
      moderateCount,
      adequateCount,
      totalDevices,
      readyDevices,
      ready24hDevices,
      avgNearestReadyKm,
      maxNearestReadyKm,
      districtUrgencyScore: avgGapScore,
      overallTier,
    };
  }).sort((a, b) => {
    if (b.criticalCount !== a.criticalCount) return b.criticalCount - a.criticalCount;
    return b.districtUrgencyScore - a.districtUrgencyScore;
  });

  return {
    totalSubdistricts: subdistrictReports.length,
    tierCounts,
    subdistricts: subdistrictReports,
    districts: districtSummaries,
  };
}

function totalDevicesLabel(count: number): string {
  return count > 0 ? `ทั้งหมด ${count} เครื่อง` : 'ไม่มีเครื่องในพื้นที่';
}
