import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  MapMouseEvent,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Ambulance, Clock, Eye, MapPin, Navigation, Radio } from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { RISK_FACTOR_LABELS } from '../data/chumphonSubdistricts';
import {
  isQuotaErrorText,
  markGoogleMapsFatalError,
  markGoogleMapsQuotaExceeded,
  sanitizeGoogleMapsErrorMessage,
} from '../lib/googleMapsLoader';
import {
  buildRouteCacheKey,
  getCachedGoogleRoute,
  runDeduplicatedRouteRequest,
  type CachedGoogleRoutePayload,
} from '../lib/routeCache';
import { AedDevice, EmsStation, type MapOriginPoint } from '../types/aed';
import {
  type CoverageUrgencyTier,
  type SubdistrictCoverageReport,
  URGENCY_TIER_META,
} from '../utils/aedCoverageAnalysis';
import {
  AED_PIN_PALETTE,
  AmbulancePinGraphic,
  EmsAedBadge,
  getEmsLevelVisual,
} from './AedSymbols';
import { AedStatusIndicator, EmsStatusBadge, getEmsStatusVisual } from './StatusText';

export type { MapOriginPoint };

export interface ComputedGoogleRouteStep {
  instruction: string;
  distanceText: string | null;
}

export interface ComputedGoogleRoute {
  distanceMeters: number;
  durationMillis: number;
  distanceText: string | null;
  durationText: string | null;
  steps: ComputedGoogleRouteStep[];
}

export interface GoogleAedMapProps {
  devices: AedDevice[];
  activeDevice: AedDevice | null;
  shouldPanToActive?: boolean;
  emsStations?: EmsStation[];
  subdistricts?: SubdistrictCoverageReport[];
  showAedLayer?: boolean;
  showEmsLayer?: boolean;
  showSubdistrictLayer?: boolean;
  selectedEmsId?: string | null;
  selectedSubdistrictId?: string | null;
  userOrigin: MapOriginPoint | null;
  pickOriginMode: boolean;
  mapTypeId: 'roadmap' | 'hybrid' | 'terrain';
  travelMode: 'DRIVING' | 'WALKING';
  computeRealRoute: boolean;
  resetViewTick: number;
  isVisible: boolean;
  isExpanded?: boolean;
  onSelectDeviceId: (id: string) => void;
  onSelectEmsStation?: (station: EmsStation | null) => void;
  onSelectSubdistrict?: (report: SubdistrictCoverageReport | null) => void;
  onPickOrigin: (lat: number, lng: number) => void;
  onOpenDetail: (device: AedDevice) => void;
  onRouteComputed: (route: ComputedGoogleRoute | null, errorMsg: string | null) => void;
}

export const MAIN_AED_MAP_ID = 'main-aed-map';
export const PIN_PICKER_MAP_ID = 'pin-picker-map';

const CHUMPHON_CENTER = { lat: 10.33, lng: 99.1 };
const CHUMPHON_8_DISTRICTS_BOUNDS = {
  south: 9.72,
  west: 98.72,
  north: 10.95,
  east: 99.48,
};
const Z_INDEX_SELECTED = 1000;
const Z_INDEX_HOVER = 999;

interface AedAdvancedMarkerProps {
  device: AedDevice;
  isSelected: boolean;
  baseZIndex: number;
  onSelect: (device: AedDevice, markerEl: google.maps.marker.AdvancedMarkerElement | null) => void;
}

const AedAdvancedMarker = React.memo(function AedAdvancedMarker({
  device,
  isSelected,
  baseZIndex,
  onSelect,
}: AedAdvancedMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [hovered, setHovered] = useState(false);

  const pinPalette = AED_PIN_PALETTE[device.status] ?? AED_PIN_PALETTE.out_of_service;

  const zIndex = isSelected ? Z_INDEX_SELECTED : hovered ? Z_INDEX_HOVER : baseZIndex;

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: device.lat, lng: device.lng }}
      zIndex={zIndex}
      title={device.locationName}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => onSelect(device, marker)}
    >
      <div className="relative flex flex-col items-center cursor-pointer select-none">
        {isSelected && (
          <div className="mb-1 px-2.5 py-1 rounded-md bg-slate-900 text-white text-[11px] font-semibold shadow-md border border-white max-w-[230px] sm:max-w-[280px] text-center leading-tight break-words">
            {device.locationName}
          </div>
        )}
        <div
          className={`transition-transform duration-150 ${
            isSelected ? 'scale-115' : hovered ? 'scale-110' : 'scale-100'
          }`}
        >
          {(() => {
            const isReadyPin = device.status === 'ready';
            const pinW = isSelected ? (isReadyPin ? 25 : 28) : isReadyPin ? 18 : 23;
            const pinH = isSelected ? (isReadyPin ? 31 : 35) : isReadyPin ? 23 : 29;
            return (
              <svg
                width={pinW}
                height={pinH}
                viewBox="0 0 32 40"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="drop-shadow-md"
              >
                {isSelected && (
                  <ellipse cx="16" cy="37" rx="9" ry="3" fill="#1D4ED8" fillOpacity="0.28" />
                )}
                <path
                  d="M16 38C16 38 4 24.8 4 15C4 8.37258 9.37258 3 16 3C22.6274 3 28 8.37258 28 15C28 24.8 16 38 16 38Z"
                  fill={pinPalette.bg}
                  stroke={isSelected ? '#1D4ED8' : '#FFFFFF'}
                  strokeWidth={isSelected ? 2.5 : 2}
                />
                <circle cx="16" cy="14.5" r="8" fill="#FFFFFF" />
                <path
                  d="M16 19.6C16 19.6 11 16.4 11 13.3C11 11.7 12.2 10.6 13.6 10.6C14.6 10.6 15.5 11.2 16 12C16.5 11.2 17.4 10.6 18.4 10.6C19.8 10.6 21 11.7 21 13.3C21 16.4 16 19.6 16 19.6Z"
                  fill={pinPalette.heart}
                />
                <path
                  d="M16.5 11.9L14.7 14.6H16.1L15.6 17.4L17.5 14.4H16.1L16.5 11.9Z"
                  fill="#FEF08A"
                />
              </svg>
            );
          })()}
        </div>
      </div>
    </AdvancedMarker>
  );
});

