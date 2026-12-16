import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  Building2,
  Check,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Phone,
  Plus,
  Radio,
  RotateCcw,
  Route,
  Search,
  ShieldCheck,
  Ship,
  X,
} from 'lucide-react';
import {
  buildChumphonRouteSvg,
  CHUMPHON_DISTRICTS,
  DISTRICT_MAP,
  estimateTravelTime,
  formatDistanceTh,
  projectLatLngToSvg,
  unprojectSvgToLatLng,
} from '../data/chumphonDistricts';
import { RISK_FACTOR_LABELS } from '../data/chumphonSubdistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  clearGoogleMapsErrorForRetry,
  getGoogleMapsRuntimeState,
  hasGoogleMapsApiKey,
  subscribeGoogleMapsRuntimeState,
} from '../lib/googleMapsLoader';
import { ApiAedRepository } from '../services/aedRepository';
import { EmsStatusBadge } from './StatusText';
import type {
  AedDevice,
  DispatcherOverviewDevice,
  DispatcherSearchResponse,
  DistrictId,
  EmsStation,
} from '../types/aed';
import {
  analyzeProvincialAedCoverage,
  type CoverageUrgencyTier,
  type SubdistrictCoverageReport,
  URGENCY_TIER_META,
} from '../utils/aedCoverageAnalysis';
import type { GoogleMapsDiscoveredPlace } from '../utils/chumphonPlaceMatcher';
import { requestCurrentGpsPosition } from '../utils/geolocation';
import {
  AmbulanceMapSvgIcon,
  AmbulancePinGraphic,
  EmsAedBadge,
  getEmsLevelVisual,
} from './AedSymbols';
import type {
  DispatcherEmsRankedCandidate,
  DispatcherInMemoryRoute,
  DispatcherRankedCandidate,
  DispatcherRoutesResolution,
} from './DispatcherGoogleMap';
import type {
  DispatcherMapPortalRequest,
  PlaceSearchPortalRequest,
} from './GoogleMapsSingletonHost';
import { ChumphonPlaceFallbackSearch } from './ChumphonPlaceFallbackSearch';

interface DispatcherViewProps {
  repository: ApiAedRepository;
  devices?: AedDevice[];
  isVisible: boolean;
  canModify?: boolean;
  onAddEmsStation?: () => void;
  onActivateGoogleMaps: () => void;
  onDispatcherMapChange: (req: DispatcherMapPortalRequest | null) => void;
  onDispatcherPlaceSearchChange: (req: PlaceSearchPortalRequest | null) => void;
  onShowToast: (message: string, type?: 'success' | 'info') => void;
}

interface IncidentOrigin {
  lat: number;
  lng: number;
  label: string;
}

function parseCoordinatesInput(raw: string): { lat: number; lng: number } | null {
  const text = raw.trim();
  if (!text) return null;

  // Support Google Maps URLs containing @lat,lng or q=lat,lng
  const atMatch = text.match(/@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) };
    }
  }

  const pairMatch = text.match(/(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)/);
  if (!pairMatch) return null;
  const lat = Number(pairMatch[1]);
  const lng = Number(pairMatch[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) };
}

