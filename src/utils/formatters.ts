import type { AedStatus, InspectionResult } from '../types/aed.ts';

export const STATUS_LABELS: Record<AedStatus, string> = {
  ready: 'พร้อมใช้งาน',
  warning: 'รอตรวจสอบ / ใกล้หมดอายุ',
  out_of_service: 'ชำรุด / งดใช้งาน',
};

export const INSPECTION_RESULT_LABELS: Record<InspectionResult, string> = {
  normal: 'ปกติ (พร้อมใช้งาน)',
  needs_attention: 'พบข้อสังเกต / ใกล้หมดอายุ',
  failed: 'ไม่พร้อมใช้งาน / ชำรุด',
};

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export function formatThaiDate(dateStr: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(monthIdx) || isNaN(day) || monthIdx < 0 || monthIdx > 11) {
    return dateStr;
  }
  const buddhistYear = year + 543;
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]} ${buddhistYear}`;
}

export function formatThaiDateTime(isoStr: string): string {
  if (!isoStr) return '-';
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return isoStr;
  const bangkok = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const year = bangkok.getUTCFullYear() + 543;
  const month = THAI_MONTHS_SHORT[bangkok.getUTCMonth()] || '';
  const day = bangkok.getUTCDate();
  const hh = String(bangkok.getUTCHours()).padStart(2, '0');
  const mm = String(bangkok.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year} ${hh}:${mm} น.`;
}

export function getTodayIso(): string {
  const now = new Date();
  const bangkok = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bangkok.toISOString().slice(0, 10);
}

export function daysUntil(dateStr: string, referenceDate?: string): number {
  const refDate = referenceDate || getTodayIso();
  const target = new Date(dateStr.split('T')[0] + 'T00:00:00Z').getTime();
  const ref = new Date(refDate + 'T00:00:00Z').getTime();
  if (Number.isNaN(target) || Number.isNaN(ref)) return 0;
  return Math.round((target - ref) / (1000 * 60 * 60 * 24));
}

export function daysSince(dateStr: string, referenceDate?: string): number {
  return -daysUntil(dateStr, referenceDate);
}
