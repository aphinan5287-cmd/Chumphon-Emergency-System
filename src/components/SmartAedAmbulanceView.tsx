import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  HeartPulse,
  Navigation,
  Radio,
  Search,
  ShieldAlert,
  Ship,
  Wrench,
} from 'lucide-react';
import { CHUMPHON_DISTRICTS, DISTRICT_MAP } from '../data/chumphonDistricts';
import { SUBDISTRICT_MAP } from '../data/chumphonSubdistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  AedDevice,
  AedStatus,
  DistrictId,
  EmsStation,
  EmsUnitLevel,
  EmsUnitStatus,
} from '../types/aed';
import {
  AmbulancePinGraphic,
  CategoryIcon,
  EmsAedBadge,
  getEmsLevelVisual,
} from './AedSymbols';
import { CoveragePrioritySection } from './CoveragePrioritySection';
import { AedStatusIndicator, EmsStatusBadge, getEmsStatusVisual } from './StatusText';

interface SmartAedAmbulanceViewProps {
  devices: AedDevice[];
  stations: EmsStation[];
  canModify: boolean;
  canViewEms?: boolean;
  isAdmin: boolean;
  userDistrictScope: DistrictId | 'all';
  districtFilter: DistrictId | 'all';
  onDistrictFilterChange: (dist: DistrictId | 'all') => void;
  selectedEmsId: string | null;
  onSelectDevice: (device: AedDevice) => void;
  onLogInspection: (deviceId: string) => void;
  onReportIssue: (device: AedDevice) => void;
  onEditStation: (station: EmsStation) => void;
  onQuickStatusChange: (station: EmsStation, nextStatus: EmsUnitStatus) => Promise<void>;
  onTrackNavigation?: () => void;
}

