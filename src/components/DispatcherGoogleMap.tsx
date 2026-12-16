import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  MapMouseEvent,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Clock, ExternalLink, MapPin, Navigation, Phone, Radio } from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { RISK_FACTOR_LABELS } from '../data/chumphonSubdistricts';
import {
  isQuotaErrorText,
  markGoogleMapsFatalError,
  markGoogleMapsQuotaExceeded,
  sanitizeGoogleMapsErrorMessage,
} from '../lib/googleMapsLoader';
import type {
  DispatcherCandidateItem,
  DispatcherEmsCandidateItem,
  DispatcherOverviewDevice,
  EmsStation,
} from '../types/aed';
import {
  type CoverageUrgencyTier,
  type SubdistrictCoverageReport,
  URGENCY_TIER_META,
} from '../utils/aedCoverageAnalysis';
import { AmbulancePinGraphic, EmsAedBadge, getEmsLevelVisual } from './AedSymbols';
import { EmsStatusBadge, getEmsStatusVisual } from './StatusText';

export const DISPATCHER_AED_MAP_ID = 'dispatcher-aed-map';
const CHUMPHON_CENTER = { lat: 10.33, lng: 99.1 };
const CHUMPHON_8_DISTRICTS_BOUNDS = {
  south: 9.72,
  west: 98.72,
  north: 10.95,
  east: 99.48,
};

export interface DispatcherInMemoryRoute {
  deviceId: string;
  distanceMeters: number;
  durationMillis: number | null;
  distanceText: string | null;
  durationText: string | null;
  path: google.maps.LatLngLiteral[];
  viewport: google.maps.LatLngBoundsLiteral | null;
}

export interface DispatcherRoutesResolution {
  mode: 'routes' | 'fallback';
  routesByDeviceId: Record<string, DispatcherInMemoryRoute>;
  notice: string | null;
}

export type DispatcherRankedCandidate = DispatcherCandidateItem & {
  rank: number;
  route?: DispatcherInMemoryRoute | null;
};

export type DispatcherEmsRankedCandidate = DispatcherEmsCandidateItem & {
  rank: number;
};

export interface DispatcherGoogleMapProps {
  incidentOrigin: { lat: number; lng: number; label: string } | null;
  overviewDevices: DispatcherOverviewDevice[];
  overviewEmsStations?: EmsStation[];
  subdistricts?: SubdistrictCoverageReport[];
  showAedLayer?: boolean;
  showEmsLayer?: boolean;
  showSubdistrictLayer?: boolean;
  selectedSubdistrictId?: string | null;
  recommendedDevices: DispatcherRankedCandidate[];
  recommendedEmsUnits?: DispatcherEmsRankedCandidate[];
  focusedDeviceId: string | null;
  focusedEmsId?: string | null;
  routeCandidates: DispatcherCandidateItem[];
  searchTick: number;
  isVisible: boolean;
  isExpanded?: boolean;
  onPickIncidentLocation: (lat: number, lng: number) => void;
  onFocusDevice: (deviceId: string) => void;
  onFocusEms?: (stationId: string) => void;
  onSelectSubdistrict?: (report: SubdistrictCoverageReport | null) => void;
  onRoutesResolved: (searchTick: number, resolution: DispatcherRoutesResolution) => void;
}

/**
 * Computes real driving routes via Google Maps Routes library strictly IN MEMORY.
 * Never persists coordinates or route history to sessionStorage/localStorage/DB.
 */
