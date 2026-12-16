/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, signOut } from 'firebase/auth';
import { CheckCircle2, Info } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AedDetailModal } from './components/AedDetailModal';
import { AedFormModal } from './components/AedFormModal';
import { APP_CANONICAL_PATH, CitizenQrShareModal } from './components/CitizenQrShareModal';
import { DashboardView } from './components/DashboardView';
import { DispatcherView } from './components/DispatcherView';
import { EmsStationFormModal } from './components/EmsStationFormModal';
import type { ComputedGoogleRoute } from './components/GoogleAedMap';
import {
  type DispatcherMapPortalRequest,
  type EmergencyRoutesPortalRequest,
  GoogleMapsSingletonHost,
  type PinPickerPortalRequest,
  type PlaceSearchPortalRequest,
} from './components/GoogleMapsSingletonHost';
import { InspectionModal } from './components/InspectionModal';
import { Layout } from './components/Layout';
import { LoginModal } from './components/LoginModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RegistryView } from './components/RegistryView';
import { ReportIssueModal } from './components/ReportIssueModal';
import { SmartAedAmbulanceView } from './components/SmartAedAmbulanceView';
import { DISTRICT_MAP, formatDistanceTh } from './data/chumphonDistricts';
import { auth } from './lib/firebase';
import {
  clearGoogleMapsErrorForRetry,
  ensureGoogleMapsKeyLoaded,
  getGoogleMapsRuntimeState,
  hasGoogleMapsApiKey,
  markGoogleMapsQuotaExceeded,
  subscribeGoogleMapsRuntimeState,
} from './lib/googleMapsLoader';
import { buildRouteCacheKey, getCachedGoogleRoute } from './lib/routeCache';
import { ApiAedRepository } from './services/aedRepository';
import { setPendingMutations } from './services/offlineStore';
import {
  AedDevice,
  AedInspection,
  AlertThresholds,
  AppTab,
  AuthUser,
  DistrictId,
  EmergencySearchState,
  EmsStation,
  MapOriginPoint,
  RegistrySection,
} from './types/aed';
import {
  exportAllReportsWorkbook,
  exportDevicesToExcel,
  exportEmsStationsToExcel,
  exportInspectionsToExcel,
} from './utils/excelExport';
import {
  findNearestReadyAeds,
  requestCurrentGpsPosition,
} from './utils/geolocation';
import { getTodayIso } from './utils/formatters';

const GUEST_USER: AuthUser = {
  id: 'guest',
  role: 'guest',
  displayName: 'ประชาชนทั่วไป',
  agencyName: 'ค้นหาและดูข้อมูลสาธารณะได้โดยไม่ต้องเข้าสู่ระบบ',
  districtScope: 'all',
};

const STAFF_OFFLINE_PROFILE_KEY = 'chumphon_aed_staff_session_v1';

const DEFAULT_THRESHOLDS: AlertThresholds = {
  expiryWarningDays: 60,
  inspectionOverdueDays: 30,
};

