import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { AedStatus, EmsUnitStatus, InspectionResult } from '../types/aed';
import { INSPECTION_RESULT_LABELS, STATUS_LABELS } from '../utils/formatters';

interface AedStatusIndicatorProps {
  status: AedStatus;
  compact?: boolean;
}

export function AedStatusIndicator({ status, compact = false }: AedStatusIndicatorProps) {
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
        <span>{compact ? 'พร้อมใช้งาน' : STATUS_LABELS.ready}</span>
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
        <span>{compact ? 'รอตรวจสอบ' : STATUS_LABELS.warning}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
      <XCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
      <span>{compact ? 'ชำรุด / งดใช้' : STATUS_LABELS.out_of_service}</span>
    </span>
  );
}

interface InspectionResultIndicatorProps {
  result: InspectionResult;
}

export function InspectionResultIndicator({ result }: InspectionResultIndicatorProps) {
  if (result === 'normal') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
        <span>{INSPECTION_RESULT_LABELS.normal}</span>
      </span>
    );
  }
  if (result === 'needs_attention') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
        <span>{INSPECTION_RESULT_LABELS.needs_attention}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
      <XCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
      <span>{INSPECTION_RESULT_LABELS.failed}</span>
    </span>
  );
}

export interface EmsStatusVisualMeta {
  status: EmsUnitStatus;
  label: string;
  shortLabel: string;
  dotClass: string;
  badgeClass: string;
  cardClass: string;
  kpiCardClass: string;
  kpiTextClass: string;
  kpiCountClass: string;
  selectClass: string;
  filterActiveClass: string;
  filterIdleClass: string;
  optionSelectedClass: string;
  optionIdleClass: string;
}

export const EMS_STATUS_VISUALS: Record<EmsUnitStatus, EmsStatusVisualMeta> = {
  ready: {
    status: 'ready',
    label: 'พร้อมออกเหตุ',
    shortLabel: 'พร้อม',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    cardClass: 'bg-gradient-to-b from-emerald-50/45 to-white border-emerald-300 hover:border-emerald-400',
    kpiCardClass: 'bg-gradient-to-b from-emerald-50/85 to-white border-emerald-300 hover:border-emerald-500',
    kpiTextClass: 'text-emerald-800',
    kpiCountClass: 'text-emerald-700',
    selectClass: 'bg-emerald-50 text-emerald-950 border-emerald-400 focus:ring-emerald-500',
    filterActiveClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
    filterIdleClass: 'bg-emerald-50/75 text-emerald-900 border-emerald-200 hover:bg-emerald-100',
    optionSelectedClass: 'bg-emerald-100 text-emerald-950 border-emerald-500 ring-2 ring-emerald-200',
    optionIdleClass: 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50',
  },
  on_mission: {
    status: 'on_mission',
    label: 'ไม่พร้อม / ปฏิบัติภารกิจ',
    shortLabel: 'ไม่พร้อม',
    dotClass: 'bg-rose-500',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    cardClass: 'bg-gradient-to-b from-rose-50/45 to-white border-rose-300 hover:border-rose-400',
    kpiCardClass: 'bg-gradient-to-b from-rose-50/85 to-white border-rose-300 hover:border-rose-500',
    kpiTextClass: 'text-rose-800',
    kpiCountClass: 'text-rose-700',
    selectClass: 'bg-rose-50 text-rose-950 border-rose-400 focus:ring-rose-500',
    filterActiveClass: 'bg-rose-600 text-white border-rose-600 shadow-xs',
    filterIdleClass: 'bg-rose-50/75 text-rose-900 border-rose-200 hover:bg-rose-100',
    optionSelectedClass: 'bg-rose-100 text-rose-950 border-rose-500 ring-2 ring-rose-200',
    optionIdleClass: 'bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50/50',
  },
  off_duty: {
    status: 'off_duty',
    label: 'หยุดปฏิบัติหน้าที่',
    shortLabel: 'หยุด',
    dotClass: 'bg-slate-500',
    badgeClass: 'bg-slate-200/85 text-slate-800 border-slate-300',
    cardClass: 'bg-gradient-to-b from-slate-100/75 to-white border-slate-300 hover:border-slate-400',
    kpiCardClass: 'bg-gradient-to-b from-slate-100/85 to-white border-slate-300 hover:border-slate-500',
    kpiTextClass: 'text-slate-700',
    kpiCountClass: 'text-slate-700',
    selectClass: 'bg-slate-100 text-slate-900 border-slate-400 focus:ring-slate-500',
    filterActiveClass: 'bg-slate-700 text-white border-slate-700 shadow-xs',
    filterIdleClass: 'bg-slate-100/80 text-slate-800 border-slate-300 hover:bg-slate-200',
    optionSelectedClass: 'bg-slate-200 text-slate-950 border-slate-500 ring-2 ring-slate-200',
    optionIdleClass: 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 hover:bg-slate-100/70',
  },
  maintenance: {
    status: 'maintenance',
    label: 'ซ่อมบำรุง / พักรถ',
    shortLabel: 'ซ่อม',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-100 text-amber-950 border-amber-300',
    cardClass: 'bg-gradient-to-b from-amber-50/55 to-white border-amber-300 hover:border-amber-400',
    kpiCardClass: 'bg-gradient-to-b from-amber-50/85 to-white border-amber-300 hover:border-amber-500',
    kpiTextClass: 'text-amber-900',
    kpiCountClass: 'text-amber-700',
    selectClass: 'bg-amber-50 text-amber-950 border-amber-400 focus:ring-amber-500',
    filterActiveClass: 'bg-amber-600 text-white border-amber-600 shadow-xs',
    filterIdleClass: 'bg-amber-50/75 text-amber-950 border-amber-200 hover:bg-amber-100',
    optionSelectedClass: 'bg-amber-100 text-amber-950 border-amber-500 ring-2 ring-amber-200',
    optionIdleClass: 'bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50/50',
  },
};

export function getEmsStatusVisual(status: EmsUnitStatus): EmsStatusVisualMeta {
  return EMS_STATUS_VISUALS[status] ?? EMS_STATUS_VISUALS.ready;
}

export function EmsStatusBadge({
  status,
  compact = false,
  suffix,
}: {
  status: EmsUnitStatus;
  compact?: boolean;
  suffix?: string;
}) {
  const vis = getEmsStatusVisual(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${vis.badgeClass}`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${vis.dotClass}`} aria-hidden="true" />
      <span>
        {compact ? vis.shortLabel : vis.label}
        {suffix ? ` ${suffix}` : ''}
      </span>
    </span>
  );
}