interface EmsAdvancedMarkerProps {
  station: EmsStation;
  isSelected: boolean;
  baseZIndex: number;
  onSelect: (station: EmsStation, markerEl: google.maps.marker.AdvancedMarkerElement | null) => void;
}

const EmsAdvancedMarker = React.memo(function EmsAdvancedMarker({
  station,
  isSelected,
  baseZIndex,
  onSelect,
}: EmsAdvancedMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [hovered, setHovered] = useState(false);
  const vis = getEmsLevelVisual(station.unitLevel);
  const statusVis = getEmsStatusVisual(station.status);

  const zIndex = isSelected ? Z_INDEX_SELECTED + 50 : hovered ? Z_INDEX_HOVER : baseZIndex;

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: station.lat, lng: station.lng }}
      zIndex={zIndex}
      title={`${station.unitLevel}${station.hasAed ? ' +AED' : ''}: ${station.stationName} (${statusVis.shortLabel})`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => onSelect(station, marker)}
    >
      <div className="relative flex flex-col items-center cursor-pointer select-none">
        {isSelected && (
          <div className="mb-1 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold shadow-md border border-white max-w-[230px] text-center leading-tight break-words">
            {station.unitLevel}
            {station.hasAed ? ' +AED' : ''} · {station.stationName}
          </div>
        )}
        <div
          className={`relative flex flex-col items-center transition-transform duration-150 ${
            isSelected ? 'scale-120' : hovered ? 'scale-110' : 'scale-100'
          }`}
        >
          <AmbulancePinGraphic level={station.unitLevel} isSelected={isSelected} />
          <div className="-mt-1 flex items-center gap-0.5">
            <span
              className={`px-1.5 py-[1px] rounded text-[9px] font-extrabold leading-tight shadow-xs border border-white ${vis.solidClass}`}
            >
              {station.unitLevel}
            </span>
            {station.hasAed && <EmsAedBadge compact />}
          </div>
          <span
            className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white ${statusVis.dotClass}`}
            title={statusVis.label}
          />
        </div>
      </div>
    </AdvancedMarker>
  );
});

const SUBDISTRICT_PIN_COLORS: Record<
  CoverageUrgencyTier,
  { fill: string; ring: string; badgeBg: string }
> = {
  critical: { fill: '#E11D48', ring: '#FFE4E6', badgeBg: 'bg-rose-600' },
  high: { fill: '#D97706', ring: '#FEF3C7', badgeBg: 'bg-amber-600' },
  moderate: { fill: '#0284C7', ring: '#E0F2FE', badgeBg: 'bg-sky-600' },
  adequate: { fill: '#059669', ring: '#D1FAE5', badgeBg: 'bg-emerald-600' },
};

interface SubdistrictAdvancedMarkerProps {
  report: SubdistrictCoverageReport;
  isSelected: boolean;
  baseZIndex: number;
  onSelect: (
    report: SubdistrictCoverageReport,
    markerEl: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
}

const SubdistrictAdvancedMarker = React.memo(function SubdistrictAdvancedMarker({
  report,
  isSelected,
  baseZIndex,
  onSelect,
}: SubdistrictAdvancedMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [hovered, setHovered] = useState(false);
  const colors = SUBDISTRICT_PIN_COLORS[report.urgencyTier];
  const meta = URGENCY_TIER_META[report.urgencyTier];

  const zIndex = isSelected ? Z_INDEX_SELECTED + 30 : hovered ? Z_INDEX_HOVER : baseZIndex;

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: report.subdistrict.centerLat, lng: report.subdistrict.centerLng }}
      zIndex={zIndex}
      title={`ต.${report.subdistrict.nameTh} (${report.districtNameTh}) · ${meta.shortLabel}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => onSelect(report, marker)}
    >
      <div className="relative flex flex-col items-center cursor-pointer select-none">
        {(isSelected || hovered) && (
          <div className="mb-1 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold shadow-md border border-white max-w-[220px] text-center leading-tight whitespace-nowrap">
            ต.{report.subdistrict.nameTh} · {meta.shortLabel}
          </div>
        )}
        <div
          className={`flex items-center justify-center rounded-md border-2 border-white shadow-md font-mono font-extrabold text-white transition-transform duration-150 ${
            colors.badgeBg
          } ${isSelected ? 'w-7 h-7 text-xs scale-115 ring-2 ring-slate-900/40' : hovered ? 'w-6 h-6 text-[11px] scale-110' : 'w-5 h-5 text-[10px]'}`}
        >
          {report.urgencyRankNumber}
        </div>
      </div>
    </AdvancedMarker>
  );
});

