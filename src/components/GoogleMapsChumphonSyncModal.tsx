import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getGoogleMapsRuntimeState,
  hasGoogleMapsApiKey,
  subscribeGoogleMapsRuntimeState,
} from '../lib/googleMapsLoader';
import type { AedDevice, DistrictId } from '../types/aed';
import {
  findDuplicateDeviceForPlace,
  type GoogleMapsDiscoveredPlace,
} from '../utils/chumphonPlaceMatcher';
import type { ChumphonAedScannerRequest } from './GoogleMapsSingletonHost';

export interface GoogleMapsImportResult {
  added: number;
  pendingAdded?: number;
  skippedDuplicates: number;
  skippedOutOfScope: number;
}

function getSafeGoogleMapsHref(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowed =
      host === 'maps.google.com' ||
      host === 'maps.app.goo.gl' ||
      host === 'goo.gl' ||
      (host.endsWith('.google.com') && parsed.pathname.startsWith('/maps'));
    return allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

interface GoogleMapsChumphonSyncModalProps {
  isOpen: boolean;
  devices: AedDevice[];
  canModify: boolean;
  isAdmin: boolean;
  allowedDistrictScope: DistrictId | 'all';
  onActivateGoogleMaps: () => void;
  onScannerRequestChange: (req: ChumphonAedScannerRequest | null) => void;
  onRequireLogin: () => void;
  onImportPlaces: (places: GoogleMapsDiscoveredPlace[]) => Promise<GoogleMapsImportResult>;
  onClose: () => void;
}

export function GoogleMapsChumphonSyncModal({
  isOpen,
  devices,
  canModify,
  isAdmin,
  allowedDistrictScope,
  onActivateGoogleMaps,
  onScannerRequestChange,
  onRequireLogin,
  onImportPlaces,
  onClose,
}: GoogleMapsChumphonSyncModalProps) {
  const isOnline = useOnlineStatus();
  const [mapsRuntime, setMapsRuntime] = useState(() => getGoogleMapsRuntimeState());
  const [scanTriggerId, setScanTriggerId] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [discoveredPlaces, setDiscoveredPlaces] = useState<GoogleMapsDiscoveredPlace[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scanError, setScanError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const devicesSnapshotRef = useRef<AedDevice[]>(devices);

  useEffect(() => {
    devicesSnapshotRef.current = devices;
  }, [devices]);

  useEffect(() => {
    return subscribeGoogleMapsRuntimeState(setMapsRuntime);
  }, []);

  const canUseGooglePlaces =
    isOnline && hasGoogleMapsApiKey() && !mapsRuntime.quotaExceeded && !mapsRuntime.errorMessage;

  const handleProgress = useCallback(
    (completed: number, total: number, currentQuery: string) => {
      setProgressText(`กำลังค้นหาข้อมูลจาก Google Maps (${completed}/${total}): ${currentQuery}`);
    },
    []
  );

  const handleComplete = useCallback((places: GoogleMapsDiscoveredPlace[]) => {
    setScanning(false);
    setProgressText('');
    setDiscoveredPlaces(places);

    const autoSelected = new Set<string>();
    const currentDevices = devicesSnapshotRef.current;
    for (const p of places) {
      const dup = findDuplicateDeviceForPlace(p, currentDevices);
      if (!dup) {
        autoSelected.add(p.placeId);
      }
    }
    setSelectedIds(autoSelected);
  }, []);

  const handleError = useCallback((message: string) => {
    setScanning(false);
    setProgressText('');
    setScanError(message);
  }, []);

  const startScan = useCallback(() => {
    if (!canUseGooglePlaces) return;
    onActivateGoogleMaps();
    setScanError(null);
    setImportSummary(null);
    setScanning(true);
    setProgressText('กำลังเชื่อมต่อ Google Maps Places API เพื่อค้นหาจุด AED ทั่วจังหวัดชุมพร...');
    setScanTriggerId((prev) => prev + 1);
  }, [canUseGooglePlaces, onActivateGoogleMaps]);

  useEffect(() => {
    if (!isOpen) {
      setScanning(false);
      setProgressText('');
      setScanError(null);
      onScannerRequestChange(null);
      return;
    }

    if (canUseGooglePlaces && scanTriggerId === 0) {
      startScan();
    }
  }, [isOpen, canUseGooglePlaces, scanTriggerId, startScan, onScannerRequestChange]);

  useEffect(() => {
    if (scanning && !canUseGooglePlaces) {
      setScanning(false);
      setProgressText('');
      setScanError(
        mapsRuntime.quotaExceeded
          ? 'โควตาการใช้งาน Google Maps Places API เต็มชั่วคราว กรุณาลองใหม่อีกครั้งภายหลัง'
          : mapsRuntime.errorMessage || 'ไม่สามารถเชื่อมต่อ Google Maps Places API ได้ในขณะนี้'
      );
    }
  }, [scanning, canUseGooglePlaces, mapsRuntime.quotaExceeded, mapsRuntime.errorMessage]);

  useEffect(() => {
    if (!isOpen || !scanning) return;
    const timer = window.setTimeout(() => {
      setScanning(false);
      setProgressText('');
      onScannerRequestChange(null);
      setScanError(
        'การเชื่อมต่อ Google Maps Places API ใช้เวลานานเกินกำหนด กรุณากด "ค้นหาจาก Google Maps อีกครั้ง"'
      );
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [isOpen, scanning, scanTriggerId, onScannerRequestChange]);

  useEffect(() => {
    if (!isOpen || !scanning || scanTriggerId <= 0 || !canUseGooglePlaces) {
      onScannerRequestChange(null);
      return;
    }
    onActivateGoogleMaps();
    onScannerRequestChange({
      scanTriggerId,
      onProgress: handleProgress,
      onComplete: handleComplete,
      onError: handleError,
    });
  }, [
    isOpen,
    scanning,
    scanTriggerId,
    canUseGooglePlaces,
    onActivateGoogleMaps,
    onScannerRequestChange,
    handleProgress,
    handleComplete,
    handleError,
  ]);

  const enrichedRows = useMemo(() => {
    return discoveredPlaces.map((place) => {
      const existingMatch = findDuplicateDeviceForPlace(place, devices);
      const outOfScope =
        !isAdmin &&
        allowedDistrictScope !== 'all' &&
        place.inferredDistrictId !== allowedDistrictScope;
      return {
        place,
        existingMatch,
        outOfScope,
      };
    });
  }, [discoveredPlaces, devices, isAdmin, allowedDistrictScope]);

  const selectableNewCount = useMemo(
    () =>
      enrichedRows.filter(
        (r) => !r.existingMatch && !r.outOfScope && selectedIds.has(r.place.placeId)
      ).length,
    [enrichedRows, selectedIds]
  );

  const totalNewFound = useMemo(
    () => enrichedRows.filter((r) => !r.existingMatch && !r.outOfScope).length,
    [enrichedRows]
  );

  if (!isOpen) return null;

  const togglePlace = (placeId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(placeId)) {
        next.delete(placeId);
      } else {
        next.add(placeId);
      }
      return next;
    });
  };

  const handleSelectAllNew = () => {
    const next = new Set<string>();
    for (const row of enrichedRows) {
      if (!row.existingMatch && !row.outOfScope) {
        next.add(row.place.placeId);
      }
    }
    setSelectedIds(next);
  };

  const handleConfirmImport = async () => {
    if (!canModify) {
      onRequireLogin();
      return;
    }

    const targets = enrichedRows
      .filter((r) => !r.existingMatch && !r.outOfScope && selectedIds.has(r.place.placeId))
      .map((r) => r.place);

    if (targets.length === 0) return;

    setImporting(true);
    setScanError(null);
    try {
      const result = await onImportPlaces(targets);
      const pendingCount = result.pendingAdded ?? 0;
      if (pendingCount > 0 && result.added === 0) {
        setImportSummary(
          `ส่งคำขอเพิ่มจุดติดตั้ง AED จาก Google Maps จำนวน ${pendingCount} จุด เข้าคิวรอผู้ดูแลระบบอนุมัติแล้ว` +
            (result.skippedDuplicates > 0
              ? ` (ข้ามจุดที่มีในระบบแล้ว ${result.skippedDuplicates} จุด)`
              : '')
        );
      } else {
        setImportSummary(
          `เพิ่มเครื่อง AED จาก Google Maps ลงแผนที่จุดติดตั้งแล้ว ${result.added} จุด` +
            (result.skippedDuplicates > 0
              ? ` (ข้ามจุดที่มีในระบบแล้ว ${result.skippedDuplicates} จุด)`
              : '')
        );
      }
      setSelectedIds(new Set());
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : 'ไม่สามารถนำเข้าข้อมูลจุดติดตั้ง AED ได้'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-[1px]">
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gmp-sync-title"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-sky-50 via-white to-emerald-50/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="gmp-sync-title" className="text-sm sm:text-base font-bold text-slate-900">
                ค้นหาจุดติดตั้ง AED จังหวัดชุมพรจาก Google Maps
              </h2>
              <p className="text-xs text-slate-600 truncate">
                ดึงพิกัดสถานที่ที่มีข้อมูล AED ใน Google Maps ครอบคลุม 8 อำเภอ เพื่อเพิ่มลงแผนที่ทันที
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {!canUseGooglePlaces && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-950 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  {!isOnline
                    ? 'ขณะนี้อยู่ในโหมดออฟไลน์ (ไม่มีสัญญาณอินเทอร์เน็ต)'
                    : mapsRuntime.quotaExceeded
                      ? 'โควตาการใช้งาน Google Maps API เต็มชั่วคราว'
                      : 'ยังไม่ได้ตั้งค่า Google Maps API Key (VITE_GOOGLE_MAPS_API_KEY)'}
                </p>
                <p className="text-xs text-amber-900">
                  {!isOnline
                    ? 'การดึงพิกัดใหม่จาก Google Maps Places API ต้องเชื่อมต่ออินเทอร์เน็ต — แต่คุณยังสามารถกด "เพิ่มเครื่อง AED" เพื่อลงทะเบียนและปักหมุดบนแผนที่ 8 อำเภอแบบออฟไลน์ได้ทันที'
                    : 'ฟีเจอร์ค้นหา AED ทั่วจังหวัดจาก Google Maps ต้องเชื่อมต่อ Places API (New) ของ Google Maps จึงจะดึงพิกัดจริงได้โดยอัตโนมัติ'}
                </p>
              </div>
            </div>
          )}

          {canUseGooglePlaces && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
              <div className="text-xs text-slate-700">
                {scanning ? (
                  <span className="inline-flex items-center gap-2 font-semibold text-blue-800">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>{progressText || 'กำลังสแกนข้อมูลจาก Google Maps...'}</span>
                  </span>
                ) : (
                  <span>
                    พบพิกัดในจังหวัดชุมพรทั้งหมด{' '}
                    <strong className="text-slate-950">{enrichedRows.length}</strong> จุด ·{' '}
                    จุดใหม่พร้อมเพิ่มลงแผนที่{' '}
                    <strong className="text-emerald-700">{totalNewFound}</strong> จุด
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {totalNewFound > 0 && !scanning && (
                  <button
                    type="button"
                    onClick={handleSelectAllNew}
                    className="px-3 py-1.5 text-xs font-medium text-blue-800 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg"
                  >
                    เลือกจุดใหม่ทั้งหมด
                  </button>
                )}
                <button
                  type="button"
                  onClick={startScan}
                  disabled={scanning}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{scanning ? 'กำลังค้นหา...' : 'ค้นหาจาก Google Maps อีกครั้ง'}</span>
                </button>
              </div>
            </div>
          )}

          {scanError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
              {scanError}
            </div>
          )}

          {importSummary && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>{importSummary}</span>
            </div>
          )}

          {!canModify && enrichedRows.length > 0 && (
            <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                <span>กรุณาเข้าสู่ระบบเจ้าหน้าที่หน่วยงาน เพื่อบันทึกจุดที่พบลงฐานข้อมูลและแผนที่จังหวัด</span>
              </span>
              <button
                type="button"
                onClick={onRequireLogin}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                เข้าสู่ระบบเจ้าหน้าที่
              </button>
            </div>
          )}

          {!scanning && canUseGooglePlaces && enrichedRows.length === 0 && !scanError && (
            <div className="p-8 text-center border border-dashed border-slate-200 rounded-xl space-y-2">
              <MapPin className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">
                ยังไม่พบรายการ AED ที่ลงทะเบียนเพิ่มใน Google Maps ชุมพร
              </p>
              <p className="text-xs text-slate-500">
                คุณยังสามารถเพิ่มเครื่อง AED ใหม่ด้วยตัวเอง พร้อมค้นหาชื่อสถานที่จาก Google Maps ในหน้าเพิ่มข้อมูลได้ทันที
              </p>
            </div>
          )}

          {enrichedRows.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {enrichedRows.map(({ place, existingMatch, outOfScope }) => {
                const disabled = Boolean(existingMatch) || outOfScope;
                const checked = !disabled && selectedIds.has(place.placeId);
                const safeMapsHref = getSafeGoogleMapsHref(place.googleMapsUri);
                return (
                  <label
                    key={place.placeId}
                    className={`flex items-start gap-3 p-3.5 transition-colors ${
                      disabled
                        ? 'bg-slate-50/70 opacity-80 cursor-default'
                        : checked
                          ? 'bg-sky-50/50 cursor-pointer'
                          : 'bg-white hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => togglePlace(place.placeId)}
                      className="mt-1 w-4 h-4 text-blue-700 border-slate-300 rounded focus:ring-blue-600"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {place.displayName}
                        </span>
                        {existingMatch ? (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-200 text-slate-700">
                            มีในระบบแล้ว
                          </span>
                        ) : outOfScope ? (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                            อยู่นอกเขตอำเภอที่รับผิดชอบ
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-emerald-100 text-emerald-800">
                            จุดใหม่จาก Google Maps
                          </span>
                        )}
                      </div>

                      {place.formattedAddress && (
                        <p className="text-xs text-slate-600">{place.formattedAddress}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="font-semibold text-blue-800">
                          {DISTRICT_MAP[place.inferredDistrictId]?.nameTh ?? place.inferredDistrictId}
                        </span>
                        <span>· {place.inferredCategory}</span>
                        <span className="font-mono tabular-nums">
                          · {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
                        </span>
                        {safeMapsHref && (
                          <a
                            href={safeMapsHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 text-sky-700 hover:underline font-medium"
                          >
                            <span>ดูบน Google Maps</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            ข้อมูลพิกัดอ้างอิงจาก Google Maps Places API
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg min-h-[40px]"
            >
              ปิดหน้าต่าง
            </button>
            <button
              type="button"
              disabled={scanning || importing || selectableNewCount === 0}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors min-h-[40px]"
            >
              {importing ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {importing
                  ? 'กำลังบันทึก...'
                  : isAdmin
                    ? `เพิ่มจุดที่เลือก (${selectableNewCount}) ลงแผนที่ทันที`
                    : `ส่งคำขอเพิ่มจุดที่เลือก (${selectableNewCount}) รอแอดมินอนุมัติ`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
