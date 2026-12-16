import type { DistrictId } from '../types/aed.ts';

export type SubdistrictRiskFactor =
  | 'highway_corridor'
  | 'coastal_tourism'
  | 'remote_rural'
  | 'urban_community';

export interface ChumphonSubdistrict {
  id: string;
  districtId: DistrictId;
  nameTh: string;
  centerLat: number;
  centerLng: number;
  riskFactors: SubdistrictRiskFactor[];
  keywords: string[];
}

export const RISK_FACTOR_LABELS: Record<SubdistrictRiskFactor, string> = {
  highway_corridor: 'แนวถนนสายหลัก (ทล.4 / ทล.41)',
  coastal_tourism: 'พื้นที่ชายฝั่ง / ท่าเรือ / ท่องเที่ยว',
  remote_rural: 'พื้นที่เกษตร / ภูเขา / ห่างไกล',
  urban_community: 'ชุมชนหนาแน่น / ตลาด / ศูนย์ราชการ',
};

/**
 * ฐานข้อมูลอ้างอิง 70 ตำบล ครอบคลุมทั้ง 8 อำเภอ จังหวัดชุมพร
 * ใช้สำหรับประเมินช่องว่างการเข้าถึงเครื่อง AED และจัดลำดับความเร่งด่วนในการติดตั้งเพิ่มเติม
 */