function DispatcherRoutesBatchCalculator({
  incidentOrigin,
  routeCandidates,
  searchTick,
  onRoutesResolved,
}: {
  incidentOrigin: { lat: number; lng: number; label: string } | null;
  routeCandidates: DispatcherCandidateItem[];
  searchTick: number;
  onRoutesResolved: (searchTick: number, resolution: DispatcherRoutesResolution) => void;
}) {
  const routesLib = useMapsLibrary('routes');
  const inMemoryCacheRef = useRef<Map<string, DispatcherInMemoryRoute>>(new Map());
  const onRoutesResolvedRef = useRef(onRoutesResolved);

  useEffect(() => {
    onRoutesResolvedRef.current = onRoutesResolved;
  }, [onRoutesResolved]);

  useEffect(() => {
    if (!incidentOrigin) {
      inMemoryCacheRef.current.clear();
      return;
    }
  }, [incidentOrigin]);

  useEffect(() => {
    if (!incidentOrigin || routeCandidates.length === 0 || searchTick <= 0) {
      return;
    }
    if (!routesLib) {
      return;
    }

    let cancelled = false;
    const oLat = incidentOrigin.lat;
    const oLng = incidentOrigin.lng;

    const computeAll = async () => {
      const nextMap: Record<string, DispatcherInMemoryRoute> = {};
      let hitQuota = false;

      const BATCH_SIZE = 6;
      for (let i = 0; i < routeCandidates.length; i += BATCH_SIZE) {
        if (cancelled || hitQuota) break;
        const batch = routeCandidates.slice(i, i + BATCH_SIZE);

        const tasks = batch.map(async (candidate) => {
          const key = `${oLat.toFixed(4)},${oLng.toFixed(4)}->${candidate.id}`;
          const cached = inMemoryCacheRef.current.get(key);
          if (cached) {
            nextMap[candidate.id] = cached;
            return;
          }

          const request: google.maps.routes.ComputeRoutesRequest = {
            origin: { lat: oLat, lng: oLng },
            destination: { lat: candidate.lat, lng: candidate.lng },
            travelMode: 'DRIVING' as google.maps.TravelModeString,
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'localizedValues'],
            language: 'th',
            region: 'TH',
          };

          try {
            const res = await routesLib.Route.computeRoutes(request);
            const primary = res.routes?.[0];
            if (!primary) return;

            const validDurationMillis =
              typeof primary.durationMillis === 'number' &&
              Number.isFinite(primary.durationMillis) &&
              primary.durationMillis > 0
                ? primary.durationMillis
                : null;

            const path: google.maps.LatLngLiteral[] = (primary.path ?? []).map((pt) => ({
              lat:
                typeof (pt as unknown as { lat: unknown }).lat === 'function'
                  ? (pt as unknown as { lat: () => number }).lat()
                  : pt.lat,
              lng:
                typeof (pt as unknown as { lng: unknown }).lng === 'function'
                  ? (pt as unknown as { lng: () => number }).lng()
                  : pt.lng,
            }));

            const entry: DispatcherInMemoryRoute = {
              deviceId: candidate.id,
              distanceMeters:
                typeof primary.distanceMeters === 'number' && Number.isFinite(primary.distanceMeters)
                  ? primary.distanceMeters
                  : Math.round(candidate.straightKm * 1000),
              durationMillis: validDurationMillis,
              distanceText: primary.localizedValues?.distance ?? null,
              durationText: validDurationMillis ? (primary.localizedValues?.duration ?? null) : null,
              path,
              viewport: primary.viewport ? primary.viewport.toJSON() : null,
            };

            if (inMemoryCacheRef.current.size > 100) {
              inMemoryCacheRef.current.clear();
            }
            inMemoryCacheRef.current.set(key, entry);
            nextMap[candidate.id] = entry;
          } catch (err: unknown) {
            const sanitized = sanitizeGoogleMapsErrorMessage(err);
            if (isQuotaErrorText(sanitized) || sanitized.includes('429')) {
              hitQuota = true;
            }
          }
        });

        await Promise.allSettled(tasks);
      }

      if (cancelled) return;

      const resolvedDurationCount = Object.values(nextMap).filter(
        (r) => typeof r.durationMillis === 'number' && r.durationMillis > 0
      ).length;
      if (resolvedDurationCount > 0) {
        onRoutesResolvedRef.current(searchTick, {
          mode: 'routes',
          routesByDeviceId: nextMap,
          notice: null,
        });
      } else {
        onRoutesResolvedRef.current(searchTick, {
          mode: 'fallback',
          routesByDeviceId: {},
          notice: hitQuota
            ? 'โควตาคำนวณเวลาเดินทางจาก Google Routes เต็มชั่วคราว — แสดงระยะทางตรงแทน (แผนที่และปุ่มนำทาง Google Maps ยังใช้งานได้ปกติ)'
            : 'ไม่สามารถคำนวณเวลาเดินทางจาก Google Routes ได้ชั่วคราว — แสดงระยะทางตรงแทน (ปุ่มนำทาง Google Maps ยังใช้งานได้)',
        });
      }
    };

    void computeAll();

    return () => {
      cancelled = true;
    };
  }, [routesLib, incidentOrigin, routeCandidates, searchTick]);

  return null;
}

const SUBDISTRICT_PIN_BADGE_BG: Record<CoverageUrgencyTier, string> = {
  critical: 'bg-rose-600',
  high: 'bg-amber-600',
  moderate: 'bg-sky-600',
  adequate: 'bg-emerald-600',
};