function formatDurationTh(durationMillis: number): string {
  const totalMin = Math.max(1, Math.round(durationMillis / 60000));
  if (totalMin < 60) {
    return `${totalMin} นาที`;
  }
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} ชม. ${mins} นาที` : `${hrs} ชม.`;
}

export function DispatcherView({
  repository,
  devices = [],
  isVisible,
  canModify = false,
  onAddEmsStation,
  onActivateGoogleMaps,
  onDispatcherMapChange,
  onDispatcherPlaceSearchChange,
  onShowToast,
}: DispatcherViewProps) {
  const isOnline = useOnlineStatus();
  const [mapsRuntime, setMapsRuntime] = useState(() => getGoogleMapsRuntimeState());

  const [incidentOrigin, setIncidentOrigin] = useState<IncidentOrigin | null>(null);
  const [coordInput, setCoordInput] = useState('');
  const [selectedDistrictJump, setSelectedDistrictJump] = useState<DistrictId | ''>('');
  const [locatingGps, setLocatingGps] = useState(false);

  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResponse, setSearchResponse] = useState<DispatcherSearchResponse | null>(null);
  const [searchTick, setSearchTick] = useState(0);
  const activeSearchIdRef = useRef(0);

  const [routesState, setRoutesState] = useState<{
    tick: number;
    loading: boolean;
    mode: 'idle' | 'routes' | 'fallback';
    routesByDeviceId: Record<string, DispatcherInMemoryRoute>;
    notice: string | null;
  }>({
    tick: 0,
    loading: false,
    mode: 'idle',
    routesByDeviceId: {},
    notice: null,
  });

  const [focusedDeviceId, setFocusedDeviceId] = useState<string | null>(null);
  const [focusedEmsId, setFocusedEmsId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showAedLayer, setShowAedLayer] = useState(true);
  const [showEmsLayer, setShowEmsLayer] = useState(true);
  const [showSubdistrictLayer, setShowSubdistrictLayer] = useState(false);
  const [subdistrictTierFilter, setSubdistrictTierFilter] = useState<'all' | 'underserved'>('all');
  const [selectedSubdistrictId, setSelectedSubdistrictId] = useState<string | null>(null);
  const [svgPopupSubdistrictId, setSvgPopupSubdistrictId] = useState<string | null>(null);

  const [overviewDevices, setOverviewDevices] = useState<DispatcherOverviewDevice[]>([]);
  const [overviewEmsStations, setOverviewEmsStations] = useState<EmsStation[]>([]);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [mapSlotEl, setMapSlotEl] = useState<HTMLDivElement | null>(null);
  const [placeSlotEl, setPlaceSlotEl] = useState<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    return subscribeGoogleMapsRuntimeState(setMapsRuntime);
  }, []);

  const hasApiKey = hasGoogleMapsApiKey();
  const isGoogleActive =
    isOnline && hasApiKey && !mapsRuntime.quotaExceeded && !mapsRuntime.errorMessage;

  useEffect(() => {
    if (isVisible && isOnline && hasApiKey && !mapsRuntime.quotaExceeded) {
      onActivateGoogleMaps();
    }
  }, [isVisible, isOnline, hasApiKey, mapsRuntime.quotaExceeded, onActivateGoogleMaps]);

  useEffect(() => {
    if (!isVisible || !isOnline) return;
    let cancelled = false;
    repository
      .getDispatcherOverview()
      .then((res) => {
        if (!cancelled) {
          setOverviewDevices(res.devices);
          setOverviewEmsStations(res.emsStations ?? []);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [isVisible, isOnline, repository]);

  const executeDispatcherSearch = useCallback(
    async (origin: IncidentOrigin) => {
      const reqId = ++activeSearchIdRef.current;
      setIncidentOrigin(origin);
      setCoordInput(`${origin.lat.toFixed(5)}, ${origin.lng.toFixed(5)}`);
      setSearching(true);
      setSearchError(null);

      try {
        const res = await repository.searchDispatcherAeds(origin.lat, origin.lng, 30);
        if (activeSearchIdRef.current !== reqId) return;
        const nextTick = reqId;
        setSearchResponse(res);
        setSearchTick(nextTick);
        setFocusedDeviceId(res.candidates[0]?.id ?? null);
        setFocusedEmsId(res.emsCandidates?.[0]?.id ?? null);

        if (isGoogleActive && res.candidates.length > 0) {
          setRoutesState({
            tick: nextTick,
            loading: true,
            mode: 'idle',
            routesByDeviceId: {},
            notice: null,
          });
        } else {
          setRoutesState({
            tick: nextTick,
            loading: false,
            mode: 'fallback',
            routesByDeviceId: {},
            notice:
              res.candidates.length > 0
                ? 'Google Routes ไม่พร้อมใช้งานในขณะนี้ — แสดงระยะทางตรงแทน (ปุ่มนำทาง Google Maps ยังใช้งานได้)'
                : null,
          });
        }
      } catch (err) {
        if (activeSearchIdRef.current !== reqId) return;
        setSearchResponse(null);
        setSearchError(
          err instanceof Error ? err.message : 'ไม่สามารถค้นหาเครื่อง AED ที่พร้อมใช้งานได้'
        );
      } finally {
        if (activeSearchIdRef.current === reqId) {
          setSearching(false);
        }
      }
    },
    [repository, isGoogleActive]
  );

  const handleRoutesResolved = useCallback(
    (resolvedTick: number, resolution: DispatcherRoutesResolution) => {
      if (resolvedTick !== activeSearchIdRef.current) return;
      setRoutesState({
        tick: resolvedTick,
        loading: false,
        mode: resolution.mode,
        routesByDeviceId: resolution.routesByDeviceId,
        notice: resolution.notice,
      });
    },
    []
  );

  // Rank candidates by Google Routes driving duration when available, otherwise straightKm; take top 1-3
  const recommendedList = useMemo<DispatcherRankedCandidate[]>(() => {
    if (!searchResponse || searchResponse.candidates.length === 0) return [];
    const routesMap = routesState.tick === searchTick ? routesState.routesByDeviceId : {};
    const hasValidDuration = (
      r?: DispatcherInMemoryRoute | null
    ): r is DispatcherInMemoryRoute & { durationMillis: number } =>
      Boolean(
        r &&
          typeof r.durationMillis === 'number' &&
          Number.isFinite(r.durationMillis) &&
          r.durationMillis > 0
      );

    const useRoutesRanking =
      routesState.tick === searchTick &&
      routesState.mode === 'routes' &&
      Object.values(routesMap).some((r) => hasValidDuration(r));

    const sorted = [...searchResponse.candidates].sort((a, b) => {
      if (useRoutesRanking) {
        const ra = routesMap[a.id];
        const rb = routesMap[b.id];
        const aHasDuration = hasValidDuration(ra);
        const bHasDuration = hasValidDuration(rb);
        if (aHasDuration && bHasDuration) {
          if (ra.durationMillis !== rb.durationMillis) {
            return ra.durationMillis - rb.durationMillis;
          }
          if (ra.distanceMeters !== rb.distanceMeters) {
            return ra.distanceMeters - rb.distanceMeters;
          }
          return a.straightKm - b.straightKm;
        }
        if (aHasDuration && !bHasDuration) return -1;
        if (!aHasDuration && bHasDuration) return 1;
      }
      return a.straightKm - b.straightKm;
    });

    return sorted.slice(0, 3).map((item, idx) => ({
      ...item,
      rank: idx + 1,
      route: routesMap[item.id] ?? null,
    }));
  }, [searchResponse, routesState, searchTick]);

  const recommendedEmsList = useMemo<DispatcherEmsRankedCandidate[]>(() => {
    if (!searchResponse?.emsCandidates || searchResponse.emsCandidates.length === 0) return [];
    return searchResponse.emsCandidates.slice(0, 3).map((item, idx) => ({
      ...item,
      rank: idx + 1,
    }));
  }, [searchResponse]);

  // Ensure focusedDeviceId points to a recommended device
  useEffect(() => {
    if (recommendedList.length === 0) {
      setFocusedDeviceId(null);
      return;
    }
    if (!focusedDeviceId || !recommendedList.some((d) => d.id === focusedDeviceId)) {
      setFocusedDeviceId(recommendedList[0].id);
    }
  }, [recommendedList, focusedDeviceId]);

  useEffect(() => {
    if (recommendedEmsList.length === 0) {
      setFocusedEmsId(null);
      return;
    }
    if (!focusedEmsId || !recommendedEmsList.some((s) => s.id === focusedEmsId)) {
      setFocusedEmsId(recommendedEmsList[0].id);
    }
  }, [recommendedEmsList, focusedEmsId]);

  const handlePickIncidentLocation = useCallback(
    (lat: number, lng: number) => {
      void executeDispatcherSearch({
        lat,
        lng,
        label: `จุดเกิดเหตุที่ระบุบนแผนที่ (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
      });
    },
    [executeDispatcherSearch]
  );

  const handleSelectPlace = useCallback(
    (place: GoogleMapsDiscoveredPlace) => {
      setSelectedDistrictJump(place.inferredDistrictId);
      void executeDispatcherSearch({
        lat: place.lat,
        lng: place.lng,
        label: place.displayName,
      });
    },
    [executeDispatcherSearch]
  );

  const coverageSourceDevices = useMemo<AedDevice[]>(() => {
    if (devices.length > 0) return devices;
    return overviewDevices.map((d) => ({
      ...d,
      serialNumber: d.assetCode,
      brandModel: '',
      batteryExpiry: '',
      padExpiry: '',
      lastInspectionDate: '',
      updatedAt: '',
    }));
  }, [devices, overviewDevices]);

  const provincialCoverage = useMemo(
    () => analyzeProvincialAedCoverage(coverageSourceDevices),
    [coverageSourceDevices]
  );

  const underservedSubdistrictCount = useMemo(
    () =>
      provincialCoverage.subdistricts.filter(
        (s) => s.urgencyTier === 'critical' || s.urgencyTier === 'high'
      ).length,
    [provincialCoverage.subdistricts]
  );

  const filteredSubdistricts = useMemo(() => {
    if (subdistrictTierFilter === 'underserved') {
      return provincialCoverage.subdistricts.filter(
        (s) => s.urgencyTier === 'critical' || s.urgencyTier === 'high'
      );
    }
    return provincialCoverage.subdistricts;
  }, [provincialCoverage.subdistricts, subdistrictTierFilter]);

  const activeSvgSubdistrictReport = useMemo(() => {
    if (!showSubdistrictLayer || !svgPopupSubdistrictId) return null;
    return (
      filteredSubdistricts.find((s) => s.subdistrict.id === svgPopupSubdistrictId) ||
      provincialCoverage.subdistricts.find((s) => s.subdistrict.id === svgPopupSubdistrictId) ||
      null
    );
  }, [showSubdistrictLayer, svgPopupSubdistrictId, filteredSubdistricts, provincialCoverage.subdistricts]);

  const handleSelectSubdistrict = useCallback((report: SubdistrictCoverageReport | null) => {
    setSelectedSubdistrictId(report ? report.subdistrict.id : null);
  }, []);

  // Sync Google Maps & Google Place Search Box portals with GoogleMapsSingletonHost
  useEffect(() => {
    if (!isVisible || !isGoogleActive || !mapSlotEl) {
      onDispatcherMapChange(null);
      return;
    }
    onDispatcherMapChange({
      slotEl: mapSlotEl,
      props: {
        incidentOrigin,
        overviewDevices,
        overviewEmsStations,
        subdistricts: filteredSubdistricts,
        showAedLayer,
        showEmsLayer,
        showSubdistrictLayer,
        selectedSubdistrictId,
        recommendedDevices: recommendedList,
        recommendedEmsUnits: recommendedEmsList,
        focusedDeviceId,
        focusedEmsId,
        routeCandidates: (searchResponse?.candidates ?? []).slice(0, 3),
        searchTick,
        isVisible,
        isExpanded: mapExpanded,
        onPickIncidentLocation: handlePickIncidentLocation,
        onFocusDevice: setFocusedDeviceId,
        onFocusEms: setFocusedEmsId,
        onSelectSubdistrict: handleSelectSubdistrict,
        onRoutesResolved: handleRoutesResolved,
      },
    });
  }, [
    isVisible,
    isGoogleActive,
    mapSlotEl,
    mapExpanded,
    incidentOrigin,
    overviewDevices,
    overviewEmsStations,
    filteredSubdistricts,
    showAedLayer,
    showEmsLayer,
    showSubdistrictLayer,
    selectedSubdistrictId,
    recommendedList,
    recommendedEmsList,
    focusedDeviceId,
    focusedEmsId,
    searchResponse,
    searchTick,
    handlePickIncidentLocation,
    handleSelectSubdistrict,
    handleRoutesResolved,
    onDispatcherMapChange,
  ]);

  useEffect(() => {
    if (!isVisible || !isGoogleActive || !placeSlotEl) {
      onDispatcherPlaceSearchChange(null);
      return;
    }
    onDispatcherPlaceSearchChange({
      slotEl: placeSlotEl,
      initialQuery: '',
      localDevices: overviewDevices,
      localEmsStations: overviewEmsStations,
      onSelectPlace: handleSelectPlace,
    });
  }, [
    isVisible,
    isGoogleActive,
    placeSlotEl,
    overviewDevices,
    overviewEmsStations,
    handleSelectPlace,
    onDispatcherPlaceSearchChange,
  ]);

  useEffect(() => {
    return () => {
      onDispatcherMapChange(null);
      onDispatcherPlaceSearchChange(null);
    };
  }, [onDispatcherMapChange, onDispatcherPlaceSearchChange]);

  const handleSearchByCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseCoordinatesInput(coordInput);
    if (!parsed) {
      setSearchError('รูปแบบพิกัดไม่ถูกต้อง กรุณากรอกเป็น "ละติจูด, ลองจิจูด" เช่น 10.4930, 99.1800');
      return;
    }
    void executeDispatcherSearch({
      lat: parsed.lat,
      lng: parsed.lng,
      label: `พิกัดจุดเกิดเหตุ (${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)})`,
    });
  };

  const handleUseGps = async () => {
    setLocatingGps(true);
    setSearchError(null);
    const gps = await requestCurrentGpsPosition();
    setLocatingGps(false);
    if (!gps.ok) {
      setSearchError(gps.message);
      return;
    }
    const accuracyTag =
      gps.accuracy > 0 ? ` (±${gps.accuracy} ม.)` : '';
    if (gps.accuracy > 500) {
      onShowToast(
        `พิกัด GPS ที่ได้รับมีความคลาดเคลื่อนเบื้องต้น ±${gps.accuracy} ม. แนะนำตรวจสอบหรือลากหมุดบนแผนที่ให้ตรงจุดเหตุ`,
        'info'
      );
    }
    void executeDispatcherSearch({
      lat: gps.lat,
      lng: gps.lng,
      label: `ตำแหน่ง GPS ปัจจุบัน${accuracyTag}`,
    });
  };

  const handleDistrictJumpChange = (districtId: DistrictId | '') => {
    setSelectedDistrictJump(districtId);
    if (!districtId) return;
    const d = DISTRICT_MAP[districtId];
    if (!d) return;
    void executeDispatcherSearch({
      lat: d.centerLat,
      lng: d.centerLng,
      label: `ศูนย์กลาง${d.nameTh}`,
    });
  };

  const handleClearSearch = () => {
    activeSearchIdRef.current += 1;
    setIncidentOrigin(null);
    setCoordInput('');
    setSelectedDistrictJump('');
    setSearchError(null);
    setSearchResponse(null);
    setSearchTick(0);
    setFocusedDeviceId(null);
    setFocusedEmsId(null);
    setRoutesState({
      tick: 0,
      loading: false,
      mode: 'idle',
      routesByDeviceId: {},
      notice: null,
    });
  };

  const handleSvgMapClick = (ev: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const ctm = svg.getScreenCTM();
    let svgX: number;
    let svgY: number;
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = ev.clientX;
      pt.y = ev.clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      svgX = svgPt.x;
      svgY = svgPt.y;
    } else {
      const rect = svg.getBoundingClientRect();
      svgX = ((ev.clientX - rect.left) / rect.width) * 420;
      svgY = ((ev.clientY - rect.top) / rect.height) * 700;
    }
    const coords = unprojectSvgToLatLng(svgX, svgY);
    handlePickIncidentLocation(coords.lat, coords.lng);
  };

  const handleCopyDeviceInfo = async (item: DispatcherRankedCandidate) => {
    const distLabel = item.route
      ? item.route.distanceText || formatDistanceTh(item.route.distanceMeters / 1000)
      : formatDistanceTh(item.straightKm);
    const timeLabel = item.route?.durationMillis
      ? ` · เวลาเดินทาง ${item.route.durationText || formatDurationTh(item.route.durationMillis)}`
      : '';
    const navUrl = incidentOrigin
      ? `https://www.google.com/maps/dir/?api=1&origin=${incidentOrigin.lat},${incidentOrigin.lng}&destination=${item.lat},${item.lng}&travelmode=driving`
      : `https://www.google.com/maps/dir/?api=1&destination=${item.lat},${item.lng}&travelmode=driving`;

    const summary = [
      `[1669 AED แนะนำ #${item.rank}] ${item.locationName}`,
      `พื้นที่: ${DISTRICT_MAP[item.districtId]?.nameTh ?? item.districtId}${item.addressDetail ? ` · ${item.addressDetail}` : ''}`,
      `พิกัด: ${item.lat.toFixed(5)}, ${item.lng.toFixed(5)}`,
      `การเข้าถึง: ${item.is24Hours ? 'เข้าถึงได้ 24 ชม.' : 'ตามเวลาทำการ'} | ระยะทาง: ${distLabel}${timeLabel}`,
      `นำทาง: ${navUrl}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopiedId(item.id);
      onShowToast(`คัดลอกข้อมูลและพิกัด "${item.locationName}" แล้ว`);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 2500);
    } catch {
      onShowToast('ไม่สามารถคัดลอกข้อความอัตโนมัติได้', 'info');
    }
  };

  const handleCopyEmsInfo = async (unit: DispatcherEmsRankedCandidate) => {
    const roadKm = unit.straightKm < 0.05 ? unit.straightKm : unit.straightKm * 1.25;
    const { driveMin } = estimateTravelTime(roadKm);
    const dispatchUrl = incidentOrigin
      ? `https://www.google.com/maps/dir/?api=1&origin=${unit.lat},${unit.lng}&destination=${incidentOrigin.lat},${incidentOrigin.lng}&travelmode=driving`
      : `https://www.google.com/maps/dir/?api=1&destination=${unit.lat},${unit.lng}&travelmode=driving`;
    const summary = [
      `[1669 รถพยาบาล/กู้ชีพ #${unit.rank} · ${unit.unitLevel}${unit.hasAed ? ' +AED' : ''}] ${unit.stationName}`,
      `สังกัด: ${unit.agencyName} (${DISTRICT_MAP[unit.districtId]?.nameTh ?? unit.districtId})`,
      `โทร: ${unit.contactPhone || '1669'}${unit.radioChannel ? ` · วิทยุ ${unit.radioChannel}` : ''}`,
      `ระยะทางประมาณ ${formatDistanceTh(roadKm)} (ขับรถ ~${driveMin} นาที) · รถพร้อม ${unit.vehicleCount} คัน${unit.hasAed ? ' · มีเครื่อง AED ประจำจุด' : ''}`,
      `เส้นทางไปจุดเกิดเหตุ: ${dispatchUrl}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopiedId(`ems:${unit.id}`);
      onShowToast(`คัดลอกข้อมูลหน่วยกู้ชีพ "${unit.stationName}" แล้ว`);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === `ems:${unit.id}` ? null : prev));
      }, 2500);
    } catch {
      onShowToast('ไม่สามารถคัดลอกข้อความอัตโนมัติได้', 'info');
    }
  };

  const handleCopyCombinedDispatch = async () => {
    if (!incidentOrigin) return;
    const topAed = recommendedList[0];
    const topEms = recommendedEmsList[0];
    const lines = [
      `[1669 แผนสั่งการเหตุฉุกเฉิน จ.ชุมพร]`,
      `จุดเกิดเหตุ: ${incidentOrigin.lat.toFixed(5)}, ${incidentOrigin.lng.toFixed(5)}`,
    ];
    if (topEms) {
      const roadKm = topEms.straightKm < 0.05 ? topEms.straightKm : topEms.straightKm * 1.25;
      const { driveMin } = estimateTravelTime(roadKm);
      lines.push(
        `1) หน่วยรถพยาบาล #1 (${topEms.unitLevel}${topEms.hasAed ? ' +AED' : ''}): ${topEms.stationName} · โทร ${topEms.contactPhone || '1669'}${topEms.radioChannel ? ` (${topEms.radioChannel})` : ''} · ~${formatDistanceTh(roadKm)} (~${driveMin} นาที)`
      );
    }
    if (topAed) {
      const distLabel = topAed.route
        ? topAed.route.distanceText || formatDistanceTh(topAed.route.distanceMeters / 1000)
        : formatDistanceTh(topAed.straightKm);
      lines.push(
        `2) เครื่อง AED #1: ${topAed.locationName} (${DISTRICT_MAP[topAed.districtId]?.nameTh ?? topAed.districtId}) · ${topAed.is24Hours ? '24 ชม.' : 'ตามเวลาทำการ'} · ${distLabel}`
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId('combined');
      onShowToast('คัดลอกแผนสั่งการรวม (รถพยาบาล + AED) แล้ว');
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === 'combined' ? null : prev));
      }, 2500);
    } catch {
      onShowToast('ไม่สามารถคัดลอกข้อความอัตโนมัติได้', 'info');
    }
  };

  const focusedDevice =
    recommendedList.find((d) => d.id === focusedDeviceId) ?? recommendedList[0] ?? null;
  const focusedEmsUnit =
    recommendedEmsList.find((s) => s.id === focusedEmsId) ?? recommendedEmsList[0] ?? null;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="bg-gradient-to-r from-rose-50 via-white to-sky-50 border border-rose-200/90 rounded-2xl overflow-hidden shadow-xs">
        <div className="h-1 w-full bg-gradient-to-r from-rose-600 via-pink-500 to-blue-600" />
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-600 to-pink-600 text-white shadow-xs flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold bg-gradient-to-r from-rose-700 via-slate-900 to-blue-800 bg-clip-text text-transparent">
                ศูนย์สั่งการ 1669 จังหวัดชุมพร — ค้นหาจุดจอดรถพยาบาล EMS และ AED
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                ระบุจุดเกิดเหตุเพื่อค้นหาหน่วยรถพยาบาล EMS และเครื่อง AED พร้อมใช้ที่ใกล้ที่สุด 1–3 อันดับ (ไม่บันทึกประวัติการค้นหา)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
            {canModify && onAddEmsStation && (
              <button
                type="button"
                onClick={onAddEmsStation}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 rounded-lg min-h-[38px] whitespace-nowrap shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>เพิ่มจุดจอดรถพยาบาล</span>
              </button>
            )}
            {incidentOrigin && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg min-h-[38px]"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ล้างข้อมูลจุดเกิดเหตุ</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Map Overlay Selector + Incident Location Input + Top 1-3 Recommended EMS/AED */}
        <div className={`${mapExpanded ? 'lg:col-span-12 order-2' : 'lg:col-span-4 order-2 lg:order-1'} space-y-4`}>
          {/* Map Layer Overlay Toggles (AED | EMS Stations | 70 Underserved Subdistricts) */}
          <section
            aria-label="เลือกซ้อนหมุดบนแผนที่"
            className="bg-gradient-to-br from-violet-50/85 via-white to-amber-50/85 border border-sky-300 rounded-2xl p-3.5 space-y-2.5 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                <span>เลือกซ้อนหมุดบนแผนที่</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500">
                ซ้อนพร้อมกันได้ 3 แบบ
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-violet-200/80 bg-white/85 hover:bg-violet-50/70 text-xs font-bold text-violet-950 cursor-pointer select-none transition-colors">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={showAedLayer}
                    onChange={(e) => setShowAedLayer(e.target.checked)}
                    className="w-4 h-4 accent-violet-700 rounded cursor-pointer shrink-0"
                  />
                  <span className="w-2.5 h-2.5 rounded-full bg-violet-600 shrink-0" />
                  <span className="truncate">หมุดเครื่อง AED</span>
                </span>
                <span className="text-[11px] font-mono text-violet-700 tabular-nums shrink-0">
                  {overviewDevices.length} จุด
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-rose-200/80 bg-white/85 hover:bg-rose-50/70 text-xs font-bold text-red-950 cursor-pointer select-none transition-colors">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={showEmsLayer}
                    onChange={(e) => setShowEmsLayer(e.target.checked)}
                    className="w-4 h-4 accent-red-600 rounded cursor-pointer shrink-0"
                  />
                  <Ambulance className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
                  <span className="truncate">หมุดจุดจอดรถ/เรือพยาบาล 1669</span>
                </span>
                <span className="text-[11px] font-mono text-rose-700 tabular-nums shrink-0">
                  {overviewEmsStations.length} หน่วย
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-amber-200/90 bg-white/85 hover:bg-amber-50/70 text-xs font-bold text-amber-950 cursor-pointer select-none transition-colors">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={showSubdistrictLayer}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setShowSubdistrictLayer(next);
                      if (!next) {
                        setSelectedSubdistrictId(null);
                        setSvgPopupSubdistrictId(null);
                      }
                    }}
                    className="w-4 h-4 accent-amber-600 rounded cursor-pointer shrink-0"
                  />
                  <span className="w-3.5 h-3.5 rounded bg-amber-600 text-white font-mono text-[9px] font-extrabold inline-flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="truncate">หมุด 70 ตำบล (ขาดแคลน AED)</span>
                </span>
                <span className="text-[11px] font-mono text-amber-800 tabular-nums shrink-0">
                  {filteredSubdistricts.length} ตำบล
                </span>
              </label>
            </div>

            {showSubdistrictLayer && (
              <div className="pt-2 border-t border-amber-200/70 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSubdistrictTierFilter('all')}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                      subdistrictTierFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    ทั้งหมด ({provincialCoverage.subdistricts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubdistrictTierFilter('underserved')}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                      subdistrictTierFilter === 'underserved'
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    เฉพาะขาดแคลน ({underservedSubdistrictCount})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 font-semibold text-rose-800">
                    <span className="w-3 h-3 rounded bg-rose-600 text-white font-mono text-[8.5px] font-bold inline-flex items-center justify-center">
                      1
                    </span>
                    <span>เร่งด่วน</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-semibold text-amber-900">
                    <span className="w-3 h-3 rounded bg-amber-600 text-white font-mono text-[8.5px] font-bold inline-flex items-center justify-center">
                      2
                    </span>
                    <span>ขาด 24 ชม.</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 font-semibold text-sky-900">
                    <span className="w-3 h-3 rounded bg-sky-600 text-white font-mono text-[8.5px] font-bold inline-flex items-center justify-center">
                      3
                    </span>
                    <span>ควรเสริม</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-semibold text-emerald-800">
                    <span className="w-3 h-3 rounded bg-emerald-600 text-white font-mono text-[8.5px] font-bold inline-flex items-center justify-center">
                      4
                    </span>
                    <span>ครอบคลุม</span>
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Incident Location Form */}
          <section className="bg-gradient-to-b from-white to-sky-50/45 border border-sky-200/90 rounded-2xl p-4 space-y-3.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Crosshair className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                <span>ระบุตำแหน่งจุดเกิดเหตุ</span>
              </h3>
              <button
                type="button"
                onClick={handleUseGps}
                disabled={locatingGps}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-blue-900 bg-gradient-to-r from-sky-50 to-cyan-50 hover:from-sky-100 hover:to-cyan-100 border border-sky-300 rounded-lg disabled:opacity-50"
              >
                {locatingGps ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                )}
                <span>ใช้ GPS ปัจจุบัน</span>
              </button>
            </div>

            {/* Place Search (Google Maps + Chumphon Continuous Fallback) */}
            {isGoogleActive ? (
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600">
                  ค้นหาชื่อสถานที่ / จุดสังเกตจากผู้แจ้งเหตุ
                </label>
                <div ref={setPlaceSlotEl} />
              </div>
            ) : (
              <ChumphonPlaceFallbackSearch
                devices={overviewDevices}
                emsStations={overviewEmsStations}
                isOnline={isOnline}
                hasGoogleKey={hasApiKey}
                quotaExceeded={mapsRuntime.quotaExceeded}
                mapsErrorMessage={mapsRuntime.errorMessage}
                onRetryGoogleMaps={() => {
                  clearGoogleMapsErrorForRetry();
                  onActivateGoogleMaps();
                }}
                onSelectPlace={handleSelectPlace}
                placeholder="ค้นหาสถานที่จุดเกิดเหตุในชุมพร ตำบล/อำเภอ หรือวางลิงก์ / พิกัด Google Maps..."
              />
            )}

            {/* Direct Lat/Lng Coordinate Input */}
            <form onSubmit={handleSearchByCoords} className="space-y-1.5">
              <label
                htmlFor="dispatcher-coord-input"
                className="block text-[11px] font-medium text-slate-600"
              >
                กรอกพิกัด (ละติจูด, ลองจิจูด) หรือวางลิงก์ Google Maps
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="dispatcher-coord-input"
                  type="text"
                  value={coordInput}
                  onChange={(e) => setCoordInput(e.target.value)}
                  placeholder="เช่น 10.49300, 99.18000"
                  className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  disabled={searching || !coordInput.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 min-h-[38px]"
                >
                  {searching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>ค้นหา AED</span>
                </button>
              </div>
            </form>

            {/* District Quick Jump */}
            <div className="space-y-1">
              <label
                htmlFor="dispatcher-district-jump"
                className="block text-[11px] font-medium text-slate-600"
              >
                หรือเลือกพื้นที่อำเภอตั้งต้น (จากนั้นคลิก/ลากหมุดบนแผนที่เพื่อความแม่นยำ)
              </label>
              <select
                id="dispatcher-district-jump"
                value={selectedDistrictJump}
                onChange={(e) => handleDistrictJumpChange(e.target.value as DistrictId | '')}
                className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">-- เลือกอำเภอในจังหวัดชุมพร --</option>
                {CHUMPHON_DISTRICTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nameTh} ({d.nameEn})
                  </option>
                ))}
              </select>
            </div>

            {searchError && (
              <div
                role="alert"
                className="p-2.5 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{searchError}</span>
              </div>
            )}

            {searchResponse?.outsideChumphonBounds && (
              <div className="p-2.5 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  พิกัดจุดเกิดเหตุอยู่นอกกรอบพื้นที่จังหวัดชุมพรโดยประมาณ — ระบบยังคงแสดงเครื่อง AED ในจังหวัดชุมพรที่ใกล้ที่สุดให้ใช้งาน
                </span>
              </div>
            )}
          </section>

          {/* Recommended 1-3 AED Results */}
          <section className="space-y-3" aria-label="เครื่อง AED แนะนำ 1–3 อันดับ">
            {!incidentOrigin && !searching ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-6 text-center space-y-1.5">
                <MapPin className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-700">
                  กรุณาระบุจุดเกิดเหตุจากช่องค้นหา พิกัด หรือคลิกบนแผนที่
                </p>
                <p className="text-xs text-slate-500">
                  ระบบจะคัดเฉพาะเครื่องสถานะพร้อมใช้งานที่ไม่มีแจ้งปัญหาค้างตรวจ และจัดอันดับ 1–3 เครื่องที่ใกล้ที่สุดทันที
                </p>
              </div>
            ) : searching ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-2">
                <Loader2 className="w-6 h-6 text-blue-700 animate-spin mx-auto" aria-hidden="true" />
                <p className="text-xs font-medium text-slate-600">
                  กำลังตรวจสอบความพร้อมล่าสุดจากฐานข้อมูลกลาง...
                </p>
              </div>
            ) : searchResponse && recommendedList.length === 0 ? (
              <div className="bg-white border border-rose-200 rounded-xl p-5 text-center space-y-1.5">
                <AlertTriangle className="w-6 h-6 text-rose-600 mx-auto" aria-hidden="true" />
                <p className="text-sm font-bold text-slate-900">
                  ไม่พบเครื่อง AED สถานะพร้อมใช้งานที่ผ่านเกณฑ์ในขณะนี้
                </p>
                {searchResponse.excludedByOpenIssueCount > 0 && (
                  <p className="text-xs text-slate-600">
                    มีเครื่องสถานะพร้อมใช้งาน {searchResponse.excludedByOpenIssueCount} เครื่องถูกตัดออกเนื่องจากมีรายงานปัญหาค้างตรวจ
                  </p>
                )}
              </div>
            ) : searchResponse && (recommendedList.length > 0 || recommendedEmsList.length > 0) ? (
              <>
                <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">
                      พบรถพยาบาล {recommendedEmsList.length} หน่วย · AED {recommendedList.length} เครื่องใกล้สุด
                    </span>
                    <span className="text-slate-600">
                      พร้อมใช้ทั้งจังหวัด EMS {searchResponse.eligibleEmsCount ?? overviewEmsStations.length} · AED{' '}
                      {searchResponse.eligibleCount}
                      {searchResponse.excludedByOpenIssueCount > 0
                        ? ` · ตัดออก ${searchResponse.excludedByOpenIssueCount}`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCombinedDispatch()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-900 bg-white border border-slate-300 hover:bg-sky-50 rounded-lg"
                  >
                    {copiedId === 'combined' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>คัดลอกแผนสั่งการรวมแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>คัดลอกแผนสั่งการรวม (รถพยาบาล #1 + AED #1)</span>
                      </>
                    )}
                  </button>
                </div>

                {recommendedEmsList.length > 0 && (
                  <div className="space-y-2.5" aria-label="จุดจอดรถพยาบาล EMS ใกล้จุดเกิดเหตุ 1-3 หน่วย">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <h4 className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                        <Ambulance className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>หน่วยรถพยาบาล / กู้ชีพ 1669 ที่ใกล้ที่สุด</span>
                      </h4>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {recommendedEmsList.length} หน่วย
                      </span>
                    </div>

                    {recommendedEmsList.map((unit) => {
                      const isFocused = focusedEmsUnit?.id === unit.id;
                      const vis = getEmsLevelVisual(unit.unitLevel);
                      const roadKm = unit.straightKm < 0.05 ? unit.straightKm : unit.straightKm * 1.25;
                      const { driveMin } = estimateTravelTime(roadKm);
                      const emsNavUrl = incidentOrigin
                        ? `https://www.google.com/maps/dir/?api=1&origin=${unit.lat},${unit.lng}&destination=${incidentOrigin.lat},${incidentOrigin.lng}&travelmode=driving`
                        : `https://www.google.com/maps/dir/?api=1&destination=${unit.lat},${unit.lng}&travelmode=driving`;
                      return (
                        <article
                          key={unit.id}
                          onClick={() => setFocusedEmsId(unit.id)}
                          className={`bg-white rounded-xl p-3.5 border transition-colors cursor-pointer space-y-2.5 ${
                            isFocused
                              ? `${vis.ringClass} ring-2`
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <AmbulancePinGraphic level={unit.unitLevel} rank={unit.rank} size="sm" />
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`px-2 py-0.5 text-[11px] font-bold rounded ${vis.solidClass}`}>
                                    EMS #{unit.rank} · {unit.unitLevel}
                                  </span>
                                  {unit.hasAed && <EmsAedBadge />}
                                  <EmsStatusBadge
                                    status={unit.status}
                                    suffix={`(${unit.vehicleCount} คัน)`}
                                  />
                                </div>
                                <h5 className="text-sm font-bold text-slate-900 leading-snug break-words">
                                  {unit.stationName}
                                </h5>
                              </div>
                            </div>
                          </div>

                          <div className="text-xs text-slate-600 space-y-1">
                            <p className="break-words">
                              {unit.agencyName} · {DISTRICT_MAP[unit.districtId]?.nameTh ?? unit.districtId}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className={`inline-flex items-center gap-1 font-semibold tabular-nums ${vis.textClass}`}>
                                <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{unit.contactPhone || '1669'}</span>
                              </span>
                              {unit.radioChannel && (
                                <span className="inline-flex items-center gap-1 text-slate-700">
                                  <Radio className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                                  <span>{unit.radioChannel}</span>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className={`border rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums ${vis.surfaceTintClass}`}>
                            <span className="font-semibold text-slate-900">
                              ~{formatDistanceTh(roadKm)} · ขับรถ ~{driveMin} นาที
                            </span>
                            <span className="font-mono text-[11px] text-slate-600">
                              {unit.lat.toFixed(4)}, {unit.lng.toFixed(4)}
                            </span>
                          </div>

                          <div
                            className="flex flex-wrap items-center gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <a
                              href={emsNavUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg min-h-[36px]"
                            >
                              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>เส้นทางไปจุดเกิดเหตุ</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleCopyEmsInfo(unit)}
                              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg min-h-[36px]"
                            >
                              {copiedId === `ems:${unit.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>คัดลอก</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                {recommendedList.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-1 pt-1">
                    <h4 className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                      <span>เครื่อง AED พร้อมใช้งานที่ใกล้ที่สุด</span>
                    </h4>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {recommendedList.length} เครื่อง
                    </span>
                  </div>
                )}

                {routesState.loading && (
                  <div className="px-3.5 py-2 text-xs text-blue-800 bg-sky-50 border border-sky-200 rounded-lg flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    <span>กำลังคำนวณระยะทางและเวลาเดินทางจริงจาก Google Routes...</span>
                  </div>
                )}

                {routesState.notice && (
                  <div className="px-3.5 py-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg">
                    {routesState.notice}
                  </div>
                )}

                {recommendedList.map((item) => {
                  const isFocused = focusedDevice?.id === item.id;
                  const navUrl = incidentOrigin
                    ? `https://www.google.com/maps/dir/?api=1&origin=${incidentOrigin.lat},${incidentOrigin.lng}&destination=${item.lat},${item.lng}&travelmode=driving`
                    : `https://www.google.com/maps/dir/?api=1&destination=${item.lat},${item.lng}&travelmode=driving`;

                  const roadKm = item.route ? item.route.distanceMeters / 1000 : null;
                  const distanceLabel = item.route
                    ? item.route.distanceText || formatDistanceTh(roadKm ?? item.straightKm)
                    : `~${formatDistanceTh(item.straightKm)}`;
                  const durationLabel =
                    item.route &&
                    typeof item.route.durationMillis === 'number' &&
                    item.route.durationMillis > 0
                      ? item.route.durationText || formatDurationTh(item.route.durationMillis)
                      : null;

                  return (
                    <article
                      key={item.id}
                      onClick={() => setFocusedDeviceId(item.id)}
                      className={`bg-white rounded-xl p-4 border transition-colors cursor-pointer space-y-3 ${
                        isFocused
                          ? 'border-blue-600 ring-2 ring-blue-100'
                          : 'border-slate-200 hover:border-sky-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-2.5 py-0.5 text-[11px] font-bold rounded ${
                                item.rank === 1
                                  ? 'bg-emerald-700 text-white'
                                  : item.rank === 2
                                    ? 'bg-blue-700 text-white'
                                    : 'bg-amber-600 text-white'
                              }`}
                            >
                              แนะนำอันดับ {item.rank}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                              พร้อมใช้งาน
                            </span>
                          </div>

                          <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                            {item.locationName}
                          </h4>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
                        <div className="flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">
                              {DISTRICT_MAP[item.districtId]?.nameTh ?? item.districtId}
                            </p>
                            {item.addressDetail && (
                              <p className="text-[11px] text-slate-500 leading-relaxed break-words">
                                {item.addressDetail}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-start gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                          <div>
                            <p
                              className={`font-semibold ${
                                item.is24Hours ? 'text-emerald-700' : 'text-amber-800'
                              }`}
                            >
                              {item.is24Hours ? 'เข้าถึงได้ 24 ชม.' : 'ตามเวลาทำการ'}
                            </p>
                            <p className="text-[11px] text-slate-500 flex items-start gap-1">
                              <Building2 className="w-3 h-3 shrink-0 mt-0.5" aria-hidden="true" />
                              <span className="break-words">{item.agencyName}</span>
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Distance, Travel Time & Coordinates */}
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                            <Route className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                            {item.route ? `ระยะทางถนน ${distanceLabel}` : `ระยะทางตรง ${distanceLabel}`}
                          </span>
                          {durationLabel ? (
                            <span className="font-bold text-blue-800">
                              เวลาเดินทาง {durationLabel}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              (ระยะทางตรง — ไม่ใช่เวลาขับขี่จริง)
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-slate-600">
                          {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
                        </span>
                      </div>

                      {item.notes && (
                        <p className="text-[11px] text-slate-600 bg-sky-50/70 border border-sky-100 rounded-md px-2.5 py-1.5">
                          หมายเหตุจุดติดตั้ง: {item.notes}
                        </p>
                      )}

                      {/* Navigation & Copy Buttons */}
                      <div
                        className="flex flex-wrap items-center gap-2 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={navUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg min-h-[38px]"
                        >
                          <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>เปิดนำทาง Google Maps</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyDeviceInfo(item)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg min-h-[38px]"
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                              <span>คัดลอกแล้ว</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>คัดลอกพิกัด</span>
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </>
            ) : null}
          </section>
        </div>

        {/* Right Column: Interactive Map (Google Maps Portal or Chumphon 8-District SVG Fallback) */}
        <div
          className={`bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs ${
            mapExpanded
              ? 'lg:col-span-12 order-1'
              : 'lg:col-span-8 order-1 lg:order-2 lg:sticky lg:top-20'
          }`}
        >
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="text-xs sm:text-sm text-slate-800 font-semibold leading-snug">
                {isGoogleActive ? 'แผนที่ Google Maps' : 'แผนที่ 8 อำเภอจังหวัดชุมพร'} —{' '}
                {[
                  showAedLayer ? `AED ${overviewDevices.length} จุด` : null,
                  showEmsLayer ? `รถพยาบาล ${overviewEmsStations.length} หน่วย` : null,
                  showSubdistrictLayer ? `ตำบล ${filteredSubdistricts.length} แห่ง` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'คลิกบนแผนที่เพื่อกำหนดจุดเกิดเหตุ'}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200/90 rounded-lg px-2 py-1">
                  <span className="inline-flex items-center gap-1 font-semibold text-rose-700 pr-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-rose-200 shrink-0" />
                    <span>จุดเกิดเหตุ 1669</span>
                  </span>
                  {showAedLayer && (
                    <>
                      <span className="inline-flex items-center gap-1 font-semibold text-violet-900">
                        <span className="w-2.5 h-2.5 rounded-full bg-violet-600 shrink-0" />
                        <span>AED พร้อมใช้ (ม่วง) / #1</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0" />
                        <span>#2</span>
                        <span className="w-2.5 h-2.5 rounded-full bg-orange-600 shrink-0 ml-0.5" />
                        <span>#3</span>
                      </span>
                    </>
                  )}
                </div>

                {showEmsLayer && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200/90 rounded-lg px-2 py-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                      <Ambulance className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                      <span>ALS (แดง)</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-yellow-800">
                      <Ambulance className="w-3.5 h-3.5 text-yellow-500 shrink-0" aria-hidden="true" />
                      <span>BLS (เหลือง)</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                      <Ambulance className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                      <span>FR (เขียว)</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-sky-800">
                      <Ship className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />
                      <span>เรือพยาบาล (ฟ้า)</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-blue-900">
                      <EmsAedBadge />
                      <span>มีเครื่อง</span>
                    </span>
                  </div>
                )}

                {showSubdistrictLayer && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-2 py-1">
                    <span className="font-bold text-amber-900">70 ตำบล:</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-rose-800">
                      <span className="w-3.5 h-3.5 rounded bg-rose-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">
                        1
                      </span>
                      <span>ขาดแคลนเร่งด่วน</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-900">
                      <span className="w-3.5 h-3.5 rounded bg-amber-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">
                        2
                      </span>
                      <span>ขาดจุด 24 ชม.</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-sky-900">
                      <span className="w-3.5 h-3.5 rounded bg-sky-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">
                        3
                      </span>
                      <span>ควรเสริม</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                      <span className="w-3.5 h-3.5 rounded bg-emerald-600 text-white font-mono text-[9px] font-bold inline-flex items-center justify-center">
                        4
                      </span>
                      <span>ครอบคลุม</span>
                    </span>
                  </div>
                )}

                {incidentOrigin && (
                  <span className="font-mono text-rose-700 font-semibold">
                    พิกัด: {incidentOrigin.lat.toFixed(5)}, {incidentOrigin.lng.toFixed(5)}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMapExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-sky-300 hover:bg-sky-50 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[34px]"
              aria-pressed={mapExpanded}
            >
              {mapExpanded ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ย่อมุมมอง 2 คอลัมน์</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ขยายแผนที่เต็มจอ</span>
                </>
              )}
            </button>
          </div>

          {isGoogleActive ? (
            <div
              ref={setMapSlotEl}
              className={`w-full bg-slate-100 ${
                mapExpanded
                  ? 'h-[72dvh] min-h-[460px] sm:h-[620px] lg:h-[calc(100vh-8.5rem)] lg:min-h-[660px] lg:max-h-[900px]'
                  : 'h-[56dvh] min-h-[380px] max-h-[540px] sm:h-[540px] sm:max-h-none lg:h-[calc(100vh-9.5rem)] lg:min-h-[600px] lg:max-h-[840px]'
              }`}
            />
          ) : (
            <div className="relative p-3 sm:p-4 bg-gradient-to-b from-sky-50/60 to-white">
              <svg
                ref={svgRef}
                viewBox="0 0 420 700"
                onClick={handleSvgMapClick}
                role="img"
                aria-label="แผนที่จังหวัดชุมพร 8 อำเภอ สำหรับกำหนดจุดเกิดเหตุ 1669"
                className={`w-full mx-auto cursor-crosshair select-none rounded-lg border border-sky-200 bg-sky-100/70 ${
                  mapExpanded
                    ? 'h-[72dvh] min-h-[460px] sm:h-[620px] lg:h-[calc(100vh-9.5rem)] lg:min-h-[660px] lg:max-h-[900px]'
                    : 'h-[56dvh] min-h-[380px] max-h-[540px] sm:h-[540px] sm:max-h-none lg:h-[calc(100vh-10.5rem)] lg:min-h-[600px] lg:max-h-[840px]'
                }`}
              >
                {CHUMPHON_DISTRICTS.map((d) => (
                  <g key={d.id}>
                    <path
                      d={d.svgPath}
                      fill="#ffffff"
                      stroke="#64748b"
                      strokeWidth="1.6"
                      className="hover:fill-sky-50 transition-colors"
                    />
                    <text
                      x={d.labelX}
                      y={d.labelY}
                      textAnchor="middle"
                      fontSize="12.5"
                      fill="#1e293b"
                      fontWeight="700"
                      pointerEvents="none"
                    >
                      {d.nameTh.replace('อำเภอ', '')}
                    </text>
                  </g>
                ))}

                {!incidentOrigin &&
                  showAedLayer &&
                  overviewDevices.map((dev) => {
                    const pt = projectLatLngToSvg(dev.lat, dev.lng);
                    return (
                      <circle
                        key={dev.id}
                        cx={pt.x}
                        cy={pt.y}
                        r={3.8}
                        fill="#7C3AED"
                        stroke="#FFFFFF"
                        strokeWidth={1.3}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSvgPopupSubdistrictId(null);
                          handlePickIncidentLocation(dev.lat, dev.lng);
                        }}
                      >
                        <title>{dev.locationName}</title>
                      </circle>
                    );
                  })}

                {!incidentOrigin &&
                  showEmsLayer &&
                  overviewEmsStations.map((station) => {
                    const pt = projectLatLngToSvg(station.lat, station.lng);
                    return (
                      <g
                        key={station.id}
                        transform={`translate(${pt.x}, ${pt.y}) scale(0.88)`}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSvgPopupSubdistrictId(null);
                          handlePickIncidentLocation(station.lat, station.lng);
                        }}
                      >
                        <AmbulanceMapSvgIcon level={station.unitLevel} hasAed={station.hasAed} />
                        <title>{`EMS ${station.unitLevel}${station.hasAed ? ' +AED' : ''}: ${station.stationName}`}</title>
                      </g>
                    );
                  })}

                {showSubdistrictLayer &&
                  filteredSubdistricts.map((report) => {
                    const pt = projectLatLngToSvg(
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
                    return (
                      <g
                        key={report.subdistrict.id}
                        transform={`translate(${pt.x}, ${pt.y}) scale(${isSelected ? 1.25 : 0.92})`}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSubdistrictId(report.subdistrict.id);
                          setSvgPopupSubdistrictId(report.subdistrict.id);
                        }}
                      >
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
                        <title>{`ต.${report.subdistrict.nameTh} (${report.districtNameTh}) · ${URGENCY_TIER_META[report.urgencyTier].label}`}</title>
                      </g>
                    );
                  })}

                {incidentOrigin && showAedLayer && focusedDevice && (() => {
                  const fromPt = projectLatLngToSvg(incidentOrigin.lat, incidentOrigin.lng);
                  const toPt = projectLatLngToSvg(focusedDevice.lat, focusedDevice.lng);
                  const route = buildChumphonRouteSvg(fromPt, toPt);
                  return (
                    <path
                      d={route.pathD}
                      fill="none"
                      stroke="#1D4ED8"
                      strokeWidth="3.5"
                      strokeDasharray="6 4"
                    />
                  );
                })()}

                {incidentOrigin && showEmsLayer && focusedEmsUnit && (() => {
                  const fromPt = projectLatLngToSvg(focusedEmsUnit.lat, focusedEmsUnit.lng);
                  const toPt = projectLatLngToSvg(incidentOrigin.lat, incidentOrigin.lng);
                  const route = buildChumphonRouteSvg(fromPt, toPt);
                  return (
                    <path
                      d={route.pathD}
                      fill="none"
                      stroke="#E11D48"
                      strokeWidth="3"
                      strokeDasharray="4 4"
                    />
                  );
                })()}

                {showAedLayer &&
                  recommendedList.map((dev) => {
                  const pt = projectLatLngToSvg(dev.lat, dev.lng);
                  const isFocused = focusedDevice?.id === dev.id;
                  const pinFill =
                    dev.rank === 1 ? '#7C3AED' : dev.rank === 2 ? '#4F46E5' : '#EA580C';
                  return (
                    <g
                      key={dev.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedDeviceId(dev.id);
                      }}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isFocused ? 15 : 12}
                        fill={pinFill}
                        stroke={isFocused ? '#1D4ED8' : '#FFFFFF'}
                        strokeWidth={isFocused ? 3.5 : 2.2}
                      />
                      <text
                        x={pt.x}
                        y={pt.y + 4.5}
                        textAnchor="middle"
                        fontSize="11.5"
                        fontWeight="bold"
                        fill="#FFFFFF"
                      >
                        {dev.rank}
                      </text>
                    </g>
                  );
                })}

                {showEmsLayer &&
                  recommendedEmsList.map((unit) => {
                  const pt = projectLatLngToSvg(unit.lat, unit.lng);
                  const isFocused = focusedEmsUnit?.id === unit.id;
                  return (
                    <g
                      key={unit.id}
                      transform={`translate(${pt.x}, ${pt.y}) scale(${isFocused ? 1.16 : 0.96})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedEmsId(unit.id);
                      }}
                      className="cursor-pointer"
                    >
                      <AmbulanceMapSvgIcon
                        level={unit.unitLevel}
                        isSelected={isFocused}
                        rank={unit.rank}
                        hasAed={unit.hasAed}
                      />
                      <title>{`EMS #${unit.rank} ${unit.stationName}${unit.hasAed ? ' (+AED)' : ''}`}</title>
                    </g>
                  );
                })}

                {incidentOrigin && (() => {
                  const pt = projectLatLngToSvg(incidentOrigin.lat, incidentOrigin.lng);
                  return (
                    <g pointerEvents="none">
                      <circle cx={pt.x} cy={pt.y} r="10.5" fill="#E11D48" stroke="#FFFFFF" strokeWidth="2.8" />
                      <circle cx={pt.x} cy={pt.y} r="3.5" fill="#FFFFFF" />
                    </g>
                  );
                })()}
              </svg>

              {showSubdistrictLayer && activeSvgSubdistrictReport && (
                <div className="absolute bottom-5 left-5 right-5 sm:right-auto sm:w-[360px] z-20 bg-white/95 backdrop-blur-xs border border-amber-300 rounded-xl p-3.5 shadow-lg space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <span
                        className={`text-[11px] font-bold ${
                          URGENCY_TIER_META[activeSvgSubdistrictReport.urgencyTier].textClass
                        }`}
                      >
                        {URGENCY_TIER_META[activeSvgSubdistrictReport.urgencyTier].label} ·{' '}
                        {activeSvgSubdistrictReport.gapScore}/100
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 leading-snug">
                        ต.{activeSvgSubdistrictReport.subdistrict.nameTh} ·{' '}
                        {activeSvgSubdistrictReport.districtNameTh}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSvgPopupSubdistrictId(null);
                        setSelectedSubdistrictId(null);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded-md shrink-0"
                      aria-label="ปิดข้อมูลตำบล"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-700 tabular-nums">
                    AED ในตำบล: พร้อม{' '}
                    <strong>
                      {activeSvgSubdistrictReport.readyDevices}/
                      {activeSvgSubdistrictReport.totalDevices}
                    </strong>{' '}
                    · 24 ชม. <strong>{activeSvgSubdistrictReport.ready24hDevices}</strong> · ห่างจุดใกล้สุด{' '}
                    <strong>
                      {activeSvgSubdistrictReport.nearestReadyKm !== null
                        ? `${activeSvgSubdistrictReport.nearestReadyKm.toFixed(1)} กม.`
                        : '-'}
                    </strong>
                  </p>

                  {activeSvgSubdistrictReport.subdistrict.riskFactors.length > 0 && (
                    <p className="text-[11px] text-slate-500">
                      {activeSvgSubdistrictReport.subdistrict.riskFactors
                        .map((r) => RISK_FACTOR_LABELS[r])
                        .join(' · ')}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 leading-snug">
                    {activeSvgSubdistrictReport.recommendation}
                  </p>

                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const sub = activeSvgSubdistrictReport.subdistrict;
                        setSvgPopupSubdistrictId(null);
                        setSelectedSubdistrictId(null);
                        handlePickIncidentLocation(sub.centerLat, sub.centerLng);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>ปักจุดเหตุตำบลนี้</span>
                    </button>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${activeSvgSubdistrictReport.subdistrict.centerLat},${activeSvgSubdistrictReport.subdistrict.centerLng}&travelmode=driving`}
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
          )}
        </div>
      </div>
    </div>
  );
}