export const CHUMPHON_SUBDISTRICTS: ChumphonSubdistrict[] = [
  // 1. อำเภอเมืองชุมพร (17 ตำบล)
  {
    id: 'mueang-thataphao',
    districtId: 'mueang',
    nameTh: 'ตำบลท่าตะเภา',
    centerLat: 10.495,
    centerLng: 99.18,
    riskFactors: ['urban_community'],
    keywords: [
      'ท่าตะเภา',
      'โรงพยาบาลชุมพร',
      'โรงพยาบาลวิรัชศิลป์',
      'มูลนิธิชุมพร',
      'เทศบาลเมืองชุมพร',
      'ศูนย์รับแจ้งเหตุและสั่งการ 1669',
    ],
  },
  {
    id: 'mueang-paknam',
    districtId: 'mueang',
    nameTh: 'ตำบลปากน้ำ',
    centerLat: 10.44,
    centerLng: 99.26,
    riskFactors: ['coastal_tourism', 'urban_community'],
    keywords: ['ปากน้ำชุมพร', 'ปากน้ำ'],
  },
  {
    id: 'mueang-thayang',
    districtId: 'mueang',
    nameTh: 'ตำบลท่ายาง',
    centerLat: 10.465,
    centerLng: 99.22,
    riskFactors: ['urban_community'],
    keywords: ['ท่ายาง'],
  },
  {
    id: 'mueang-bangmak',
    districtId: 'mueang',
    nameTh: 'ตำบลบางหมาก',
    centerLat: 10.455,
    centerLng: 99.205,
    riskFactors: ['urban_community'],
    keywords: ['บางหมาก'],
  },
  {
    id: 'mueang-nathung',
    districtId: 'mueang',
    nameTh: 'ตำบลนาทุ่ง',
    centerLat: 10.52,
    centerLng: 99.205,
    riskFactors: ['coastal_tourism'],
    keywords: ['นาทุ่ง'],
  },
  {
    id: 'mueang-nachaang',
    districtId: 'mueang',
    nameTh: 'ตำบลนาชะอัง',
    centerLat: 10.515,
    centerLng: 99.175,
    riskFactors: ['urban_community', 'highway_corridor'],
    keywords: ['นาชะอัง'],
  },
  {
    id: 'mueang-takdaet',
    districtId: 'mueang',
    nameTh: 'ตำบลตากแดด',
    centerLat: 10.475,
    centerLng: 99.16,
    riskFactors: ['highway_corridor', 'urban_community'],
    keywords: ['ตากแดด'],
  },
  {
    id: 'mueang-bangluek',
    districtId: 'mueang',
    nameTh: 'ตำบลบางลึก',
    centerLat: 10.51,
    centerLng: 99.145,
    riskFactors: ['urban_community'],
    keywords: ['บางลึก'],
  },
  {
    id: 'mueang-hatphankrai',
    districtId: 'mueang',
    nameTh: 'ตำบลหาดพันไกร',
    centerLat: 10.55,
    centerLng: 99.12,
    riskFactors: ['remote_rural'],
    keywords: ['หาดพันไกร'],
  },
  {
    id: 'mueang-wangphai',
    districtId: 'mueang',
    nameTh: 'ตำบลวังไผ่',
    centerLat: 10.505,
    centerLng: 99.132,
    riskFactors: ['highway_corridor', 'urban_community'],
    keywords: ['วังไผ่', 'ปฐมพร', 'โรงพยาบาลธนบุรี'],
  },
  {
    id: 'mueang-wangmai',
    districtId: 'mueang',
    nameTh: 'ตำบลวังใหม่',
    centerLat: 10.445,
    centerLng: 99.12,
    riskFactors: ['remote_rural'],
    keywords: ['วังใหม่'],
  },
  {
    id: 'mueang-banna',
    districtId: 'mueang',
    nameTh: 'ตำบลบ้านนา',
    centerLat: 10.445,
    centerLng: 99.075,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['บ้านนา'],
  },
  {
    id: 'mueang-khunkrathing',
    districtId: 'mueang',
    nameTh: 'ตำบลขุนกระทิง',
    centerLat: 10.465,
    centerLng: 99.115,
    riskFactors: ['highway_corridor'],
    keywords: ['ขุนกระทิง'],
  },
  {
    id: 'mueang-thungkha',
    districtId: 'mueang',
    nameTh: 'ตำบลทุ่งคา',
    centerLat: 10.395,
    centerLng: 99.145,
    riskFactors: ['coastal_tourism'],
    keywords: ['ทุ่งคา'],
  },
  {
    id: 'mueang-wisainuea',
    districtId: 'mueang',
    nameTh: 'ตำบลวิสัยเหนือ',
    centerLat: 10.345,
    centerLng: 99.135,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['วิสัยเหนือ'],
  },
  {
    id: 'mueang-hatsairee',
    districtId: 'mueang',
    nameTh: 'ตำบลหาดทรายรี',
    centerLat: 10.395,
    centerLng: 99.28,
    riskFactors: ['coastal_tourism'],
    keywords: ['หาดทรายรี', 'ทุ่งมะขาม'],
  },
  {
    id: 'mueang-thamsing',
    districtId: 'mueang',
    nameTh: 'ตำบลถ้ำสิงห์',
    centerLat: 10.43,
    centerLng: 99.06,
    riskFactors: ['remote_rural'],
    keywords: ['ถ้ำสิงห์'],
  },

  // 2. อำเภอหลังสวน (13 ตำบล)
  {
    id: 'langsuan-langsuan',
    districtId: 'langsuan',
    nameTh: 'ตำบลหลังสวน',
    centerLat: 9.946,
    centerLng: 99.072,
    riskFactors: ['urban_community'],
    keywords: ['ต.หลังสวน', 'ตำบลหลังสวน'],
  },
  {
    id: 'langsuan-khanngoen',
    districtId: 'langsuan',
    nameTh: 'ตำบลขันเงิน',
    centerLat: 9.952,
    centerLng: 99.078,
    riskFactors: ['urban_community'],
    keywords: ['ขันเงิน'],
  },
  {
    id: 'langsuan-thamaphla',
    districtId: 'langsuan',
    nameTh: 'ตำบลท่ามะพลา',
    centerLat: 9.965,
    centerLng: 99.055,
    riskFactors: ['highway_corridor'],
    keywords: ['ท่ามะพลา'],
  },
  {
    id: 'langsuan-nakha',
    districtId: 'langsuan',
    nameTh: 'ตำบลนาขา',
    centerLat: 10.005,
    centerLng: 99.045,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['นาขา'],
  },
  {
    id: 'langsuan-naphaya',
    districtId: 'langsuan',
    nameTh: 'ตำบลนาพญา',
    centerLat: 9.92,
    centerLng: 99.115,
    riskFactors: ['coastal_tourism'],
    keywords: ['นาพญา'],
  },
  {
    id: 'langsuan-bangnamchuet',
    districtId: 'langsuan',
    nameTh: 'ตำบลบางน้ำจืด',
    centerLat: 9.975,
    centerLng: 99.14,
    riskFactors: ['coastal_tourism'],
    keywords: ['บางน้ำจืด'],
  },
  {
    id: 'langsuan-bangmaphrao',
    districtId: 'langsuan',
    nameTh: 'ตำบลบางมะพร้าว',
    centerLat: 9.94,
    centerLng: 99.135,
    riskFactors: ['coastal_tourism'],
    keywords: ['บางมะพร้าว'],
  },
  {
    id: 'langsuan-bankhuan',
    districtId: 'langsuan',
    nameTh: 'ตำบลบ้านควน',
    centerLat: 9.885,
    centerLng: 99.05,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['บ้านควน'],
  },
  {
    id: 'langsuan-paknam',
    districtId: 'langsuan',
    nameTh: 'ตำบลปากน้ำ',
    centerLat: 9.945,
    centerLng: 99.165,
    riskFactors: ['coastal_tourism', 'urban_community'],
    keywords: ['ปากน้ำหลังสวน', 'ปากน้ำ'],
  },
  {
    id: 'langsuan-phodaeng',
    districtId: 'langsuan',
    nameTh: 'ตำบลพ้อแดง',
    centerLat: 9.99,
    centerLng: 99.085,
    riskFactors: ['remote_rural'],
    keywords: ['พ้อแดง'],
  },
  {
    id: 'langsuan-wangtako',
    districtId: 'langsuan',
    nameTh: 'ตำบลวังตะกอ',
    centerLat: 9.972,
    centerLng: 99.064,
    riskFactors: ['highway_corridor', 'urban_community'],
    keywords: ['วังตะกอ', 'อวยชัย', 'โรงพยาบาลหลังสวน'],
  },
  {
    id: 'langsuan-hatyai',
    districtId: 'langsuan',
    nameTh: 'ตำบลหาดยาย',
    centerLat: 9.905,
    centerLng: 98.995,
    riskFactors: ['remote_rural'],
    keywords: ['หาดยาย'],
  },
  {
    id: 'langsuan-laemsai',
    districtId: 'langsuan',
    nameTh: 'ตำบลแหลมทราย',
    centerLat: 9.96,
    centerLng: 99.105,
    riskFactors: ['coastal_tourism'],
    keywords: ['แหลมทราย'],
  },

  // 3. อำเภอสวี (11 ตำบล)
  {
    id: 'sawi-napho',
    districtId: 'sawi',
    nameTh: 'ตำบลนาโพธิ์',
    centerLat: 10.232,
    centerLng: 99.096,
    riskFactors: ['urban_community', 'highway_corridor'],
    keywords: ['นาโพธิ์', 'โรงพยาบาลสวี'],
  },
  {
    id: 'sawi-sawi',
    districtId: 'sawi',
    nameTh: 'ตำบลสวี',
    centerLat: 10.215,
    centerLng: 99.13,
    riskFactors: ['urban_community'],
    keywords: ['ต.สวี', 'ตำบลสวี'],
  },
  {
    id: 'sawi-thungraya',
    districtId: 'sawi',
    nameTh: 'ตำบลทุ่งระยะ',
    centerLat: 10.175,
    centerLng: 99.08,
    riskFactors: ['highway_corridor'],
    keywords: ['ทุ่งระยะ'],
  },
  {
    id: 'sawi-thahin',
    districtId: 'sawi',
    nameTh: 'ตำบลท่าหิน',
    centerLat: 10.255,
    centerLng: 99.195,
    riskFactors: ['coastal_tourism'],
    keywords: ['ท่าหิน'],
  },
  {
    id: 'sawi-khron',
    districtId: 'sawi',
    nameTh: 'ตำบลครน',
    centerLat: 10.255,
    centerLng: 99.02,
    riskFactors: ['remote_rural'],
    keywords: ['ครน'],
  },
  {
    id: 'sawi-dansawi',
    districtId: 'sawi',
    nameTh: 'ตำบลด่านสวี',
    centerLat: 10.24,
    centerLng: 99.165,
    riskFactors: ['coastal_tourism'],
    keywords: ['ด่านสวี'],
  },
  {
    id: 'sawi-wisaitai',
    districtId: 'sawi',
    nameTh: 'ตำบลวิสัยใต้',
    centerLat: 10.305,
    centerLng: 99.12,
    riskFactors: ['highway_corridor'],
    keywords: ['วิสัยใต้'],
  },
  {
    id: 'sawi-nasak',
    districtId: 'sawi',
    nameTh: 'ตำบลนาสัก',
    centerLat: 10.27,
    centerLng: 98.95,
    riskFactors: ['remote_rural'],
    keywords: ['นาสัก'],
  },
  {
    id: 'sawi-khaothalu',
    districtId: 'sawi',
    nameTh: 'ตำบลเขาทะลุ',
    centerLat: 10.208,
    centerLng: 98.93,
    riskFactors: ['remote_rural'],
    keywords: ['เขาทะลุ'],
  },
  {
    id: 'sawi-khaokhai',
    districtId: 'sawi',
    nameTh: 'ตำบลเขาค่าย',
    centerLat: 10.135,
    centerLng: 98.95,
    riskFactors: ['remote_rural'],
    keywords: ['เขาค่าย'],
  },
  {
    id: 'sawi-pakphraek',
    districtId: 'sawi',
    nameTh: 'ตำบลปากแพรก',
    centerLat: 10.205,
    centerLng: 99.175,
    riskFactors: ['coastal_tourism'],
    keywords: ['ปากแพรก'],
  },

  // 4. อำเภอท่าแซะ (10 ตำบล)
  {
    id: 'thasae-thasae',
    districtId: 'thasae',
    nameTh: 'ตำบลท่าแซะ',
    centerLat: 10.666,
    centerLng: 99.17,
    riskFactors: ['urban_community', 'highway_corridor'],
    keywords: ['ต.ท่าแซะ', 'ตำบลท่าแซะ'],
  },
  {
    id: 'thasae-khuring',
    districtId: 'thasae',
    nameTh: 'ตำบลคุริง',
    centerLat: 10.625,
    centerLng: 99.125,
    riskFactors: ['remote_rural'],
    keywords: ['คุริง'],
  },
  {
    id: 'thasae-salui',
    districtId: 'thasae',
    nameTh: 'ตำบลสลุย',
    centerLat: 10.825,
    centerLng: 99.205,
    riskFactors: ['highway_corridor'],
    keywords: ['สลุย'],
  },
  {
    id: 'thasae-nakratam',
    districtId: 'thasae',
    nameTh: 'ตำบลนากระตาม',
    centerLat: 10.59,
    centerLng: 99.16,
    riskFactors: ['highway_corridor'],
    keywords: ['นากระตาม'],
  },
  {
    id: 'thasae-rapro',
    districtId: 'thasae',
    nameTh: 'ตำบลรับร่อ',
    centerLat: 10.785,
    centerLng: 99.06,
    riskFactors: ['remote_rural'],
    keywords: ['รับร่อ'],
  },
  {
    id: 'thasae-thakham',
    districtId: 'thasae',
    nameTh: 'ตำบลท่าข้าม',
    centerLat: 10.565,
    centerLng: 99.19,
    riskFactors: ['highway_corridor', 'urban_community'],
    keywords: ['ท่าข้าม'],
  },
  {
    id: 'thasae-hongcharoen',
    districtId: 'thasae',
    nameTh: 'ตำบลหงษ์เจริญ',
    centerLat: 10.782,
    centerLng: 99.188,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['หงษ์เจริญ'],
  },
  {
    id: 'thasae-hinkaeo',
    districtId: 'thasae',
    nameTh: 'ตำบลหินแก้ว',
    centerLat: 10.68,
    centerLng: 99.085,
    riskFactors: ['remote_rural'],
    keywords: ['หินแก้ว'],
  },
  {
    id: 'thasae-sapanan',
    districtId: 'thasae',
    nameTh: 'ตำบลทรัพย์อนันต์',
    centerLat: 10.7,
    centerLng: 99.208,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['ทรัพย์อนันต์', 'โรงพยาบาลท่าแซะ'],
  },
  {
    id: 'thasae-songphinong',
    districtId: 'thasae',
    nameTh: 'ตำบลสองพี่น้อง',
    centerLat: 10.895,
    centerLng: 99.195,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['สองพี่น้อง'],
  },

  // 5. อำเภอปะทิว (7 ตำบล)
  {
    id: 'pathio-bangson',
    districtId: 'pathio',
    nameTh: 'ตำบลบางสน',
    centerLat: 10.706,
    centerLng: 99.318,
    riskFactors: ['urban_community'],
    keywords: ['บางสน', 'โรงพยาบาลปะทิว'],
  },
  {
    id: 'pathio-chumkho',
    districtId: 'pathio',
    nameTh: 'ตำบลชุมโค',
    centerLat: 10.715,
    centerLng: 99.365,
    riskFactors: ['coastal_tourism', 'urban_community'],
    keywords: ['ชุมโค'],
  },
  {
    id: 'pathio-saphli',
    districtId: 'pathio',
    nameTh: 'ตำบลสะพลี',
    centerLat: 10.6,
    centerLng: 99.28,
    riskFactors: ['coastal_tourism'],
    keywords: ['สะพลี', 'ทุ่งวัวแล่น'],
  },
  {
    id: 'pathio-pakkhlong',
    districtId: 'pathio',
    nameTh: 'ตำบลปากคลอง',
    centerLat: 10.825,
    centerLng: 99.42,
    riskFactors: ['coastal_tourism', 'remote_rural'],
    keywords: ['ปากคลอง'],
  },
  {
    id: 'pathio-thalesap',
    districtId: 'pathio',
    nameTh: 'ตำบลทะเลทรัพย์',
    centerLat: 10.665,
    centerLng: 99.285,
    riskFactors: ['coastal_tourism'],
    keywords: ['ทะเลทรัพย์'],
  },
  {
    id: 'pathio-donyang',
    districtId: 'pathio',
    nameTh: 'ตำบลดอนยาง',
    centerLat: 10.858,
    centerLng: 99.342,
    riskFactors: ['highway_corridor', 'urban_community'],
    keywords: ['ดอนยาง', 'มาบอำมฤต', 'โรงพยาบาลมาบอำมฤต'],
  },
  {
    id: 'pathio-khaochairat',
    districtId: 'pathio',
    nameTh: 'ตำบลเขาไชยราช',
    centerLat: 10.89,
    centerLng: 99.36,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['เขาไชยราช'],
  },

  // 6. อำเภอทุ่งตะโก (4 ตำบล)
  {
    id: 'thungtako-thungtakhrai',
    districtId: 'thungtako',
    nameTh: 'ตำบลทุ่งตะไคร',
    centerLat: 10.118,
    centerLng: 99.082,
    riskFactors: ['urban_community', 'highway_corridor'],
    keywords: ['ทุ่งตะไคร', 'โรงพยาบาลทุ่งตะโก'],
  },
  {
    id: 'thungtako-paktako',
    districtId: 'thungtako',
    nameTh: 'ตำบลปากตะโก',
    centerLat: 10.105,
    centerLng: 99.155,
    riskFactors: ['coastal_tourism'],
    keywords: ['ปากตะโก'],
  },
  {
    id: 'thungtako-tako',
    districtId: 'thungtako',
    nameTh: 'ตำบลตะโก',
    centerLat: 10.085,
    centerLng: 99.045,
    riskFactors: ['highway_corridor'],
    keywords: ['ต.ตะโก', 'ตำบลตะโก'],
  },
  {
    id: 'thungtako-chongmaikaeo',
    districtId: 'thungtako',
    nameTh: 'ตำบลช่องไม้แก้ว',
    centerLat: 10.065,
    centerLng: 98.985,
    riskFactors: ['remote_rural'],
    keywords: ['ช่องไม้แก้ว'],
  },

  // 7. อำเภอละแม (4 ตำบล)
  {
    id: 'lamae-lamae',
    districtId: 'lamae',
    nameTh: 'ตำบลละแม',
    centerLat: 9.764,
    centerLng: 99.09,
    riskFactors: ['urban_community', 'coastal_tourism', 'highway_corridor'],
    keywords: ['ต.ละแม', 'ตำบลละแม', 'โรงพยาบาลละแม'],
  },
  {
    id: 'lamae-thungluang',
    districtId: 'lamae',
    nameTh: 'ตำบลทุ่งหลวง',
    centerLat: 9.755,
    centerLng: 99.045,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['ทุ่งหลวง'],
  },
  {
    id: 'lamae-suantaeng',
    districtId: 'lamae',
    nameTh: 'ตำบลสวนแตง',
    centerLat: 9.78,
    centerLng: 99.135,
    riskFactors: ['coastal_tourism'],
    keywords: ['สวนแตง'],
  },
  {
    id: 'lamae-thungkhawat',
    districtId: 'lamae',
    nameTh: 'ตำบลทุ่งคาวัด',
    centerLat: 9.715,
    centerLng: 99.075,
    riskFactors: ['highway_corridor', 'remote_rural'],
    keywords: ['ทุ่งคาวัด'],
  },

  // 8. อำเภอพะโต๊ะ (4 ตำบล)
  {
    id: 'phato-phato',
    districtId: 'phato',
    nameTh: 'ตำบลพะโต๊ะ',
    centerLat: 9.793,
    centerLng: 98.78,
    riskFactors: ['urban_community', 'remote_rural'],
    keywords: ['ต.พะโต๊ะ', 'ตำบลพะโต๊ะ', 'โรงพยาบาลพะโต๊ะ'],
  },
  {
    id: 'phato-paksong',
    districtId: 'phato',
    nameTh: 'ตำบลปากทรง',
    centerLat: 9.855,
    centerLng: 98.805,
    riskFactors: ['remote_rural'],
    keywords: ['ปากทรง'],
  },
  {
    id: 'phato-pangwan',
    districtId: 'phato',
    nameTh: 'ตำบลปังหวาน',
    centerLat: 9.77,
    centerLng: 98.855,
    riskFactors: ['remote_rural'],
    keywords: ['ปังหวาน'],
  },
  {
    id: 'phato-phrarak',
    districtId: 'phato',
    nameTh: 'ตำบลพระรักษ์',
    centerLat: 9.74,
    centerLng: 98.735,
    riskFactors: ['remote_rural'],
    keywords: ['พระรักษ์'],
  },
];

