import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  APILoadingStatus,
  APIProvider,
  useApiLoadingStatus,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  getGoogleMapsApiKey,
  hasGoogleMapsApiKey,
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
import {
  type ComputedGoogleRoute,
  type ComputedGoogleRouteStep,
  GoogleAedMap,
  type GoogleAedMapProps,
  GooglePinPickerMap,
} from './GoogleAedMap';
import {
  DispatcherGoogleMap,
  type DispatcherGoogleMapProps,
} from './DispatcherGoogleMap';
import {
  GoogleChumphonAedScannerPortal,
  GooglePlaceSearchBox,
} from './GooglePlacesTools';
import type { EmsStation } from '../types/aed';
import type { GoogleMapsDiscoveredPlace } from '../utils/chumphonPlaceMatcher';
import type { SearchableAedDevice } from '../utils/chumphonPlaceSearch';

const MAPS_LIBRARIES: string[] = ['marker', 'places', 'routes'];

function SingletonApiStatusWatcher() {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      markGoogleMapsQuotaExceeded(
        'ไม่สามารถยืนยันสิทธิ์ Google Maps API หรือโควตาการใช้งานเต็ม ระบบสลับมาใช้แผนที่ 8 อำเภอชุมพรอัตโนมัติ'
      );
    } else if (status === APILoadingStatus.FAILED) {
      markGoogleMapsFatalError(
        'ไม่สามารถโหลดแผนที่ Google Maps ได้ชั่วคราว ระบบกำลังแสดงแผนที่ 8 อำเภอจังหวัดชุมพรแทน'
      );
    }
  }, [status]);

  return null;
}

export interface PinPickerPortalRequest {
  slotEl: HTMLElement | null;
  lat: number;
  lng: number;
  onSelectCoords: (nextLat: number, nextLng: number) => void;
}

export interface PlaceSearchPortalRequest {
  slotEl: HTMLElement | null;
  initialQuery?: string;
  localDevices?: SearchableAedDevice[];
  localEmsStations?: EmsStation[];
  onSelectPlace: (place: GoogleMapsDiscoveredPlace) => void;
}

export interface ChumphonAedScannerRequest {
  scanTriggerId: number;
  onProgress: (completedQueries: number, totalQueries: number, currentQuery: string) => void;
  onComplete: (places: GoogleMapsDiscoveredPlace[]) => void;
  onError: (message: string) => void;
}

export interface DispatcherMapPortalRequest {
  slotEl: HTMLElement | null;
  props: DispatcherGoogleMapProps;
}

export interface EmergencyRouteCandidate {
  id: string;
  lat: number;
  lng: number;
}

export interface EmergencyRoutesPortalRequest {
  requestKey: string;
  originLat: number;
  originLng: number;
  travelMode: 'DRIVING' | 'WALKING';
  candidates: EmergencyRouteCandidate[];
  onResolved: (
    requestKey: string,
    status: 'ready' | 'error',
    routesByDeviceId: Record<string, ComputedGoogleRoute>,
    errorMsg: string | null
  ) => void;
}