export default function App() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const { pathname, search, hash, origin } = window.location;
    const params = new URLSearchParams(search);
    const hadInstallParams = params.has('install') || params.has('openExternalBrowser');
    if (hadInstallParams) {
      params.delete('install');
      params.delete('openExternalBrowser');
    }
    const cleanedSearch = params.toString() ? `?${params.toString()}` : '';
    if (
      hadInstallParams ||
      pathname === '/' ||
      pathname === '' ||
      pathname === '/chumphon-smart-aed' ||
      pathname === '/chumphon-smart-aed/' ||
      pathname === `${APP_CANONICAL_PATH}/`
    ) {
      window.history.replaceState({}, '', `${APP_CANONICAL_PATH}${cleanedSearch}${hash}`);
    }

    const publicOrigin = origin.replace('://ais-dev-', '://ais-pre-');
    const canonicalUrl = `${publicOrigin}${APP_CANONICAL_PATH}`;
    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.setAttribute('content', canonicalUrl);

    const absoluteImg = `${publicOrigin}/assets/aistudio/____________________________14__71828cee.png`;
    document
      .querySelector<HTMLMetaElement>('meta[property="og:image"]')
      ?.setAttribute('content', absoluteImg);
    document
      .querySelector<HTMLMetaElement>('meta[name="twitter:image"]')
      ?.setAttribute('content', absoluteImg);
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false) => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken(forceRefresh);
  }, []);

  const repository = useMemo(() => new ApiAedRepository(getIdToken), [getIdToken]);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const rawTab = (new URLSearchParams(window.location.search).get('tab') || '').trim();
    if (rawTab === 'smart_aed_ambulance' || rawTab === 'map') {
      return 'smart_aed_ambulance';
    }
    return 'dashboard';
  });
  const [devices, setDevices] = useState<AedDevice[]>([]);
  const [inspections, setInspections] = useState<AedInspection[]>([]);
  const [emsStations, setEmsStations] = useState<EmsStation[]>([]);
  const [alertThresholds, setAlertThresholds] = useState<AlertThresholds>(DEFAULT_THRESHOLDS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser>(GUEST_USER);

  // Filters & Selection & Emergency Triggers
  const [registryDistrictFilter, setRegistryDistrictFilter] = useState<DistrictId | 'all'>('all');
  const [registrySection, setRegistrySection] = useState<RegistrySection>('all');
  const [registrySectionNonce, setRegistrySectionNonce] = useState(0);
  const [smartMapDistrictFilter, setSmartMapDistrictFilter] = useState<DistrictId | 'all'>('all');
  const [smartAmbulanceSelectedEmsId, setSmartAmbulanceSelectedEmsId] = useState<string | null>(null);
  const [emergencySearchState, setEmergencySearchState] = useState<EmergencySearchState>({
    tick: 0,
    status: 'idle',
    origin: null,
    nearestDeviceId: null,
    errorMessage: null,
  });
  const [emergencyTravelMode, setEmergencyTravelMode] = useState<'DRIVING' | 'WALKING'>('DRIVING');
  const [emergencyRoutesState, setEmergencyRoutesState] = useState<{
    requestKey: string | null;
    status: 'idle' | 'loading' | 'ready' | 'error';
    routesByDeviceId: Record<string, ComputedGoogleRoute>;
    errorMessage: string | null;
  }>({
    requestKey: null,
    status: 'idle',
    routesByDeviceId: {},
    errorMessage: null,
  });
  const devicesRef = useRef<AedDevice[]>(devices);
  const emergencyRequestIdRef = useRef(0);
  const activeEmergencyRouteKeyRef = useRef<string | null>(null);
  const routeToastSentTickRef = useRef<number>(0);

  useEffect(() => {
    devicesRef.current = devices;
  }, [devices]);

  // Modals
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<AedDevice | null>(null);
  const [emsModalOpen, setEmsModalOpen] = useState(false);
  const [editingEmsStation, setEditingEmsStation] = useState<EmsStation | null>(null);
  const [detailDevice, setDetailDevice] = useState<AedDevice | null>(null);
  const [inspectionModalOpen, setInspectionModalOpen] = useState(false);
  const [inspectionDeviceId, setInspectionDeviceId] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [reportIssueDevice, setReportIssueDevice] = useState<AedDevice | null>(null);

  // Google Maps Singleton Host & Runtime Quota Monitoring
  const [mapsActivated, setMapsActivated] = useState(false);
  const [dispatcherMapRequest, setDispatcherMapRequest] =
    useState<DispatcherMapPortalRequest | null>(null);
  const [dispatcherPlaceSearchRequest, setDispatcherPlaceSearchRequest] =
    useState<PlaceSearchPortalRequest | null>(null);
  const [pinPickerRequest, setPinPickerRequest] = useState<PinPickerPortalRequest | null>(null);
  const [placeSearchRequest, setPlaceSearchRequest] = useState<PlaceSearchPortalRequest | null>(null);
  const [mapsRuntime, setMapsRuntime] = useState(() => getGoogleMapsRuntimeState());

  // Toast Feedback & Admin Pending Queue / Notification Badges
  const [pendingAedCount, setPendingAedCount] = useState(0);
  const [pendingEmsCount, setPendingEmsCount] = useState(0);
  const [unreadAdminAlerts, setUnreadAdminAlerts] = useState(0);
  const lastAdminAlertTotalRef = useRef<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    void ensureGoogleMapsKeyLoaded();
    const unsubscribe = subscribeGoogleMapsRuntimeState(setMapsRuntime);
    const onQuotaEvent = () => markGoogleMapsQuotaExceeded();
    window.addEventListener('gmp-quota-exceeded', onQuotaEvent);
    return () => {
      unsubscribe();
      window.removeEventListener('gmp-quota-exceeded', onQuotaEvent);
    };
  }, []);

  const handleActivateGoogleMaps = useCallback(() => {
    setMapsActivated(true);
  }, []);

  const showToast = useCallback((message: string, type: 'success' | 'info' = 'success') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  const persistOfflineProfile = useCallback((profile: AuthUser | null) => {
    try {
      if (!profile || profile.role === 'guest') {
        window.localStorage.removeItem(STAFF_OFFLINE_PROFILE_KEY);
      } else {
        window.localStorage.setItem(STAFF_OFFLINE_PROFILE_KEY, JSON.stringify(profile));
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const readOfflineProfileForUid = useCallback((uid: string): AuthUser | null => {
    try {
      const raw = window.localStorage.getItem(STAFF_OFFLINE_PROFILE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AuthUser;
      if (parsed && parsed.id === uid && parsed.role !== 'guest') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const syncUserSession = useCallback(
    async (throwOnError = false) => {
      if (!auth.currentUser) {
        setCurrentUser(GUEST_USER);
        persistOfflineProfile(null);
        return;
      }
      const uid = auth.currentUser.uid;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const cached = readOfflineProfileForUid(uid);
        if (cached) {
          setCurrentUser(cached);
          return;
        }
      }
      try {
        const profile = await repository.fetchSessionProfile();
        setCurrentUser(profile);
        persistOfflineProfile(profile);
        if (profile.role !== 'admin' && profile.role !== 'agency') {
          setPendingMutations([]);
        }
      } catch (firstErr) {
        try {
          // Retry once with force-refreshed Firebase ID token (helps after mobile redirect/resume)
          await auth.currentUser.getIdToken(true);
          const profile = await repository.fetchSessionProfile();
          setCurrentUser(profile);
          persistOfflineProfile(profile);
          if (profile.role !== 'admin' && profile.role !== 'agency') {
            setPendingMutations([]);
          }
        } catch (err) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const cached = readOfflineProfileForUid(uid);
            if (cached) {
              setCurrentUser(cached);
              return;
            }
          }
          setCurrentUser(GUEST_USER);
          persistOfflineProfile(null);
          const message =
            err instanceof Error && err.message
              ? err.message
              : firstErr instanceof Error
                ? firstErr.message
                : 'ไม่สามารถยืนยันสิทธิ์ผู้ใช้งานได้';
          if (throwOnError) {
            throw new Error(message);
          }
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            showToast(message, 'info');
          }
        }
      }
    },
    [repository, showToast, persistOfflineProfile, readOfflineProfileForUid]
  );

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        await syncUserSession(false);
        showToast('เข้าสู่ระบบเรียบร้อยแล้ว');
      })
      .catch((err: unknown) => {
        if (!active) return;
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/unauthorized-domain') {
          showToast(
            `โดเมน ${window.location.hostname} ยังไม่ได้รับอนุญาตใน Firebase Auth`,
            'info'
          );
        } else if (code) {
          showToast(`ไม่สามารถเข้าสู่ระบบด้วยบัญชี Google ได้ (${code})`, 'info');
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      if (firebaseUser) {
        await syncUserSession(false);
      } else {
        setCurrentUser(GUEST_USER);
        persistOfflineProfile(null);
        setPendingMutations([]);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [syncUserSession, showToast, persistOfflineProfile]);

  const refreshAlertThresholds = useCallback(
    async (bypassCache = false) => {
      try {
        const summary = await repository.getAlertsSummary(bypassCache);
        setAlertThresholds(summary.thresholds);
      } catch {
        // Keep default thresholds when offline
      }
    },
    [repository]
  );

  const fetchAllData = useCallback(async () => {
    setLoadError(null);
    try {
      const [loadedDevices, loadedInspections, loadedEmsStations] = await Promise.all([
        repository.getDevices(),
        repository.getInspections(),
        repository.getEmsStations().catch(() => [] as EmsStation[]),
      ]);
      setDevices(loadedDevices);
      setInspections(loadedInspections);
      setEmsStations(loadedEmsStations);
      await refreshAlertThresholds();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่อีกครั้ง';
      setLoadError(msg);
      showToast(msg, 'info');
    } finally {
      setIsLoading(false);
    }
  }, [repository, refreshAlertThresholds, showToast]);

  const handleSyncOfflineQueue = useCallback(
    async (silentIfEmpty = true) => {
      const res = await repository.syncPendingMutations();
      if (res.syncedCount > 0 || res.droppedCount > 0) {
        const [updatedDevices, updatedInspections] = await Promise.all([
          repository.getDevices(true),
          repository.getInspections(true),
        ]);
        setDevices(updatedDevices);
        setInspections(updatedInspections);
        void refreshAlertThresholds(true);
        if (res.syncedCount > 0 && res.droppedCount === 0) {
          showToast(`ซิงค์ข้อมูลออฟไลน์ขึ้นระบบเรียบร้อยแล้ว (${res.syncedCount} รายการ)`);
        } else if (res.syncedCount > 0 && res.droppedCount > 0) {
          showToast(
            `ซิงค์แล้ว ${res.syncedCount} รายการ และข้าม ${res.droppedCount} รายการที่ไม่ผ่านการตรวจสอบ (${res.lastError || 'กรุณาตรวจสอบข้อมูล'})`,
            'info'
          );
        } else {
          showToast(
            `ไม่สามารถซิงค์ ${res.droppedCount} รายการ: ${res.lastError || 'ข้อมูลไม่ถูกต้องหรือไม่มีสิทธิ์'}`,
            'info'
          );
        }
      } else if (!silentIfEmpty && res.remainingCount > 0) {
        showToast('ยังไม่สามารถส่งข้อมูลออฟไลน์ได้ กรุณาตรวจสอบสัญญาณอินเทอร์เน็ต', 'info');
      }
    },
    [repository, refreshAlertThresholds, showToast]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await repository.syncPendingMutations().catch(() => null);
      }
      if (active) {
        await fetchAllData();
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchAllData, repository]);

  useEffect(() => {
    const onBackOnline = () => {
      void handleSyncOfflineQueue(true);
    };
    window.addEventListener('online', onBackOnline);
    return () => {
      window.removeEventListener('online', onBackOnline);
    };
  }, [handleSyncOfflineQueue]);

  // Keep long-running 24/7 tabs fresh across overnight sleep, midnight rollovers, and year changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let lastDayKey = getTodayIso();
    let lastRefreshAt = Date.now();
    const STALE_AFTER_MS = 5 * 60 * 1000;

    const refreshIfNeeded = (reason: 'visibility' | 'interval') => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      const todayKey = getTodayIso();
      const dayChanged = todayKey !== lastDayKey;
      const isStale = reason === 'visibility' && now - lastRefreshAt >= STALE_AFTER_MS;

      if (!dayChanged && !isStale) return;
      lastDayKey = todayKey;
      lastRefreshAt = now;

      void fetchAllData();
      void handleSyncOfflineQueue(true);
      if (auth.currentUser) {
        void syncUserSession(false);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshIfNeeded('visibility');
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    const intervalId = window.setInterval(() => refreshIfNeeded('interval'), 30 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [fetchAllData, handleSyncOfflineQueue, syncUserSession]);

  useEffect(() => {
    try {
      const storageKey = 'chumphon_aed_visit_tracked_v1';
      if (window.sessionStorage.getItem(storageKey)) return;
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // Proceed even if sessionStorage is restricted
    }
    void repository.trackUsageEvent('visit');
  }, [repository]);

  // General public searches without login; only authorized agency staff or admin can modify data/coordinates/status.
  const canModify = currentUser.role === 'agency' || currentUser.role === 'admin';
  const isAdmin = currentUser.role === 'admin';
  const canAccessDispatcher =
    Boolean(currentUser.dispatcherEnabled) &&
    (isAdmin || Boolean(currentUser.isDispatcher));
  const canViewEms = true;

  const refreshEmsStations = useCallback(async () => {
    try {
      const list = await repository.getEmsStations();
      setEmsStations(list);
    } catch {
      // Keep current list on transient network error
    }
  }, [repository]);

  useEffect(() => {
    void refreshEmsStations();
  }, [refreshEmsStations]);

  const refreshAdminAlerts = useCallback(
    async (notifyIfIncreased = false) => {
      if (!isAdmin) {
        setPendingAedCount(0);
        setPendingEmsCount(0);
        setUnreadAdminAlerts(0);
        lastAdminAlertTotalRef.current = null;
        return;
      }
      try {
        const summary = await repository.getAdminNotifications();
        setPendingAedCount(summary.pendingAedCount);
        setPendingEmsCount(summary.pendingEmsCount);
        setUnreadAdminAlerts(summary.unreadCount);
        const totalActionable =
          summary.pendingAedCount + summary.pendingEmsCount + summary.openIssueCount;
        if (
          notifyIfIncreased &&
          lastAdminAlertTotalRef.current !== null &&
          totalActionable > lastAdminAlertTotalRef.current
        ) {
          showToast(
            'มีรายการแจ้งเตือนใหม่สำหรับผู้ดูแลระบบ (AED / จุดจอดรถพยาบาล / แจ้งปัญหา) กรุณาตรวจสอบในเมนูจัดการระบบ',
            'info'
          );
        }
        lastAdminAlertTotalRef.current = totalActionable;
      } catch {
        // Keep current counts if temporary offline/error
      }
    },
    [isAdmin, repository, showToast]
  );

  useEffect(() => {
    void refreshAdminAlerts(false);
    if (!isAdmin) return;
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshAdminAlerts(true);
    }, 30000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [isAdmin, refreshAdminAlerts]);

  const requireStaffAction = useCallback(
    (action: () => void) => {
      if (canModify) {
        action();
        return;
      }
      if (currentUser.role === 'viewer') {
        showToast(
          'บัญชีของคุณอยู่ในสถานะผู้ใช้ทั่วไป (ห้ามแก้ไขข้อมูล พิกัด หรือสถานะอุปกรณ์) กรุณาติดต่อผู้ดูแลระบบเพื่ออนุมัติสิทธิ์เจ้าหน้าที่',
          'info'
        );
        return;
      }
      setLoginModalOpen(true);
      showToast(
        'เฉพาะเจ้าหน้าที่ที่ได้รับอนุญาตเท่านั้นที่แก้ไขข้อมูลได้ — กรุณาเข้าสู่ระบบเจ้าหน้าที่',
        'info'
      );
    },
    [canModify, currentUser.role, showToast]
  );

  const nextSuggestedAssetCode = useMemo(() => {
    let maxNum = 0;
    for (const dev of devices) {
      const match = dev.assetCode.match(/(\d+)$/);
      if (match) {
        const parsed = Number(match[1]);
        if (!Number.isNaN(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
    return `AED-CPN-${String(Math.max(maxNum + 1, devices.length + 1)).padStart(3, '0')}`;
  }, [devices]);

  // Fallback to dashboard/all if user loses admin or dispatcher role
  useEffect(() => {
    if ((activeTab === 'admin' || activeTab === 'registry') && !isAdmin) {
      setActiveTab('dashboard');
    } else if (activeTab === 'dispatcher' && !canAccessDispatcher) {
      setActiveTab('dashboard');
    }
    if (registrySection === 'ems' && !canViewEms) {
      setRegistrySection('all');
    }
  }, [activeTab, registrySection, isAdmin, canAccessDispatcher, canViewEms]);

  const handleExportDevicesExcel = (targetDevices: AedDevice[]) => {
    requireStaffAction(() => {
      exportDevicesToExcel(targetDevices);
      showToast('ส่งออกไฟล์ทะเบียนเครื่อง AED (.xlsx) เรียบร้อยแล้ว');
    });
  };

  const handleExportInspectionsExcel = (targetLogs: AedInspection[]) => {
    requireStaffAction(() => {
      exportInspectionsToExcel(targetLogs);
      showToast('ส่งออกไฟล์ประวัติการตรวจสอบ (.xlsx) เรียบร้อยแล้ว');
    });
  };

  const handleExportEmsExcel = (targetStations: EmsStation[]) => {
    requireStaffAction(() => {
      exportEmsStationsToExcel(targetStations);
      showToast('ส่งออกไฟล์จุดจอดรถพยาบาล EMS (.xlsx) เรียบร้อยแล้ว');
    });
  };

  const handleExportAllExcel = (params: {
    devices: AedDevice[];
    inspections: AedInspection[];
    emsStations: EmsStation[];
  }) => {
    requireStaffAction(() => {
      exportAllReportsWorkbook({
        devices: params.devices,
        inspections: params.inspections,
        emsStations: params.emsStations,
        includeEmsStations: canViewEms,
        includeCoveragePriority: isAdmin,
      });
      showToast('ส่งออกไฟล์รวมทุกตารางรายงานฉุกเฉิน (.xlsx) เรียบร้อยแล้ว');
    });
  };

  const handleOpenAddEmsStation = () => {
    setEditingEmsStation(null);
    setEmsModalOpen(true);
  };

  const handleOpenEditEmsStation = (station: EmsStation) => {
    requireStaffAction(() => {
      setEditingEmsStation(station);
      setEmsModalOpen(true);
    });
  };

  const handleSaveEmsStation = async (
    station: EmsStation,
    isEdit: boolean,
    bypassApproval?: boolean
  ) => {
    const res = await repository.saveEmsStation(station, isEdit, bypassApproval);
    if (res.pendingApproval) {
      void refreshAdminAlerts(false);
      showToast(
        `ส่งข้อมูลจุดจอดรถพยาบาล "${res.submission?.stationName || station.stationName}" ให้แอดมินตรวจสอบแล้ว — จะยังไม่แสดงในระบบจนกว่าแอดมินจะอนุญาต`,
        'info'
      );
      return;
    }
    await refreshEmsStations();
    void refreshAdminAlerts(false);
    showToast(
      isEdit
        ? `อัปเดตข้อมูลจุดจอดรถพยาบาล "${res.station.stationName}" เรียบร้อยแล้ว`
        : `เพิ่มจุดจอดรถพยาบาล "${res.station.stationName}" พร้อมปฏิบัติการเรียบร้อยแล้ว`
    );
  };

  const handleDeleteEmsStation = async (station: EmsStation) => {
    if (!isAdmin) {
      showToast('เฉพาะผู้ดูแลระบบเท่านั้นที่มีสิทธิ์ลบจุดจอดรถพยาบาล EMS', 'info');
      return;
    }
    try {
      await repository.deleteEmsStation(station.id);
      await refreshEmsStations();
      showToast(`ลบจุดจอดรถพยาบาล "${station.stationName}" ออกจากระบบแล้ว`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ไม่สามารถลบจุดจอดรถพยาบาลได้', 'info');
    }
  };

  const handleSaveDevice = async (
    device: AedDevice,
    statusReason?: string,
    bypassApproval?: boolean
  ) => {
    const {
      device: saved,
      queuedOffline,
      pendingApproval,
      submission,
    } = await repository.saveDevice(
      device,
      Boolean(editingDevice),
      statusReason,
      bypassApproval
    );

    if (pendingApproval) {
      void refreshAdminAlerts(false);
      showToast(
        `ส่งข้อมูลเครื่อง AED "${submission?.locationName || device.locationName}" ให้แอดมินตรวจสอบแล้ว — จะยังไม่แสดงในระบบจนกว่าแอดมินจะอนุญาต`,
        'info'
      );
      return;
    }

    const updatedList = await repository.getDevices(true);
    setDevices(updatedList);
    void refreshAlertThresholds(true);
    if (queuedOffline) {
      showToast(
        `บันทึก "${saved.locationName}" ในโหมดออฟไลน์แล้ว — ระบบจะส่งขึ้นเซิร์ฟเวอร์อัตโนมัติเมื่อมีสัญญาณ`,
        'info'
      );
    } else {
      showToast(
        editingDevice
          ? `อัปเดตข้อมูล "${saved.locationName}" เรียบร้อยแล้ว`
          : `ลงทะเบียนเครื่อง "${saved.locationName}" พร้อมใช้งานเรียบร้อยแล้ว`
      );
    }
  };

  const handleDeleteDevice = async (device: AedDevice) => {
    if (!isAdmin) {
      showToast('เฉพาะผู้ดูแลระบบเท่านั้นที่มีสิทธิ์ลบข้อมูลเครื่อง AED', 'info');
      return;
    }
    try {
      await repository.deleteDevice(device.id);
      const [updatedDevices, updatedInspections] = await Promise.all([
        repository.getDevices(true),
        repository.getInspections(true),
      ]);
      setDevices(updatedDevices);
      setInspections(updatedInspections);
      void refreshAlertThresholds(true);
      if (detailDevice?.id === device.id) {
        setDetailDevice(null);
      }
      showToast(`ลบข้อมูลเครื่อง "${device.locationName}" ออกจากทะเบียนแล้ว`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ไม่สามารถลบรายการได้', 'info');
    }
  };

  const handleSubmitInspection = async (inspection: AedInspection) => {
    const { queuedOffline } = await repository.addInspection(inspection);
    const [updatedDevices, updatedInspections] = await Promise.all([
      repository.getDevices(true),
      repository.getInspections(true),
    ]);
    setDevices(updatedDevices);
    setInspections(updatedInspections);
    void refreshAlertThresholds(true);
    if (queuedOffline) {
      showToast(
        `บันทึกผลตรวจ "${inspection.deviceLocation}" ในโหมดออฟไลน์แล้ว — จะซิงค์อัตโนมัติเมื่อมีสัญญาณ`,
        'info'
      );
    } else {
      showToast(`บันทึกผลการตรวจสอบ "${inspection.deviceLocation}" เรียบร้อยแล้ว`);
    }
  };

  const handleViewOnMap = useCallback((device: AedDevice) => {
    setDetailDevice(device);
  }, []);

  const emergencyRouteCandidates = useMemo(() => {
    if (emergencySearchState.status !== 'found' || !emergencySearchState.origin) return [];
    return findNearestReadyAeds(emergencySearchState.origin, devices, 6);
  }, [emergencySearchState.status, emergencySearchState.origin, devices]);

  const activeEmergencyRouteRequestKey = useMemo(() => {
    if (
      emergencySearchState.status !== 'found' ||
      !emergencySearchState.origin ||
      emergencyRouteCandidates.length === 0
    ) {
      return null;
    }
    const originPart = `${emergencySearchState.origin.lat.toFixed(4)},${emergencySearchState.origin.lng.toFixed(4)}`;
    const candPart = emergencyRouteCandidates.map((c) => c.device.id).join(',');
    return `${emergencySearchState.tick}:${originPart}:${emergencyTravelMode}:${candPart}`;
  }, [
    emergencySearchState.status,
    emergencySearchState.origin,
    emergencySearchState.tick,
    emergencyTravelMode,
    emergencyRouteCandidates,
  ]);

  useEffect(() => {
    activeEmergencyRouteKeyRef.current = activeEmergencyRouteRequestKey;

    if (!activeEmergencyRouteRequestKey || !emergencySearchState.origin) {
      setEmergencyRoutesState({
        requestKey: null,
        status: 'idle',
        routesByDeviceId: {},
        errorMessage: null,
      });
      return;
    }

    const origin = emergencySearchState.origin;
    const cachedMap: Record<string, ComputedGoogleRoute> = {};
    let allCached = true;
    for (const candidate of emergencyRouteCandidates) {
      const cacheKey = buildRouteCacheKey(
        origin.lat,
        origin.lng,
        candidate.device.lat,
        candidate.device.lng,
        emergencyTravelMode
      );
      const cached = getCachedGoogleRoute(cacheKey);
      if (cached) {
        cachedMap[candidate.device.id] = cached.route;
      } else {
        allCached = false;
      }
    }

    if (allCached && Object.keys(cachedMap).length > 0) {
      setEmergencyRoutesState({
        requestKey: activeEmergencyRouteRequestKey,
        status: 'ready',
        routesByDeviceId: cachedMap,
        errorMessage: null,
      });
      return;
    }

    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isBrowserOffline || mapsRuntime.quotaExceeded || Boolean(mapsRuntime.errorMessage)) {
      setEmergencyRoutesState({
        requestKey: activeEmergencyRouteRequestKey,
        status: 'error',
        routesByDeviceId: cachedMap,
        errorMessage: isBrowserOffline
          ? 'โหมดออฟไลน์ — แสดงระยะทางตรงสำรองจาก GPS'
          : 'Google Maps Routes ไม่พร้อมใช้งานชั่วคราว — แสดงระยะทางตรงสำรอง',
      });
      return;
    }

    let cancelled = false;
    setEmergencyRoutesState({
      requestKey: activeEmergencyRouteRequestKey,
      status: 'loading',
      routesByDeviceId: cachedMap,
      errorMessage: null,
    });

    void ensureGoogleMapsKeyLoaded().then((loadedKey) => {
      if (cancelled) return;
      if (loadedKey || hasGoogleMapsApiKey()) {
        setMapsActivated(true);
      } else {
        setEmergencyRoutesState({
          requestKey: activeEmergencyRouteRequestKey,
          status: 'error',
          routesByDeviceId: cachedMap,
          errorMessage: 'ยังไม่ได้ตั้งค่า Google Maps API Key — แสดงระยะทางตรงสำรอง',
        });
      }
    });

    const timeoutId = window.setTimeout(() => {
      if (cancelled) return;
      setEmergencyRoutesState((prev) => {
        if (prev.requestKey !== activeEmergencyRouteRequestKey || prev.status !== 'loading') {
          return prev;
        }
        return {
          ...prev,
          status: Object.keys(prev.routesByDeviceId).length > 0 ? 'ready' : 'error',
          errorMessage:
            Object.keys(prev.routesByDeviceId).length > 0
              ? null
              : 'คำนวณเส้นทาง Google Maps ใช้เวลานานกว่าปกติ — แสดงระยะทางตรงสำรอง (กดปุ่มนำทาง Google Maps เพื่อดูเส้นทางจริง)',
        };
      });
    }, 9000);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [
    activeEmergencyRouteRequestKey,
    emergencySearchState.origin,
    emergencyRouteCandidates,
    emergencyTravelMode,
    mapsRuntime.quotaExceeded,
    mapsRuntime.errorMessage,
  ]);

  const handleEmergencyRoutesResolved = useCallback(
    (
      reqKey: string,
      status: 'ready' | 'error',
      routesByDeviceId: Record<string, ComputedGoogleRoute>,
      errorMsg: string | null
    ) => {
      if (activeEmergencyRouteKeyRef.current !== reqKey) return;

      setEmergencyRoutesState({
        requestKey: reqKey,
        status,
        routesByDeviceId,
        errorMessage: errorMsg,
      });

      if (status === 'ready') {
        const ranked = [...emergencyRouteCandidates].sort((a, b) => {
          const rA = routesByDeviceId[a.device.id];
          const rB = routesByDeviceId[b.device.id];
          const dA = rA ? rA.distanceMeters : Math.round(a.straightKm * 1000);
          const dB = rB ? rB.distanceMeters : Math.round(b.straightKm * 1000);
          if (dA !== dB) return dA - dB;
          return a.straightKm - b.straightKm;
        });
        const top = ranked[0];
        if (top) {
          const topRoute = routesByDeviceId[top.device.id];
          setEmergencySearchState((prev) => {
            if (prev.status !== 'found' || prev.nearestDeviceId === top.device.id) return prev;
            return { ...prev, nearestDeviceId: top.device.id };
          });

          if (
            topRoute &&
            emergencySearchState.tick > 0 &&
            routeToastSentTickRef.current !== emergencySearchState.tick
          ) {
            routeToastSentTickRef.current = emergencySearchState.tick;
            const distText =
              topRoute.distanceText || formatDistanceTh(topRoute.distanceMeters / 1000);
            const durText =
              topRoute.durationText ||
              `${Math.max(1, Math.round(topRoute.durationMillis / 60000))} นาที`;
            showToast(
              `พบ AED ใกล้สุด (Google Maps): ${top.device.locationName} · ${distText} (${durText})`
            );
          }
        }
      }
    },
    [emergencyRouteCandidates, emergencySearchState.nearestDeviceId, emergencySearchState.tick, showToast]
  );

  const emergencyRoutesPortalRequest = useMemo<EmergencyRoutesPortalRequest | null>(() => {
    if (
      !activeEmergencyRouteRequestKey ||
      !emergencySearchState.origin ||
      emergencyRouteCandidates.length === 0
    ) {
      return null;
    }
    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isBrowserOffline || mapsRuntime.quotaExceeded || Boolean(mapsRuntime.errorMessage)) {
      return null;
    }
    return {
      requestKey: activeEmergencyRouteRequestKey,
      originLat: emergencySearchState.origin.lat,
      originLng: emergencySearchState.origin.lng,
      travelMode: emergencyTravelMode,
      candidates: emergencyRouteCandidates.map(({ device }) => ({
        id: device.id,
        lat: device.lat,
        lng: device.lng,
      })),
      onResolved: handleEmergencyRoutesResolved,
    };
  }, [
    activeEmergencyRouteRequestKey,
    emergencySearchState.origin,
    emergencyRouteCandidates,
    emergencyTravelMode,
    mapsRuntime.quotaExceeded,
    mapsRuntime.errorMessage,
    handleEmergencyRoutesResolved,
  ]);

  const activeEmergencyRoutesByDeviceId = useMemo(() => {
    if (
      !activeEmergencyRouteRequestKey ||
      emergencyRoutesState.requestKey !== activeEmergencyRouteRequestKey
    ) {
      return {};
    }
    return emergencyRoutesState.routesByDeviceId;
  }, [activeEmergencyRouteRequestKey, emergencyRoutesState]);

  const activeEmergencyRoutesStatus =
    activeEmergencyRouteRequestKey &&
    emergencyRoutesState.requestKey === activeEmergencyRouteRequestKey
      ? emergencyRoutesState.status
      : 'idle';

  const activeEmergencyRoutesError =
    activeEmergencyRouteRequestKey &&
    emergencyRoutesState.requestKey === activeEmergencyRouteRequestKey
      ? emergencyRoutesState.errorMessage
      : null;

  const handleEmergencyFindNearest = useCallback(() => {
      const reqId = ++emergencyRequestIdRef.current;
      routeToastSentTickRef.current = 0;
      setEmergencyTravelMode('DRIVING');
      void repository.trackUsageEvent('gps_search');
      if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      }
      setEmergencySearchState({
        tick: reqId,
        status: 'locating',
        origin: null,
        nearestDeviceId: null,
        errorMessage: null,
      });

      void ensureGoogleMapsKeyLoaded().then((key) => {
        if (key && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          setMapsActivated(true);
        }
      });

      const refreshDevicesPromise: Promise<AedDevice[] | null> =
        typeof navigator === 'undefined' || navigator.onLine !== false
          ? Promise.race([
              repository.getDevices(true).catch(() => null),
              new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
            ])
          : Promise.resolve(null);

      void Promise.all([requestCurrentGpsPosition(), refreshDevicesPromise]).then(
        ([gps, freshDevices]) => {
          if (emergencyRequestIdRef.current !== reqId) return;

          const activeDeviceList =
            freshDevices && freshDevices.length > 0 ? freshDevices : devicesRef.current;
          if (freshDevices && freshDevices.length > 0) {
            devicesRef.current = freshDevices;
            setDevices(freshDevices);
          }

          if (!gps.ok) {
            setEmergencySearchState({
              tick: reqId,
              status: 'error',
              origin: null,
              nearestDeviceId: null,
              errorMessage: gps.message,
            });
            showToast(gps.message, 'info');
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
          const nearestList = findNearestReadyAeds(origin, activeDeviceList, 6);
          const nearest = nearestList[0] ?? null;
          const nearestId = nearest?.device.id ?? null;
          setEmergencySearchState({
            tick: reqId,
            status: 'found',
            origin,
            nearestDeviceId: nearestId,
            errorMessage: null,
          });
          if (nearestList.length > 0 && nearest) {
            const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
            const accNote =
              gps.sourceMode === 'network' || gps.accuracy > 250
                ? ` · พิกัดเครือข่าย ±${gps.accuracy} ม.`
                : gps.accuracy > 0
                  ? ` · GPS ±${gps.accuracy} ม.`
                  : '';
            if (isOnlineNow && hasGoogleMapsApiKey()) {
              showToast(
                `จับตำแหน่งได้แล้ว${accNote} — กำลังคำนวณระยะทางจริงจาก Google Maps...`,
                'info'
              );
            } else {
              routeToastSentTickRef.current = reqId;
              const distText = formatDistanceTh(nearest.straightKm);
              showToast(
                `พบ ${Math.min(3, nearestList.length)} เครื่อง AED ใกล้สุด: ${nearest.device.locationName} (ตรง ${distText}${accNote})`
              );
            }
          } else {
            showToast('ขณะนี้ไม่พบเครื่อง AED สถานะพร้อมใช้งานในระบบ', 'info');
          }
        }
      );
    },
    [activeTab, repository, showToast]
  );

  const handleEmergencySearchFromDistrict = useCallback(
    (districtId: DistrictId) => {
      const district = DISTRICT_MAP[districtId];
      if (!district) return;
      const reqId = ++emergencyRequestIdRef.current;
      routeToastSentTickRef.current = 0;
      setEmergencyTravelMode('DRIVING');
      if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      }
      const origin: MapOriginPoint = {
        lat: district.centerLat,
        lng: district.centerLng,
        label: `ศูนย์กลาง${district.nameTh}`,
        source: 'district',
      };
      const activeDeviceList = devicesRef.current;
      const nearestList = findNearestReadyAeds(origin, activeDeviceList, 6);
      const nearest = nearestList[0] ?? null;
      setEmergencySearchState({
        tick: reqId,
        status: 'found',
        origin,
        nearestDeviceId: nearest?.device.id ?? null,
        errorMessage: null,
      });
      if (nearest) {
        showToast(
          `แสดงเครื่อง AED ใกล้ศูนย์กลาง${district.nameTh}: ${nearest.device.locationName}`
        );
      } else {
        showToast('ขณะนี้ไม่พบเครื่อง AED สถานะพร้อมใช้งานในระบบ', 'info');
      }
    },
    [activeTab, showToast]
  );

  const launchGpsHandledRef = useRef(false);
  useEffect(() => {
    if (launchGpsHandledRef.current || isLoading || devices.length === 0) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'gps') {
      launchGpsHandledRef.current = true;
      params.delete('action');
      const nextUrl = `${APP_CANONICAL_PATH}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      handleEmergencyFindNearest();
    }
  }, [isLoading, devices.length, handleEmergencyFindNearest]);

  const handleOpenAddDevice = () => {
    setEditingDevice(null);
    setFormModalOpen(true);
  };

  const handleOpenEditDevice = (device: AedDevice) => {
    requireStaffAction(() => {
      setEditingDevice(device);
      setFormModalOpen(true);
    });
  };

  const handleOpenLogInspection = (deviceId?: string) => {
    requireStaffAction(() => {
      setInspectionDeviceId(deviceId ?? null);
      setInspectionModalOpen(true);
    });
  };

  const handleLogout = async () => {
    await signOut(auth);
    setCurrentUser(GUEST_USER);
    persistOfflineProfile(null);
    setPendingMutations([]);
    showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
  };

  const handleResetSampleData = async () => {
    const result = await repository.resetToSampleData();
    setDevices(result.devices);
    setInspections(result.inspections);
    await refreshAlertThresholds(true);
  };

  const handleDataRestored = async (result: {
    devices: AedDevice[];
    inspections: AedInspection[];
  }) => {
    setDevices(result.devices);
    setInspections(result.inspections);
    await refreshAlertThresholds(true);
  };

  return (
    <>
      {mapsRuntime.quotaExceeded && (
        <div
          role="alert"
          className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex flex-wrap items-center justify-center gap-2"
        >
          <span>
            โควตาแผนที่ Google Maps เต็มชั่วคราว — ระบบได้สลับมาใช้แผนที่ 8 อำเภอชุมพรอัตโนมัติ (GPS และปุ่มนำทาง Google Maps ยังใช้งานได้ปกติ)
          </span>
          <button
            type="button"
            onClick={() => clearGoogleMapsErrorForRetry()}
            className="underline font-semibold text-amber-950 hover:text-amber-800 whitespace-nowrap"
          >
            ลองเชื่อมต่ออีกครั้ง
          </button>
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-semibold text-amber-950 hover:text-amber-800 whitespace-nowrap"
          >
            maps developer site
          </a>
        </div>
      )}
      <Layout
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab === 'registry') {
            setRegistrySection('all');
            setRegistrySectionNonce((n) => n + 1);
          }
          setActiveTab(tab);
        }}
        currentUser={currentUser}
        onOpenLogin={() => setLoginModalOpen(true)}
        onLogout={handleLogout}
        onQuickAddDevice={handleOpenAddDevice}
        onQuickAddEmsStation={handleOpenAddEmsStation}
        onEmergencyFindNearest={() => handleEmergencyFindNearest()}
        onOpenQrModal={() => setQrModalOpen(true)}
        pendingAedCount={pendingAedCount + pendingEmsCount}
        unreadAdminAlerts={unreadAdminAlerts}
      >
        {isLoading ? (
          <div className="space-y-4">
            <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
            <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <p className="text-base font-semibold text-slate-900">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                fetchAllData();
              }}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              โหลดข้อมูลใหม่
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                devices={devices}
                emergencySearchState={emergencySearchState}
                travelMode={emergencyTravelMode}
                onTravelModeChange={setEmergencyTravelMode}
                emergencyRoutesByDeviceId={activeEmergencyRoutesByDeviceId}
                emergencyRoutesStatus={activeEmergencyRoutesStatus}
                emergencyRoutesError={activeEmergencyRoutesError}
                onEmergencyFindNearest={() => handleEmergencyFindNearest()}
                onSearchFromDistrict={handleEmergencySearchFromDistrict}
                onViewOnMap={handleViewOnMap}
                onPickOriginOnMap={
                  canAccessDispatcher ? () => setActiveTab('dispatcher') : undefined
                }
                onTrackNavigation={() => void repository.trackUsageEvent('navigation')}
              />
            )}

            {activeTab === 'smart_aed_ambulance' && (
              <SmartAedAmbulanceView
                devices={devices}
                stations={emsStations}
                canModify={canModify}
                canViewEms={canViewEms}
                isAdmin={isAdmin}
                userDistrictScope={currentUser.districtScope}
                districtFilter={smartMapDistrictFilter}
                onDistrictFilterChange={setSmartMapDistrictFilter}
                selectedEmsId={smartAmbulanceSelectedEmsId}
                onSelectDevice={(device) => setDetailDevice(device)}
                onLogInspection={(deviceId) => handleOpenLogInspection(deviceId)}
                onReportIssue={(device) => setReportIssueDevice(device)}
                onEditStation={handleOpenEditEmsStation}
                onQuickStatusChange={async (station, nextStatus) => {
                  await handleSaveEmsStation(
                    {
                      ...station,
                      status: nextStatus,
                      updatedAt: new Date().toISOString(),
                    },
                    true
                  );
                }}
                onTrackNavigation={() => void repository.trackUsageEvent('navigation')}
              />
            )}

            {activeTab === 'registry' && isAdmin && (
              <RegistryView
                devices={devices}
                inspections={inspections}
                emsStations={emsStations}
                initialDistrictFilter={registryDistrictFilter}
                initialSection={registrySection}
                sectionNonce={registrySectionNonce}
                canModify={canModify}
                canViewEms={canViewEms}
                isAdmin={isAdmin}
                userDistrictScope={currentUser.districtScope}
                alertThresholds={alertThresholds}
                repository={repository}
                onDistrictFilterChange={setRegistryDistrictFilter}
                onEditDevice={handleOpenEditDevice}
                onDeleteDevice={handleDeleteDevice}
                onViewDevice={(device) => setDetailDevice(device)}
                onLogInspection={(deviceId) => handleOpenLogInspection(deviceId)}
                onViewOnMap={handleViewOnMap}
                onViewSubdistrictOnMap={
                  canAccessDispatcher ? () => setActiveTab('dispatcher') : undefined
                }
                onReportIssue={(device) => setReportIssueDevice(device)}
                onEditEmsStation={handleOpenEditEmsStation}
                onDeleteEmsStation={handleDeleteEmsStation}
                onExportDevicesExcel={handleExportDevicesExcel}
                onExportInspectionsExcel={handleExportInspectionsExcel}
                onExportEmsExcel={handleExportEmsExcel}
                onExportAllExcel={handleExportAllExcel}
                onThresholdsUpdated={() => refreshAlertThresholds(true)}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'dispatcher' && canAccessDispatcher && (
              <DispatcherView
                repository={repository}
                devices={devices}
                isVisible={activeTab === 'dispatcher'}
                canModify={canModify}
                onAddEmsStation={handleOpenAddEmsStation}
                onActivateGoogleMaps={handleActivateGoogleMaps}
                onDispatcherMapChange={setDispatcherMapRequest}
                onDispatcherPlaceSearchChange={setDispatcherPlaceSearchRequest}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminView
                repository={repository}
                currentUserId={currentUser.id}
                onShowToast={showToast}
                onDataReset={handleResetSampleData}
                onDataRestored={handleDataRestored}
                onPendingAedApproved={async (approvedDevice) => {
                  const updatedDevices = await repository.getDevices(true);
                  setDevices(updatedDevices);
                  setDetailDevice(approvedDevice);
                  void refreshAlertThresholds(true);
                }}
                onPendingAedReviewed={() => refreshAdminAlerts(false)}
                onPendingEmsApproved={async (approvedStation) => {
                  await refreshEmsStations();
                  setSmartAmbulanceSelectedEmsId(approvedStation.id);
                }}
                onPendingEmsReviewed={() => refreshAdminAlerts(false)}
                onNotificationsRead={() => refreshAdminAlerts(false)}
              />
            )}
          </>
        )}

        {/* Modals */}
        <LoginModal
          isOpen={loginModalOpen}
          currentUser={currentUser}
          onClose={() => setLoginModalOpen(false)}
          onAuthComplete={async () => {
            await syncUserSession(true);
            showToast('เข้าสู่ระบบเรียบร้อยแล้ว');
          }}
          onUpdateProfile={async (displayName, agencyName) => {
            const updated = await repository.updateAgencyProfile(displayName, agencyName);
            setCurrentUser(updated);
            persistOfflineProfile(updated);
            showToast('บันทึกข้อมูลหน่วยงานเรียบร้อยแล้ว');
          }}
        />

        <AedFormModal
          isOpen={formModalOpen}
          editingDevice={editingDevice}
          devices={devices}
          emsStations={emsStations}
          suggestedAssetCode={nextSuggestedAssetCode}
          allowedDistrictScope={canModify ? (isAdmin ? 'all' : currentUser.districtScope) : 'all'}
          isAdmin={isAdmin}
          canModify={canModify}
          onActivateGoogleMaps={handleActivateGoogleMaps}
          onPinPickerChange={setPinPickerRequest}
          onPlaceSearchChange={setPlaceSearchRequest}
          onClose={() => {
            setFormModalOpen(false);
            setEditingDevice(null);
          }}
          onSave={handleSaveDevice}
        />

        <EmsStationFormModal
          isOpen={emsModalOpen}
          editingStation={editingEmsStation}
          devices={devices}
          emsStations={emsStations}
          userDistrictScope={canModify ? (isAdmin ? 'all' : currentUser.districtScope) : 'all'}
          isAdmin={isAdmin}
          canModify={canModify}
          defaultAgencyName={canModify ? currentUser.agencyName : ''}
          onActivateGoogleMaps={handleActivateGoogleMaps}
          onPinPickerChange={setPinPickerRequest}
          onPlaceSearchChange={setPlaceSearchRequest}
          onClose={() => {
            setEmsModalOpen(false);
            setEditingEmsStation(null);
          }}
          onSave={handleSaveEmsStation}
        />

        <GoogleMapsSingletonHost
          activated={mapsActivated}
          quotaExceeded={mapsRuntime.quotaExceeded}
          fatalError={mapsRuntime.errorMessage}
          mainMapSlotEl={null}
          mainMapProps={null}
          dispatcherMap={dispatcherMapRequest}
          dispatcherPlaceSearch={dispatcherPlaceSearchRequest}
          pinPicker={pinPickerRequest}
          placeSearch={placeSearchRequest}
          aedScanner={null}
          emergencyRoutes={emergencyRoutesPortalRequest}
        />

        <AedDetailModal
          device={detailDevice}
          inspections={inspections}
          repository={repository}
          canModify={canModify}
          isAdmin={isAdmin}
          userDistrictScope={currentUser.districtScope}
          onClose={() => setDetailDevice(null)}
          onEdit={handleOpenEditDevice}
          onDelete={handleDeleteDevice}
          onLogInspection={(deviceId) => handleOpenLogInspection(deviceId)}
          onReportIssue={(device) => setReportIssueDevice(device)}
          onTrackNavigation={() => void repository.trackUsageEvent('navigation')}
        />

        <ReportIssueModal
          device={reportIssueDevice}
          onClose={() => setReportIssueDevice(null)}
          onSubmitReport={async (payload) => {
            const created = await repository.submitIssueReport(payload);
            showToast(
              `ส่งแจ้งปัญหาตู้ "${created.deviceLocation}" เข้ากล่องรอเจ้าหน้าที่ตรวจสอบแล้ว`
            );
            return { id: created.id };
          }}
        />

        <InspectionModal
          isOpen={inspectionModalOpen}
          devices={devices}
          preselectedDeviceId={inspectionDeviceId}
          defaultInspectorRole={currentUser.agencyName}
          allowedDistrictScope={isAdmin ? 'all' : currentUser.districtScope}
          onClose={() => {
            setInspectionModalOpen(false);
            setInspectionDeviceId(null);
          }}
          onSubmitInspection={handleSubmitInspection}
        />

        <CitizenQrShareModal
          open={qrModalOpen}
          onClose={() => setQrModalOpen(false)}
          onShareFeedback={(msg) => showToast(msg)}
        />

        <OfflineIndicator onSyncNow={() => void handleSyncOfflineQueue(false)} />

        {/* Toast Notification */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-xs sm:text-sm"
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </div>
        )}
      </Layout>
    </>
  );
}