export function SmartAedAmbulanceView({
  devices,
  stations,
  canModify,
  canViewEms = true,
  isAdmin,
  userDistrictScope,
  districtFilter,
  onDistrictFilterChange,
  selectedEmsId,
  onSelectDevice,
  onLogInspection,
  onReportIssue,
  onEditStation,
  onQuickStatusChange,
  onTrackNavigation,
}: SmartAedAmbulanceViewProps) {
  const isOnline = useOnlineStatus();
  const [directoryTab, setDirectoryTab] = useState<'aed' | 'ems' | 'coverage'>('aed');

  // AED Directory filters
  const [aedSearchQuery, setAedSearchQuery] = useState('');
  const [aedStatusFilter, setAedStatusFilter] = useState<AedStatus | 'all'>('all');
  const [only24Hours, setOnly24Hours] = useState(false);

  // Ambulance Directory filters
  const [emsSearchQuery, setEmsSearchQuery] = useState('');
  const [emsLevelFilter, setEmsLevelFilter] = useState<EmsUnitLevel | 'all'>('all');
  const [emsStatusFilter, setEmsStatusFilter] = useState<EmsUnitStatus | 'all'>('all');
  const [onlyWithAed, setOnlyWithAed] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const aedSummary = useMemo(() => {
    const total = devices.length;
    const ready = devices.filter((d) => d.status === 'ready').length;
    const warning = devices.filter((d) => d.status === 'warning').length;
    const out = devices.filter((d) => d.status === 'out_of_service').length;
    const readyPct = total > 0 ? Math.round((ready / total) * 100) : 0;
    return { total, ready, warning, out, readyPct };
  }, [devices]);

  const emsSummary = useMemo(() => {
    const total = stations.length;
    const ready = stations.filter((s) => s.status === 'ready').length;
    const onMission = stations.filter((s) => s.status === 'on_mission').length;
    const offDuty = stations.filter((s) => s.status === 'off_duty').length;
    const maintenance = stations.filter((s) => s.status === 'maintenance').length;
    return { total, ready, onMission, offDuty, maintenance };
  }, [stations]);

  const districtStats = useMemo(() => {
    return CHUMPHON_DISTRICTS.map((dist) => {
      const aedList = devices.filter((d) => d.districtId === dist.id);
      const aedTotal = aedList.length;
      const aedReady = aedList.filter((d) => d.status === 'ready').length;
      const aedWarning = aedList.filter((d) => d.status === 'warning').length;
      const aedOut = aedList.filter((d) => d.status === 'out_of_service').length;
      const readinessPct = aedTotal > 0 ? Math.round((aedReady / aedTotal) * 100) : 0;

      const emsList = stations.filter((s) => s.districtId === dist.id);
      const emsTotal = emsList.length;
      const emsReady = emsList.filter((s) => s.status === 'ready').length;

      return {
        district: dist,
        aedTotal,
        aedReady,
        aedWarning,
        aedOut,
        readinessPct,
        emsTotal,
        emsReady,
      };
    });
  }, [devices, stations]);

  const filteredDevices = useMemo(() => {
    const q = aedSearchQuery.trim().toLowerCase();
    return devices
      .filter((d) => {
        if (districtFilter !== 'all' && d.districtId !== districtFilter) return false;
        if (aedStatusFilter !== 'all' && d.status !== aedStatusFilter) return false;
        if (only24Hours && !d.is24Hours) return false;
        if (!q) return true;
        const distTh = DISTRICT_MAP[d.districtId]?.nameTh ?? '';
        const subTh = d.subdistrictId ? SUBDISTRICT_MAP[d.subdistrictId]?.nameTh ?? '' : '';
        return (
          d.locationName.toLowerCase().includes(q) ||
          d.assetCode.toLowerCase().includes(q) ||
          d.agencyName.toLowerCase().includes(q) ||
          d.addressDetail.toLowerCase().includes(q) ||
          distTh.toLowerCase().includes(q) ||
          subTh.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const statusOrder: Record<AedStatus, number> = {
          ready: 0,
          warning: 1,
          out_of_service: 2,
        };
        if (statusOrder[a.status] !== statusOrder[b.status]) {
          return statusOrder[a.status] - statusOrder[b.status];
        }
        return a.locationName.localeCompare(b.locationName, 'th');
      });
  }, [devices, districtFilter, aedStatusFilter, only24Hours, aedSearchQuery]);

  const filteredStations = useMemo(() => {
    const q = emsSearchQuery.trim().toLowerCase();
    return stations
      .filter((s) => {
        if (districtFilter !== 'all' && s.districtId !== districtFilter) return false;
        if (emsLevelFilter !== 'all' && s.unitLevel !== emsLevelFilter) return false;
        if (emsStatusFilter !== 'all' && s.status !== emsStatusFilter) return false;
        if (onlyWithAed && !s.hasAed) return false;
        if (!q) return true;
        const distTh = DISTRICT_MAP[s.districtId]?.nameTh ?? '';
        const subTh = s.subdistrictId ? SUBDISTRICT_MAP[s.subdistrictId]?.nameTh ?? '' : '';
        return (
          s.stationName.toLowerCase().includes(q) ||
          s.stationCode.toLowerCase().includes(q) ||
          s.agencyName.toLowerCase().includes(q) ||
          s.addressDetail.toLowerCase().includes(q) ||
          s.radioChannel.toLowerCase().includes(q) ||
          distTh.toLowerCase().includes(q) ||
          subTh.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const levelRank: Record<EmsUnitLevel, number> = {
          ALS: 0,
          BLS: 1,
          FR: 2,
          BOAT: 3,
        };
        if (levelRank[a.unitLevel] !== levelRank[b.unitLevel]) {
          return levelRank[a.unitLevel] - levelRank[b.unitLevel];
        }
        return a.stationName.localeCompare(b.stationName, 'th');
      });
  }, [stations, districtFilter, emsLevelFilter, emsStatusFilter, onlyWithAed, emsSearchQuery]);

  const handleStatusChange = async (station: EmsStation, nextStatus: EmsUnitStatus) => {
    if (station.status === nextStatus) return;
    setUpdatingId(station.id);
    try {
      await onQuickStatusChange(station, nextStatus);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. SMART AED & AMBULANCE Header & Dual Readiness Summary */}
      <section className="bg-gradient-to-br from-[#EAF2FF] via-[#F7FBFF] to-[#E6FFFA] border border-sky-300/80 rounded-2xl overflow-hidden shadow-xs">
        <div className="h-1 w-full bg-gradient-to-r from-blue-600 via-cyan-500 to-emerald-500" />
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-700 via-indigo-600 to-cyan-500 text-white shadow-xs flex items-center justify-center shrink-0">
                <HeartPulse className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold bg-gradient-to-r from-blue-950 via-indigo-800 to-cyan-700 bg-clip-text text-transparent">
                  SMART AED &amp; AMBULANCE · เครือข่ายช่วยชีวิตจังหวัดชุมพร
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  สรุปความพร้อมเครื่อง AED หน่วยรถ / เรือพยาบาล 1669 และความครอบคลุมทั้ง 8 อำเภอ 70 ตำบล จังหวัดชุมพร
                </p>
              </div>
            </div>
          </div>

          {/* Dual Readiness Strip: AED + 1669 EMS */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            {/* AED Summary Panel */}
            <div className="bg-gradient-to-br from-white to-violet-50/60 border border-violet-200/90 rounded-xl p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-violet-950 flex items-center gap-1.5">
                  <HeartPulse className="w-4 h-4 text-violet-700 shrink-0" aria-hidden="true" />
                  <span>ความพร้อมเครื่อง AED ทั้งจังหวัด</span>
                </p>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700 tabular-nums">
                  ความพร้อม {aedSummary.readyPct}%
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('aed');
                    setAedStatusFilter('all');
                  }}
                  className="text-left rounded-lg bg-gradient-to-b from-white to-slate-50 border border-slate-200 hover:border-violet-300 px-2.5 py-2 transition-colors"
                >
                  <p className="text-[11px] text-slate-500">ทั้งหมด</p>
                  <p className="text-lg font-extrabold text-slate-950 tabular-nums">{aedSummary.total}</p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('aed');
                    setAedStatusFilter('ready');
                  }}
                  className="text-left rounded-lg bg-gradient-to-b from-white to-emerald-50/70 border border-emerald-200 hover:border-emerald-400 px-2.5 py-2 transition-colors"
                >
                <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>พร้อมใช้</span>
                </p>
                <p className="text-lg font-extrabold text-emerald-700 tabular-nums">{aedSummary.ready}</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirectoryTab('aed');
                  setAedStatusFilter('warning');
                }}
                className="text-left rounded-lg border border-amber-200 hover:border-amber-400 px-2.5 py-2 transition-colors"
              >
                <p className="text-[11px] font-semibold text-amber-800 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" aria-hidden="true" />
                  <span>รอตรวจ</span>
                </p>
                <p className="text-lg font-extrabold text-amber-700 tabular-nums">{aedSummary.warning}</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirectoryTab('aed');
                  setAedStatusFilter('out_of_service');
                }}
                className="text-left rounded-lg border border-rose-200 hover:border-rose-400 px-2.5 py-2 transition-colors"
              >
                <p className="text-[11px] font-semibold text-rose-800 flex items-center gap-1">
                  <Wrench className="w-3 h-3 text-rose-600 shrink-0" aria-hidden="true" />
                  <span>ชำรุด</span>
                </p>
                <p className="text-lg font-extrabold text-rose-700 tabular-nums">{aedSummary.out}</p>
              </button>
            </div>
          </div>

          {/* Ambulance / EMS Summary Panel */}
          {canViewEms && (
            <div className="bg-gradient-to-br from-white to-sky-50/70 border border-sky-200/90 rounded-xl p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                  <Ambulance className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                  <span>ความพร้อมหน่วยรถ / เรือพยาบาล 1669</span>
                </p>
                <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-xs font-semibold text-blue-800 tabular-nums">
                  {emsSummary.total} หน่วย · 8 อำเภอ
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('ems');
                    setEmsStatusFilter('all');
                  }}
                  className="text-left rounded-lg bg-gradient-to-b from-white to-slate-50 border border-slate-200 hover:border-blue-400 px-2 py-2 transition-colors"
                >
                  <p className="text-[11px] text-slate-500 truncate">ทั้งหมด</p>
                  <p className="text-lg font-extrabold text-slate-950 tabular-nums">{emsSummary.total}</p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('ems');
                    setEmsStatusFilter('ready');
                  }}
                  className={`text-left rounded-lg border px-2 py-2 transition-colors ${getEmsStatusVisual('ready').kpiCardClass}`}
                >
                  <p className={`text-[11px] font-semibold flex items-center gap-1 truncate ${getEmsStatusVisual('ready').kpiTextClass}`}>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${getEmsStatusVisual('ready').dotClass}`} aria-hidden="true" />
                    <span className="truncate">พร้อม</span>
                  </p>
                  <p className={`text-lg font-extrabold tabular-nums ${getEmsStatusVisual('ready').kpiCountClass}`}>
                    {emsSummary.ready}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('ems');
                    setEmsStatusFilter('on_mission');
                  }}
                  className={`text-left rounded-lg border px-2 py-2 transition-colors ${getEmsStatusVisual('on_mission').kpiCardClass}`}
                >
                  <p className={`text-[11px] font-semibold flex items-center gap-1 truncate ${getEmsStatusVisual('on_mission').kpiTextClass}`}>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${getEmsStatusVisual('on_mission').dotClass}`} aria-hidden="true" />
                    <span className="truncate">ไม่พร้อม</span>
                  </p>
                  <p className={`text-lg font-extrabold tabular-nums ${getEmsStatusVisual('on_mission').kpiCountClass}`}>
                    {emsSummary.onMission}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('ems');
                    setEmsStatusFilter('off_duty');
                  }}
                  className={`text-left rounded-lg border px-2 py-2 transition-colors ${getEmsStatusVisual('off_duty').kpiCardClass}`}
                >
                  <p className={`text-[11px] font-semibold flex items-center gap-1 truncate ${getEmsStatusVisual('off_duty').kpiTextClass}`}>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${getEmsStatusVisual('off_duty').dotClass}`} aria-hidden="true" />
                    <span className="truncate">หยุดเวร</span>
                  </p>
                  <p className={`text-lg font-extrabold tabular-nums ${getEmsStatusVisual('off_duty').kpiCountClass}`}>
                    {emsSummary.offDuty}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirectoryTab('ems');
                    setEmsStatusFilter('maintenance');
                  }}
                  className={`text-left rounded-lg border px-2 py-2 transition-colors ${getEmsStatusVisual('maintenance').kpiCardClass}`}
                >
                  <p className={`text-[11px] font-semibold flex items-center gap-1 truncate ${getEmsStatusVisual('maintenance').kpiTextClass}`}>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${getEmsStatusVisual('maintenance').dotClass}`} aria-hidden="true" />
                    <span className="truncate">ซ่อมบำรุง</span>
                  </p>
                  <p className={`text-lg font-extrabold tabular-nums ${getEmsStatusVisual('maintenance').kpiCountClass}`}>
                    {emsSummary.maintenance}
                  </p>
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
      </section>

      {/* 2. District Readiness Breakdown across all 8 Districts */}
      <section className="bg-white border border-sky-200/90 rounded-2xl overflow-hidden shadow-xs">
        <div className="h-1 w-full bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600" />
        <div className="p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold bg-gradient-to-r from-slate-900 via-blue-800 to-cyan-700 bg-clip-text text-transparent">
              ความพร้อมใช้งานรายอำเภอ (8 อำเภอ จังหวัดชุมพร)
            </h3>
            <p className="text-xs text-slate-500">
              คลิกที่อำเภอเพื่อกรองรายการเครื่อง AED หน่วยกู้ชีพ 1669 และตาราง 70 ตำบลด้านล่างพร้อมกัน
            </p>
          </div>
          {districtFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onDistrictFilterChange('all')}
              className="px-3 py-1.5 text-xs font-semibold text-blue-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg whitespace-nowrap"
            >
              แสดงครบทั้ง 8 อำเภอ
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {districtStats.map(
            ({ district, aedTotal, aedReady, readinessPct, emsTotal, emsReady }) => {
              const isActive = districtFilter === district.id;
              const barClass =
                readinessPct >= 85
                  ? 'bg-emerald-600'
                  : readinessPct >= 60
                    ? 'bg-amber-500'
                    : 'bg-rose-600';
              const pctTextClass =
                readinessPct >= 85
                  ? 'text-emerald-700'
                  : readinessPct >= 60
                    ? 'text-amber-700'
                    : 'text-rose-700';

              return (
                <button
                  key={district.id}
                  type="button"
                  onClick={() => onDistrictFilterChange(isActive ? 'all' : district.id)}
                  aria-pressed={isActive}
                  className={`text-left rounded-xl border p-3.5 transition-colors space-y-2 ${
                    isActive
                      ? 'bg-sky-50 border-blue-600 ring-2 ring-blue-200'
                      : 'bg-slate-50/50 border-slate-200 hover:border-sky-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {district.nameTh}
                    </span>
                    <span className={`text-xs font-extrabold tabular-nums shrink-0 ${pctTextClass}`}>
                      AED {readinessPct}%
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barClass}`}
                      style={{ width: `${readinessPct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600 tabular-nums">
                    <span>
                      AED <strong className="text-slate-900">{aedReady}</strong>/{aedTotal}
                    </span>
                    {canViewEms && (
                      <span>
                        1669 พร้อม <strong className="text-rose-700">{emsReady}</strong>/{emsTotal}
                      </span>
                    )}
                  </div>
                </button>
              );
            }
          )}
        </div>
        </div>
      </section>

      {/* 4. Combined Directory with Sub-Tabs: AED Devices | 1669 Ambulance Units */}
      <section className="bg-white border border-sky-200/90 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
        {/* Sub-tab Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-sky-100">
          <div className="w-full sm:w-auto flex flex-wrap sm:inline-flex items-center gap-1.5 p-1 bg-sky-50/90 border border-sky-200 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setDirectoryTab('aed')}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-bold rounded-lg transition-all whitespace-nowrap ${
                directoryTab === 'aed'
                  ? 'bg-gradient-to-r from-violet-700 to-indigo-600 text-white shadow-xs'
                  : 'text-slate-700 hover:text-violet-900 hover:bg-white/70'
              }`}
            >
              <HeartPulse
                className={`w-4 h-4 shrink-0 ${
                  directoryTab === 'aed' ? 'text-white' : 'text-violet-700'
                }`}
                aria-hidden="true"
              />
              <span>รายการเครื่อง AED ({filteredDevices.length})</span>
            </button>

            {canViewEms && (
              <button
                type="button"
                onClick={() => setDirectoryTab('ems')}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-bold rounded-lg transition-all whitespace-nowrap ${
                  directoryTab === 'ems'
                    ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-rose-900 hover:bg-white/70'
                }`}
              >
                <Ambulance
                  className={`w-4 h-4 shrink-0 ${
                    directoryTab === 'ems' ? 'text-white' : 'text-rose-600'
                  }`}
                  aria-hidden="true"
                />
                <span>หน่วยรถ / เรือพยาบาล 1669 ({filteredStations.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDirectoryTab('coverage')}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-bold rounded-lg transition-all whitespace-nowrap ${
                directoryTab === 'coverage'
                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-xs'
                  : 'text-slate-700 hover:text-amber-900 hover:bg-white/70'
              }`}
            >
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${
                  directoryTab === 'coverage' ? 'text-white' : 'text-amber-600'
                }`}
                aria-hidden="true"
              />
              <span>ตาราง 70 ตำบล (ขาดแคลน AED)</span>
            </button>
          </div>

          <p className="text-xs text-slate-500">
            {directoryTab === 'aed'
              ? `แสดง ${filteredDevices.length} จากทั้งหมด ${devices.length} เครื่องในจังหวัดชุมพร`
              : directoryTab === 'ems'
                ? `แสดง ${filteredStations.length} จากทั้งหมด ${stations.length} หน่วยปฏิบัติการ 1669`
                : 'ตารางเปรียบเทียบความครอบคลุมและพื้นที่ขาดแคลน 8 อำเภอ 70 ตำบล'}
          </p>
        </div>

        {/* Tab 1: AED Devices Directory */}
        {directoryTab === 'aed' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-5 relative">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={aedSearchQuery}
                  onChange={(e) => setAedSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อจุดติดตั้ง, รหัส AED, ตำบล, หน่วยงาน..."
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="md:col-span-3">
                <select
                  value={districtFilter}
                  onChange={(e) =>
                    onDistrictFilterChange(e.target.value as DistrictId | 'all')
                  }
                  aria-label="เลือกอำเภอ"
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">ทุกอำเภอ (8 อำเภอ)</option>
                  {CHUMPHON_DISTRICTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nameTh}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'ทั้งหมด' },
                      { id: 'ready', label: 'พร้อม' },
                      { id: 'warning', label: 'รอตรวจ' },
                      { id: 'out_of_service', label: 'ชำรุด' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAedStatusFilter(tab.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        aedStatusFilter === tab.id
                          ? 'bg-white text-blue-800 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={only24Hours}
                    onChange={(e) => setOnly24Hours(e.target.checked)}
                    className="w-4 h-4 text-blue-700 border-slate-300 rounded"
                  />
                  <span>24 ชม.</span>
                </label>
              </div>
            </div>

            {filteredDevices.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                ไม่พบข้อมูลเครื่อง AED ตามเงื่อนไขที่เลือก
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {filteredDevices.map((device) => {
                  const distTh = DISTRICT_MAP[device.districtId]?.nameTh ?? device.districtId;
                  const subTh = device.subdistrictId
                    ? SUBDISTRICT_MAP[device.subdistrictId]?.nameTh
                    : undefined;
                  const navUrl = isOnline
                    ? `https://www.google.com/maps/dir/?api=1&destination=${device.lat},${device.lng}&travelmode=driving`
                    : `geo:${device.lat},${device.lng}?q=${device.lat},${device.lng}(${encodeURIComponent(device.locationName)})`;
                  const canInspect =
                    canModify &&
                    (isAdmin ||
                      userDistrictScope === 'all' ||
                      userDistrictScope === device.districtId);

                  return (
                    <article
                      key={device.id}
                      className="rounded-xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/50 hover:border-sky-300 p-4 flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono font-semibold text-slate-500 tabular-nums">
                            {device.assetCode}
                          </span>
                          <AedStatusIndicator status={device.status} compact />
                        </div>

                        <div className="flex items-start gap-2.5">
                          <CategoryIcon category={device.locationCategory} size="sm" showAedMark />
                          <div className="min-w-0 space-y-1">
                            <h4 className="text-sm font-bold text-slate-950 leading-snug break-words">
                              {device.locationName}
                            </h4>
                            <p className="text-xs text-slate-600 break-words">
                              <span className="font-semibold text-blue-800">{distTh}</span>
                              {subTh ? ` · ต.${subTh}` : ''}
                              {device.agencyName ? ` · ${device.agencyName}` : ''}
                            </p>
                          </div>
                        </div>

                        {device.addressDetail && (
                          <p className="text-[11px] text-slate-500 leading-relaxed break-words">
                            {device.addressDetail}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" aria-hidden="true" />
                            <span>{device.is24Hours ? 'เปิด 24 ชั่วโมง' : 'ตามเวลาทำการ'}</span>
                          </span>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {device.lat.toFixed(4)}, {device.lng.toFixed(4)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
                        <a
                          href={navUrl}
                          target={isOnline ? '_blank' : undefined}
                          rel={isOnline ? 'noopener noreferrer' : undefined}
                          onClick={onTrackNavigation}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg min-h-[36px] whitespace-nowrap"
                        >
                          <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isOnline ? 'นำทาง' : 'GPS'}</span>
                          {isOnline && <ExternalLink className="w-3 h-3 opacity-85" aria-hidden="true" />}
                        </a>
                        <button
                          type="button"
                          onClick={() => onSelectDevice(device)}
                          className="inline-flex items-center justify-center p-2 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[36px]"
                          title="ดูรายละเอียดทั้งหมด"
                          aria-label="ดูรายละเอียดทั้งหมด"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {canInspect && (
                          <button
                            type="button"
                            onClick={() => onLogInspection(device.id)}
                            className="inline-flex items-center justify-center p-2 text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg min-h-[36px]"
                            title="บันทึกผลตรวจสภาพ"
                            aria-label="บันทึกผลตรวจสภาพ"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onReportIssue(device)}
                          className="inline-flex items-center justify-center p-2 text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg min-h-[36px]"
                          title="แจ้งปัญหาเครื่อง AED"
                          aria-label="แจ้งปัญหาเครื่อง AED"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Ambulance / EMS Units Directory */}
        {directoryTab === 'ems' && canViewEms && (
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                <div className="md:col-span-5 relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={emsSearchQuery}
                    onChange={(e) => setEmsSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อหน่วย, รหัสหน่วย, หน่วยงาน, อำเภอ, ช่องวิทยุ..."
                    className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="md:col-span-3">
                  <select
                    value={districtFilter}
                    onChange={(e) =>
                      onDistrictFilterChange(e.target.value as DistrictId | 'all')
                    }
                    aria-label="กรองตามอำเภอ"
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="all">ทุกอำเภอ (8 อำเภอ)</option>
                    {CHUMPHON_DISTRICTS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nameTh}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'all', label: 'ทุกระดับ' },
                        { id: 'ALS', label: 'ALS' },
                        { id: 'BLS', label: 'BLS' },
                        { id: 'FR', label: 'FR' },
                        { id: 'BOAT', label: 'เรือ' },
                      ] as const
                    ).map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setEmsLevelFilter(lvl.id)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          emsLevelFilter === lvl.id
                            ? 'bg-white text-blue-800 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={onlyWithAed}
                      onChange={(e) => setOnlyWithAed(e.target.checked)}
                      className="w-4 h-4 text-blue-700 border-slate-300 rounded"
                    />
                    <span>+AED</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEmsStatusFilter('all')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    emsStatusFilter === 'all'
                      ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  ทุกสถานะ
                </button>
                {(['ready', 'on_mission', 'off_duty', 'maintenance'] as const).map((statusKey) => {
                  const stVis = getEmsStatusVisual(statusKey);
                  const active = emsStatusFilter === statusKey;
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setEmsStatusFilter(statusKey)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        active ? stVis.filterActiveClass : stVis.filterIdleClass
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          active ? 'bg-white' : stVis.dotClass
                        }`}
                        aria-hidden="true"
                      />
                      <span>{stVis.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredStations.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                ไม่พบหน่วยปฏิบัติการที่ตรงกับเงื่อนไขการค้นหา
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {filteredStations.map((station) => {
                  const vis = getEmsLevelVisual(station.unitLevel);
                  const statusVis = getEmsStatusVisual(station.status);
                  const distTh = DISTRICT_MAP[station.districtId]?.nameTh ?? station.districtId;
                  const subTh = station.subdistrictId
                    ? SUBDISTRICT_MAP[station.subdistrictId]?.nameTh
                    : undefined;
                  const dutyDisplay =
                    station.dutyHours?.trim() ||
                    (station.is24Hours
                      ? '00:00–24:00 น. (ตลอด 24 ชม.)'
                      : '08:30–16:30 น. (เวลาทำการ)');
                  const isSelected = selectedEmsId === station.id;
                  const canEditUnit =
                    canModify &&
                    (isAdmin ||
                      userDistrictScope === 'all' ||
                      userDistrictScope === station.districtId);

                  return (
                    <article
                      key={station.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                        isSelected
                          ? 'border-blue-600 ring-2 ring-blue-100 bg-sky-50/30'
                          : statusVis.cardClass
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${vis.badgeClass}`}
                            >
                              {station.unitLevel === 'BOAT' ? (
                                <Ship className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Ambulance className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{vis.shortTag}</span>
                            </span>
                            {station.hasAed && <EmsAedBadge />}
                          </div>

                          <EmsStatusBadge status={station.status} />
                        </div>

                        <div className="flex items-start gap-2.5">
                          <div className="relative shrink-0 pt-0.5">
                            <AmbulancePinGraphic
                              level={station.unitLevel}
                              isSelected={isSelected}
                              size="sm"
                            />
                            <span
                              className={`absolute -top-0.5 -right-1 w-3 h-3 rounded-full border-2 border-white shadow-xs ${statusVis.dotClass}`}
                              title={statusVis.label}
                              aria-hidden="true"
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <h4 className="text-sm font-bold text-slate-950 leading-snug break-words">
                              {station.stationName}
                            </h4>
                            <p className="text-xs text-slate-600 break-words">
                              <span className="font-semibold text-blue-800">{distTh}</span>
                              {subTh ? ` · ต.${subTh}` : ''}
                              {station.agencyName ? ` · ${station.agencyName}` : ''}
                            </p>
                          </div>
                        </div>

                        {station.addressDetail && (
                          <p className="text-[11px] text-slate-500 leading-relaxed break-words">
                            {station.addressDetail}
                          </p>
                        )}

                        <div className="space-y-1 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-2 text-xs">
                          <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                            <Clock className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                            <span>เวลาปฏิบัติหน้าที่: {dutyDisplay}</span>
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            {station.radioChannel ? (
                              <span className="inline-flex items-center gap-1">
                                <Radio className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                                <span>{station.radioChannel}</span>
                              </span>
                            ) : (
                              <span className="font-mono">{station.stationCode}</span>
                            )}
                            <span className="font-mono tabular-nums">
                              {station.lat.toFixed(4)}, {station.lng.toFixed(4)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-100">
                        {canEditUnit && (
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1 flex items-center">
                              <span
                                className={`w-2.5 h-2.5 rounded-full absolute left-2.5 pointer-events-none ${statusVis.dotClass}`}
                                aria-hidden="true"
                              />
                              <select
                                value={station.status}
                                disabled={updatingId === station.id}
                                onChange={(e) =>
                                  void handleStatusChange(
                                    station,
                                    e.target.value as EmsUnitStatus
                                  )
                                }
                                aria-label={`เปลี่ยนสถานะ ${station.stationName}`}
                                className={`w-full pl-7 pr-2.5 py-1.5 text-xs font-bold border rounded-lg disabled:opacity-60 focus:outline-none focus:ring-2 ${statusVis.selectClass}`}
                              >
                                <option value="ready">พร้อมออกเหตุ</option>
                                <option value="on_mission">ไม่พร้อม / ปฏิบัติภารกิจ</option>
                                <option value="off_duty">หยุดปฏิบัติหน้าที่</option>
                                <option value="maintenance">ซ่อมบำรุง / พักรถ</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              onClick={() => onEditStation(station)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                              title="แก้ไขข้อมูลและเวลาปฏิบัติหน้าที่"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>แก้ไข</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}&travelmode=driving`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg min-h-[36px] whitespace-nowrap"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>นำทาง Google Maps</span>
                            <ExternalLink className="w-3 h-3 opacity-85" aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Organized 70-Subdistrict Coverage Table */}
        {directoryTab === 'coverage' && (
          <CoveragePrioritySection
            devices={devices}
            selectedDistrictFilter={districtFilter}
            onDistrictFilterChange={onDistrictFilterChange}
            onViewDeviceOnMap={onSelectDevice}
            canExportExcel={false}
          />
        )}
      </section>
    </div>
  );
}
