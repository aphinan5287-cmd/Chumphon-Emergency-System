import type { DistrictId, DistrictInfo } from '../types/aed.ts';

/**
 * 8 อำเภอของจังหวัดชุมพร เรียงลำดับตามโครงสร้างภูมิศาสตร์ (เหนือลงใต้)
 * พิกัดอ้างอิงภูมิศาสตร์จริงของจังหวัดชุมพร (Lat: 9.60°N - 11.02°N, Lng: 98.65°E - 99.50°E)
 */
export const CHUMPHON_DISTRICTS: DistrictInfo[] = [
  {
    id: 'thasae',
    code: '8602',
    nameTh: 'อำเภอท่าแซะ',
    nameEn: 'Tha Sae',
    centerLat: 10.665,
    centerLng: 99.172,
    labelX: 190,
    labelY: 132,
    svgPath:
      'M135,44 L225,52 L248,94 L236,154 L264,198 L220,214 L172,188 L148,142 L124,96 Z',
    areaSqKm: 1528,
  },
  {
    id: 'pathio',
    code: '8603',
    nameTh: 'อำเภอปะทิว',
    nameEn: 'Pathio',
    centerLat: 10.71,
    centerLng: 99.318,
    labelX: 295,
    labelY: 118,
    svgPath:
      'M225,52 L298,42 L338,76 L354,132 L332,174 L288,196 L264,198 L236,154 L248,94 Z',
    areaSqKm: 595,
  },
  {
    id: 'mueang',
    code: '8601',
    nameTh: 'อำเภอเมืองชุมพร',
    nameEn: 'Mueang Chumphon',
    centerLat: 10.493,
    centerLng: 99.18,
    labelX: 245,
    labelY: 256,
    svgPath:
      'M172,188 L220,214 L264,198 L288,196 L326,216 L312,272 L292,318 L244,322 L192,292 L162,246 Z',
    areaSqKm: 748,
  },
  {
    id: 'sawi',
    code: '8607',
    nameTh: 'อำเภอสวี',
    nameEn: 'Sawi',
    centerLat: 10.23,
    centerLng: 99.095,
    labelX: 222,
    labelY: 368,
    svgPath:
      'M162,246 L192,292 L244,322 L292,318 L302,366 L282,404 L218,412 L156,386 L138,322 Z',
    areaSqKm: 896,
  },
  {
    id: 'thungtako',
    code: '8608',
    nameTh: 'อำเภอทุ่งตะโก',
    nameEn: 'Thung Tako',
    centerLat: 10.112,
    centerLng: 99.075,
    labelX: 235,
    labelY: 444,
    svgPath:
      'M156,386 L218,412 L282,404 L298,438 L286,472 L214,478 L164,454 L144,418 Z',
    areaSqKm: 332,
  },
  {
    id: 'langsuan',
    code: '8604',
    nameTh: 'อำเภอหลังสวน',
    nameEn: 'Lang Suan',
    centerLat: 9.946,
    centerLng: 99.072,
    labelX: 238,
    labelY: 516,
    svgPath:
      'M164,454 L214,478 L286,472 L308,512 L296,554 L230,564 L178,538 L158,494 Z',
    areaSqKm: 937,
  },
  {
    id: 'phato',
    code: '8606',
    nameTh: 'อำเภอพะโต๊ะ',
    nameEn: 'Phato',
    centerLat: 9.795,
    centerLng: 98.782,
    labelX: 122,
    labelY: 544,
    svgPath:
      'M98,468 L144,418 L164,454 L158,494 L178,538 L166,598 L110,604 L76,554 L84,504 Z',
    areaSqKm: 804,
  },
  {
    id: 'lamae',
    code: '8605',
    nameTh: 'อำเภอละแม',
    nameEn: 'Lamae',
    centerLat: 9.766,
    centerLng: 99.092,
    labelX: 244,
    labelY: 604,
    svgPath:
      'M178,538 L230,564 L296,554 L306,598 L288,644 L216,646 L166,598 Z',
    areaSqKm: 268,
  },
];

export const DISTRICT_MAP: Record<DistrictId, DistrictInfo> = CHUMPHON_DISTRICTS.reduce(
  (acc, district) => {
    acc[district.id] = district;
    return acc;
  },
  {} as Record<DistrictId, DistrictInfo>
);

/**
 * แปลงพิกัดภูมิศาสตร์ (Lat/Lng) ของจังหวัดชุมพรเป็นตำแหน่งพิกัดบนแผนที่ SVG (ViewBox 420 x 700)
 */
export function projectLatLngToSvg(lat: number, lng: number): { x: number; y: number } {
  const minLat = 9.62;
  const maxLat = 10.92;
  const minLng = 98.66;
  const maxLng = 99.46;

  const clampedLat = Math.max(minLat, Math.min(maxLat, lat));
  const clampedLng = Math.max(minLng, Math.min(maxLng, lng));

  const x = 68 + ((clampedLng - minLng) / (maxLng - minLng)) * 288;
  const y = 640 - ((clampedLat - minLat) / (maxLat - minLat)) * 586;

  return { x, y };
}

/**
 * แปลงตำแหน่งคลิกบนแผนที่ SVG กลับเป็นพิกัดภูมิศาสตร์ (Lat/Lng) ของจังหวัดชุมพร
 */
