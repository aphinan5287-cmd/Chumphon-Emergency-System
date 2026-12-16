import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  Car,
  ClipboardCheck,
  Clock,
  Crosshair,
  ExternalLink,
  Eye,
  Footprints,
  Globe,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  PhoneCall,
  Radio,
  Route,
  Ship,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildChumphonRouteSvg,
  CHUMPHON_DISTRICTS,
  DISTRICT_MAP,
  estimateTravelTime,
  formatDistanceTh,
  getCompassDirectionTh,
  haversineDistanceKm,
  projectLatLngToSvg,
  unprojectSvgToLatLng,
} from '../data/chumphonDistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  clearGoogleMapsErrorForRetry,
  getGoogleMapsRuntimeState,
  hasGoogleMapsApiKey,
  subscribeGoogleMapsRuntimeState,
} from '../lib/googleMapsLoader';
import { AedDevice, AedStatus, DistrictId, type EmergencySearchState, EmsStation, type MapOriginPoint } from '../types/aed';
import {
  analyzeProvincialAedCoverage,
  type CoverageUrgencyTier,
  type SubdistrictCoverageReport,
  URGENCY_TIER_META,
} from '../utils/aedCoverageAnalysis';
import {
  findNearestReadyAed,
  findNearestReadyAeds,
  isWithinChumphonBounds,
  requestCurrentGpsPosition,
} from '../utils/geolocation';
import { RISK_FACTOR_LABELS } from '../data/chumphonSubdistricts';
import {
  AED_PIN_PALETTE,
  AedPinLegendIcon,
  AmbulanceMapSvgIcon,
  CategoryIcon,
  EmsAedBadge,
  getEmsLevelVisual,
} from './AedSymbols';
import type {
  ComputedGoogleRoute,
  GoogleAedMapProps,
} from './GoogleAedMap';
import { AedStatusIndicator } from './StatusText';

export type { EmergencySearchState };

interface MapViewProps {
  devices: AedDevice[];
  emsStations?: EmsStation[];
  selectedDeviceId: string | null;
  focusMode?: 'combined' | 'aed' | 'ems';
  externalDistrictFilter?: DistrictId | 'all';
  onDistrictFilterChange?: (dist: DistrictId | 'all') => void;
  externalSelectedEmsId?: string | null;
  onSelectEmsStationExternal?: (station: EmsStation | null) => void;
  externalSubdistrictFocus?: { id: string; tick: number } | null;
  externalPickOriginTick?: number;
  canModify: boolean;
  canViewEms?: boolean;
  isAdmin?: boolean;
  userDistrictScope?: DistrictId | 'all';
  isVisible: boolean;
  emergencySearchState: EmergencySearchState;
  travelMode?: 'DRIVING' | 'WALKING';
  onTravelModeChange?: (mode: 'DRIVING' | 'WALKING') => void;
  emergencyRoutesByDeviceId?: Record<string, ComputedGoogleRoute>;
  emergencyRoutesStatus?: 'idle' | 'loading' | 'ready' | 'error';
  emergencyRoutesError?: string | null;
  onManualOriginSelected?: (origin: MapOriginPoint) => void;
  onEmergencyFindNearest: () => void;
  onClearEmergencySearch?: () => void;
  onSelectDeviceId: (id: string | null) => void;
  onOpenDetail: (device: AedDevice) => void;
  onLogInspection: (deviceId: string) => void;
  onReportIssue: (device: AedDevice) => void;
  onOpenGoogleMapsScan: () => void;
  onActivateGoogleMaps: () => void;
  onMainMapSlotChange: (el: HTMLElement | null) => void;
  onMainMapPropsChange: (props: GoogleAedMapProps | null) => void;
  onTrackNavigation?: () => void;
}

