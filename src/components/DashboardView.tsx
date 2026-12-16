import { useMemo, useState } from 'react';
import {
  Car,
  Crosshair,
  ExternalLink,
  Eye,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  PhoneCall,
  Search,
  X,
} from 'lucide-react';
import { CHUMPHON_DISTRICTS, DISTRICT_MAP, estimateTravelTime, formatDistanceTh } from '../data/chumphonDistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { AedDevice, type DistrictId, type EmergencySearchState } from '../types/aed';
import { findNearestReadyAeds } from '../utils/geolocation';
import { CategoryIcon, ChumphonEmsFallbackScene } from './AedSymbols';
import type { ComputedGoogleRoute } from './GoogleAedMap';

const DASHBOARD_HERO_IMAGE = '/assets/aistudio/____________________________14__71828cee.png';

interface DashboardViewProps {
  devices: AedDevice[];
  emergencySearchState: EmergencySearchState;
  travelMode: 'DRIVING' | 'WALKING';
  onTravelModeChange: (mode: 'DRIVING' | 'WALKING') => void;
  emergencyRoutesByDeviceId: Record<string, ComputedGoogleRoute>;
  emergencyRoutesStatus: 'idle' | 'loading' | 'ready' | 'error';
  emergencyRoutesError: string | null;
  onEmergencyFindNearest: () => void;
  onSearchFromDistrict?: (districtId: DistrictId) => void;
  onViewOnMap: (device: AedDevice) => void;
  onPickOriginOnMap?: () => void;
  onTrackNavigation?: () => void;
}