export function DispatcherGoogleMap({
  incidentOrigin,
  overviewDevices,
  overviewEmsStations = [],
  subdistricts = [],
  showAedLayer = true,
  showEmsLayer = true,
  showSubdistrictLayer = false,
  selectedSubdistrictId = null,
  recommendedDevices,
  recommendedEmsUnits = [],
  focusedDeviceId,
  focusedEmsId = null,
  routeCandidates,
  searchTick,
  isVisible,
  isExpanded = false,
  onPickIncidentLocation,
  onFocusDevice,
  onFocusEms,
  onSelectSubdistrict,
  onRoutesResolved,
}: DispatcherGoogleMapProps) {
  const map = useMap(DISPATCHER_AED_MAP_ID);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const emsPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFittedKeyRef = useRef<string | null>(null);
  const [infoDevice, setInfoDevice] = useState<DispatcherRankedCandidate | null>(null);
  const [infoOverviewDevice, setInfoOverviewDevice] = useState<DispatcherOverviewDevice | null>(
    null
  );
  const [infoEms, setInfoEms] = useState<DispatcherEmsRankedCandidate | null>(null);
  const [infoOverviewEms, setInfoOverviewEms] = useState<EmsStation | null>(null);
  const [infoSubReport, setInfoSubReport] = useState<SubdistrictCoverageReport | null>(null);
  const [hoveredSubdistrictId, setHoveredSubdistrictId] = useState<string | null>(null);

  const focusedDevice = useMemo(
    () =>
      recommendedDevices.find((d) => d.id === focusedDeviceId) ?? recommendedDevices[0] ?? null,
    [recommendedDevices, focusedDeviceId]
  );

  const focusedEmsUnit = useMemo(
    () =>
      recommendedEmsUnits.find((s) => s.id === focusedEmsId) ?? recommendedEmsUnits[0] ?? null,
    [recommendedEmsUnits, focusedEmsId]
  );

  // Detect Google Maps error overlays if quota or key error happens asynchronously
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof MutationObserver === 'undefined') return;
    const inspectErrorDom = () => {
      const errContainer = el.querySelector('.gm-err-container');
      if (!errContainer) return;
      const errText = errContainer.textContent || '';
      if (isQuotaErrorText(errText)) {
        markGoogleMapsQuotaExceeded();
      } else {
        markGoogleMapsFatalError(
          'ไม่สามารถแสดงแผนที่ Google Maps ได้ชั่วคราว ระบบสลับมาใช้แผนที่ 8 อำเภอชุมพรแทน'
        );
      }
    };
    inspectErrorDom();
    const observer = new MutationObserver(() => inspectErrorDom());
    observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!map || !isVisible) return;
    if (typeof google !== 'undefined' && google.maps?.event) {
      google.maps.event.trigger(map, 'resize');
    }
  }, [map, isVisible, isExpanded]);

  // Draw active route polylines without resetting dispatcher's zoom/pan
  useEffect(() => {
    if (!map) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (emsPolylineRef.current) {
      emsPolylineRef.current.setMap(null);
      emsPolylineRef.current = null;
    }

    if (!showAedLayer) {
      setInfoDevice(null);
      setInfoOverviewDevice(null);
    }
    if (!showEmsLayer) {
      setInfoEms(null);
      setInfoOverviewEms(null);
    }
    if (!showSubdistrictLayer) {
      setInfoSubReport(null);
    }

    if (!incidentOrigin) {
      setInfoDevice(null);
      setInfoEms(null);
      return;
    }

    setInfoOverviewDevice(null);
    setInfoOverviewEms(null);

    if (showAedLayer && focusedDevice && typeof google !== 'undefined' && google.maps?.Polyline) {
      const routePath = focusedDevice.route?.path;
      const hasRoadPath = Array.isArray(routePath) && routePath.length > 1;
      polylineRef.current = new google.maps.Polyline({
        path: hasRoadPath
          ? routePath
          : [
              { lat: incidentOrigin.lat, lng: incidentOrigin.lng },
              { lat: focusedDevice.lat, lng: focusedDevice.lng },
            ],
        geodesic: true,
        strokeColor: hasRoadPath ? '#1D4ED8' : '#0284C7',
        strokeOpacity: hasRoadPath ? 0.94 : 0.78,
        strokeWeight: hasRoadPath ? 6 : 4.5,
        map,
      });
    }

    if (showEmsLayer && focusedEmsUnit && typeof google !== 'undefined' && google.maps?.Polyline) {
      emsPolylineRef.current = new google.maps.Polyline({
        path: [
          { lat: focusedEmsUnit.lat, lng: focusedEmsUnit.lng },
          { lat: incidentOrigin.lat, lng: incidentOrigin.lng },
        ],
        geodesic: true,
        strokeColor: '#E11D48',
        strokeOpacity: 0.85,
        strokeWeight: 3.5,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 },
            offset: '0',
            repeat: '16px',
          },
        ],
        map,
      });
    }

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      if (emsPolylineRef.current) {
        emsPolylineRef.current.setMap(null);
        emsPolylineRef.current = null;
      }
    };
  }, [map, incidentOrigin, focusedDevice, focusedEmsUnit, showAedLayer, showEmsLayer, showSubdistrictLayer]);

  // Fit bounds only when entering overview or starting/updating an incident search
  useEffect(() => {
    if (!map || !isVisible) return;

    if (!incidentOrigin) {
      const overviewKey = `overview:${overviewDevices.length}:${overviewEmsStations.length}`;
      if (lastFittedKeyRef.current === overviewKey) return;
      if (typeof google !== 'undefined' && google.maps?.LatLngBounds) {
        const bounds = new google.maps.LatLngBounds(
          { lat: CHUMPHON_8_DISTRICTS_BOUNDS.south, lng: CHUMPHON_8_DISTRICTS_BOUNDS.west },
          { lat: CHUMPHON_8_DISTRICTS_BOUNDS.north, lng: CHUMPHON_8_DISTRICTS_BOUNDS.east }
        );
        for (const dev of overviewDevices) {
          if (dev.lat >= 9.5 && dev.lat <= 11.2 && dev.lng >= 98.5 && dev.lng <= 99.6) {
            bounds.extend({ lat: dev.lat, lng: dev.lng });
          }
        }
        for (const st of overviewEmsStations) {
          if (st.lat >= 9.5 && st.lat <= 11.2 && st.lng >= 98.5 && st.lng <= 99.6) {
            bounds.extend({ lat: st.lat, lng: st.lng });
          }
        }
        map.fitBounds(bounds, { top: 24, right: 16, bottom: 24, left: 16 });
        lastFittedKeyRef.current = overviewKey;
      }
      return;
    }

    const incidentFitKey = `inc:${incidentOrigin.lat.toFixed(5)},${incidentOrigin.lng.toFixed(5)}:${searchTick}:${recommendedDevices.length}:${recommendedEmsUnits.length}`;
    if (lastFittedKeyRef.current === incidentFitKey) return;

    if (typeof google !== 'undefined' && google.maps?.LatLngBounds) {
      if (recommendedDevices.length > 0 || recommendedEmsUnits.length > 0) {
        const bounds = new google.maps.LatLngBounds();
        bounds.extend({ lat: incidentOrigin.lat, lng: incidentOrigin.lng });
        for (const dev of recommendedDevices) {
          bounds.extend({ lat: dev.lat, lng: dev.lng });
        }
        if (recommendedEmsUnits[0]) {
          bounds.extend({ lat: recommendedEmsUnits[0].lat, lng: recommendedEmsUnits[0].lng });
        }
        map.fitBounds(bounds, 72);
        lastFittedKeyRef.current = incidentFitKey;
      } else {
        map.panTo({ lat: incidentOrigin.lat, lng: incidentOrigin.lng });
        if ((map.getZoom() ?? 9) < 13) {
          map.setZoom(13);
        }
        lastFittedKeyRef.current = incidentFitKey;
      }
    }
  }, [
    map,
    isVisible,
    incidentOrigin,
    searchTick,
    recommendedDevices,
    recommendedEmsUnits,
    overviewDevices,
    overviewEmsStations,
  ]);

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const pos = ev.detail.latLng;
      if (!pos) return;
      setInfoDevice(null);
      setInfoOverviewDevice(null);
      setInfoEms(null);
      setInfoOverviewEms(null);
      setInfoSubReport(null);
      onSelectSubdistrict?.(null);
      onPickIncidentLocation(Number(pos.lat.toFixed(5)), Number(pos.lng.toFixed(5)));
    },
    [onPickIncidentLocation, onSelectSubdistrict]
  );

  const displayedInfoSub =
    showSubdistrictLayer &&
    infoSubReport &&
    subdistricts.some((s) => s.subdistrict.id === infoSubReport.subdistrict.id)
      ? infoSubReport
      : null;

  return (
    <div
      ref={containerRef}
      className={`w-full relative cursor-crosshair ${
        isExpanded
          ? 'h-[72dvh] min-h-[460px] sm:h-[620px] lg:h-[calc(100vh-8.5rem)] lg:min-h-[660px] lg:max-h-[900px]'
          : 'h-[56dvh] min-h-[380px] max-h-[540px] sm:h-[540px] sm:max-h-none lg:h-[calc(100vh-9.5rem)] lg:min-h-[600px] lg:max-h-[840px]'
      }`}
    >
      <GoogleMap
        id={DISPATCHER_AED_MAP_ID}
        mapId="DEMO_MAP_ID"
        defaultCenter={CHUMPHON_CENTER}
        defaultZoom={9}
        gestureHandling="greedy"
        clickableIcons={false}
        streetViewControl={false}
        fullscreenControl
        zoomControl
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={handleMapClick}
        className="w-full h-full"
        style={{ width: '100%', height: '100%' }}
      >
        {!incidentOrigin &&
          showAedLayer &&
          overviewDevices.map((dev) => (
            <AdvancedMarker
              key={dev.id}
              position={{ lat: dev.lat, lng: dev.lng }}
              zIndex={900}
              title={dev.locationName}
              onClick={() => {
                setInfoOverviewEms(null);
                setInfoSubReport(null);
                setInfoOverviewDevice(dev);
              }}
            >
              <div className="w-3.5 h-3.5 rounded-full bg-violet-600 border-[1.5px] border-white ring-1 ring-violet-950/30 shadow-sm cursor-pointer hover:scale-125 transition-transform" />
            </AdvancedMarker>
          ))}

        {!incidentOrigin &&
          showEmsLayer &&
          overviewEmsStations.map((station) => {
            const vis = getEmsLevelVisual(station.unitLevel);
            const statusVis = getEmsStatusVisual(station.status);
            return (
              <AdvancedMarker
                key={station.id}
                position={{ lat: station.lat, lng: station.lng }}
                zIndex={950}
                title={`EMS ${station.unitLevel}${station.hasAed ? ' +AED' : ''}: ${station.stationName} (${statusVis.shortLabel})`}
                onClick={() => {
                  setInfoOverviewDevice(null);
                  setInfoSubReport(null);
                  setInfoOverviewEms(station);
                }}
              >
                <div className="relative flex flex-col items-center cursor-pointer hover:scale-110 transition-transform select-none">
                  <span
                    className={`absolute -top-0.5 right-0 w-2.5 h-2.5 rounded-full border border-white z-10 ${statusVis.dotClass}`}
                    title={statusVis.label}
                    aria-hidden="true"
                  />
                  <AmbulancePinGraphic level={station.unitLevel} size="sm" />
                  <div className="-mt-1 flex items-center gap-0.5">
                    <span
                      className={`px-1 py-[0.5px] rounded text-[8.5px] font-extrabold border border-white shadow-xs ${vis.solidClass}`}
                    >
                      {station.unitLevel}
                    </span>
                    {station.hasAed && <EmsAedBadge compact />}
                  </div>
                </div>
              </AdvancedMarker>
            );
          })}

        {showSubdistrictLayer &&
          subdistricts.map((report, index) => {
            const isSelected = selectedSubdistrictId === report.subdistrict.id;
            const isHovered = hoveredSubdistrictId === report.subdistrict.id;
            const badgeBg = SUBDISTRICT_PIN_BADGE_BG[report.urgencyTier];
            const meta = URGENCY_TIER_META[report.urgencyTier];
            return (
              <AdvancedMarker
                key={report.subdistrict.id}
                position={{ lat: report.subdistrict.centerLat, lng: report.subdistrict.centerLng }}
                zIndex={isSelected ? 1240 : isHovered ? 1050 : 750 + index}
                title={`ต.${report.subdistrict.nameTh} (${report.districtNameTh}) · ${meta.shortLabel}`}
                onMouseEnter={() => setHoveredSubdistrictId(report.subdistrict.id)}
                onMouseLeave={() =>
                  setHoveredSubdistrictId((prev) =>
                    prev === report.subdistrict.id ? null : prev
                  )
                }
                onClick={() => {
                  setInfoDevice(null);
                  setInfoEms(null);
                  setInfoOverviewDevice(null);
                  setInfoOverviewEms(null);
                  onSelectSubdistrict?.(report);
                  setInfoSubReport(report);
                }}
              >
                <div className="relative flex flex-col items-center cursor-pointer select-none">
                  {(isSelected || isHovered) && (
                    <div className="mb-1 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold shadow-md border border-white max-w-[220px] text-center leading-tight whitespace-nowrap">
                      ต.{report.subdistrict.nameTh} · {meta.shortLabel}
                    </div>
                  )}
                  <div
                    className={`flex items-center justify-center rounded-md border-2 border-white shadow-md font-mono font-extrabold text-white transition-transform duration-150 ${badgeBg} ${
                      isSelected
                        ? 'w-7 h-7 text-xs scale-115 ring-2 ring-slate-900/40'
                        : isHovered
                          ? 'w-6 h-6 text-[11px] scale-110'
                          : 'w-5 h-5 text-[10px]'
                    }`}
                  >
                    {report.urgencyRankNumber}
                  </div>
                </div>
              </AdvancedMarker>
            );
          })}

        {!incidentOrigin && infoOverviewDevice && (
          <InfoWindow
            position={{ lat: infoOverviewDevice.lat, lng: infoOverviewDevice.lng }}
            pixelOffset={[0, -14]}
            onCloseClick={() => setInfoOverviewDevice(null)}
          >
            <div className="max-w-[230px] p-0.5 space-y-1.5 text-slate-800">
              <span className="text-[11px] font-semibold text-violet-700">
                AED พร้อมใช้งาน
              </span>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                {infoOverviewDevice.locationName}
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {DISTRICT_MAP[infoOverviewDevice.districtId]?.nameTh ??
                    infoOverviewDevice.districtId}
                </span>
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <Clock className="w-3 h-3 text-sky-600 shrink-0" aria-hidden="true" />
                <span>{infoOverviewDevice.is24Hours ? 'เข้าถึงได้ 24 ชม.' : 'ตามเวลาทำการ'}</span>
              </p>
              <button
                type="button"
                onClick={() => {
                  const target = infoOverviewDevice;
                  setInfoOverviewDevice(null);
                  onPickIncidentLocation(target.lat, target.lng);
                }}
                className="w-full mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
              >
                <span>กำหนดจุดเกิดเหตุที่บริเวณนี้</span>
              </button>
            </div>
          </InfoWindow>
        )}

        {!incidentOrigin && infoOverviewEms && (
          <InfoWindow
            position={{ lat: infoOverviewEms.lat, lng: infoOverviewEms.lng }}
            pixelOffset={[0, -16]}
            onCloseClick={() => setInfoOverviewEms(null)}
          >
            <div className="max-w-[240px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`text-[11px] font-bold ${getEmsLevelVisual(infoOverviewEms.unitLevel).textClass}`}>
                    จุดจอดรถพยาบาล EMS {infoOverviewEms.unitLevel} · {infoOverviewEms.vehicleCount} คัน
                  </span>
                  {infoOverviewEms.hasAed && <EmsAedBadge />}
                </div>
                <EmsStatusBadge status={infoOverviewEms.status} compact />
              </div>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                {infoOverviewEms.stationName}
              </p>
              <p className="text-[11px] text-slate-600">
                {DISTRICT_MAP[infoOverviewEms.districtId]?.nameTh ?? infoOverviewEms.districtId} ·{' '}
                {infoOverviewEms.agencyName}
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <Phone className="w-3 h-3 text-rose-600 shrink-0" aria-hidden="true" />
                <span>โทร {infoOverviewEms.contactPhone || '1669'}</span>
              </p>
              {infoOverviewEms.radioChannel && (
                <p className="text-[11px] text-slate-600 flex items-center gap-1">
                  <Radio className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>วิทยุ: {infoOverviewEms.radioChannel}</span>
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = infoOverviewEms;
                  setInfoOverviewEms(null);
                  onPickIncidentLocation(target.lat, target.lng);
                }}
                className="w-full mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
              >
                <span>กำหนดจุดเกิดเหตุที่บริเวณนี้</span>
              </button>
            </div>
          </InfoWindow>
        )}

        {incidentOrigin && (
          <AdvancedMarker
            position={{ lat: incidentOrigin.lat, lng: incidentOrigin.lng }}
            draggable
            zIndex={1300}
            title="จุดเกิดเหตุ (ลากหมุดเพื่อปรับตำแหน่ง)"
            onDragEnd={(ev) => {
              const pos = ev.latLng;
              if (!pos) return;
              onPickIncidentLocation(Number(pos.lat().toFixed(5)), Number(pos.lng().toFixed(5)));
            }}
          >
            <div className="flex flex-col items-center cursor-grab active:cursor-grabbing select-none">
              <div className="mb-1 px-2.5 py-0.5 rounded bg-rose-700 text-white text-[11px] font-bold shadow-md border border-white whitespace-nowrap">
                จุดเกิดเหตุ 1669
              </div>
              <div className="w-7 h-7 rounded-full bg-rose-600 border-2 border-white ring-2 ring-rose-600/35 shadow-lg flex items-center justify-center">
                <div className="w-2.5 h-2.5 rounded-full bg-white" />
              </div>
            </div>
          </AdvancedMarker>
        )}

        {showAedLayer &&
          recommendedDevices.map((dev) => {
          const isFocused = focusedDevice?.id === dev.id;
          const pinStyle =
            dev.rank === 1
              ? {
                  circleBg: 'bg-violet-600',
                  labelBorder: 'border-violet-600',
                }
              : dev.rank === 2
                ? {
                    circleBg: 'bg-indigo-600',
                    labelBorder: 'border-indigo-600',
                  }
                : {
                    circleBg: 'bg-orange-600',
                    labelBorder: 'border-orange-600',
                  };
          return (
            <AdvancedMarker
              key={dev.id}
              position={{ lat: dev.lat, lng: dev.lng }}
              zIndex={isFocused ? 1200 : 1100 - dev.rank}
              title={`#${dev.rank} ${dev.locationName}`}
              onClick={() => {
                setInfoEms(null);
                setInfoSubReport(null);
                onFocusDevice(dev.id);
                setInfoDevice(dev);
              }}
            >
              <div className="flex flex-col items-center cursor-pointer select-none">
                <div
                  className={`mb-1 px-2.5 py-0.5 rounded text-[11px] font-bold shadow-md border whitespace-nowrap ${
                    isFocused
                      ? 'bg-blue-900 text-white border-white'
                      : `bg-white text-slate-900 ${pinStyle.labelBorder}`
                  }`}
                >
                  แนะนำ #{dev.rank}
                </div>
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-extrabold text-white border-2 shadow-lg transition-transform ${
                    pinStyle.circleBg
                  } ${isFocused ? 'border-blue-700 scale-115 ring-2 ring-blue-300' : 'border-white'}`}
                >
                  {dev.rank}
                </div>
              </div>
            </AdvancedMarker>
          );
        })}

        {showEmsLayer &&
          recommendedEmsUnits.map((unit) => {
          const isFocused = focusedEmsUnit?.id === unit.id;
          const vis = getEmsLevelVisual(unit.unitLevel);
          return (
            <AdvancedMarker
              key={unit.id}
              position={{ lat: unit.lat, lng: unit.lng }}
              zIndex={isFocused ? 1220 : 1080 - unit.rank}
              title={`EMS #${unit.rank} ${unit.stationName}`}
              onClick={() => {
                setInfoDevice(null);
                setInfoSubReport(null);
                onFocusEms?.(unit.id);
                setInfoEms(unit);
              }}
            >
              <div className="flex flex-col items-center cursor-pointer select-none">
                <div
                  className={`mb-0.5 px-2 py-0.5 rounded text-[10px] font-bold shadow-md border whitespace-nowrap ${
                    isFocused
                      ? `${vis.solidClass} border-white`
                      : `bg-white ${vis.textClass} ${vis.ringClass}`
                  }`}
                >
                  #{unit.rank} · {unit.unitLevel}
                  {unit.hasAed ? ' +AED' : ''}
                </div>
                <div className={`transition-transform ${isFocused ? 'scale-115' : 'scale-100'}`}>
                  <AmbulancePinGraphic
                    level={unit.unitLevel}
                    rank={unit.rank}
                    isSelected={isFocused}
                  />
                </div>
              </div>
            </AdvancedMarker>
          );
        })}

        {displayedInfoSub && (
          <InfoWindow
            position={{
              lat: displayedInfoSub.subdistrict.centerLat,
              lng: displayedInfoSub.subdistrict.centerLng,
            }}
            pixelOffset={[0, -24]}
            onCloseClick={() => {
              setInfoSubReport(null);
              onSelectSubdistrict?.(null);
            }}
          >
            <div className="max-w-[260px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span
                  className={`text-[11px] font-bold ${
                    URGENCY_TIER_META[displayedInfoSub.urgencyTier].textClass
                  }`}
                >
                  {URGENCY_TIER_META[displayedInfoSub.urgencyTier].label}
                </span>
                <span className="text-[11px] font-mono font-bold text-slate-700 tabular-nums">
                  {displayedInfoSub.gapScore}/100
                </span>
              </div>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                ต.{displayedInfoSub.subdistrict.nameTh} · {displayedInfoSub.districtNameTh}
              </p>
              <p className="text-[11px] text-slate-700 tabular-nums">
                ในตำบล: พร้อมใช้{' '}
                <strong>
                  {displayedInfoSub.readyDevices}/{displayedInfoSub.totalDevices}
                </strong>{' '}
                เครื่อง (24 ชม. <strong>{displayedInfoSub.ready24hDevices}</strong>)
              </p>
              <p className="text-[11px] text-slate-600 tabular-nums">
                ห่างเครื่องพร้อมใช้ใกล้สุด:{' '}
                <strong>
                  {displayedInfoSub.nearestReadyKm !== null
                    ? `${displayedInfoSub.nearestReadyKm.toFixed(1)} กม. (~${
                        displayedInfoSub.estimatedDriveMin ?? '-'
                      } น.)`
                    : 'ไม่พบเครื่องพร้อมใช้'}
                </strong>
              </p>
              {displayedInfoSub.subdistrict.riskFactors.length > 0 && (
                <p className="text-[10px] text-slate-500">
                  {displayedInfoSub.subdistrict.riskFactors
                    .map((r) => RISK_FACTOR_LABELS[r])
                    .join(' · ')}
                </p>
              )}
              <p className="text-[11px] text-slate-700 leading-snug bg-slate-50 border border-slate-200 rounded px-2 py-1">
                {displayedInfoSub.recommendation}
              </p>
              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = displayedInfoSub.subdistrict;
                    setInfoSubReport(null);
                    onSelectSubdistrict?.(null);
                    onPickIncidentLocation(target.centerLat, target.centerLng);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
                >
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  <span>ปักจุดเหตุตำบลนี้</span>
                </button>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${displayedInfoSub.subdistrict.centerLat},${displayedInfoSub.subdistrict.centerLng}&travelmode=driving`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                >
                  <Navigation className="w-3 h-3" aria-hidden="true" />
                  <span>นำทางตำบล</span>
                </a>
              </div>
            </div>
          </InfoWindow>
        )}

        {infoDevice && showAedLayer && (
          <InfoWindow
            position={{ lat: infoDevice.lat, lng: infoDevice.lng }}
            pixelOffset={[0, -34]}
            onCloseClick={() => setInfoDevice(null)}
          >
            <div className="max-w-[230px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[11px] font-mono font-bold ${
                    infoDevice.rank === 1
                      ? 'text-violet-700'
                      : infoDevice.rank === 2
                        ? 'text-indigo-700'
                        : 'text-orange-700'
                  }`}
                >
                  อันดับ #{infoDevice.rank} · พร้อมใช้งาน
                </span>
              </div>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                {infoDevice.locationName}
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>{DISTRICT_MAP[infoDevice.districtId]?.nameTh ?? infoDevice.districtId}</span>
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <Clock className="w-3 h-3 text-sky-600 shrink-0" aria-hidden="true" />
                <span>{infoDevice.is24Hours ? 'เข้าถึงได้ 24 ชม.' : 'ตามเวลาทำการ'}</span>
              </p>
              {incidentOrigin && (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&origin=${incidentOrigin.lat},${incidentOrigin.lng}&destination=${infoDevice.lat},${infoDevice.lng}&travelmode=driving`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                >
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  <span>เปิดนำทาง Google Maps</span>
                </a>
              )}
            </div>
          </InfoWindow>
        )}

        {infoEms && showEmsLayer && (
          <InfoWindow
            position={{ lat: infoEms.lat, lng: infoEms.lng }}
            pixelOffset={[0, -30]}
            onCloseClick={() => setInfoEms(null)}
          >
            <div className="max-w-[240px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`text-[11px] font-mono font-bold ${getEmsLevelVisual(infoEms.unitLevel).textClass}`}>
                    รถพยาบาล #{infoEms.rank} · {infoEms.unitLevel} ({infoEms.vehicleCount} คัน)
                  </span>
                  {infoEms.hasAed && <EmsAedBadge />}
                </div>
                <EmsStatusBadge status={infoEms.status} compact />
              </div>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                {infoEms.stationName}
              </p>
              <p className="text-[11px] text-slate-600">
                {DISTRICT_MAP[infoEms.districtId]?.nameTh ?? infoEms.districtId} · {infoEms.agencyName}
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <Phone className="w-3 h-3 text-rose-600 shrink-0" aria-hidden="true" />
                <span>โทร {infoEms.contactPhone || '1669'}</span>
              </p>
              {infoEms.radioChannel && (
                <p className="text-[11px] text-slate-600 flex items-center gap-1">
                  <Radio className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>วิทยุ: {infoEms.radioChannel}</span>
                </p>
              )}
              {incidentOrigin && (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&origin=${infoEms.lat},${infoEms.lng}&destination=${incidentOrigin.lat},${incidentOrigin.lng}&travelmode=driving`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
                >
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  <span>เส้นทางรถพยาบาลไปจุดเกิดเหตุ</span>
                </a>
              )}
            </div>
          </InfoWindow>
        )}

        <DispatcherRoutesBatchCalculator
          incidentOrigin={incidentOrigin}
          routeCandidates={routeCandidates}
          searchTick={searchTick}
          onRoutesResolved={onRoutesResolved}
        />
      </GoogleMap>
    </div>
  );
}