function EmergencyRoutesBatchCalculator({
  requestKey,
  originLat,
  originLng,
  travelMode,
  candidates,
  onResolved,
}: EmergencyRoutesPortalRequest) {
  const routesLib = useMapsLibrary('routes');
  const onResolvedRef = useRef(onResolved);
  const lastCompletedKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);

  useEffect(() => {
    onResolvedRef.current = onResolved;
  }, [onResolved]);

  const candidatesKey = candidates
    .map((c) => `${c.id}@${c.lat.toFixed(5)},${c.lng.toFixed(5)}`)
    .join('|');

  useEffect(() => {
    if (!requestKey || candidates.length === 0) return;

    const cachedResults: Record<string, ComputedGoogleRoute> = {};
    const missingCandidates: EmergencyRouteCandidate[] = [];

    for (const candidate of candidates) {
      const cacheKey = buildRouteCacheKey(
        originLat,
        originLng,
        candidate.lat,
        candidate.lng,
        travelMode
      );
      const cached = getCachedGoogleRoute(cacheKey);
      if (cached) {
        cachedResults[candidate.id] = cached.route;
      } else {
        missingCandidates.push(candidate);
      }
    }

    if (missingCandidates.length === 0) {
      lastCompletedKeyRef.current = requestKey;
      inFlightKeyRef.current = null;
      onResolvedRef.current(requestKey, 'ready', cachedResults, null);
      return;
    }

    if (!routesLib) {
      return;
    }

    if (lastCompletedKeyRef.current === requestKey || inFlightKeyRef.current === requestKey) {
      return;
    }

    let cancelled = false;
    inFlightKeyRef.current = requestKey;

    const computeBatch = async () => {
      const mergedResults: Record<string, ComputedGoogleRoute> = { ...cachedResults };
      let hitQuota = false;
      let anyErrorMsg: string | null = null;

      await Promise.allSettled(
        missingCandidates.map(async (candidate) => {
          if (cancelled || hitQuota) return;
          const cacheKey = buildRouteCacheKey(
            originLat,
            originLng,
            candidate.lat,
            candidate.lng,
            travelMode
          );
          try {
            const payload = await runDeduplicatedRouteRequest(
              cacheKey,
              async (): Promise<CachedGoogleRoutePayload | null> => {
                const res = await routesLib.Route.computeRoutes({
                  origin: { lat: originLat, lng: originLng },
                  destination: { lat: candidate.lat, lng: candidate.lng },
                  travelMode: travelMode as google.maps.TravelModeString,
                  fields: [
                    'path',
                    'distanceMeters',
                    'durationMillis',
                    'viewport',
                    'legs',
                    'localizedValues',
                  ],
                  language: 'th',
                  region: 'TH',
                });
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
              }
            );
            if (payload && payload.route && payload.route.distanceMeters >= 0) {
              mergedResults[candidate.id] = payload.route;
            }
          } catch (err: unknown) {
            const sanitized = sanitizeGoogleMapsErrorMessage(err);
            if (
              isQuotaErrorText(sanitized) ||
              sanitized.includes('429') ||
              sanitized.includes('RESOURCE_EXHAUSTED')
            ) {
              hitQuota = true;
            }
            anyErrorMsg = sanitized;
          }
        })
      );

      if (cancelled) return;
      inFlightKeyRef.current = null;
      lastCompletedKeyRef.current = requestKey;

      const resolvedCount = Object.keys(mergedResults).length;
      if (resolvedCount > 0) {
        onResolvedRef.current(
          requestKey,
          'ready',
          mergedResults,
          hitQuota
            ? 'โควตาคำนวณเส้นทาง Google Maps ถึงขีดจำกัดบางรายการ — แสดงผลตามเส้นทางที่คำนวณได้ล่าสุด'
            : null
        );
      } else {
        onResolvedRef.current(
          requestKey,
          'error',
          {},
          hitQuota
            ? 'โควตา Google Routes เต็มชั่วคราว — แสดงระยะทางตรงสำรอง (ปุ่มนำทาง Google Maps ยังเปิดเส้นทางจริงได้)'
            : anyErrorMsg
              ? 'ไม่สามารถคำนวณระยะทางถนนจาก Google Maps ได้ชั่วคราว — แสดงระยะทางตรงสำรอง (กดปุ่มนำทาง Google Maps เพื่อดูเส้นทางจริง)'
              : 'ไม่พบเส้นทางถนนจาก Google Maps — แสดงระยะทางตรงสำรอง'
        );
      }
    };

    void computeBatch();

    return () => {
      cancelled = true;
    };
  }, [routesLib, requestKey, originLat, originLng, travelMode, candidatesKey, candidates]);

  return null;
}