export function DashboardView({
  devices,
  emergencySearchState,
  travelMode,
  onTravelModeChange,
  emergencyRoutesByDeviceId,
  emergencyRoutesStatus,
  emergencyRoutesError,
  onEmergencyFindNearest,
  onSearchFromDistrict,
  onViewOnMap,
  onPickOriginOnMap,
  onTrackNavigation,
}: DashboardViewProps) {
  const isOnline = useOnlineStatus();
  const [backdropError, setBackdropError] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [manualDistrictId, setManualDistrictId] = useState<DistrictId | 'all'>('all');

  const activeOrigin = emergencySearchState.origin;
  const travelParam = travelMode === 'WALKING' ? 'walking' : 'driving';

  const hasManualFilter = manualQuery.trim().length > 0 || manualDistrictId !== 'all';

  const manualSearchResults = useMemo(() => {
    if (!hasManualFilter) return [];
    const q = manualQuery.trim().toLowerCase();
    return devices
      .filter((d) => {
        if (d.status !== 'ready') return false;
        if (manualDistrictId !== 'all' && d.districtId !== manualDistrictId) return false;
        if (!q) return true;
        const districtName = (DISTRICT_MAP[d.districtId]?.nameTh ?? '').toLowerCase();
        return (
          d.locationName.toLowerCase().includes(q) ||
          d.addressDetail.toLowerCase().includes(q) ||
          d.agencyName.toLowerCase().includes(q) ||
          districtName.includes(q) ||
          d.assetCode.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.is24Hours !== b.is24Hours) return a.is24Hours ? -1 : 1;
        return a.locationName.localeCompare(b.locationName, 'th');
      });
  }, [devices, hasManualFilter, manualDistrictId, manualQuery]);

  const nearestGpsOptions = useMemo(() => {
    if (!activeOrigin) return [];
    const candidates = findNearestReadyAeds(activeOrigin, devices, 6).map(
      ({ device, straightKm }) => {
        const googleRoute = emergencyRoutesByDeviceId[device.id] ?? null;
        const { driveMin, walkMin } = estimateTravelTime(straightKm);
        const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${activeOrigin.lat},${activeOrigin.lng}&destination=${device.lat},${device.lng}&travelmode=${travelParam}`;
        const offlineGeoUrl = `geo:${device.lat},${device.lng}?q=${device.lat},${device.lng}(${encodeURIComponent(device.locationName)})`;
        return {
          device,
          straightKm,
          googleRoute,
          driveMin,
          walkMin,
          googleMapsUrl,
          offlineGeoUrl,
        };
      }
    );

    const hasAnyGoogleRoute = candidates.some((c) => c.googleRoute !== null);
    if (hasAnyGoogleRoute) {
      candidates.sort((a, b) => {
        const dA = a.googleRoute ? a.googleRoute.distanceMeters : Math.round(a.straightKm * 1000);
        const dB = b.googleRoute ? b.googleRoute.distanceMeters : Math.round(b.straightKm * 1000);
        if (dA !== dB) return dA - dB;
        if (a.googleRoute && b.googleRoute) {
          return a.googleRoute.durationMillis - b.googleRoute.durationMillis;
        }
        return a.straightKm - b.straightKm;
      });
    }

    return candidates.slice(0, 3);
  }, [activeOrigin, devices, emergencyRoutesByDeviceId, travelParam]);

  const hasGpsResults = emergencySearchState.status === 'found' && Boolean(activeOrigin);
  const gpsAccuracy =
    activeOrigin && typeof activeOrigin.accuracy === 'number' && activeOrigin.accuracy > 0
      ? activeOrigin.accuracy
      : null;
  const isCoarseOrigin =
    hasGpsResults &&
    (activeOrigin?.sourceMode === 'network' || (gpsAccuracy !== null && gpsAccuracy > 250));

  const standbyCardThemes = [
    'from-white via-sky-50/60 to-cyan-50/70 border-sky-200 hover:border-sky-400',
    'from-white via-indigo-50/50 to-violet-50/60 border-indigo-200 hover:border-indigo-400',
    'from-white via-emerald-50/50 to-teal-50/60 border-emerald-200 hover:border-emerald-400',
  ];

  const rankBadgeThemes = [
    'bg-gradient-to-r from-rose-600 to-orange-500 text-white',
    'bg-gradient-to-r from-blue-700 to-cyan-600 text-white',
    'bg-gradient-to-r from-indigo-600 to-violet-600 text-white',
  ];

  return (
    <div className="space-y-5">
      {/* 1. Photorealistic 16:9 Hero + Modern Colorful Title + Primary Emergency Actions */}
      <section
        aria-label="ศูนย์ฉุกเฉินและค้นหา AED ด้วย GPS จังหวัดชุมพร"
        className="bg-white border border-sky-300/80 rounded-2xl overflow-hidden shadow-sm"
      >
        <div className="relative w-full aspect-[16/9] bg-[#0A1F44] overflow-hidden border-b border-sky-200/80">
          {!backdropError ? (
            <img
              src={DASHBOARD_HERO_IMAGE}
              alt="CHUMPHON EMERGENCY SYSTEM : CES - เชื่อมโยง เร็วขึ้น ดูแลทั่วถึง เพื่อประชาชนชาวชุมพร"
              onError={() => setBackdropError(true)}
              className="w-full h-full object-contain block select-none"
            />
          ) : (
            <ChumphonEmsFallbackScene className="w-full h-full" />
          )}
        </div>

        {/* Modern Colorful Action Strip */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-[#FFF1F2] via-[#F8FAFF] to-[#ECFEFF] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold tracking-tight bg-gradient-to-r from-rose-600 via-blue-700 to-cyan-700 bg-clip-text text-transparent">
              แจ้งเหตุฉุกเฉินและนำทางไปยังเครื่อง AED ที่ใกล้ที่สุดทันที
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              กดปุ่มด้านขวาเพื่อจับพิกัด GPS และเปิดเส้นทาง Google Maps ไปยังเครื่อง AED พร้อมใช้ 1–3 อันดับแรก
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onEmergencyFindNearest}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold text-white bg-gradient-to-r from-rose-600 via-red-600 to-orange-500 hover:from-rose-700 hover:via-red-700 hover:to-orange-600 active:scale-[0.99] rounded-xl transition-all shadow-sm min-h-[48px] whitespace-nowrap focus:outline-none focus-visible:ring-4 focus-visible:ring-rose-300"
            >
              <Crosshair className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>AEDใกล้ที่เกิดเหตุ นำทางด้วยGPS</span>
            </button>

            <a
              href="tel:1669"
              aria-label="โทรแจ้งเหตุฉุกเฉิน 1669 ทันที"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold text-rose-700 bg-white border-2 border-rose-600 hover:bg-rose-50 active:bg-rose-100 rounded-xl transition-colors min-h-[48px] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-4 focus-visible:ring-rose-300"
            >
              <PhoneCall className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
              <span>โทรฉุกเฉิน 1669</span>
            </a>
          </div>
        </div>
      </section>

      {/* 2. Nearest 1-3 AED Devices Section */}
      <section
        aria-label="เครื่อง AED ที่ใกล้ที่สุด 1-3 อันดับ"
        className="bg-white border border-sky-200/90 rounded-2xl overflow-hidden shadow-xs"
      >
        <div className="h-1 w-full bg-gradient-to-r from-rose-500 via-blue-600 to-emerald-500" />
        <div className="p-4 sm:p-5 space-y-4">
          {/* Always-Available Instant Text / District AED Search Bar (Works without GPS / in LINE) */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-sky-50/70 border border-sky-200/80 rounded-xl p-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-blue-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                placeholder="ค้นหาเครื่อง AED ตามชื่อสถานที่, ตำบล, หน่วยงาน..."
                aria-label="ค้นหาเครื่อง AED ตามชื่อสถานที่ ตำบล หรือหน่วยงาน"
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-white border border-sky-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 min-h-[40px]"
              />
              {manualQuery && (
                <button
                  type="button"
                  onClick={() => setManualQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label="ล้างคำค้นหา"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <select
              value={manualDistrictId}
              onChange={(e) => setManualDistrictId(e.target.value as DistrictId | 'all')}
              aria-label="กรองตามอำเภอ"
              className="px-3 py-2 text-xs sm:text-sm font-semibold bg-white border border-sky-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600 min-h-[40px] sm:w-48 shrink-0"
            >
              <option value="all">ทุกอำเภอ (8 อำเภอ)</option>
              {CHUMPHON_DISTRICTS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nameTh}
                </option>
              ))}
            </select>
            {hasManualFilter && (
              <button
                type="button"
                onClick={() => {
                  setManualQuery('');
                  setManualDistrictId('all');
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0 min-h-[40px]"
              >
                ล้างตัวกรอง
              </button>
            )}
          </div>

          {hasManualFilter && (
            <div className="space-y-3 pb-3 border-b border-sky-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-bold text-blue-950">
                  ผลการค้นหาเครื่อง AED พร้อมใช้งาน ({manualSearchResults.length.toLocaleString('th-TH')} จุด)
                </p>
              </div>
              {manualSearchResults.length === 0 ? (
                <p className="text-xs sm:text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                  ไม่พบเครื่อง AED พร้อมใช้งานที่ตรงกับคำค้นหา — ลองเปลี่ยนคำค้นหาหรือเลือกอำเภออื่นครับ
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {manualSearchResults.slice(0, 6).map((device) => {
                    const directMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${device.lat},${device.lng}&travelmode=${travelParam}`;
                    const directGeoUrl = `geo:${device.lat},${device.lng}?q=${device.lat},${device.lng}(${encodeURIComponent(device.locationName)})`;
                    return (
                      <article
                        key={device.id}
                        className="rounded-xl bg-gradient-to-br from-white via-sky-50/50 to-cyan-50/60 border border-sky-200 hover:border-blue-400 p-3.5 flex flex-col justify-between gap-3 transition-all"
                      >
                        <div className="flex items-start gap-2.5">
                          <CategoryIcon category={device.locationCategory} size="sm" showAedMark />
                          <div className="min-w-0 space-y-1">
                            <h4 className="text-sm font-bold text-slate-950 leading-snug break-words">
                              {device.locationName}
                            </h4>
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                              <span className="font-semibold text-blue-800">
                                {DISTRICT_MAP[device.districtId]?.nameTh ?? device.districtId}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span
                                className={`font-semibold ${
                                  device.is24Hours ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {device.is24Hours ? 'เปิด 24 ชม.' : 'ตามเวลาทำการ'}
                              </span>
                            </p>
                            {device.addressDetail && (
                              <p className="text-[11px] text-slate-500 line-clamp-2">
                                {device.addressDetail}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/70">
                          <a
                            href={isOnline ? directMapsUrl : directGeoUrl}
                            target={isOnline ? '_blank' : undefined}
                            rel={isOnline ? 'noopener noreferrer' : undefined}
                            onClick={onTrackNavigation}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-gradient-to-r from-blue-700 to-cyan-600 hover:from-blue-800 hover:to-cyan-700 rounded-lg min-h-[36px] whitespace-nowrap shadow-xs"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{isOnline ? 'นำทาง Google Maps' : 'แผนที่ออฟไลน์'}</span>
                            {isOnline && <ExternalLink className="w-3 h-3 opacity-85" aria-hidden="true" />}
                          </a>
                          <button
                            type="button"
                            onClick={() => onViewOnMap(device)}
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-blue-900 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg min-h-[36px] whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                            <span>รายละเอียด</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              {manualSearchResults.length > 6 && (
                <p className="text-[11px] text-slate-500 text-right">
                  แสดง 6 จาก {manualSearchResults.length.toLocaleString('th-TH')} รายการ — พิมพ์คำค้นหาเพิ่มเติมเพื่อเจาะจงพื้นที่
                </p>
              )}
            </div>
          )}

          {emergencySearchState.status === 'locating' && (
            <div className="bg-gradient-to-r from-sky-50 to-indigo-50 border border-sky-200 rounded-xl px-4 py-3.5 flex items-center gap-3">
              <Crosshair className="w-5 h-5 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
              <p className="text-xs sm:text-sm font-semibold text-blue-950">
                กำลังอ่านพิกัด GPS ความแม่นยำสูงจากอุปกรณ์ของคุณ เพื่อคำนวณระยะทางจริงจาก Google Maps ไปยังเครื่อง AED ที่ใกล้ที่สุด 1–3 อันดับ...
              </p>
            </div>
          )}

          {emergencySearchState.status === 'error' && emergencySearchState.errorMessage && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs sm:text-sm text-amber-950 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{emergencySearchState.errorMessage}</span>
                <button
                  type="button"
                  onClick={onEmergencyFindNearest}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap shrink-0"
                >
                  ลองจับ GPS ใหม่
                </button>
              </div>
              {onSearchFromDistrict && (
                <div className="pt-2 border-t border-amber-200/80 space-y-1.5">
                  <p className="text-xs font-bold text-amber-950">
                    หรือเลือกอำเภอที่อยู่ปัจจุบันเพื่อค้นหา AED ใกล้ที่สุดทันที (ไม่ต้องรอ GPS):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CHUMPHON_DISTRICTS.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => onSearchFromDistrict(d.id)}
                        className="px-2.5 py-1 text-xs font-semibold text-blue-900 bg-white border border-sky-200 hover:bg-sky-50 hover:border-blue-400 rounded-lg transition-colors"
                      >
                        {d.nameTh}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {isCoarseOrigin && (
            <div className="bg-amber-50/90 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                เบราว์เซอร์ได้รับพิกัดจากเครือข่าย/Wi-Fi เบื้องต้น
                {gpsAccuracy ? ` (±${gpsAccuracy.toLocaleString('th-TH')} ม.)` : ''} ซึ่งอาจคลาดเคลื่อนจากตำแหน่งจริงได้ กรุณาเปิด GPS ความแม่นยำสูงหรือแตะปักหมุดจุดจริงของคุณบนแผนที่
              </span>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onEmergencyFindNearest}
                  className="px-2.5 py-1 text-xs font-bold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                >
                  จับ GPS ซ้ำ
                </button>
                {onPickOriginOnMap && (
                  <button
                    type="button"
                    onClick={onPickOriginOnMap}
                    className="px-2.5 py-1 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    ปักจุดจริงบนแผนที่
                  </button>
                )}
              </div>
            </div>
          )}

          {hasGpsResults && emergencyRoutesError && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 text-xs text-amber-950">
              {emergencyRoutesError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <span className="bg-gradient-to-r from-slate-900 via-blue-800 to-cyan-700 bg-clip-text text-transparent">
                    {hasGpsResults
                      ? `เครื่อง AED พร้อมใช้งานที่ใกล้จุดเกิดเหตุที่สุด (อันดับ 1–${nearestGpsOptions.length})`
                      : 'ผลการค้นหาเครื่อง AED ใกล้จุดเกิดเหตุ'}
                  </span>
                </h3>
                {hasGpsResults && gpsAccuracy !== null && (
                  <span
                    className={`px-2 py-0.5 text-[11px] font-bold rounded-md border tabular-nums ${
                      gpsAccuracy <= 80
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : gpsAccuracy <= 250
                          ? 'bg-sky-50 text-blue-800 border-sky-200'
                          : 'bg-amber-50 text-amber-900 border-amber-200'
                    }`}
                  >
                    {activeOrigin?.sourceMode === 'network' ? 'เครือข่าย' : 'GPS'} ±
                    {gpsAccuracy.toLocaleString('th-TH')} ม.
                  </span>
                )}
              </div>
              {!hasGpsResults ? (
                <p className="text-xs text-slate-500">
                  รอการจับพิกัด GPS จากตำแหน่งของคุณก่อนแสดงรายชื่อและเส้นทางนำทางไปยังเครื่อง AED
                </p>
              ) : (
                activeOrigin && (
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>
                      พิกัดจุดอ้างอิง: {activeOrigin.lat.toFixed(5)}, {activeOrigin.lng.toFixed(5)}
                    </span>
                    {onPickOriginOnMap && (
                      <button
                        type="button"
                        onClick={onPickOriginOnMap}
                        className="font-sans font-semibold text-blue-700 hover:underline"
                      >
                        (แก้ตำแหน่งบนแผนที่)
                      </button>
                    )}
                  </p>
                )
              )}
            </div>

            {hasGpsResults && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center gap-0.5 p-0.5 bg-sky-50 border border-sky-200 rounded-lg"
                  role="group"
                  aria-label="รูปแบบการเดินทางไปเอา AED"
                >
                  <button
                    type="button"
                    onClick={() => onTravelModeChange('DRIVING')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                      travelMode === 'DRIVING'
                        ? 'bg-gradient-to-r from-blue-700 to-indigo-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Car className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ขับรถ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onTravelModeChange('WALKING')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      travelMode === 'WALKING'
                        ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Footprints className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>เดิน / วิ่ง</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onEmergencyFindNearest}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-blue-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>อัปเดต GPS</span>
                </button>
              </div>
            )}
          </div>

          {hasGpsResults ? (
            nearestGpsOptions.length === 0 ? (
              <p className="text-xs sm:text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                ขณะนี้ยังไม่พบเครื่อง AED สถานะพร้อมใช้งานในระบบ
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {nearestGpsOptions.map((opt, idx) => {
                  const route = opt.googleRoute;
                  const gDistText = route
                    ? route.distanceText || formatDistanceTh(route.distanceMeters / 1000)
                    : null;
                  const gDurText = route
                    ? route.durationText ||
                      `${Math.max(1, Math.round(route.durationMillis / 60000))} นาที`
                    : null;

                  return (
                    <article
                      key={opt.device.id}
                      className={`rounded-xl bg-gradient-to-br border p-4 flex flex-col justify-between gap-3.5 transition-all ${
                        idx === 0
                          ? 'from-rose-50/85 via-white to-orange-50/70 border-rose-300 ring-2 ring-rose-100'
                          : standbyCardThemes[idx % standbyCardThemes.length]
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-md font-extrabold shrink-0 ${
                              rankBadgeThemes[idx % rankBadgeThemes.length]
                            }`}
                          >
                            อันดับ {idx + 1}
                            {idx === 0 ? ' · ใกล้ที่สุด' : ''}
                          </span>
                          {route && gDistText ? (
                            <span className="font-mono font-bold text-blue-800 tabular-nums text-right">
                              {gDistText} · {gDurText}
                            </span>
                          ) : emergencyRoutesStatus === 'loading' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              <span>คำนวณเส้นทางจริง...</span>
                            </span>
                          ) : (
                            <span className="font-mono font-bold text-emerald-700 tabular-nums text-right">
                              ตรง {formatDistanceTh(opt.straightKm)} ·{' '}
                              {travelMode === 'WALKING'
                                ? `เดิน ~${opt.walkMin} น.`
                                : `ขับรถ ~${opt.driveMin} น.`}
                            </span>
                          )}
                        </div>

                        <div className="flex items-start gap-2.5">
                          <CategoryIcon category={opt.device.locationCategory} size="sm" showAedMark />
                          <div className="min-w-0 space-y-1">
                            <h4 className="text-sm font-bold text-slate-950 leading-snug break-words">
                              {opt.device.locationName}
                            </h4>
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                              <span className="font-semibold text-blue-800">
                                {DISTRICT_MAP[opt.device.districtId]?.nameTh ?? opt.device.districtId}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span
                                className={`font-semibold ${
                                  opt.device.is24Hours ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {opt.device.is24Hours ? 'เปิด 24 ชม.' : 'ตามเวลาทำการ'}
                              </span>
                            </p>
                            {route && gDistText ? (
                              <p className="text-[11px] font-mono text-slate-600 tabular-nums">
                                <span className="font-sans font-semibold text-emerald-700">
                                  เส้นทางถนน Google Maps
                                </span>{' '}
                                · ระยะตรง {formatDistanceTh(opt.straightKm)}
                              </p>
                            ) : (
                              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                                ระยะทางตรง {formatDistanceTh(opt.straightKm)}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-2.5 border-t border-slate-200/70">
                        <a
                          href={isOnline ? opt.googleMapsUrl : opt.offlineGeoUrl}
                          target={isOnline ? '_blank' : undefined}
                          rel={isOnline ? 'noopener noreferrer' : undefined}
                          onClick={onTrackNavigation}
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white rounded-lg min-h-[38px] whitespace-nowrap shadow-xs ${
                            idx === 0
                              ? 'bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-700 hover:to-orange-600'
                              : 'bg-gradient-to-r from-blue-700 to-cyan-600 hover:from-blue-800 hover:to-cyan-700'
                          }`}
                        >
                          <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isOnline ? 'นำทาง Google Maps' : 'แผนที่ออฟไลน์'}</span>
                          {isOnline && <ExternalLink className="w-3 h-3 opacity-85" aria-hidden="true" />}
                        </a>
                        <button
                          type="button"
                          onClick={() => onViewOnMap(opt.device)}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-blue-900 bg-white/90 border border-sky-200 hover:bg-sky-50 rounded-lg min-h-[38px] whitespace-nowrap"
                          title="ดูรายละเอียดเครื่อง AED"
                        >
                          <Eye className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                          <span>รายละเอียด</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : emergencySearchState.status !== 'locating' ? (
            <div className="rounded-xl border border-dashed border-sky-200 bg-slate-50/70 px-5 py-8 flex flex-col items-center justify-center text-center gap-2.5">
              <div className="w-12 h-12 rounded-full bg-white border border-sky-200 text-blue-700 flex items-center justify-center shadow-2xs">
                <Crosshair className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-md">
                <p className="text-sm font-bold text-slate-800">รอการค้นหาเครื่อง AED</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  ยังไม่มีการระบุตำแหน่ง — กดปุ่ม{' '}
                  <strong className="text-rose-700">AEDใกล้ที่เกิดเหตุ นำทางด้วยGPS</strong>{' '}
                  ด้านบนเพื่อแสดงเครื่อง AED พร้อมใช้ 1–3 อันดับที่ใกล้ที่สุด
                </p>
              </div>
              {onPickOriginOnMap && (
                <button
                  type="button"
                  onClick={onPickOriginOnMap}
                  className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                  <span>หรือปักหมุดจุดเกิดเหตุบนแผนที่</span>
                </button>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