interface GoogleRoutesApiExecutorProps {
  cacheKey: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode: 'DRIVING' | 'WALKING';
  onSuccess: (payload: CachedGoogleRoutePayload) => void;
  onFallback: (msg: string) => void;
}

/**
 * Dynamically loads Google Routes library ONLY when computeRealRoute is requested and not cached.
 */
function GoogleRoutesApiExecutor({
  cacheKey,
  originLat,
  originLng,
  destLat,
  destLng,
  travelMode,
  onSuccess,
  onFallback,
}: GoogleRoutesApiExecutorProps) {
  const routesLib = useMapsLibrary('routes');

  useEffect(() => {
    if (!routesLib) return;
    let cancelled = false;

    const debounceTimer = window.setTimeout(() => {
      if (cancelled) return;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode: travelMode as google.maps.TravelModeString,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs', 'localizedValues'],
        language: 'th',
        region: 'TH',
      };

      runDeduplicatedRouteRequest(cacheKey, async () => {
        const res = await routesLib.Route.computeRoutes(request);
        const primaryRoute = res.routes?.[0];
        if (!primaryRoute) return null;

        const path: google.maps.LatLngLiteral[] = (primaryRoute.path ?? []).map((pt) => ({
          lat:
            typeof (pt as unknown as { lat: unknown }).lat === 'function'
              ? (pt as unknown as { lat: () => number }).lat()
              : pt.lat,
          lng:
            typeof (pt as unknown as { lng: unknown }).lng === 'function'
              ? (pt as unknown as { lng: () => number }).lng()
              : pt.lng,
        }));
        const vp = primaryRoute.viewport ? primaryRoute.viewport.toJSON() : null;

        const steps: ComputedGoogleRouteStep[] =
          primaryRoute.legs?.[0]?.steps
            ?.map((step) => ({
              instruction: step.instructions || '',
              distanceText: step.localizedValues?.distance || null,
            }))
            .filter((s) => s.instruction.trim().length > 0) ?? [];

        return {
          route: {
            distanceMeters: primaryRoute.distanceMeters ?? 0,
            durationMillis: primaryRoute.durationMillis ?? 0,
            distanceText: primaryRoute.localizedValues?.distance ?? null,
            durationText: primaryRoute.localizedValues?.duration ?? null,
            steps,
          },
          path,
          viewport: vp,
        };
      })
        .then((payload) => {
          if (cancelled) return;
          if (!payload) {
            onFallback('ไม่พบเส้นทางถนนสำหรับจุดที่เลือก ระบบกำลังแสดงแนวเส้นทางและระยะประมาณการแทน');
            return;
          }
          onSuccess(payload);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const sanitized = sanitizeGoogleMapsErrorMessage(err);
          console.warn('Google Routes fallback:', sanitized);
          const isQuota =
            isQuotaErrorText(sanitized) ||
            sanitized.includes('429') ||
            sanitized.includes('RESOURCE_EXHAUSTED');
          // Gracefully fall back to geodesic polyline + external Google Maps navigation button
          // without shutting down the interactive map itself.
          onFallback(
            isQuota
              ? 'โควตาคำนวณเส้นทางถนนจริงเต็มชั่วคราว — แสดงแนวเส้นทางและระยะประมาณการแทน (กดปุ่ม "เปิดนำทาง Google Maps" เพื่อนำทางเต็มรูปแบบได้ทันที)'
              : 'ขณะนี้ไม่สามารถคำนวณเส้นทางถนนจริงในหน้าเว็บได้ ระบบแสดงแนวเส้นทางและระยะประมาณการแทน (กดปุ่ม "เปิดนำทาง Google Maps" เพื่อนำทางเต็มรูปแบบได้ทันที)'
          );
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
    };
  }, [
    routesLib,
    cacheKey,
    originLat,
    originLng,
    destLat,
    destLng,
    travelMode,
    onSuccess,
    onFallback,
  ]);

  return null;
}

interface GoogleRouteControllerProps {
  originLat: number | null;
  originLng: number | null;
  destLat: number | null;
  destLng: number | null;
  travelMode: 'DRIVING' | 'WALKING';
  computeRealRoute: boolean;
  onRouteComputed: (route: ComputedGoogleRoute | null, errorMsg: string | null) => void;
}

function GoogleRouteController({
  originLat,
  originLng,
  destLat,
  destLng,
  travelMode,
  computeRealRoute,
  onRouteComputed,
}: GoogleRouteControllerProps) {
  const map = useMap(MAIN_AED_MAP_ID);
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastRenderedKeyRef = useRef<string | null>(null);
  const [pendingFetchKey, setPendingFetchKey] = useState<string | null>(null);

  const clearPolylines = useCallback(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
  }, []);

  const fitOriginAndDeviceBounds = useCallback(
    (oLat: number, oLng: number, dLat: number, dLng: number) => {
      if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) return;
      const bounds = new google.maps.LatLngBounds();
      bounds.extend({ lat: oLat, lng: oLng });
      bounds.extend({ lat: dLat, lng: dLng });
      map.fitBounds(bounds, 64);
    },
    [map]
  );

  const drawGeodesicFallback = useCallback(
    (oLat: number, oLng: number, dLat: number, dLng: number) => {
      if (!map) return;
      clearPolylines();
      if (typeof google !== 'undefined' && google.maps?.Polyline) {
        const line = new google.maps.Polyline({
          path: [
            { lat: oLat, lng: oLng },
            { lat: dLat, lng: dLng },
          ],
          geodesic: true,
          strokeColor: '#0284C7',
          strokeOpacity: 0.78,
          strokeWeight: 4,
          map,
        });
        polylinesRef.current = [line];
      }
      fitOriginAndDeviceBounds(oLat, oLng, dLat, dLng);
    },
    [map, clearPolylines, fitOriginAndDeviceBounds]
  );

  const renderCachedPayload = useCallback(
    (
      payload: CachedGoogleRoutePayload,
      key: string,
      oLat: number,
      oLng: number,
      dLat: number,
      dLng: number
    ) => {
      if (!map) return;
      clearPolylines();
      if (payload.path.length > 0 && typeof google !== 'undefined' && google.maps?.Polyline) {
        const polyline = new google.maps.Polyline({
          path: payload.path,
          geodesic: true,
          strokeColor: travelMode === 'WALKING' ? '#0284C7' : '#2563EB',
          strokeOpacity: 0.92,
          strokeWeight: travelMode === 'WALKING' ? 5 : 6,
          map,
        });
        polylinesRef.current = [polyline];
      }

      if (payload.viewport) {
        map.fitBounds(payload.viewport, 56);
      } else {
        fitOriginAndDeviceBounds(oLat, oLng, dLat, dLng);
      }
      lastRenderedKeyRef.current = key;
      setPendingFetchKey(null);
      onRouteComputed(payload.route, null);
    },
    [map, travelMode, clearPolylines, fitOriginAndDeviceBounds, onRouteComputed]
  );

  useEffect(() => {
    if (
      !map ||
      originLat === null ||
      originLng === null ||
      destLat === null ||
      destLng === null
    ) {
      clearPolylines();
      lastRenderedKeyRef.current = null;
      setPendingFetchKey(null);
      onRouteComputed(null, null);
      return;
    }

    const cacheKey = buildRouteCacheKey(
      originLat,
      originLng,
      destLat,
      destLng,
      travelMode
    );

    const immediateCached = getCachedGoogleRoute(cacheKey);
    if (immediateCached) {
      if (lastRenderedKeyRef.current !== cacheKey || polylinesRef.current.length === 0) {
        renderCachedPayload(immediateCached, cacheKey, originLat, originLng, destLat, destLng);
      } else {
        setPendingFetchKey(null);
      }
      return;
    }

    // Always show instant zero-quota geodesic line + estimated distance first
    drawGeodesicFallback(originLat, originLng, destLat, destLng);
    lastRenderedKeyRef.current = null;
    onRouteComputed(null, null);

    // Only load Google Routes API if explicitly requested (GPS nearest or button click)
    setPendingFetchKey(computeRealRoute ? cacheKey : null);
  }, [
    map,
    originLat,
    originLng,
    destLat,
    destLng,
    travelMode,
    computeRealRoute,
    clearPolylines,
    drawGeodesicFallback,
    renderCachedPayload,
    onRouteComputed,
  ]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  if (
    !pendingFetchKey ||
    originLat === null ||
    originLng === null ||
    destLat === null ||
    destLng === null
  ) {
    return null;
  }

  return (
    <GoogleRoutesApiExecutor
      cacheKey={pendingFetchKey}
      originLat={originLat}
      originLng={originLng}
      destLat={destLat}
      destLng={destLng}
      travelMode={travelMode}
      onSuccess={(payload) => {
        renderCachedPayload(payload, pendingFetchKey, originLat, originLng, destLat, destLng);
      }}
      onFallback={(msg) => {
        setPendingFetchKey(null);
        drawGeodesicFallback(originLat, originLng, destLat, destLng);
        onRouteComputed(null, msg);
      }}
    />
  );
}

export function GoogleAedMap({
  devices,
  activeDevice,
  shouldPanToActive = false,
  emsStations = [],
  subdistricts = [],
  showAedLayer = true,
  showEmsLayer = false,
  showSubdistrictLayer = false,
  selectedEmsId = null,
  selectedSubdistrictId = null,
  userOrigin,
  pickOriginMode,
  mapTypeId,
  travelMode,
  computeRealRoute,
  resetViewTick,
  isVisible,
  isExpanded = false,
  onSelectDeviceId,
  onSelectEmsStation,
  onSelectSubdistrict,
  onPickOrigin,
  onOpenDetail,
  onRouteComputed,
}: GoogleAedMapProps) {
  const map = useMap(MAIN_AED_MAP_ID);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasFittedInitialRef = useRef(false);
  const [infoWindowMarker, setInfoWindowMarker] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [infoDevice, setInfoDevice] = useState<AedDevice | null>(null);
  const [infoEmsMarker, setInfoEmsMarker] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [infoEmsStation, setInfoEmsStation] = useState<EmsStation | null>(null);
  const [infoSubMarker, setInfoSubMarker] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [infoSubReport, setInfoSubReport] = useState<SubdistrictCoverageReport | null>(null);

  const fitAllEightDistricts = useCallback(() => {
    if (!map) return;
    if (typeof google !== 'undefined' && google.maps?.LatLngBounds) {
      const bounds = new google.maps.LatLngBounds(
        { lat: CHUMPHON_8_DISTRICTS_BOUNDS.south, lng: CHUMPHON_8_DISTRICTS_BOUNDS.west },
        { lat: CHUMPHON_8_DISTRICTS_BOUNDS.north, lng: CHUMPHON_8_DISTRICTS_BOUNDS.east }
      );
      for (const dev of devices) {
        if (dev.lat >= 9.5 && dev.lat <= 11.2 && dev.lng >= 98.5 && dev.lng <= 99.6) {
          bounds.extend({ lat: dev.lat, lng: dev.lng });
        }
      }
      for (const st of emsStations) {
        if (st.lat >= 9.5 && st.lat <= 11.2 && st.lng >= 98.5 && st.lng <= 99.6) {
          bounds.extend({ lat: st.lat, lng: st.lng });
        }
      }
      map.fitBounds(bounds, { top: 24, right: 16, bottom: 24, left: 16 });
    } else {
      map.setCenter(CHUMPHON_CENTER);
      map.setZoom(9);
    }
  }, [map, devices, emsStations]);

  // Detect Google Maps silent error overlays (.gm-err-container) if quota/auth fails asynchronously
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

  // Ensure existing Map instance refreshes viewport cleanly when returning or toggling expand
  useEffect(() => {
    if (!map || !isVisible) return;
    if (typeof google !== 'undefined' && google.maps?.event) {
      google.maps.event.trigger(map, 'resize');
    }
  }, [map, isVisible, isExpanded]);

  // Frame all 8 Chumphon districts on initial mount
  useEffect(() => {
    if (!map || !isVisible || hasFittedInitialRef.current) return;
    hasFittedInitialRef.current = true;
    if (!userOrigin && !shouldPanToActive) {
      fitAllEightDistricts();
    }
  }, [map, isVisible, userOrigin, shouldPanToActive, fitAllEightDistricts]);

  // Reset camera to full 8-district Chumphon overview when requested
  useEffect(() => {
    if (!map || resetViewTick === 0) return;
    fitAllEightDistricts();
  }, [map, resetViewTick, fitAllEightDistricts]);

  // Smoothly pan to activeDevice ONLY when explicitly selected by the user and no route bounds are active
  const activeDeviceId = activeDevice?.id ?? null;
  const activeLat = activeDevice?.lat ?? null;
  const activeLng = activeDevice?.lng ?? null;
  const hasOrigin = Boolean(userOrigin);

  useEffect(() => {
    if (!map || !shouldPanToActive || activeLat === null || activeLng === null || hasOrigin) return;
    map.panTo({ lat: activeLat, lng: activeLng });
  }, [map, shouldPanToActive, activeDeviceId, activeLat, activeLng, hasOrigin]);

  const selectedEmsStationObj = useMemo(
    () => (showEmsLayer && selectedEmsId ? emsStations.find((s) => s.id === selectedEmsId) ?? null : null),
    [showEmsLayer, selectedEmsId, emsStations]
  );
  const selectedEmsLat = selectedEmsStationObj?.lat ?? null;
  const selectedEmsLng = selectedEmsStationObj?.lng ?? null;

  useEffect(() => {
    if (!map || !showEmsLayer || selectedEmsLat === null || selectedEmsLng === null) return;
    map.panTo({ lat: selectedEmsLat, lng: selectedEmsLng });
  }, [map, showEmsLayer, selectedEmsId, selectedEmsLat, selectedEmsLng]);

  const selectedSubdistrictObj = useMemo(
    () =>
      showSubdistrictLayer && selectedSubdistrictId
        ? subdistricts.find((s) => s.subdistrict.id === selectedSubdistrictId) ?? null
        : null,
    [showSubdistrictLayer, selectedSubdistrictId, subdistricts]
  );
  const selectedSubLat = selectedSubdistrictObj?.subdistrict.centerLat ?? null;
  const selectedSubLng = selectedSubdistrictObj?.subdistrict.centerLng ?? null;

  useEffect(() => {
    if (!map || !showSubdistrictLayer || selectedSubLat === null || selectedSubLng === null) return;
    map.panTo({ lat: selectedSubLat, lng: selectedSubLng });
    const currentZoom = map.getZoom();
    if (typeof currentZoom === 'number' && currentZoom < 11) {
      map.setZoom(11);
    }
  }, [map, showSubdistrictLayer, selectedSubdistrictId, selectedSubLat, selectedSubLng]);

  // Sort markers by latitude descending so southern markers render cleanly in front
  const sortedDevices = useMemo(() => {
    return [...devices].sort((a, b) => b.lat - a.lat);
  }, [devices]);

  const handleMarkerSelect = useCallback(
    (device: AedDevice, markerEl: google.maps.marker.AdvancedMarkerElement | null) => {
      setInfoEmsStation(null);
      setInfoEmsMarker(null);
      setInfoSubReport(null);
      setInfoSubMarker(null);
      onSelectEmsStation?.(null);
      onSelectSubdistrict?.(null);
      onSelectDeviceId(device.id);
      if (markerEl) {
        setInfoWindowMarker(markerEl);
        setInfoDevice(device);
      }
    },
    [onSelectDeviceId, onSelectEmsStation, onSelectSubdistrict]
  );

  const handleEmsMarkerSelect = useCallback(
    (station: EmsStation, markerEl: google.maps.marker.AdvancedMarkerElement | null) => {
      setInfoDevice(null);
      setInfoWindowMarker(null);
      setInfoSubReport(null);
      setInfoSubMarker(null);
      onSelectSubdistrict?.(null);
      onSelectEmsStation?.(station);
      if (markerEl) {
        setInfoEmsMarker(markerEl);
        setInfoEmsStation(station);
      }
    },
    [onSelectEmsStation, onSelectSubdistrict]
  );

  const handleSubdistrictMarkerSelect = useCallback(
    (
      report: SubdistrictCoverageReport,
      markerEl: google.maps.marker.AdvancedMarkerElement | null
    ) => {
      setInfoDevice(null);
      setInfoWindowMarker(null);
      setInfoEmsStation(null);
      setInfoEmsMarker(null);
      onSelectEmsStation?.(null);
      onSelectSubdistrict?.(report);
      if (markerEl) {
        setInfoSubMarker(markerEl);
        setInfoSubReport(report);
      }
    },
    [onSelectEmsStation, onSelectSubdistrict]
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      if (!pickOriginMode && (infoDevice || infoEmsStation || infoSubReport)) {
        setInfoDevice(null);
        setInfoWindowMarker(null);
        setInfoEmsStation(null);
        setInfoEmsMarker(null);
        setInfoSubReport(null);
        setInfoSubMarker(null);
        return;
      }
      const latLng = ev.detail.latLng;
      if (!latLng) return;
      onPickOrigin(Number(latLng.lat.toFixed(5)), Number(latLng.lng.toFixed(5)));
    },
    [pickOriginMode, infoDevice, infoEmsStation, infoSubReport, onPickOrigin]
  );

  const displayedInfoDevice =
    infoDevice && devices.some((d) => d.id === infoDevice.id) ? infoDevice : null;
  const displayedInfoEms =
    showEmsLayer && infoEmsStation && emsStations.some((s) => s.id === infoEmsStation.id)
      ? infoEmsStation
      : null;
  const displayedInfoSub =
    showSubdistrictLayer &&
    infoSubReport &&
    subdistricts.some((s) => s.subdistrict.id === infoSubReport.subdistrict.id)
      ? infoSubReport
      : null;

  return (
    <div
      ref={containerRef}
      className={`w-full relative ${
        isExpanded
          ? 'h-[72dvh] min-h-[460px] sm:h-[640px] lg:h-[calc(100vh-7.5rem)] lg:min-h-[660px] lg:max-h-[920px]'
          : 'h-[56dvh] min-h-[380px] max-h-[540px] sm:h-[540px] sm:max-h-none lg:h-[calc(100vh-10rem)] lg:min-h-[580px] lg:max-h-[800px]'
      } ${pickOriginMode ? 'cursor-crosshair' : ''}`}
    >
      <GoogleMap
        id={MAIN_AED_MAP_ID}
        mapId="DEMO_MAP_ID"
        defaultCenter={CHUMPHON_CENTER}
        defaultZoom={9}
        mapTypeId={mapTypeId}
        gestureHandling="greedy"
        clickableIcons={false}
        streetViewControl
        fullscreenControl
        zoomControl
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={handleMapClick}
        className="w-full h-full"
        style={{ width: '100%', height: '100%' }}
      >
        {showAedLayer &&
          sortedDevices.map((device, index) => (
            <AedAdvancedMarker
              key={device.id}
              device={device}
              isSelected={activeDevice?.id === device.id}
              baseZIndex={index + 1}
              onSelect={handleMarkerSelect}
            />
          ))}

        {showEmsLayer &&
          emsStations.map((station, index) => (
            <EmsAdvancedMarker
              key={station.id}
              station={station}
              isSelected={selectedEmsId === station.id}
              baseZIndex={400 + index}
              onSelect={handleEmsMarkerSelect}
            />
          ))}

        {showSubdistrictLayer &&
          subdistricts.map((report, index) => (
            <SubdistrictAdvancedMarker
              key={report.subdistrict.id}
              report={report}
              isSelected={selectedSubdistrictId === report.subdistrict.id}
              baseZIndex={220 + index}
              onSelect={handleSubdistrictMarkerSelect}
            />
          ))}

        {userOrigin && (
          <AdvancedMarker
            position={{ lat: userOrigin.lat, lng: userOrigin.lng }}
            zIndex={1200}
            title={userOrigin.label}
          >
            <div className="flex flex-col items-center pointer-events-none select-none">
              <div className="mb-1 px-2 py-0.5 rounded-md bg-indigo-950 text-white text-[10px] font-semibold shadow-md border border-white whitespace-nowrap flex items-center gap-1">
                <Navigation className="w-2.5 h-2.5" aria-hidden="true" />
                <span>คุณอยู่ที่นี่</span>
              </div>
              <div className="w-5 h-5 rounded-full bg-indigo-900 border-2 border-white shadow-md flex items-center justify-center">
                <div className="w-2 h-2 rounded-full bg-white" />
              </div>
            </div>
          </AdvancedMarker>
        )}

        {displayedInfoDevice && infoWindowMarker && (
          <InfoWindow
            anchor={infoWindowMarker}
            pixelOffset={[0, -34]}
            onCloseClick={() => {
              setInfoDevice(null);
              setInfoWindowMarker(null);
            }}
          >
            <div className="max-w-[230px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-blue-700">
                  {displayedInfoDevice.locationCategory}
                </span>
                <AedStatusIndicator status={displayedInfoDevice.status} compact />
              </div>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                {displayedInfoDevice.locationName}
              </p>
              <p className="text-[11px] text-slate-600">
                {DISTRICT_MAP[displayedInfoDevice.districtId]?.nameTh ?? displayedInfoDevice.districtId} ·{' '}
                {displayedInfoDevice.agencyName}
              </p>
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Clock className="w-3 h-3 text-sky-600 shrink-0" aria-hidden="true" />
                <span>
                  {displayedInfoDevice.is24Hours ? 'เข้าถึงได้ 24 ชม.' : 'ตามเวลาทำการ'}
                </span>
              </p>
              <button
                type="button"
                onClick={() => onOpenDetail(displayedInfoDevice)}
                className="w-full mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
                <span>ดูรายละเอียดเครื่อง</span>
              </button>
            </div>
          </InfoWindow>
        )}

        {displayedInfoEms && infoEmsMarker && (
          <InfoWindow
            anchor={infoEmsMarker}
            pixelOffset={[0, -28]}
            onCloseClick={() => {
              setInfoEmsStation(null);
              setInfoEmsMarker(null);
              onSelectEmsStation?.(null);
            }}
          >
            <div className="max-w-[240px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className={`text-[11px] font-bold ${getEmsLevelVisual(displayedInfoEms.unitLevel).textClass}`}>
                    {displayedInfoEms.unitLevel === 'BOAT' ? 'เรือพยาบาล' : `EMS ${displayedInfoEms.unitLevel}`}
                  </span>
                  {displayedInfoEms.hasAed && <EmsAedBadge />}
                </div>
                <EmsStatusBadge status={displayedInfoEms.status} />
              </div>
              <p className="text-xs font-bold text-slate-900 leading-snug">
                {displayedInfoEms.stationName}
              </p>
              <p className="text-[11px] text-slate-600">
                {DISTRICT_MAP[displayedInfoEms.districtId]?.nameTh ?? displayedInfoEms.districtId} ·{' '}
                {displayedInfoEms.agencyName}
              </p>
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <Clock className="w-3 h-3 text-sky-600 shrink-0" aria-hidden="true" />
                <span>
                  {displayedInfoEms.dutyHours?.trim() ||
                    (displayedInfoEms.is24Hours
                      ? '00:00–24:00 น. (24 ชม.)'
                      : '08:30–16:30 น. (เวลาทำการ)')}
                </span>
              </p>
              {displayedInfoEms.radioChannel && (
                <p className="text-[11px] text-slate-600 flex items-center gap-1">
                  <Radio className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>วิทยุ: {displayedInfoEms.radioChannel}</span>
                </p>
              )}
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${displayedInfoEms.lat},${displayedInfoEms.lng}&travelmode=driving`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
              >
                <Navigation className="w-3 h-3" aria-hidden="true" />
                <span>
                  {displayedInfoEms.unitLevel === 'BOAT'
                    ? 'นำทางไปจุดจอดเรือพยาบาล'
                    : 'นำทางไปจุดจอดรถพยาบาล'}
                </span>
              </a>
            </div>
          </InfoWindow>
        )}

        {displayedInfoSub && infoSubMarker && (
          <InfoWindow
            anchor={infoSubMarker}
            pixelOffset={[0, -24]}
            onCloseClick={() => {
              setInfoSubReport(null);
              setInfoSubMarker(null);
              onSelectSubdistrict?.(null);
            }}
          >
            <div className="max-w-[260px] p-0.5 space-y-1.5 text-slate-800">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`text-[11px] font-bold ${URGENCY_TIER_META[displayedInfoSub.urgencyTier].textClass}`}>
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
                ในตำบล: พร้อมใช้ <strong>{displayedInfoSub.readyDevices}/{displayedInfoSub.totalDevices}</strong> เครื่อง (24 ชม.{' '}
                <strong>{displayedInfoSub.ready24hDevices}</strong>)
              </p>
              <p className="text-[11px] text-slate-600 tabular-nums">
                ห่างเครื่องพร้อมใช้ใกล้สุด:{' '}
                <strong>
                  {displayedInfoSub.nearestReadyKm !== null
                    ? `${displayedInfoSub.nearestReadyKm.toFixed(1)} กม. (~${displayedInfoSub.estimatedDriveMin ?? '-'} น.)`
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
                {displayedInfoSub.nearestReadyDevice && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = displayedInfoSub.nearestReadyDevice!.id;
                      setInfoSubReport(null);
                      setInfoSubMarker(null);
                      onSelectSubdistrict?.(null);
                      onSelectDeviceId(targetId);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                  >
                    <MapPin className="w-3 h-3" aria-hidden="true" />
                    <span>ดู AED ใกล้สุด</span>
                  </button>
                )}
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

        <GoogleRouteController
          originLat={userOrigin?.lat ?? null}
          originLng={userOrigin?.lng ?? null}
          destLat={activeDevice?.lat ?? null}
          destLng={activeDevice?.lng ?? null}
          travelMode={travelMode}
          computeRealRoute={computeRealRoute}
          onRouteComputed={onRouteComputed}
        />
      </GoogleMap>
    </div>
  );
}

interface GooglePinPickerMapProps {
  lat: number;
  lng: number;
  onSelectCoords: (nextLat: number, nextLng: number) => void;
}

export function GooglePinPickerMap({
  lat,
  lng,
  onSelectCoords,
}: GooglePinPickerMapProps) {
  const map = useMap(PIN_PICKER_MAP_ID);
  const containerRef = useRef<HTMLDivElement | null>(null);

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
          'แผนที่ปักหมุดไม่สามารถโหลดได้ในขณะนี้ สามารถกรอกพิกัดหรือใช้ปุ่ม GPS ได้ตามปกติ'
        );
      }
    };
    inspectErrorDom();
    const observer = new MutationObserver(() => inspectErrorDom());
    observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!map) return;
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
      map.panTo({ lat, lng });
    }
  }, [map, lat, lng]);

  const handleMapClick = (ev: MapMouseEvent) => {
    const pos = ev.detail.latLng;
    if (!pos) return;
    onSelectCoords(Number(pos.lat.toFixed(5)), Number(pos.lng.toFixed(5)));
  };

  return (
    <div ref={containerRef} className="w-full h-full">
      <GoogleMap
        id={PIN_PICKER_MAP_ID}
        mapId="DEMO_MAP_ID"
        defaultCenter={{ lat, lng }}
        defaultZoom={14}
        gestureHandling="greedy"
        clickableIcons={false}
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={handleMapClick}
        className="w-full h-full"
        style={{ width: '100%', height: '100%' }}
      >
        <AdvancedMarker
          position={{ lat, lng }}
          draggable
          title="ลากหมุดหรือคลิกบนแผนที่เพื่อกำหนดตำแหน่งเครื่อง AED"
          onDragEnd={(ev) => {
            const pos = ev.latLng;
            if (!pos) return;
            onSelectCoords(Number(pos.lat().toFixed(5)), Number(pos.lng().toFixed(5)));
          }}
        >
          <div className="flex flex-col items-center cursor-grab active:cursor-grabbing select-none">
            <div className="mb-0.5 px-2 py-0.5 rounded bg-blue-900 text-white text-[10px] font-semibold shadow border border-white whitespace-nowrap">
              ตำแหน่งเครื่อง AED
            </div>
            <svg
              width="28"
              height="36"
              viewBox="0 0 32 40"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="drop-shadow-md"
            >
              <path
                d="M16 38C16 38 4 24.8 4 15C4 8.37258 9.37258 3 16 3C22.6274 3 28 8.37258 28 15C28 24.8 16 38 16 38Z"
                fill="#1D4ED8"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <circle cx="16" cy="14.5" r="7.5" fill="#FFFFFF" />
              <circle cx="16" cy="14.5" r="3.5" fill="#EF4444" />
            </svg>
          </div>
        </AdvancedMarker>
      </GoogleMap>
    </div>
  );
}