export const SUBDISTRICT_MAP: Record<string, ChumphonSubdistrict> = CHUMPHON_SUBDISTRICTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<string, ChumphonSubdistrict>
);

export function getSubdistrictsByDistrict(districtId: DistrictId): ChumphonSubdistrict[] {
  return CHUMPHON_SUBDISTRICTS.filter((s) => s.districtId === districtId);
}

export function inferNearestSubdistrict(
  lat: number,
  lng: number,
  districtId?: DistrictId
): ChumphonSubdistrict | null {
  const pool = districtId ? getSubdistrictsByDistrict(districtId) : CHUMPHON_SUBDISTRICTS;
  if (pool.length === 0) return null;
  let best = pool[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const s of pool) {
    const dLat = lat - s.centerLat;
    const dLng = lng - s.centerLng;
    const score = dLat * dLat + dLng * dLng;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

export function inferSubdistrictFromText(
  text: string,
  districtId: DistrictId
): ChumphonSubdistrict | null {
  const pool = getSubdistrictsByDistrict(districtId);
  if (pool.length === 0) return null;
  const normalized = text.toLowerCase();

  // Pass 1: explicit "ต.ชื่อตำบล" / "ตำบลชื่อตำบล" / "ตำบล ชื่อตำบล" takes highest priority
  for (const sub of pool) {
    const cleanName = sub.nameTh.replace(/^ตำบล/, '').toLowerCase();
    if (
      normalized.includes(`ต.${cleanName}`) ||
      normalized.includes(`ต. ${cleanName}`) ||
      normalized.includes(`ตำบล${cleanName}`) ||
      normalized.includes(`ตำบล ${cleanName}`)
    ) {
      return sub;
    }
  }

  // Pass 2: landmark / hospital / locality keywords
  for (const sub of pool) {
    if (sub.keywords.some((kw) => normalized.includes(kw.toLowerCase()))) {
      return sub;
    }
  }

  return null;
}

export function formatSubdistrictShortTag(subdistrict: ChumphonSubdistrict): string {
  return `ต.${subdistrict.nameTh.replace(/^ตำบล/, '')}`;
}

