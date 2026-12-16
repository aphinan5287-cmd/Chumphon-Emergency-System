import * as XLSX from 'xlsx';
import { CHUMPHON_DISTRICTS, DISTRICT_MAP } from '../data/chumphonDistricts';
import type { AedDevice, AedInspection, EmsStation } from '../types/aed';
import { analyzeProvincialAedCoverage, URGENCY_TIER_META } from './aedCoverageAnalysis';
import {
  formatThaiDate,
  formatThaiDateTime,
  getTodayIso,
  INSPECTION_RESULT_LABELS,
  STATUS_LABELS,
} from './formatters';

function formatExpiryForExcel(raw?: string): string {
  if (!raw || raw >= '2090-01-01') return 'ยังไม่ระบุ';
  return formatThaiDate(raw);
}

function buildAutoColWidths(rows: (string | number)[][]): { wch: number }[] {
  if (rows.length === 0) return [];
  const colCount = rows[0].length;
  const widths: { wch: number }[] = [];
  for (let c = 0; c < colCount; c++) {
    let maxLen = 10;
    for (let r = 0; r < rows.length; r++) {
      const val = String(rows[r]?.[c] ?? '');
      const len = val.length;
      if (len > maxLen) maxLen = len;
    }
    widths.push({ wch: Math.min(48, maxLen + 4) });
  }
  return widths;
}