export function unprojectSvgToLatLng(x: number, y: number): { lat: number; lng: number } {
  const minLat = 9.62;
  const maxLat = 10.92;
  const minLng = 98.66;
  const maxLng = 99.46;

  const normX = Math.max(0, Math.min(1, (x - 68) / 288));
  const normY = Math.max(0, Math.min(1, (640 - y) / 586));

  return {
    lat: Number((minLat + normY * (maxLat - minLat)).toFixed(4)),
    lng: Number((minLng + normX * (maxLng - minLng)).toFixed(4)),
  };
}

/**
 * คำนวณระยะทางจริงบนผิวโลก (กิโลเมตร) ด้วยสูตร Haversine
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return R * c;
}

export function formatDistanceTh(km: number): string {
  if (km < 1) {
    return `${Math.max(1, Math.round(km * 1000))} ม.`;
  }
  if (km < 10) {
    return `${km.toFixed(2)} กม.`;
  }
  return `${km.toFixed(1)} กม.`;
}

export function estimateTravelTime(roadKm: number): { driveMin: number; walkMin: number } {
  // ประมาณการขับรถ/รถพยาบาลเฉลี่ย ~48 กม./ชม. + เวลาออกตัว 1 นาที, เดินเท้า ~4.8 กม./ชม.
  const driveMin = Math.max(1, Math.round((roadKm / 48) * 60 + 1));
  const walkMin = Math.max(1, Math.round((roadKm / 4.8) * 60));
  return { driveMin, walkMin };
}

export function getCompassDirectionTh(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): string {
  const dLat = toLat - fromLat;
  const dLng = toLng - fromLng;
  if (Math.abs(dLat) < 0.0005 && Math.abs(dLng) < 0.0005) {
    return 'บริเวณเดียวกัน';
  }
  const angle = (Math.atan2(dLng, dLat) * 180) / Math.PI; // 0 = North, 90 = East
  const normalized = (angle + 360) % 360;
  const dirs = [
    'ทิศเหนือ',
    'ทิศตะวันออกเฉียงเหนือ',
    'ทิศตะวันออก',
    'ทิศตะวันออกเฉียงใต้',
    'ทิศใต้',
    'ทิศตะวันตกเฉียงใต้',
    'ทิศตะวันตก',
    'ทิศตะวันตกเฉียงเหนือ',
  ];
  return dirs[Math.round(normalized / 45) % 8];
}

/**
 * สร้างเส้นทางบนแผนที่ SVG ระหว่างผู้ค้นหาและเครื่อง AED โดยอิงแนวถนนสายหลัก ทล.4/ทล.41 เมื่อข้ามพื้นที่ไกล
 */
export function buildChumphonRouteSvg(
  from: { x: number; y: number },
  to: { x: number; y: number }
): { pathD: string; midX: number; midY: number; usesHighway: boolean } {
  const highwayPoints = [
    { x: 192, y: 46 },
    { x: 214, y: 145 },
    { x: 232, y: 250 },
    { x: 238, y: 345 },
    { x: 236, y: 445 },
    { x: 243, y: 545 },
    { x: 248, y: 645 },
  ];

  const getHighwayX = (y: number): number => {
    if (y <= highwayPoints[0].y) return highwayPoints[0].x;
    for (let i = 0; i < highwayPoints.length - 1; i++) {
      const p1 = highwayPoints[i];
      const p2 = highwayPoints[i + 1];
      if (y <= p2.y) {
        const t = (y - p1.y) / (p2.y - p1.y);
        return p1.x + t * (p2.x - p1.x);
      }
    }
    return highwayPoints[highwayPoints.length - 1].x;
  };

  const dy = Math.abs(to.y - from.y);
  const dx = Math.abs(to.x - from.x);

  // ถ้าเดินทางระยะไกลแนวเหนือ-ใต้ ใช้เส้นทางเชื่อมถนนเพชรเกษม / เอเชีย 41
  if (dy > 90) {
    const entryY = from.y;
    const entryX = getHighwayX(entryY);
    const exitY = to.y;
    const exitX = getHighwayX(exitY);

    const pts: { x: number; y: number }[] = [{ x: from.x, y: from.y }, { x: entryX, y: entryY }];

    const goingSouth = exitY > entryY;
    const corridorPts = highwayPoints
      .filter((p) => (goingSouth ? p.y > entryY + 12 && p.y < exitY - 12 : p.y < entryY - 12 && p.y > exitY + 12))
      .sort((a, b) => (goingSouth ? a.y - b.y : b.y - a.y));

    pts.push(...corridorPts, { x: exitX, y: exitY }, { x: to.x, y: to.y });

    const pathD = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const midIdx = Math.floor(pts.length / 2);
    const midPt = pts[midIdx];
    return { pathD, midX: midPt.x, midY: midPt.y, usesHighway: true };
  }

  // ระยะใกล้: เส้นโค้งนุ่มนวลตามเส้นทางท้องถิ่น
  const midRawX = (from.x + to.x) / 2;
  const midRawY = (from.y + to.y) / 2;
  const bendOffset = Math.min(18, Math.max(6, Math.hypot(dx, dy) * 0.16));
  const ctrlX = midRawX + (from.y <= to.y ? bendOffset : -bendOffset);
  const ctrlY = midRawY - bendOffset * 0.35;

  const midX = 0.25 * from.x + 0.5 * ctrlX + 0.25 * to.x;
  const midY = 0.25 * from.y + 0.5 * ctrlY + 0.25 * to.y;

  return {
    pathD: `M ${from.x.toFixed(1)},${from.y.toFixed(1)} Q ${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${to.x.toFixed(1)},${to.y.toFixed(1)}`,
    midX,
    midY,
    usesHighway: false,
  };
}