interface GoogleMapsSingletonHostProps {
  activated: boolean;
  quotaExceeded: boolean;
  fatalError: string | null;
  mainMapSlotEl: HTMLElement | null;
  mainMapProps: GoogleAedMapProps | null;
  dispatcherMap?: DispatcherMapPortalRequest | null;
  dispatcherPlaceSearch?: PlaceSearchPortalRequest | null;
  pinPicker: PinPickerPortalRequest | null;
  placeSearch: PlaceSearchPortalRequest | null;
  aedScanner: ChumphonAedScannerRequest | null;
  emergencyRoutes?: EmergencyRoutesPortalRequest | null;
}

/**
 * Single root Google Maps APIProvider loader.
 * Ensures the Google Maps JavaScript API script is loaded AT MOST ONCE per session
 * and shared across DashboardView, MapView, DispatcherView, AedFormModal, and Chumphon Google Maps AED scanner.
 */
export function GoogleMapsSingletonHost({
  activated,
  quotaExceeded,
  fatalError,
  mainMapSlotEl,
  mainMapProps,
  dispatcherMap,
  dispatcherPlaceSearch,
  pinPicker,
  placeSearch,
  aedScanner,
  emergencyRoutes,
}: GoogleMapsSingletonHostProps) {
  const apiKey = getGoogleMapsApiKey();

  if (!activated || !hasGoogleMapsApiKey() || quotaExceeded || Boolean(fatalError)) {
    return null;
  }

  return (
    <APIProvider
      apiKey={apiKey}
      language="th"
      region="TH"
      libraries={MAPS_LIBRARIES}
      onError={(err) => {
        const sanitized = sanitizeGoogleMapsErrorMessage(err);
        if (isQuotaErrorText(sanitized)) {
          markGoogleMapsQuotaExceeded();
        } else {
          markGoogleMapsFatalError(
            'ไม่สามารถโหลดแผนที่ Google Maps ได้ชั่วคราว ระบบกำลังแสดงแผนที่ 8 อำเภอจังหวัดชุมพรแทน'
          );
        }
      }}
    >
      <SingletonApiStatusWatcher />
      {emergencyRoutes && <EmergencyRoutesBatchCalculator {...emergencyRoutes} />}
      {mainMapSlotEl &&
        mainMapProps &&
        createPortal(<GoogleAedMap {...mainMapProps} />, mainMapSlotEl)}
      {pinPicker?.slotEl &&
        createPortal(
          <GooglePinPickerMap
            lat={pinPicker.lat}
            lng={pinPicker.lng}
            onSelectCoords={pinPicker.onSelectCoords}
          />,
          pinPicker.slotEl
        )}
      {placeSearch?.slotEl &&
        createPortal(
          <GooglePlaceSearchBox
            initialQuery={placeSearch.initialQuery}
            localDevices={placeSearch.localDevices}
            localEmsStations={placeSearch.localEmsStations}
            onSelectPlace={placeSearch.onSelectPlace}
          />,
          placeSearch.slotEl
        )}
      {dispatcherMap?.slotEl &&
        createPortal(<DispatcherGoogleMap {...dispatcherMap.props} />, dispatcherMap.slotEl)}
      {dispatcherPlaceSearch?.slotEl &&
        createPortal(
          <GooglePlaceSearchBox
            initialQuery={dispatcherPlaceSearch.initialQuery}
            localDevices={dispatcherPlaceSearch.localDevices}
            localEmsStations={dispatcherPlaceSearch.localEmsStations}
            placeholder="พิมพ์ชื่อสถานที่จุดเกิดเหตุในชุมพร (เช่น ศาลากลาง, ตลาด, แยกปฐมพร...)"
            onSelectPlace={dispatcherPlaceSearch.onSelectPlace}
          />,
          dispatcherPlaceSearch.slotEl
        )}
      {aedScanner && aedScanner.scanTriggerId > 0 && (
        <GoogleChumphonAedScannerPortal
          scanTriggerId={aedScanner.scanTriggerId}
          onProgress={aedScanner.onProgress}
          onComplete={aedScanner.onComplete}
          onError={aedScanner.onError}
        />
      )}
    </APIProvider>
  );
}