function downloadWorkbook(wb: XLSX.WorkBook, filename: string): void {
  const wbArray = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([wbArray], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const EMS_LEVEL_LABELS: Record<EmsStation['unitLevel'], string> = {
  ALS: 'ALS (ขั้นสูง)',
  BLS: 'BLS (พื้นฐาน)',
  FR: 'FR (กู้ชีพ/มูลนิธิ)',
  BOAT: 'BOAT (ทางน้ำ/ชายฝั่ง)',
};

const EMS_STATUS_LABELS: Record<EmsStation['status'], string> = {
  ready: 'พร้อมออกเหตุ',
  on_mission: 'ไม่พร้อม / ปฏิบัติภารกิจ',
  off_duty: 'หยุดปฏิบัติหน้าที่',
  maintenance: 'ซ่อมบำรุง / พักรถ',
};

function appendDevicesSheets(wb: XLSX.WorkBook, devices: AedDevice[]): void {
  const headers = [
    'ลำดับ',
    'รหัสเครื่อง',
    'อำเภอ',
    'สถานที่ติดตั้ง',
    'รายละเอียดที่ตั้ง',
    'หน่วยงานผู้รับผิดชอบ',
    'สถานะ',
    'เวลาเข้าถึง',
    'ละติจูด (Lat)',
    'ลองจิจูด (Lng)',
    'วันหมดอายุแบตเตอรี่',
    'วันหมดอายุแผ่นนำไฟฟ้า',
    'วันที่ตรวจล่าสุด',
    'หมายเหตุ',
  ];

  const dataRows = devices.map((d, idx) => [
    idx + 1,
    d.assetCode || '-',
    DISTRICT_MAP[d.districtId]?.nameTh || d.districtId,
    d.locationName,
    d.addressDetail || '-',
    d.agencyName,
    STATUS_LABELS[d.status],
    d.is24Hours ? 'เปิดใช้งาน 24 ชม.' : 'ตามเวลาทำการ',
    Number(d.lat.toFixed(5)),
    Number(d.lng.toFixed(5)),
    formatExpiryForExcel(d.batteryExpiry),
    formatExpiryForExcel(d.padExpiry),
    formatThaiDate(d.lastInspectionDate),
    d.notes || '-',
  ]);

  const sheetData = [headers, ...dataRows];
  const wsDevices = XLSX.utils.aoa_to_sheet(sheetData);
  wsDevices['!cols'] = buildAutoColWidths(sheetData);
  XLSX.utils.book_append_sheet(wb, wsDevices, 'ทะเบียนเครื่อง AED');

  const summaryHeaders = [
    'อำเภอ',
    'รหัสอำเภอ',
    'จำนวนทั้งหมด (เครื่อง)',
    'พร้อมใช้งาน',
    'รอตรวจสอบ / ใกล้หมดอายุ',
    'ชำรุด / งดใช้งาน',
    'ความพร้อมใช้งาน (%)',
  ];

  const summaryRows = CHUMPHON_DISTRICTS.map((dist) => {
    const list = devices.filter((d) => d.districtId === dist.id);
    const ready = list.filter((d) => d.status === 'ready').length;
    const warning = list.filter((d) => d.status === 'warning').length;
    const out = list.filter((d) => d.status === 'out_of_service').length;
    const pct = list.length > 0 ? Math.round((ready / list.length) * 100) : 0;
    return [dist.nameTh, dist.code, list.length, ready, warning, out, pct];
  });

  const totalAll = devices.length;
  const totalReady = devices.filter((d) => d.status === 'ready').length;
  const totalWarning = devices.filter((d) => d.status === 'warning').length;
  const totalOut = devices.filter((d) => d.status === 'out_of_service').length;
  const totalPct = totalAll > 0 ? Math.round((totalReady / totalAll) * 100) : 0;
  summaryRows.push([
    'รวมทั้งจังหวัดชุมพร',
    '-',
    totalAll,
    totalReady,
    totalWarning,
    totalOut,
    totalPct,
  ]);

  const summaryData = [summaryHeaders, ...summaryRows];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  wsSummary['!cols'] = buildAutoColWidths(summaryData);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'สรุปรายอำเภอ');
}

function appendInspectionsSheet(wb: XLSX.WorkBook, logs: AedInspection[]): void {
  const headers = [
    'ลำดับ',
    'วันที่และเวลาตรวจสอบ',
    'สถานที่ติดตั้ง',
    'อำเภอ',
    'ผู้ตรวจ / หน่วยงาน',
    'แบตเตอรี่',
    'แผ่นนำไฟฟ้า',
    'ไฟแสดงสถานะ',
    'ตู้เก็บเครื่อง',
    'ผลการตรวจ',
    'หมายเหตุ',
  ];

  const dataRows = logs.map((l, idx) => [
    idx + 1,
    formatThaiDateTime(l.inspectedAt),
    l.deviceLocation,
    DISTRICT_MAP[l.districtId]?.nameTh || l.districtId,
    l.inspectorRole,
    l.batteryOk ? 'ปกติ' : 'ผิดปกติ',
    l.padsOk ? 'ปกติ' : 'ผิดปกติ',
    l.statusLightOk ? 'ปกติ' : 'ผิดปกติ',
    l.cabinetAlarmOk ? 'ปกติ' : 'ผิดปกติ',
    INSPECTION_RESULT_LABELS[l.result] || l.result,
    l.notes || '-',
  ]);

  const sheetData = [headers, ...dataRows];
  const wsLogs = XLSX.utils.aoa_to_sheet(sheetData);
  wsLogs['!cols'] = buildAutoColWidths(sheetData);
  XLSX.utils.book_append_sheet(wb, wsLogs, 'ประวัติการตรวจสอบ');
}

function appendEmsStationsSheets(wb: XLSX.WorkBook, stations: EmsStation[]): void {
  const headers = [
    'ลำดับ',
    'รหัสหน่วย',
    'ชื่อจุดจอดรถพยาบาล / หน่วยกู้ชีพ',
    'ระดับหน่วย',
    'อำเภอ',
    'หน่วยงานต้นสังกัด',
    'ที่ตั้ง / จุดสแตนด์บาย',
    'หมายเลขติดต่อ',
    'ความถี่วิทยุ',
    'จำนวนรถ/เรือ (คัน)',
    'เครื่อง AED ประจำจุด (+AED)',
    'สถานะพร้อมออกเหตุ',
    'เวลาปฏิบัติหน้าที่',
    'ละติจูด (Lat)',
    'ลองจิจูด (Lng)',
    'หมายเหตุ',
  ];

  const rows = stations.map((s, idx) => [
    idx + 1,
    s.stationCode,
    s.stationName,
    EMS_LEVEL_LABELS[s.unitLevel] || s.unitLevel,
    DISTRICT_MAP[s.districtId]?.nameTh || s.districtId,
    s.agencyName,
    s.addressDetail || '-',
    s.contactPhone || '1669',
    s.radioChannel || '-',
    s.vehicleCount,
    s.hasAed ? '+AED (มีเครื่อง AED)' : 'ไม่มี AED',
    EMS_STATUS_LABELS[s.status] || s.status,
    s.dutyHours?.trim() || (s.is24Hours ? '00:00–24:00 น. (24 ชั่วโมง)' : '08:30–16:30 น. (เฉพาะเวลาทำการ)'),
    Number(s.lat.toFixed(5)),
    Number(s.lng.toFixed(5)),
    s.notes || '-',
  ]);

  const sheetData = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = buildAutoColWidths(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'จุดจอดรถพยาบาล EMS');
}

function appendCoveragePrioritySheets(wb: XLSX.WorkBook, devices: AedDevice[]): void {
  const analysis = analyzeProvincialAedCoverage(devices);

  const subHeaders = [
    'ลำดับความเร่งด่วน',
    'ระดับความเร่งด่วน',
    'อำเภอ',
    'ตำบล',
    'คะแนนช่องว่าง (0-100)',
    'เครื่องทั้งหมดในตำบล',
    'พร้อมใช้',
    'พร้อมใช้ 24 ชม.',
    'รอตรวจ/ชำรุด',
    'ระยะห่างเครื่องพร้อมใช้ใกล้สุด (กม.)',
    'เวลาขับรถโดยประมาณ (นาที)',
    'จุดพร้อมใช้ที่ใกล้สุด',
    'ผลการประเมิน',
    'ข้อเสนอแนะ',
  ];

  const subRows = analysis.subdistricts.map((item, idx) => [
    idx + 1,
    URGENCY_TIER_META[item.urgencyTier].label,
    item.districtNameTh,
    item.subdistrict.nameTh,
    item.gapScore,
    item.totalDevices,
    item.readyDevices,
    item.ready24hDevices,
    item.warningDevices + item.outDevices,
    item.nearestReadyKm !== null ? Number(item.nearestReadyKm.toFixed(1)) : '-',
    item.estimatedDriveMin !== null ? item.estimatedDriveMin : '-',
    item.nearestReadyDevice?.locationName || '-',
    item.reasonSummary,
    item.recommendation,
  ]);

  const subSheetData = [subHeaders, ...subRows];
  const wsSub = XLSX.utils.aoa_to_sheet(subSheetData);
  wsSub['!cols'] = buildAutoColWidths(subSheetData);
  XLSX.utils.book_append_sheet(wb, wsSub, 'จัดอันดับ 70 ตำบล');

  const distHeaders = [
    'อันดับอำเภอ',
    'อำเภอ',
    'จำนวนตำบลทั้งหมด',
    'ระดับ 1 เร่งด่วนสูงสุด',
    'ระดับ 2 เร่งด่วนสูง',
    'ระดับ 3 ควรเสริมเพิ่ม',
    'ระดับ 4 ครอบคลุมดี',
    'AED พร้อมใช้ / ทั้งหมด',
    'เปิด 24 ชม.',
    'ระยะห่างเฉลี่ยถึงจุดพร้อมใช้ (กม.)',
    'ระยะห่างไกลสุดในอำเภอ (กม.)',
  ];

  const distRows = analysis.districts.map((d, idx) => [
    idx + 1,
    d.district.nameTh,
    d.subdistrictCount,
    d.criticalCount,
    d.highCount,
    d.moderateCount,
    d.adequateCount,
    `${d.readyDevices}/${d.totalDevices}`,
    d.ready24hDevices,
    d.avgNearestReadyKm,
    d.maxNearestReadyKm,
  ]);

  const distSheetData = [distHeaders, ...distRows];
  const wsDist = XLSX.utils.aoa_to_sheet(distSheetData);
  wsDist['!cols'] = buildAutoColWidths(distSheetData);
  XLSX.utils.book_append_sheet(wb, wsDist, 'ประเมินความเร่งด่วน 8 อำเภอ');
}

export function exportDevicesToExcel(
  devices: AedDevice[],
  filenamePrefix = 'chumphon-smart-aed-registry'
): void {
  const wb = XLSX.utils.book_new();
  appendDevicesSheets(wb, devices);
  downloadWorkbook(wb, `${filenamePrefix}-${getTodayIso()}.xlsx`);
}

export function exportInspectionsToExcel(
  logs: AedInspection[],
  filenamePrefix = 'chumphon-smart-aed-inspections'
): void {
  const wb = XLSX.utils.book_new();
  appendInspectionsSheet(wb, logs);
  downloadWorkbook(wb, `${filenamePrefix}-${getTodayIso()}.xlsx`);
}

export function exportEmsStationsToExcel(
  stations: EmsStation[],
  filenamePrefix = 'chumphon-ems-stations'
): void {
  const wb = XLSX.utils.book_new();
  appendEmsStationsSheets(wb, stations);
  downloadWorkbook(wb, `${filenamePrefix}-${getTodayIso()}.xlsx`);
}

export function exportCoveragePriorityToExcel(
  devices: AedDevice[],
  filenamePrefix = 'chumphon-aed-urgency-priority'
): void {
  const wb = XLSX.utils.book_new();
  appendCoveragePrioritySheets(wb, devices);
  downloadWorkbook(wb, `${filenamePrefix}-${getTodayIso()}.xlsx`);
}

export function exportAllReportsWorkbook(params: {
  devices: AedDevice[];
  inspections: AedInspection[];
  emsStations?: EmsStation[];
  includeEmsStations?: boolean;
  includeCoveragePriority?: boolean;
  filenamePrefix?: string;
}): void {
  const wb = XLSX.utils.book_new();
  appendDevicesSheets(wb, params.devices);
  appendInspectionsSheet(wb, params.inspections);
  if (params.includeEmsStations && params.emsStations && params.emsStations.length > 0) {
    appendEmsStationsSheets(wb, params.emsStations);
  }
  if (params.includeCoveragePriority) {
    appendCoveragePrioritySheets(wb, params.devices);
  }
  const prefix = params.filenamePrefix || 'chumphon-emergency-all-reports';
  downloadWorkbook(wb, `${prefix}-${getTodayIso()}.xlsx`);
}