export function MapView({
  devices,
  emsStations = [],
  selectedDeviceId,
  focusMode = 'combined',
  externalDistrictFilter,
  onDistrictFilterChange,
  externalSelectedEmsId,
  onSelectEmsStationExternal,
  externalSubdistrictFocus,
  externalPickOriginTick = 0,
  canModify,
  canViewEms = true,
  isAdmin = false,
  userDistrictScope = 'all',
  isVisible,
  emergencySearchState,
  travelMode: externalTravelMode,
  onTravelModeChange,
  emergencyRoutesByDeviceId = {},
  emergencyRoutesStatus = 'idle',
  emergencyRoutesError = null,
  onManualOriginSelected,
  onEmergencyFindNearest,
  onClearEmergencySearch,
  onSelectDeviceId,
  onOpenDetail,
  onLogInspection,
  onReportIssue,
  onOpenGoogleMapsScan,
  onActivateGoogleMaps,
  onMainMapSlotChange,
  onMainMapPropsChange,
  onTrackNavigation,
}: MapViewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const didDragRef = useRef(false);
  const [districtFilter, setDistrictFilterState] = useState<DistrictId | 'all'>(
    externalDistrictFilter ?? 'all'
  );
  const [statusFilter, setStatusFilter] = useState<AedStatus | 'all'>('all');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const [userOrigin, setUserOrigin] = useState<MapOriginPoint | null>(null);
  const [pickOriginMode, setPickOriginMode] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  const isOnline = useOnlineStatus();
  const [mapsRuntime, setMapsRuntime] = useState(() => getGoogleMapsRuntimeState());
  const [mapEngine, setMapEngine] = useState<'google' | 'vector'>('google');
  const [googleMapType, setGoogleMapType] = useState<'roadmap' | 'hybrid' | 'terrain'>('roadmap');
  const [localTravelMode, setLocalTravelMode] = useState<'DRIVING' | 'WALKING'>('DRIVING');
  const travelMode = externalTravelMode ?? localTravelMode;
  const setTravelMode = useCallback(
    (nextMode: 'DRIVING' | 'WALKING') => {
      setLocalTravelMode(nextMode);
      onTravelModeChange?.(nextMode);
    },
    [onTravelModeChange]
  );
  const [computeRealRoute, setComputeRealRoute] = useState(true);
  const [resetViewTick, setResetViewTick] = useState(0);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [googleRoute, setGoogleRoute] = useState<ComputedGoogleRoute | null>(null);
  const [googleRouteNotice, setGoogleRouteNotice] = useState<string | null>(null);
  const [showAedLayer, setShowAedLayer] = useState(focusMode !== 'ems');
  const [showEmsLayer, setShowEmsLayer] = useState(focusMode !== 'aed');
  const [showSubdistrictLayer, setShowSubdistrictLayer] = useState(false);
  const [subdistrictTierFilter, setSubdistrictTierFilter] = useState<'all' | 'underserved'>('all');
  const [selectedEmsId, setSelectedEmsId] = useState<string | null>(externalSelectedEmsId ?? null);
  const [selectedSubdistrictId, setSelectedSubdistrictId] = useState<string | null>(null);
  const [svgPopupType, setSvgPopupType] = useState<'aed' | 'ems' | 'subdistrict' | null>(null);

  const onDistrictFilterChangeRef = useRef(onDistrictFilterChange);
  onDistrictFilterChangeRef.current = onDistrictFilterChange;
  const onSelectEmsStationExternalRef = useRef(onSelectEmsStationExternal);
  onSelectEmsStationExternalRef.current = onSelectEmsStationExternal;
  const onSelectDeviceIdRef = useRef(onSelectDeviceId);
  onSelectDeviceIdRef.current = onSelectDeviceId;
  const onOpenDetailRef = useRef(onOpenDetail);
  onOpenDetailRef.current = onOpenDetail;
  const onActivateGoogleMapsRef = useRef(onActivateGoogleMaps);
  onActivateGoogleMapsRef.current = onActivateGoogleMaps;
  const onMainMapPropsChangeRef = useRef(onMainMapPropsChange);
  onMainMapPropsChangeRef.current = onMainMapPropsChange;

  const districtFilterRef = useRef(districtFilter);
  districtFilterRef.current = districtFilter;

  const setDistrictFilter = useCallback(
    (
      updater:
        | DistrictId
        | 'all'
        | ((prev: DistrictId | 'all') => DistrictId | 'all')
    ) => {
      const next =
        typeof updater === 'function' ? updater(districtFilterRef.current) : updater;
      if (next === districtFilterRef.current) {
        return;
      }
      districtFilterRef.current = next;
      setDistrictFilterState(next);
      onDistrictFilterChangeRef.current?.(next);
    },
    []
  );

  useEffect(() => {
    if (externalDistrictFilter !== undefined) {
      setDistrictFilterState(externalDistrictFilter);
    }
  }, [externalDistrictFilter]);

  useEffect(() => {
    if (externalSelectedEmsId !== undefined) {
      setSelectedEmsId(externalSelectedEmsId);
      if (externalSelectedEmsId) {
        setShowEmsLayer(true);
      }
    }
  }, [externalSelectedEmsId]);

  useEffect(() => {
    if (selectedDeviceId) {
      setShowAedLayer(true);
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    if (!externalSubdistrictFocus || externalSubdistrictFocus.tick === 0) return;
    setShowSubdistrictLayer(true);
    setSubdistrictTierFilter('all');
    setSelectedSubdistrictId(externalSubdistrictFocus.id);
    setSelectedEmsId(null);
    onSelectEmsStationExternalRef.current?.(null);
    onSelectDeviceIdRef.current(null);
    setSvgPopupType('subdistrict');
  }, [externalSubdistrictFocus]);

  useEffect(() => {
    if (!externalPickOriginTick) return;
    setPickOriginMode(true);
    setComputeRealRoute(true);
    setDistrictFilter('all');
    setLocationNotice('แตะจุดที่อยู่จริงของคุณบนแผนที่ เพื่อคำนวณระยะทางจริงและนำทาง Google Maps ไปยัง AED ที่ใกล้ที่สุด');
  }, [externalPickOriginTick, setDistrictFilter]);

  useEffect(() => {
    if (focusMode === 'combined') {
      setShowAedLayer(true);
      setShowEmsLayer(true);
    } else {
      setShowAedLayer(focusMode !== 'ems');
      setShowEmsLayer(focusMode === 'ems');
    }
  }, [focusMode]);

  const effectiveShowEms = Boolean(focusMode !== 'aed' && canViewEms && showEmsLayer);

  useEffect(() => {
    if (!canViewEms) {
      setShowEmsLayer(false);
      setSelectedEmsId(null);
    }
  }, [canViewEms]);

  useEffect(() => {
    return subscribeGoogleMapsRuntimeState((next) => {
      setMapsRuntime(next);
      if (next.quotaExceeded || next.errorMessage) {
        setMapEngine('vector');
      }
    });
  }, []);

  useEffect(() => {
    if (!isOnline) {
      setMapEngine('vector');
    }
  }, [isOnline]);

  useEffect(() => {
    const onRetryRequested = () => {
      if (isOnline && hasGoogleMapsApiKey()) {
        setMapEngine('google');
        onActivateGoogleMapsRef.current();
      }
    };
    window.addEventListener('gmp-retry-requested', onRetryRequested);
    return () => {
      window.removeEventListener('gmp-retry-requested', onRetryRequested);
    };
  }, [isOnline]);

  const hasApiKey = hasGoogleMapsApiKey();
  const googleMapError = mapsRuntime.errorMessage;
  const isGoogleActive =
    isOnline &&
    mapEngine === 'google' &&
    hasApiKey &&
    !mapsRuntime.quotaExceeded &&
    !googleMapError;

  const handleRouteComputed = useCallback(
    (route: ComputedGoogleRoute | null, errorMsg: string | null) => {
      setGoogleRoute(route);
      setGoogleRouteNotice(errorMsg);
    },
    []
  );

  const selectNearestReadyAed = useCallback(
    (origin: { lat: number; lng: number }, list: AedDevice[]) => {
      const nearest = findNearestReadyAed(origin, list);
      if (nearest) {
        onSelectDeviceIdRef.current(nearest.device.id);
      }
    },
    []
  );

  const filteredDevices = useMemo(() => {
    const list = devices.filter((d) => {
      if (districtFilter !== 'all' && d.districtId !== districtFilter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      return true;
    });

    if (!userOrigin) return list;

    return [...list].sort((a, b) => {
      const distA = haversineDistanceKm(userOrigin.lat, userOrigin.lng, a.lat, a.lng);
      const distB = haversineDistanceKm(userOrigin.lat, userOrigin.lng, b.lat, b.lng);
      return distA - distB;
    });
  }, [devices, districtFilter, statusFilter, userOrigin]);

  const activeDevice =
    devices.find((d) => d.id === selectedDeviceId) || filteredDevices[0] || null;

  const filteredEmsStations = useMemo(() => {
    if (!canViewEms) return [];
    const list = emsStations.filter((s) =>
      districtFilter === 'all' ? true : s.districtId === districtFilter
    );
    if (!userOrigin) return list;
    return [...list].sort((a, b) => {
      const distA = haversineDistanceKm(userOrigin.lat, userOrigin.lng, a.lat, a.lng);
      const distB = haversineDistanceKm(userOrigin.lat, userOrigin.lng, b.lat, b.lng);
      return distA - distB;
    });
  }, [canViewEms, emsStations, districtFilter, userOrigin]);

  const activeEmsStation = useMemo(() => {
    if (!effectiveShowEms || !selectedEmsId) return null;
    return filteredEmsStations.find((s) => s.id === selectedEmsId) || null;
  }, [effectiveShowEms, selectedEmsId, filteredEmsStations]);

  const provincialCoverage = useMemo(() => analyzeProvincialAedCoverage(devices), [devices]);

  const districtSubdistricts = useMemo(() => {
    return provincialCoverage.subdistricts.filter((item) =>
      districtFilter === 'all' ? true : item.subdistrict.districtId === districtFilter
    );
  }, [provincialCoverage.subdistricts, districtFilter]);

  const underservedSubdistrictCount = useMemo(
    () =>
      districtSubdistricts.filter(
        (s) => s.urgencyTier === 'critical' || s.urgencyTier === 'high'
      ).length,
    [districtSubdistricts]
  );

  const filteredSubdistricts = useMemo(() => {
    if (subdistrictTierFilter === 'underserved') {
      return districtSubdistricts.filter(
        (s) => s.urgencyTier === 'critical' || s.urgencyTier === 'high'
      );
    }
    return districtSubdistricts;
  }, [districtSubdistricts, subdistrictTierFilter]);

  const activeSubdistrictReport = useMemo(() => {
    if (!showSubdistrictLayer || !selectedSubdistrictId) return null;
    return (
      filteredSubdistricts.find((s) => s.subdistrict.id === selectedSubdistrictId) ||
      provincialCoverage.subdistricts.find((s) => s.subdistrict.id === selectedSubdistrictId) ||
      null
    );
  }, [showSubdistrictLayer, selectedSubdistrictId, filteredSubdistricts, provincialCoverage.subdistricts]);

  const nearestReadyOptions = useMemo(() => {
    if (!userOrigin || userOrigin.source === 'district') return [];
    const candidates = findNearestReadyAeds(userOrigin, devices, 6).map(
      ({ device, straightKm }) => ({
        device,
        straightKm,
        googleRoute: emergencyRoutesByDeviceId[device.id] ?? null,
      })
    );
    const hasAnyGoogle = candidates.some((c) => c.googleRoute !== null);
    if (hasAnyGoogle) {
      candidates.sort((a, b) => {
        const dA = a.googleRoute ? a.googleRoute.distanceMeters : Math.round(a.straightKm * 1000);
        const dB = b.googleRoute ? b.googleRoute.distanceMeters : Math.round(b.straightKm * 1000);
        if (dA !== dB) return dA - dB;
        return a.straightKm - b.straightKm;
      });
    }
    return candidates.slice(0, 3);
  }, [userOrigin, devices, emergencyRoutesByDeviceId]);

  const activeGoogleRoute = useMemo(() => {
    if (googleRoute) return googleRoute;
    if (activeDevice && emergencyRoutesByDeviceId[activeDevice.id]) {
      return emergencyRoutesByDeviceId[activeDevice.id];
    }
    return null;
  }, [googleRoute, activeDevice, emergencyRoutesByDeviceId]);

  const routeInfo = useMemo(() => {
    if (!userOrigin || !activeDevice) return null;
    const straightKm = haversineDistanceKm(
      userOrigin.lat,
      userOrigin.lng,
      activeDevice.lat,
      activeDevice.lng
    );
    const { driveMin, walkMin } = estimateTravelTime(straightKm);
    const direction = getCompassDirectionTh(
      userOrigin.lat,
      userOrigin.lng,
      activeDevice.lat,
      activeDevice.lng
    );
    const originSvg = projectLatLngToSvg(userOrigin.lat, userOrigin.lng);
    const targetSvg = projectLatLngToSvg(activeDevice.lat, activeDevice.lng);
    const routeSvg = buildChumphonRouteSvg(originSvg, targetSvg);
    const travelParam = travelMode === 'WALKING' ? 'walking' : 'driving';
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${userOrigin.lat},${userOrigin.lng}&destination=${activeDevice.lat},${activeDevice.lng}&travelmode=${travelParam}`;
    const offlineGeoUrl = `geo:${activeDevice.lat},${activeDevice.lng}?q=${activeDevice.lat},${activeDevice.lng}(${encodeURIComponent(activeDevice.locationName)})`;

    return {
      straightKm,
      driveMin,
      walkMin,
      direction,
      originSvg,
      targetSvg,
      routeSvg,
      googleMapsUrl,
      offlineGeoUrl,
    };
  }, [userOrigin, activeDevice, travelMode]);

  const handleUseGps = useCallback(async () => {
    setLocationNotice(null);
    setPickOriginMode(false);
    setLocatingGps(true);

    const gps = await requestCurrentGpsPosition();
    setLocatingGps(false);

    if (!gps.ok) {
      setLocationNotice(gps.message);
      return;
    }

    const origin: MapOriginPoint = {
      lat: gps.lat,
      lng: gps.lng,
      label: 'ตำแหน่ง GPS ปัจจุบันของคุณ',
      source: 'gps',
      accuracy: gps.accuracy,
      sourceMode: gps.sourceMode,
    };
    setUserOrigin(origin);
    setDistrictFilter('all');
    setTravelMode('DRIVING');
    setComputeRealRoute(true);
    selectNearestReadyAed(origin, devices);
    onManualOriginSelected?.(origin);

    if (!isWithinChumphonBounds(gps.lat, gps.lng)) {
      setLocationNotice(
        `พิกัด GPS ปัจจุบัน (${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}) อยู่นอกเขต จ.ชุมพร — ระบบได้ค้นหาเครื่อง AED ในชุมพรที่ใกล้ตำแหน่งของคุณที่สุดให้เรียบร้อยแล้ว`
      );
    } else if (gps.sourceMode === 'network' || gps.accuracy > 250) {
      setLocationNotice(
        `อุปกรณ์ส่งพิกัดเครือข่าย/Wi-Fi เบื้องต้น (±${gps.accuracy} ม.) ระยะทางอาจคลาดเคลื่อนได้ — แนะนำเปิด GPS ความแม่นยำสูงหรือแตะปักจุดจริงบนแผนที่`
      );
    }
  }, [devices, onManualOriginSelected, selectNearestReadyAed, setDistrictFilter, setTravelMode]);

  useEffect(() => {
    if (emergencySearchState.tick === 0) return;

    if (emergencySearchState.status === 'locating') {
      setPickOriginMode(false);
      setLocationNotice(null);
      setStatusFilter('ready');
      setDistrictFilter('all');
      setLocatingGps(true);
      return;
    }

    if (emergencySearchState.status === 'found' && emergencySearchState.origin) {
      setLocatingGps(false);
      setPickOriginMode(false);
      setStatusFilter('ready');
      setDistrictFilter('all');
      setUserOrigin(emergencySearchState.origin);
      setComputeRealRoute(true);

      if (emergencySearchState.nearestDeviceId) {
        onSelectDeviceIdRef.current(emergencySearchState.nearestDeviceId);
      } else {
        selectNearestReadyAed(emergencySearchState.origin, devices);
      }

      if (
        !isWithinChumphonBounds(
          emergencySearchState.origin.lat,
          emergencySearchState.origin.lng
        )
      ) {
        setLocationNotice(
          `พิกัด GPS ปัจจุบัน (${emergencySearchState.origin.lat.toFixed(4)}, ${emergencySearchState.origin.lng.toFixed(4)}) อยู่นอกเขต จ.ชุมพร — ระบบได้ค้นหาเครื่อง AED ในชุมพรที่ใกล้ตำแหน่งของคุณที่สุดให้เรียบร้อยแล้ว`
        );
      } else if (
        emergencySearchState.origin.sourceMode === 'network' ||
        (typeof emergencySearchState.origin.accuracy === 'number' &&
          emergencySearchState.origin.accuracy > 250)
      ) {
        setLocationNotice(
          `อุปกรณ์ส่งพิกัดเครือข่าย/Wi-Fi เบื้องต้น${
            emergencySearchState.origin.accuracy
              ? ` (±${emergencySearchState.origin.accuracy} ม.)`
              : ''
          } ระยะทางอาจคลาดเคลื่อนได้ — สามารถกดจับ GPS ซ้ำหรือแตะปักจุดจริงบนแผนที่ได้ครับ`
        );
      } else {
        setLocationNotice(null);
      }
      return;
    }

    if (emergencySearchState.status === 'error') {
      setLocatingGps(false);
      setLocationNotice(
        emergencySearchState.errorMessage ||
          'ไม่สามารถเข้าถึงพิกัด GPS ได้ กรุณาอนุญาตตำแหน่งบนอุปกรณ์หรือแตะปักจุดของคุณบนแผนที่'
      );
    }
  }, [emergencySearchState, devices, selectNearestReadyAed, setDistrictFilter]);

  const handleZoomIn = () => setZoom((z) => Math.min(2.4, Number((z + 0.3).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(0.85, Number((z - 0.3).toFixed(2))));
  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDistrictFilter('all');
    setResetViewTick((t) => t + 1);
  };

  const handlePickOriginLatLng = useCallback(
    (lat: number, lng: number) => {
      const origin: MapOriginPoint = {
        lat,
        lng,
        label: `จุดที่คุณปักบนแผนที่ (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
        source: 'map',
      };
      setUserOrigin(origin);
      setPickOriginMode(false);
      setLocationNotice(null);
      setDistrictFilter('all');
      setTravelMode('DRIVING');
      setComputeRealRoute(true);
      selectNearestReadyAed(origin, devices);
      onManualOriginSelected?.(origin);
    },
    [devices, onManualOriginSelected, selectNearestReadyAed, setDistrictFilter, setTravelMode]
  );

  const handleSelectDeviceId = useCallback((id: string) => {
    setComputeRealRoute(true);
    setSelectedEmsId(null);
    setSelectedSubdistrictId(null);
    onSelectEmsStationExternalRef.current?.(null);
    onSelectDeviceIdRef.current(id);
  }, []);

  const handleSelectEmsStation = useCallback((station: EmsStation | null) => {
    setSelectedEmsId(station ? station.id : null);
    if (station) {
      setSelectedSubdistrictId(null);
      onSelectDeviceIdRef.current(null);
    }
    onSelectEmsStationExternalRef.current?.(station);
  }, []);

  const handleSelectSubdistrict = useCallback((report: SubdistrictCoverageReport | null) => {
    setSelectedSubdistrictId(report ? report.subdistrict.id : null);
    if (report) {
      setSelectedEmsId(null);
      onSelectEmsStationExternalRef.current?.(null);
      onSelectDeviceIdRef.current(null);
    }
  }, []);

  const handleOpenDetailStable = useCallback((device: AedDevice) => {
    onOpenDetailRef.current(device);
  }, []);

  useEffect(() => {
    return () => {
      onMainMapPropsChangeRef.current(null);
    };
  }, []);

  useEffect(() => {
    if (!isGoogleActive) {
      onMainMapPropsChangeRef.current(null);
      return;
    }
    onActivateGoogleMapsRef.current();
    onMainMapPropsChangeRef.current({
      devices: filteredDevices,
      activeDevice,
      shouldPanToActive: Boolean(selectedDeviceId) && showAedLayer && !selectedEmsId,
      emsStations: filteredEmsStations,
      subdistricts: filteredSubdistricts,
      showAedLayer,
      showEmsLayer: effectiveShowEms,
      showSubdistrictLayer,
      selectedEmsId,
      selectedSubdistrictId,
      userOrigin,
      pickOriginMode,
      mapTypeId: googleMapType,
      travelMode,
      computeRealRoute,
      resetViewTick,
      isVisible,
      isExpanded: mapExpanded,
      onSelectDeviceId: handleSelectDeviceId,
      onSelectEmsStation: handleSelectEmsStation,
      onSelectSubdistrict: handleSelectSubdistrict,
      onPickOrigin: handlePickOriginLatLng,
      onOpenDetail: handleOpenDetailStable,
      onRouteComputed: handleRouteComputed,
    });
  }, [
    isGoogleActive,
    focusMode,
    filteredDevices,
    activeDevice,
    selectedDeviceId,
    filteredEmsStations,
    filteredSubdistricts,
    showAedLayer,
    effectiveShowEms,
    showSubdistrictLayer,
    selectedEmsId,
    selectedSubdistrictId,
    userOrigin,
    pickOriginMode,
    googleMapType,
    travelMode,
    computeRealRoute,
    resetViewTick,
    isVisible,
    mapExpanded,
    handleSelectDeviceId,
    handleSelectEmsStation,
    handleSelectSubdistrict,
    handlePickOriginLatLng,
    handleOpenDetailStable,
    handleRouteComputed,
  ]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if ((e.target as HTMLElement).closest('[data-pin="true"]')) return;
    if (svgPopupType) {
      setSvgPopupType(null);
      return;
    }
    const svg = svgRef.current;
    if (!svg) return;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;

    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());

    const mapX = (svgPt.x - (220 + pan.x)) / zoom + 220;
    const mapY = (svgPt.y - (350 + pan.y)) / zoom + 350;
    const { lat, lng } = unprojectSvgToLatLng(mapX, mapY);
    handlePickOriginLatLng(lat, lng);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    didDragRef.current = false;
    if ((e.target as HTMLElement).closest('[data-pin="true"]')) return;
    setDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    const nextX = e.clientX - dragStart.x;
    const nextY = e.clientY - dragStart.y;
    if (Math.abs(nextX - pan.x) > 4 || Math.abs(nextY - pan.y) > 4) {
      didDragRef.current = true;
    }
    setPan({
      x: Math.max(-180, Math.min(180, nextX)),
      y: Math.max(-220, Math.min(220, nextY)),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  return (
    <div className="space-y-4">
      {/* Map Controls & Route Origin Bar */}
      <section className="bg-gradient-to-br from-[#F0F7FF] via-white to-[#ECFEFF] border border-sky-300/80 rounded-2xl p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-200/70">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs ${
              focusMode === 'ems' ? 'bg-gradient-to-br from-rose-600 to-pink-600' : focusMode === 'aed' ? 'bg-gradient-to-br from-emerald-600 to-teal-600' : 'bg-gradient-to-br from-blue-700 via-indigo-600 to-cyan-500'
            }`}>
              {focusMode === 'ems' ? (
                <Ambulance className="w-4 h-4" aria-hidden="true" />
              ) : (
                <MapPin className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold bg-gradient-to-r from-slate-900 via-blue-800 to-cyan-700 bg-clip-text text-transparent">
                {focusMode === 'ems'
                  ? 'แผนที่ Google Map หน่วยปฏิบัติการฉุกเฉิน SMART AMBULANCE (8 อำเภอ)'
                  : focusMode === 'aed'
                    ? 'แผนที่ Google Map พร้อม GPS ค้นหาเครื่อง AED (8 อำเภอ จังหวัดชุมพร)'
                    : 'แผนที่ Google Map · SMART AED & AMBULANCE (8 อำเภอ จังหวัดชุมพร)'}
              </h3>
              <p className="text-xs text-slate-600">
                {focusMode === 'ems'
                  ? 'แสดงจุดจอดรถพยาบาล ALS/BLS/FR และเรือพยาบาลใน Google Maps พร้อมเวลาปฏิบัติหน้าที่และสถานะ'
                  : focusMode === 'aed'
                    ? 'แสดงแผนที่ Google Maps ครอบคลุม 8 อำเภอ พร้อมหมุด AED (ม่วง/ส้ม/เทา) และพิกัด GPS ปัจจุบัน'
                    : 'เลือกซ้อนหมุดเครื่อง AED (ม่วง/ส้ม/เทา) และหน่วยรถพยาบาล / เรือพยาบาล 1669 (ALS/BLS/FR/เรือ) ได้ในแผนที่เดียว'}
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 bg-gradient-to-r from-violet-50/80 via-white to-amber-50/80 border border-sky-300 rounded-xl shadow-2xs">
              <span className="text-[11px] font-bold text-blue-900 pr-1">เลือกซ้อนหมุด:</span>
              {focusMode !== 'ems' && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-violet-900 hover:bg-violet-100/70 cursor-pointer select-none transition-colors">
                  <input
                    type="checkbox"
                    checked={showAedLayer}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setShowAedLayer(next);
                      if (!next) onSelectDeviceIdRef.current(null);
                    }}
                    className="w-4 h-4 accent-violet-700 rounded cursor-pointer"
                  />
                  <span>หมุด AED ({filteredDevices.length})</span>
                </label>
              )}

              {focusMode !== 'aed' && canViewEms && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-red-900 hover:bg-rose-100/70 cursor-pointer select-none transition-colors">
                  <input
                    type="checkbox"
                    checked={showEmsLayer}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setShowEmsLayer(next);
                      if (!next) {
                        setSelectedEmsId(null);
                        onSelectEmsStationExternalRef.current?.(null);
                      }
                    }}
                    className="w-4 h-4 accent-red-600 rounded cursor-pointer"
                  />
                  <span>หมุดรถ/เรือพยาบาล 1669 ({filteredEmsStations.length})</span>
                </label>
              )}

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-amber-950 hover:bg-amber-100/70 cursor-pointer select-none transition-colors">
                <input
                  type="checkbox"
                  checked={showSubdistrictLayer}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setShowSubdistrictLayer(next);
                    if (!next) {
                      setSelectedSubdistrictId(null);
                      if (svgPopupType === 'subdistrict') setSvgPopupType(null);
                    }
                  }}
                  className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                />
                <span>หมุด 70 ตำบล (ขาดแคลน AED)</span>
              </label>
            </div>

            {(focusMode === 'aed' || showAedLayer) && (
              <>
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'AED ทั้งหมด' },
                      { id: 'ready', label: 'พร้อมใช้' },
                      { id: 'warning', label: 'รอตรวจ' },
                      { id: 'out_of_service', label: 'ชำรุด' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        statusFilter === tab.id
                          ? 'bg-white text-blue-800 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onOpenGoogleMapsScan}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-sky-300 bg-sky-50 text-blue-900 hover:bg-sky-100 transition-colors whitespace-nowrap"
                >
                  <Globe className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>ค้นหา AED ทั้งจังหวัด (Google Maps)</span>
                </button>
              </>
            )}

            {districtFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setDistrictFilter('all')}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100 transition-colors whitespace-nowrap"
                title="แสดงทุกอำเภอ"
              >
                <span>เฉพาะ {DISTRICT_MAP[districtFilter]?.nameTh ?? districtFilter}</span>
                <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {(showAedLayer || effectiveShowEms || showSubdistrictLayer) && (
          <div className="pt-2.5 border-t border-sky-100/90 flex flex-wrap items-center gap-2.5 text-xs">
            {showAedLayer && (
              <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200/90 rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] font-bold text-slate-500 pr-1">หมุด AED:</span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 font-semibold text-violet-900">
                  <AedPinLegendIcon status="ready" />
                  <span>AED พร้อมใช้ (ม่วง)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200 font-semibold text-orange-900">
                  <AedPinLegendIcon status="warning" />
                  <span>รอตรวจ (ส้ม)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-semibold text-slate-700">
                  <AedPinLegendIcon status="out_of_service" />
                  <span>ชำรุด (เทา)</span>
                </span>
              </div>
            )}

            {effectiveShowEms && (
              <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200/90 rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] font-bold text-slate-500 pr-1">หน่วย EMS:</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 border border-red-200 font-semibold text-red-800">
                  <Ambulance className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                  <span>ALS (แดง)</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-50 border border-yellow-300 font-semibold text-yellow-900">
                  <Ambulance className="w-3.5 h-3.5 text-yellow-500 shrink-0" aria-hidden="true" />
                  <span>BLS (เหลือง)</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 font-semibold text-emerald-800">
                  <Ambulance className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>FR (เขียว)</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 font-semibold text-sky-900">
                  <Ship className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />
                  <span>เรือพยาบาล (ฟ้า)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 font-semibold text-blue-900">
                  <EmsAedBadge />
                  <span>มีเครื่อง</span>
                </span>
              </div>
            )}

            {showSubdistrictLayer && (
              <div className="flex flex-wrap items-center gap-1.5 bg-white border border-amber-200 rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] font-bold text-amber-900 pr-1">หมุดตำบล:</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 font-semibold text-rose-800">
                  <span className="w-3.5 h-3.5 rounded bg-rose-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">1</span>
                  <span>ขาดแคลนเร่งด่วน</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 font-semibold text-amber-900">
                  <span className="w-3.5 h-3.5 rounded bg-amber-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">2</span>
                  <span>ขาดจุด 24 ชม.</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 font-semibold text-sky-900">
                  <span className="w-3.5 h-3.5 rounded bg-sky-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">3</span>
                  <span>ควรเสริมเพิ่ม</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 font-semibold text-emerald-800">
                  <span className="w-3.5 h-3.5 rounded bg-emerald-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">4</span>
                  <span>ครอบคลุมดี</span>
                </span>
                <div className="inline-flex items-center gap-1 pl-1 border-l border-slate-200 ml-1">
                  <button
                    type="button"
                    onClick={() => setSubdistrictTierFilter('all')}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                      subdistrictTierFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    ทั้งหมด ({districtSubdistricts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubdistrictTierFilter('underserved')}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                      subdistrictTierFilter === 'underserved'
                        ? 'bg-rose-600 text-white'
                        : 'text-rose-800 bg-rose-50 hover:bg-rose-100'
                    }`}
                  >
                    เฉพาะขาดแคลน ({underservedSubdistrictCount})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {locatingGps && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-blue-900">
              <Crosshair className="w-4 h-4 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
              <span>กำลังอ่านพิกัด GPS จากอุปกรณ์ของคุณ เพื่อค้นหาเครื่อง AED พร้อมใช้ที่ใกล้ที่สุดอัตโนมัติ...</span>
            </div>
          </div>
        )}

        {!locatingGps && userOrigin && activeDevice && routeInfo && (
          <div className="bg-gradient-to-r from-rose-50 via-[#FFF9FB] to-sky-50 border border-rose-300/80 rounded-xl p-3.5 sm:p-4 space-y-3 shadow-2xs">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gradient-to-r from-rose-600 to-orange-500 text-white text-[11px] font-bold">
                    <Crosshair className="w-3 h-3" aria-hidden="true" />
                    <span>เครื่องพร้อมใช้ใกล้สุด</span>
                  </span>
                  {userOrigin.source === 'gps' &&
                    typeof userOrigin.accuracy === 'number' &&
                    userOrigin.accuracy > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-bold tabular-nums ${
                          userOrigin.accuracy <= 80
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : userOrigin.accuracy <= 250
                              ? 'bg-sky-50 text-blue-800 border-sky-200'
                              : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {userOrigin.sourceMode === 'network' ? 'เครือข่าย' : 'GPS'} ±
                        {userOrigin.accuracy.toLocaleString('th-TH')} ม.
                      </span>
                    )}
                  <span className="text-xs font-semibold text-blue-800 tabular-nums">
                    {activeGoogleRoute && isGoogleActive
                      ? `Google Maps: ${
                          activeGoogleRoute.distanceText ||
                          formatDistanceTh(activeGoogleRoute.distanceMeters / 1000)
                        } · ${
                          activeGoogleRoute.durationText ||
                          `${Math.max(1, Math.round(activeGoogleRoute.durationMillis / 60000))} นาที`
                        } (ระยะตรง ${formatDistanceTh(routeInfo.straightKm)})`
                      : isGoogleActive && emergencyRoutesStatus === 'loading'
                        ? `กำลังคำนวณระยะทาง Google Maps... (ระยะตรง ${formatDistanceTh(routeInfo.straightKm)})`
                        : `ระยะทางตรง ${formatDistanceTh(routeInfo.straightKm)} · ${
                            travelMode === 'DRIVING'
                              ? `ขับรถ ~${routeInfo.driveMin} นาที`
                              : `เดิน ~${routeInfo.walkMin} นาที`
                          }`}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900 leading-snug break-words">
                  {activeDevice.locationName} ({DISTRICT_MAP[activeDevice.districtId]?.nameTh ?? activeDevice.districtId})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 p-0.5 bg-white border border-sky-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setTravelMode('DRIVING')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-md transition-colors ${
                      travelMode === 'DRIVING'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Car className="w-3 h-3" aria-hidden="true" />
                    <span>ขับรถยนต์</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTravelMode('WALKING')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
                      travelMode === 'WALKING'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Footprints className="w-3 h-3" aria-hidden="true" />
                    <span>เดินเท้า</span>
                  </button>
                </div>
                {isGoogleActive && !activeGoogleRoute && (
                  <button
                    type="button"
                    onClick={() => setComputeRealRoute(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-white border border-sky-300 hover:bg-sky-50 rounded-lg min-h-[38px] whitespace-nowrap"
                  >
                    <Route className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>เส้นทางถนนจริง</span>
                  </button>
                )}
                <a
                  href={isOnline ? routeInfo.googleMapsUrl : routeInfo.offlineGeoUrl}
                  target={isOnline ? '_blank' : undefined}
                  rel={isOnline ? 'noopener noreferrer' : undefined}
                  onClick={onTrackNavigation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg min-h-[38px] whitespace-nowrap"
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isOnline
                      ? travelMode === 'WALKING'
                        ? 'นำทางเดินเท้า (Google Maps)'
                        : 'นำทางขับรถ (Google Maps)'
                      : 'เปิดแอปแผนที่ออฟไลน์ (GPS)'}
                  </span>
                  {isOnline && <ExternalLink className="w-3 h-3 opacity-85" aria-hidden="true" />}
                </a>
                <a
                  href="tel:1669"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-900 bg-rose-100 hover:bg-rose-200 border border-rose-200 rounded-lg min-h-[38px] whitespace-nowrap"
                >
                  <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>โทร 1669</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setUserOrigin(null);
                    setLocationNotice(null);
                    setComputeRealRoute(true);
                    setGoogleRoute(null);
                    setGoogleRouteNotice(null);
                    onClearEmergencySearch?.();
                  }}
                  className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg min-h-[38px] min-w-[38px]"
                  title="ล้างเส้นทาง"
                  aria-label="ล้างเส้นทาง"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {(googleRouteNotice || emergencyRoutesError) && isGoogleActive && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                {googleRouteNotice || emergencyRoutesError}
              </p>
            )}

            {nearestReadyOptions.length > 0 && (
              <div className="pt-2.5 border-t border-rose-200/70 grid grid-cols-1 sm:grid-cols-3 gap-2">
                {nearestReadyOptions.map((opt, idx) => {
                  const isPicked = activeDevice.id === opt.device.id;
                  const optRoute = opt.googleRoute;
                  const optDistText = optRoute
                    ? optRoute.distanceText || formatDistanceTh(optRoute.distanceMeters / 1000)
                    : null;
                  const optDurText = optRoute
                    ? optRoute.durationText ||
                      `${Math.max(1, Math.round(optRoute.durationMillis / 60000))} นาที`
                    : null;
                  return (
                    <button
                      key={opt.device.id}
                      type="button"
                      onClick={() => handleSelectDeviceId(opt.device.id)}
                      className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                        isPicked
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-sky-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold">
                          {idx === 0 ? 'อันดับ 1 · ใกล้สุด' : `ตัวเลือกที่ ${idx + 1}`}
                        </span>
                        <span
                          className={`font-mono tabular-nums ${
                            isPicked ? 'text-sky-100' : 'text-blue-800 font-semibold'
                          }`}
                        >
                          {optRoute && optDistText
                            ? `${optDistText} · ${optDurText}`
                            : isGoogleActive && emergencyRoutesStatus === 'loading'
                              ? 'กำลังคำนวณ...'
                              : `ตรง ${formatDistanceTh(opt.straightKm)}`}
                        </span>
                      </div>
                      <p className="text-xs font-semibold leading-snug break-words mt-0.5">
                        {opt.device.locationName}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {locationNotice && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {locationNotice}
          </p>
        )}
      </section>

      {/* Full-Width Interactive Map Viewport */}
      <section className="w-full bg-white border border-sky-300/80 rounded-2xl overflow-hidden relative flex flex-col shadow-xs">
          <div className="px-4 py-2.5 border-b border-sky-200 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-[#E6F0FF] via-[#F2F8FF] to-[#ECFEFF]">
            <div className="flex items-center gap-2 text-xs font-bold text-blue-950">
              <MapPin className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>
                {isGoogleActive ? 'Google Maps 8 อำเภอ จังหวัดชุมพร' : 'แผนที่ GIS 8 อำเภอ จังหวัดชุมพร'} ·{' '}
                {[
                  showAedLayer ? `AED ${filteredDevices.length} จุด` : null,
                  effectiveShowEms ? `EMS ${filteredEmsStations.length} หน่วย` : null,
                  showSubdistrictLayer ? `${filteredSubdistricts.length} ตำบล` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'ยังไม่เลือกแสดงหมุด'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Map Engine Switcher */}
              <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  disabled={!isOnline || !hasApiKey}
                  onClick={() => {
                    if (!isOnline || !hasApiKey) return;
                    if (mapsRuntime.quotaExceeded || mapsRuntime.errorMessage) {
                      clearGoogleMapsErrorForRetry();
                    }
                    setMapEngine('google');
                    onActivateGoogleMaps();
                  }}
                  title={
                    !isOnline
                      ? 'ไม่มีสัญญาณอินเทอร์เน็ต — ระบบแสดงแผนที่ 8 อำเภอแบบออฟไลน์ให้อัตโนมัติ'
                      : mapsRuntime.quotaExceeded
                        ? 'คลิกเพื่อลองเชื่อมต่อ Google Maps อีกครั้ง'
                        : undefined
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    isOnline && mapEngine === 'google' && !mapsRuntime.quotaExceeded && !googleMapError
                      ? 'bg-white text-blue-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Globe className="w-3 h-3" aria-hidden="true" />
                  <span>Google Maps</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMapEngine('vector')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    mapEngine === 'vector'
                      ? 'bg-white text-blue-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapIcon className="w-3 h-3" aria-hidden="true" />
                  <span>แผนที่ 8 อำเภอ</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleUseGps}
                disabled={locatingGps}
                className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-white rounded-md border border-slate-200 bg-white disabled:opacity-50"
                title="ค้นหาจากพิกัด GPS ปัจจุบัน"
                aria-label="ค้นหาจากพิกัด GPS ปัจจุบัน"
              >
                <Crosshair className={`w-4 h-4 ${locatingGps ? 'animate-spin' : ''}`} />
              </button>

              {isGoogleActive ? (
                <div className="inline-flex items-center gap-1">
                  <div className="inline-flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                    <Layers className="w-3 h-3 text-slate-500 ml-1.5" aria-hidden="true" />
                    {(
                      [
                        { id: 'roadmap', label: 'ถนน' },
                        { id: 'hybrid', label: 'ดาวเทียม' },
                        { id: 'terrain', label: 'ภูมิประเทศ' },
                      ] as const
                    ).map((layer) => (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => setGoogleMapType(layer.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                          googleMapType === layer.id
                            ? 'bg-blue-700 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {layer.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleResetView}
                    className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-white rounded-md border border-slate-200 bg-white"
                    title="รีเซ็ตมุมมองทั้งจังหวัด"
                    aria-label="รีเซ็ตมุมมองแผนที่"
                  >
                    <LocateFixed className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleZoomIn}
                    className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-white rounded-md border border-transparent hover:border-slate-200"
                    title="ขยายแผนที่"
                    aria-label="ขยายแผนที่"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleZoomOut}
                    className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-white rounded-md border border-transparent hover:border-slate-200"
                    title="ย่อแผนที่"
                    aria-label="ย่อแผนที่"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetView}
                    className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-white rounded-md border border-transparent hover:border-slate-200"
                    title="รีเซ็ตมุมมอง"
                    aria-label="รีเซ็ตมุมมองแผนที่"
                  >
                    <LocateFixed className="w-4 h-4" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setMapExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-800 bg-white border border-sky-200 hover:bg-sky-50 rounded-md transition-colors whitespace-nowrap"
                aria-pressed={mapExpanded}
                title={mapExpanded ? 'ย่อความสูงแผนที่' : 'ขยายแผนที่ดู 8 อำเภอเต็มจอ'}
              >
                {mapExpanded ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ย่อ</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ขยายเต็มจอ</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="relative flex-1 bg-sky-100/70 overflow-hidden select-none">
            {!isOnline ? (
              <div className="bg-emerald-50 border-b border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-950 flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>
                  โหมดออฟไลน์ (ไม่มีสัญญาณ) — แผนที่ 8 อำเภอชุมพร จุดติดตั้ง AED การคำนวณระยะทาง GPS และทิศทางพร้อมใช้งานครบทุกฟังก์ชัน
                </span>
              </div>
            ) : (
              (!hasApiKey || googleMapError) && (
                <div className="bg-amber-50 border-b border-amber-200 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {googleMapError
                        ? googleMapError
                        : 'ยังไม่ได้ตั้งค่า Google Maps API Key (VITE_GOOGLE_MAPS_API_KEY) ในสภาพแวดล้อม — ระบบกำลังแสดงแผนที่ 8 อำเภอชุมพรสำรองชั่วคราว'}
                    </span>
                  </div>
                  {hasApiKey && googleMapError && (
                    <button
                      type="button"
                      onClick={() => {
                        clearGoogleMapsErrorForRetry();
                        setMapEngine('google');
                        onActivateGoogleMaps();
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-md whitespace-nowrap shrink-0"
                    >
                      ลองเชื่อมต่อ Google Maps อีกครั้ง
                    </button>
                  )}
                </div>
              )
            )}

            {isGoogleActive ? (
              <div
                ref={onMainMapSlotChange}
                className={`w-full relative ${
                  mapExpanded
                    ? 'h-[72dvh] min-h-[460px] sm:h-[640px] lg:h-[calc(100vh-7.5rem)] lg:min-h-[660px] lg:max-h-[920px]'
                    : 'h-[56dvh] min-h-[380px] max-h-[540px] sm:h-[540px] sm:max-h-none lg:h-[calc(100vh-10rem)] lg:min-h-[580px] lg:max-h-[800px]'
                }`}
              />
            ) : (
            <svg
              ref={svgRef}
              viewBox="0 0 440 700"
              className={`w-full ${
                mapExpanded
                  ? 'h-[72dvh] min-h-[460px] sm:h-[640px] lg:h-[calc(100vh-7.5rem)] lg:min-h-[660px] lg:max-h-[920px]'
                  : 'h-[56dvh] min-h-[380px] max-h-[540px] sm:h-[540px] sm:max-h-none lg:h-[calc(100vh-10rem)] lg:min-h-[580px] lg:max-h-[800px]'
              } ${
                dragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
              onClick={handleSvgClick}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              role="img"
              aria-label="แผนที่ตำแหน่งเครื่อง AED 8 อำเภอ จังหวัดชุมพร"
            >
              <defs>
                {/* Gulf of Thailand Sea Depth Gradient */}
                <linearGradient id="gulfSeaGrad" x1="160" y1="0" x2="440" y2="700" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#E0F2FE" />
                  <stop offset="55%" stopColor="#BAE6FD" />
                  <stop offset="100%" stopColor="#7DD3FC" />
                </linearGradient>

                {/* Delicate Cartographic Grid */}
                <pattern id="sea-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                  <path
                    d="M 28 0 L 0 0 0 28"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="0.7"
                    strokeOpacity="0.45"
                  />
                </pattern>

                {/* Provincial Land Drop Shadow */}
                <filter id="provinceShadow" x="-8%" y="-5%" width="120%" height="112%">
                  <feDropShadow dx="2" dy="4" stdDeviation="4" floodColor="#0369A1" floodOpacity="0.18" />
                </filter>

                {/* Pin Drop Shadow */}
                <filter id="pinShadow" x="-40%" y="-40%" width="180%" height="180%">
                  <feDropShadow dx="0" dy="2" stdDeviation="1.6" floodColor="#0F172A" floodOpacity="0.32" />
                </filter>

                {/* Status Pin Gradients (Distinct from EMS Red/Yellow/Green/Sky Blue) */}
                <linearGradient id="pinGradReady" x1="0" y1="-32" x2="0" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor={AED_PIN_PALETTE.ready.gradTop} />
                  <stop offset="55%" stopColor={AED_PIN_PALETTE.ready.gradMid} />
                  <stop offset="100%" stopColor={AED_PIN_PALETTE.ready.gradBottom} />
                </linearGradient>
                <linearGradient id="pinGradWarning" x1="0" y1="-32" x2="0" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor={AED_PIN_PALETTE.warning.gradTop} />
                  <stop offset="55%" stopColor={AED_PIN_PALETTE.warning.gradMid} />
                  <stop offset="100%" stopColor={AED_PIN_PALETTE.warning.gradBottom} />
                </linearGradient>
                <linearGradient id="pinGradOut" x1="0" y1="-32" x2="0" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor={AED_PIN_PALETTE.out_of_service.gradTop} />
                  <stop offset="55%" stopColor={AED_PIN_PALETTE.out_of_service.gradMid} />
                  <stop offset="100%" stopColor={AED_PIN_PALETTE.out_of_service.gradBottom} />
                </linearGradient>
              </defs>

              {/* Sea Canvas */}
              <rect x="0" y="0" width="440" height="700" fill="url(#gulfSeaGrad)" />
              <rect x="0" y="0" width="440" height="700" fill="url(#sea-grid)" />

              <g
                transform={`translate(${220 + pan.x}, ${350 + pan.y}) scale(${zoom}) translate(-220, -350)`}
              >
                {/* Neighboring Provinces Context Silhouettes (West: Ranong, North: Prachuap, South: Surat) */}
                <g opacity="0.88">
                  {/* Prachuap Khiri Khan (North) */}
                  <path
                    d="M0,0 L315,0 L298,42 L225,52 L135,44 L95,30 L0,30 Z"
                    fill="#F1F5F9"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  {/* Ranong / Tenasserim Ridge (West) */}
                  <path
                    d="M0,30 L95,30 L135,44 L124,96 L148,142 L172,188 L162,246 L138,322 L156,386 L144,418 L98,468 L84,504 L76,554 L110,604 L128,700 L0,700 Z"
                    fill="#F1F5F9"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  {/* Surat Thani (South) */}
                  <path
                    d="M110,604 L166,598 L216,646 L288,644 L315,700 L128,700 Z"
                    fill="#F1F5F9"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                </g>

                {/* Subtle Coastal Wave Contours in the Gulf of Thailand */}
                <g fill="none" stroke="#FFFFFF" strokeOpacity="0.48" strokeWidth="1.2" strokeLinecap="round">
                  <path d="M352,135 Q365,165 344,195 T330,270" />
                  <path d="M368,210 Q382,255 358,310 T346,415" />
                  <path d="M332,465 Q348,510 330,565 T318,640" />
                </g>

                {/* Chumphon Offshore Islands (หมู่เกาะชุมพร) */}
                <g fill="#E2E8F0" stroke="#38BDF8" strokeWidth="1">
                  <ellipse cx="368" cy="182" rx="6" ry="3.5" transform="rotate(-20 368 182)" fill="#D1FAE5" />
                  <ellipse cx="354" cy="242" rx="8" ry="4.5" transform="rotate(15 354 242)" fill="#D1FAE5" />
                  <ellipse cx="366" cy="264" rx="5" ry="3" fill="#D1FAE5" />
                  <ellipse cx="332" cy="522" rx="5.5" ry="3.2" transform="rotate(-10 332 522)" fill="#D1FAE5" />
                </g>

                {/* Province Boundary Shadow + 8 Districts */}
                <g filter="url(#provinceShadow)">
                  {CHUMPHON_DISTRICTS.map((dist, idx) => {
                    const isHighlighted = districtFilter === dist.id;
                    const isDimmed = districtFilter !== 'all' && districtFilter !== dist.id;
                    const districtFills = [
                      '#FFFFFF',
                      '#F0F9FF',
                      '#EFF6FF',
                      '#F8FAFC',
                      '#F0FDF4',
                      '#F0F9FF',
                      '#ECFDF5',
                      '#F8FAFC',
                    ];
                    const defaultFill = districtFills[idx % districtFills.length];

                    return (
                      <g
                        key={dist.id}
                        onClick={() =>
                          setDistrictFilter((prev) => (prev === dist.id ? 'all' : dist.id))
                        }
                        className="cursor-pointer"
                      >
                        <path
                          d={dist.svgPath}
                          fill={isHighlighted ? '#DBEAFE' : defaultFill}
                          fillOpacity={isDimmed ? 0.55 : 0.98}
                          stroke={isHighlighted ? '#1D4ED8' : '#38BDF8'}
                          strokeWidth={isHighlighted ? 2.4 : 1.3}
                          strokeLinejoin="round"
                        />
                        <text
                          x={dist.labelX}
                          y={dist.labelY}
                          textAnchor="middle"
                          fontSize="10.5"
                          fontWeight="700"
                          fill={isHighlighted ? '#1E3A8A' : '#334155'}
                          stroke="#FFFFFF"
                          strokeWidth="2.5"
                          paintOrder="stroke"
                          className="pointer-events-none"
                        >
                          {dist.nameTh.replace('อำเภอ', 'อ.')}
                        </text>
                      </g>
                    );
                  })}
                </g>

                {/* Highway 4 / 41 Main Corridor (ถนนเพชรเกษม - สายเอเชีย 41) */}
                <g className="pointer-events-none">
                  <path
                    d="M 192,46 C 208,110 218,175 232,250 C 242,310 232,375 236,445 C 242,515 245,580 248,645"
                    fill="none"
                    stroke="#FEF3C7"
                    strokeWidth="3.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 192,46 C 208,110 218,175 232,250 C 242,310 232,375 236,445 C 242,515 245,580 248,645"
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                    strokeLinecap="round"
                  />
                  {/* Highway Shield Label */}
                  <rect x="217" y="328" width="28" height="14" rx="4" fill="#FFFBEB" stroke="#D97706" strokeWidth="1" />
                  <text
                    x="231"
                    y="338"
                    textAnchor="middle"
                    fontSize="7.5"
                    fontWeight="700"
                    fill="#92400E"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    ทล.41
                  </text>
                </g>

                {/* Neighboring Region Labels */}
                <text
                  x="382"
                  y="335"
                  fill="#0369A1"
                  fontSize="12"
                  fontWeight="700"
                  opacity="0.72"
                  textAnchor="middle"
                >
                  อ่าวไทย
                </text>
                <text x="54" y="290" fill="#64748B" fontSize="10" fontWeight="600" opacity="0.7" textAnchor="middle">
                  จ.ระนอง
                </text>
                <text x="195" y="21" fill="#64748B" fontSize="10" fontWeight="600" opacity="0.7" textAnchor="middle">
                  จ.ประจวบคีรีขันธ์
                </text>
                <text x="235" y="684" fill="#64748B" fontSize="10" fontWeight="600" opacity="0.7" textAnchor="middle">
                  จ.สุราษฎร์ธานี
                </text>

                {/* Active Route Line & Distance Callout from Searcher to Selected AED */}
                {routeInfo && (
                  <g className="pointer-events-none">
                    {/* Outer white halo */}
                    <path
                      d={routeInfo.routeSvg.pathD}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={6 / Math.sqrt(zoom)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeOpacity="0.95"
                    />
                    {/* Deep Royal Blue Route Line */}
                    <path
                      d={routeInfo.routeSvg.pathD}
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth={3.5 / Math.sqrt(zoom)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Directional Sky-Blue Dashed Core */}
                    <path
                      d={routeInfo.routeSvg.pathD}
                      fill="none"
                      stroke="#BAE6FD"
                      strokeWidth={1.6 / Math.sqrt(zoom)}
                      strokeDasharray="6 6"
                      strokeLinecap="round"
                    />

                    {/* Midpoint Distance & Time Tag */}
                    {routeInfo.straightKm >= 0.05 && (
                      <g
                        transform={`translate(${routeInfo.routeSvg.midX}, ${routeInfo.routeSvg.midY}) scale(${1 / Math.sqrt(zoom)})`}
                      >
                        <rect
                          x="-46"
                          y="-11"
                          width="92"
                          height="20"
                          rx="6"
                          fill="#FFFFFF"
                          stroke="#2563EB"
                          strokeWidth="1.4"
                        />
                        <text
                          x="0"
                          y="2.5"
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="700"
                          fill="#1E3A8A"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {formatDistanceTh(routeInfo.straightKm)} · ~
                          {travelMode === 'DRIVING' ? routeInfo.driveMin : routeInfo.walkMin}น.
                        </text>
                      </g>
                    )}
                  </g>
                )}

                {/* Searcher / User Origin Pin ("คุณอยู่ที่นี่") */}
                {userOrigin && (
                  <g
                    transform={`translate(${projectLatLngToSvg(userOrigin.lat, userOrigin.lng).x}, ${
                      projectLatLngToSvg(userOrigin.lat, userOrigin.lng).y
                    }) scale(${1 / Math.sqrt(zoom)})`}
                    className="pointer-events-none"
                  >
                    <circle cx="0" cy="0" r="15" fill="#0EA5E9" fillOpacity="0.2" stroke="#0284C7" strokeWidth="1.4" />
                    <circle cx="0" cy="0" r="7.5" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="2.2" />
                    <circle cx="0" cy="0" r="2.6" fill="#FFFFFF" />
                    <g transform="translate(0, -18)">
                      <rect x="-34" y="-14" width="68" height="15" rx="5" fill="#1E3A8A" stroke="#FFFFFF" strokeWidth="1" />
                      <text
                        x="0"
                        y="-4"
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="8"
                        fontWeight="700"
                        fontFamily="IBM Plex Sans Thai, Plus Jakarta Sans, sans-serif"
                      >
                        คุณอยู่ที่นี่
                      </text>
                    </g>
                  </g>
                )}

                {/* Sculpted 3D Teardrop AED Map Pins (non-selected first, active pin last on top) */}
                {showAedLayer &&
                  [...filteredDevices]
                    .sort((a, b) => {
                      const aSel = activeDevice?.id === a.id ? 1 : 0;
                      const bSel = activeDevice?.id === b.id ? 1 : 0;
                      return aSel - bSel;
                    })
                    .map((device) => {
                    const { x, y } = projectLatLngToSvg(device.lat, device.lng);
                    const isSelected = activeDevice?.id === device.id;
                    const pinScale =
                      (isSelected ? 1.1 : device.status === 'ready' ? 0.56 : 0.72) / Math.sqrt(zoom);
                    const gradId =
                      device.status === 'ready'
                        ? 'url(#pinGradReady)'
                        : device.status === 'warning'
                          ? 'url(#pinGradWarning)'
                          : 'url(#pinGradOut)';
                    const ringStroke = AED_PIN_PALETTE[device.status]?.heart ?? AED_PIN_PALETTE.out_of_service.heart;

                    return (
                      <g
                        key={device.id}
                        data-pin="true"
                        transform={`translate(${x}, ${y}) scale(${pinScale})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectDeviceId(device.id);
                          setSvgPopupType('aed');
                        }}
                        className="cursor-pointer"
                      >
                        {/* Active Selection Halo on Ground Point */}
                        {isSelected && (
                          <g>
                            <ellipse
                              cx="0"
                              cy="0"
                              rx="14"
                              ry="6"
                              fill="#1D4ED8"
                              fillOpacity="0.2"
                              stroke="#1D4ED8"
                              strokeWidth="1.4"
                            />
                            <circle cx="0" cy="-21" r="18" fill="#3B82F6" fillOpacity="0.14" />
                          </g>
                        )}

                        {/* Ground Anchor Shadow */}
                        <ellipse cx="0" cy="0.5" rx="6" ry="2.2" fill="#0F172A" fillOpacity="0.25" />

                        {/* 3D Teardrop Pin Body */}
                        <g filter="url(#pinShadow)">
                          <path
                            d="M 0,0 C -6.5,-8.5 -12,-14.8 -12,-21.5 A 12,12 0 1,1 12,-21.5 C 12,-14.8 6.5,-8.5 0,0 Z"
                            fill={gradId}
                            stroke="#FFFFFF"
                            strokeWidth="2"
                          />
                          {/* Crisp Inner White Disc */}
                          <circle cx="0" cy="-21.5" r="7.4" fill="#FFFFFF" />
                          {/* Mini Heart + Bolt AED Mark inside Pin */}
                          <path
                            d="M 0,-16.8 C 0,-16.8 -4.8,-19.8 -4.8,-22.7 C -4.8,-24.2 -3.6,-25.3 -2.2,-25.3 C -1.2,-25.3 -0.4,-24.7 0,-23.9 C 0.4,-24.7 1.2,-25.3 2.2,-25.3 C 3.6,-25.3 4.8,-24.2 4.8,-22.7 C 4.8,-19.8 0,-16.8 0,-16.8 Z"
                            fill={ringStroke}
                          />
                          <path
                            d="M 0.5,-24.1 L -1.3,-21.5 H 0.1 L -0.4,-18.8 L 1.5,-21.7 H 0.1 Z"
                            fill="#FEF08A"
                          />
                        </g>

                        {/* Selected Floating Callout Tag */}
                        {isSelected && (
                          <g transform="translate(0, -39)">
                            <rect
                              x="-64"
                              y="-20"
                              width="128"
                              height="19"
                              rx="6"
                              fill="#0F172A"
                              stroke="#FFFFFF"
                              strokeWidth="1.2"
                            />
                            <text
                              x="0"
                              y="-7.5"
                              textAnchor="middle"
                              fill="#FFFFFF"
                              fontSize="8"
                              fontWeight="600"
                              fontFamily="IBM Plex Sans Thai, Plus Jakarta Sans, sans-serif"
                            >
                              {device.locationName.length > 18
                                ? `${device.locationName.slice(0, 17)}…`
                                : device.locationName}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

                {/* Provincial EMS Ambulance Standby Pins (Publicly visible) */}
                {effectiveShowEms &&
                  filteredEmsStations.map((station) => {
                    const { x, y } = projectLatLngToSvg(station.lat, station.lng);
                    const isSelected = selectedEmsId === station.id;
                    const pinScale = (isSelected ? 1.25 : 0.96) / Math.sqrt(zoom);
                    return (
                      <g
                        key={station.id}
                        data-pin="true"
                        transform={`translate(${x}, ${y}) scale(${pinScale})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEmsId(station.id);
                          setSvgPopupType('ems');
                        }}
                        className="cursor-pointer"
                      >
                        <AmbulanceMapSvgIcon
                          level={station.unitLevel}
                          isSelected={isSelected}
                          hasAed={station.hasAed}
                        />
                        <title>{`${station.unitLevel}${station.hasAed ? ' +AED' : ''} · ${station.stationName}`}</title>
                      </g>
                    );
                  })}

                {/* Toggleable 70-Subdistrict Coverage Pins */}
                {showSubdistrictLayer &&
                  filteredSubdistricts.map((report) => {
                    const { x, y } = projectLatLngToSvg(
                      report.subdistrict.centerLat,
                      report.subdistrict.centerLng
                    );
                    const isSelected = selectedSubdistrictId === report.subdistrict.id;
                    const tierColor: Record<CoverageUrgencyTier, string> = {
                      critical: '#E11D48',
                      high: '#D97706',
                      moderate: '#0284C7',
                      adequate: '#059669',
                    };
                    const fillColor = tierColor[report.urgencyTier];
                    const pinScale = (isSelected ? 1.25 : 0.9) / Math.sqrt(zoom);
                    return (
                      <g
                        key={report.subdistrict.id}
                        data-pin="true"
                        transform={`translate(${x}, ${y}) scale(${pinScale})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSubdistrictId(report.subdistrict.id);
                          setSelectedEmsId(null);
                          onSelectDeviceIdRef.current(null);
                          setSvgPopupType('subdistrict');
                        }}
                        className="cursor-pointer"
                      >
                        {isSelected && (
                          <circle cx="0" cy="0" r="13" fill={fillColor} fillOpacity="0.22" stroke={fillColor} strokeWidth="1.2" />
                        )}
                        <rect
                          x="-7"
                          y="-7"
                          width="14"
                          height="14"
                          rx="3.5"
                          fill={fillColor}
                          stroke="#FFFFFF"
                          strokeWidth="1.6"
                        />
                        <text
                          x="0"
                          y="3"
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize="8"
                          fontWeight="800"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {report.urgencyRankNumber}
                        </text>
                        {isSelected && (
                          <g transform="translate(0, -14)">
                            <rect x="-42" y="-14" width="84" height="14" rx="4" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1" />
                            <text
                              x="0"
                              y="-4.5"
                              textAnchor="middle"
                              fill="#FFFFFF"
                              fontSize="7.5"
                              fontWeight="700"
                              fontFamily="IBM Plex Sans Thai, Plus Jakarta Sans, sans-serif"
                            >
                              ต.{report.subdistrict.nameTh}
                            </text>
                          </g>
                        )}
                        <title>{`ต.${report.subdistrict.nameTh} (${report.districtNameTh}) · ${URGENCY_TIER_META[report.urgencyTier].label}`}</title>
                      </g>
                    );
                  })}
              </g>

              {/* Static Compass Rose (Top-Right Sea Corner) */}
              <g transform="translate(396, 44)" className="pointer-events-none">
                <circle cx="0" cy="0" r="18" fill="#FFFFFF" fillOpacity="0.88" stroke="#7DD3FC" strokeWidth="1.2" />
                <path d="M0,-12 L3.5,-2 L0,-4.5 L-3.5,-2 Z" fill="#1D4ED8" />
                <path d="M0,12 L3.5,2 L0,4.5 L-3.5,2 Z" fill="#94A3B8" />
                <text
                  x="0"
                  y="1.5"
                  textAnchor="middle"
                  fontSize="7"
                  fontWeight="700"
                  fill="#1E3A8A"
                >
                  N
                </text>
              </g>
            </svg>
            )}

            {/* Compact Overlay Card for Offline/Vector SVG Pin Clicks (No Right Sidebar) */}
            {!isGoogleActive && svgPopupType === 'ems' && effectiveShowEms && activeEmsStation && (() => {
              const vis = getEmsLevelVisual(activeEmsStation.unitLevel);
              return (
                <div className={`absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[350px] z-20 bg-white/95 backdrop-blur-xs border rounded-xl p-3.5 shadow-lg space-y-2 ${vis.ringClass}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={`flex flex-wrap items-center gap-1.5 text-xs font-bold ${vis.textClass}`}>
                        {activeEmsStation.unitLevel === 'BOAT' ? (
                          <Ship className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Ambulance className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{vis.labelTh}</span>
                        {activeEmsStation.hasAed && <EmsAedBadge />}
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 mt-1 leading-snug break-words">
                        {activeEmsStation.stationName}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSvgPopupType(null);
                        setSelectedEmsId(null);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
                      aria-label="ปิดข้อมูลหน่วยกู้ชีพ"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">
                    {activeEmsStation.agencyName} ({DISTRICT_MAP[activeEmsStation.districtId]?.nameTh ?? activeEmsStation.districtId})
                  </p>
                  {activeEmsStation.radioChannel && (
                    <p className="text-xs text-slate-600 inline-flex items-center gap-1">
                      <Radio className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                      <span>{activeEmsStation.radioChannel}</span>
                    </p>
                  )}
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${activeEmsStation.lat},${activeEmsStation.lng}&travelmode=driving`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {activeEmsStation.unitLevel === 'BOAT'
                        ? 'นำทางไปจุดจอดเรือพยาบาล'
                        : 'นำทางไปจุดจอดรถพยาบาล'}
                    </span>
                  </a>
                </div>
              );
            })()}

            {!isGoogleActive && svgPopupType === 'aed' && activeDevice && (
              <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[360px] z-20 bg-white/95 backdrop-blur-xs border border-sky-200 rounded-xl p-3.5 shadow-lg space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CategoryIcon category={activeDevice.locationCategory} size="sm" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-blue-700">
                          {DISTRICT_MAP[activeDevice.districtId]?.nameTh ?? activeDevice.districtId}
                        </span>
                        <AedStatusIndicator status={activeDevice.status} compact />
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 leading-snug break-words mt-0.5">
                        {activeDevice.locationName}
                      </h4>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSvgPopupType(null)}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded-md shrink-0"
                    aria-label="ปิดข้อมูลจุดติดตั้ง AED"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" aria-hidden="true" />
                  <span>{activeDevice.is24Hours ? 'เข้าถึงได้ 24 ชั่วโมง' : 'ตามเวลาทำการ'}</span>
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={
                      isOnline
                        ? routeInfo
                          ? routeInfo.googleMapsUrl
                          : `https://www.google.com/maps/dir/?api=1&destination=${activeDevice.lat},${activeDevice.lng}&travelmode=${travelMode === 'WALKING' ? 'walking' : 'driving'}`
                        : `geo:${activeDevice.lat},${activeDevice.lng}?q=${activeDevice.lat},${activeDevice.lng}(${encodeURIComponent(activeDevice.locationName)})`
                    }
                    target={isOnline ? '_blank' : undefined}
                    rel={isOnline ? 'noopener noreferrer' : undefined}
                    onClick={onTrackNavigation}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>นำทาง</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(activeDevice)}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-blue-800 bg-sky-50 hover:bg-sky-100 rounded-lg"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ข้อมูลเต็ม</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onReportIssue(activeDevice)}
                    className="inline-flex items-center justify-center p-2 text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg"
                    title="แจ้งปัญหาตู้ AED"
                    aria-label="แจ้งปัญหาตู้ AED"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {canModify &&
                    (isAdmin ||
                      userDistrictScope === 'all' ||
                      userDistrictScope === activeDevice.districtId) && (
                      <button
                        type="button"
                        onClick={() => onLogInspection(activeDevice.id)}
                        className="inline-flex items-center justify-center p-2 text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        title="บันทึกผลตรวจ"
                        aria-label="บันทึกผลตรวจ"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                </div>
              </div>
            )}

            {!isGoogleActive &&
              svgPopupType === 'subdistrict' &&
              showSubdistrictLayer &&
              activeSubdistrictReport && (
                <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[370px] z-20 bg-white/95 backdrop-blur-xs border border-amber-300 rounded-xl p-3.5 shadow-lg space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <span
                        className={`text-[11px] font-bold ${
                          URGENCY_TIER_META[activeSubdistrictReport.urgencyTier].textClass
                        }`}
                      >
                        {URGENCY_TIER_META[activeSubdistrictReport.urgencyTier].label} · คะแนนช่องว่าง{' '}
                        {activeSubdistrictReport.gapScore}/100
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 leading-snug">
                        ต.{activeSubdistrictReport.subdistrict.nameTh} ·{' '}
                        {activeSubdistrictReport.districtNameTh}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSvgPopupType(null);
                        setSelectedSubdistrictId(null);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded-md shrink-0"
                      aria-label="ปิดข้อมูลตำบล"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-700 tabular-nums">
                    AED ในตำบล: พร้อม <strong>{activeSubdistrictReport.readyDevices}/{activeSubdistrictReport.totalDevices}</strong> · 24 ชม.{' '}
                    <strong>{activeSubdistrictReport.ready24hDevices}</strong> · ห่างจุดใกล้สุด{' '}
                    <strong>
                      {activeSubdistrictReport.nearestReadyKm !== null
                        ? `${activeSubdistrictReport.nearestReadyKm.toFixed(1)} กม.`
                        : '-'}
                    </strong>
                  </p>

                  {activeSubdistrictReport.subdistrict.riskFactors.length > 0 && (
                    <p className="text-[11px] text-slate-500">
                      {activeSubdistrictReport.subdistrict.riskFactors
                        .map((r) => RISK_FACTOR_LABELS[r])
                        .join(' · ')}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 leading-snug">
                    {activeSubdistrictReport.recommendation}
                  </p>

                  <div className="flex items-center gap-2 pt-0.5">
                    {activeSubdistrictReport.nearestReadyDevice && (
                      <button
                        type="button"
                        onClick={() => {
                          const devId = activeSubdistrictReport.nearestReadyDevice!.id;
                          setSelectedSubdistrictId(null);
                          onSelectDeviceIdRef.current(devId);
                          setSvgPopupType('aed');
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>ดู AED ใกล้สุด</span>
                      </button>
                    )}
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${activeSubdistrictReport.subdistrict.centerLat},${activeSubdistrictReport.subdistrict.centerLng}&travelmode=driving`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-amber-950 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg"
                    >
                      <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>นำทางตำบล</span>
                    </a>
                  </div>
                </div>
              )}
          </div>
        </section>
    </div>
  );
}
