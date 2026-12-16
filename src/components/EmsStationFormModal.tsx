import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ambulance, Crosshair, Map as MapIcon, MapPin, X } from 'lucide-react';
import {
  CHUMPHON_DISTRICTS,
  DISTRICT_MAP,
  projectLatLngToSvg,
  unprojectSvgToLatLng,
} from '../data/chumphonDistricts';
import {
  getSubdistrictsByDistrict,
  inferNearestSubdistrict,
  inferSubdistrictFromText,
} from '../data/chumphonSubdistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  clearGoogleMapsErrorForRetry,
  getGoogleMapsRuntimeState,
  hasGoogleMapsApiKey,
  subscribeGoogleMapsRuntimeState,
} from '../lib/googleMapsLoader';
import type {
  AedDevice,
  DistrictId,
  EmsStation,
  EmsUnitLevel,
  EmsUnitStatus,
} from '../types/aed';
import {
  formatPlaceAddressDetail,
  type GoogleMapsDiscoveredPlace,
} from '../utils/chumphonPlaceMatcher';
import { ChumphonPlaceFallbackSearch } from './ChumphonPlaceFallbackSearch';
import type {
  PinPickerPortalRequest,
  PlaceSearchPortalRequest,
} from './GoogleMapsSingletonHost';
import { getEmsStatusVisual } from './StatusText';

interface EmsStationFormModalProps {
  isOpen: boolean;
  editingStation: EmsStation | null;
  devices?: AedDevice[];
  emsStations?: EmsStation[];
  userDistrictScope: DistrictId | 'all';
  isAdmin?: boolean;
  canModify?: boolean;
  defaultAgencyName: string;
  onActivateGoogleMaps: () => void;
  onPinPickerChange: (request: PinPickerPortalRequest | null) => void;
  onPlaceSearchChange: (request: PlaceSearchPortalRequest | null) => void;
  onClose: () => void;
  onSave: (station: EmsStation, isEdit: boolean, bypassApproval?: boolean) => Promise<void>;
}

const UNIT_LEVEL_OPTIONS: { value: EmsUnitLevel; label: string }[] = [
  { value: 'ALS', label: 'ALS — ชุดปฏิบัติการฉุกเฉินระดับสูง (รถพยาบาลสีแดง)' },
  { value: 'BLS', label: 'BLS — ชุดปฏิบัติการฉุกเฉินระดับพื้นฐาน (รถพยาบาลสีเหลือง)' },
  { value: 'FR', label: 'FR — ชุดปฏิบัติการเบื้องต้น / มูลนิธิ (สีเขียว)' },
  { value: 'BOAT', label: 'BOAT — เรือพยาบาล / กู้ชีพทางน้ำ (สีฟ้า)' },
];

const STATUS_OPTIONS: { value: EmsUnitStatus; label: string }[] = [
  { value: 'ready', label: 'พร้อมออกเหตุ' },
  { value: 'on_mission', label: 'ไม่พร้อม / กำลังปฏิบัติภารกิจ' },
  { value: 'off_duty', label: 'หยุดปฏิบัติหน้าที่' },
  { value: 'maintenance', label: 'ซ่อมบำรุง / พักรถ' },
];

const DUTY_PRESETS = [
  { label: 'ตลอด 24 ชม.', value: '00:00–24:00 น. (ตลอด 24 ชม.)', is24: true },
  { label: '08:30–16:30 น.', value: '08:30–16:30 น. (วัน-เวลาราชการ)', is24: false },
  { label: '16:30–08:30 น.', value: '16:30–08:30 น. (เวรบ่าย-ดึก)', is24: false },
];

export function EmsStationFormModal({
  isOpen,
  editingStation,
  devices = [],
  emsStations = [],
  userDistrictScope,
  isAdmin = false,
  canModify = false,
  defaultAgencyName,
  onActivateGoogleMaps,
  onPinPickerChange,
  onPlaceSearchChange,
  onClose,
  onSave,
}: EmsStationFormModalProps) {
  const isOnline = useOnlineStatus();
  const lockedDistrict = userDistrictScope !== 'all' ? userDistrictScope : null;

  const [stationCode, setStationCode] = useState('');
  const [stationName, setStationName] = useState('');
  const [unitLevel, setUnitLevel] = useState<EmsUnitLevel>('BLS');
  const [districtId, setDistrictId] = useState<DistrictId>(lockedDistrict ?? 'mueang');
  const [subdistrictId, setSubdistrictId] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  const [contactPhone, setContactPhone] = useState('1669');
  const [radioChannel, setRadioChannel] = useState('');
  const [vehicleCount, setVehicleCount] = useState('1');
  const [latStr, setLatStr] = useState('10.49320');
  const [lngStr, setLngStr] = useState('99.18060');
  const [status, setStatus] = useState<EmsUnitStatus>('ready');
  const [is24Hours, setIs24Hours] = useState(true);
  const [dutyHours, setDutyHours] = useState('00:00–24:00 น. (ตลอด 24 ชม.)');
  const [hasAed, setHasAed] = useState(false);
  const [notes, setNotes] = useState('');
  const [bypassApproval, setBypassApproval] = useState(false);
  const [saving, setSaving] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsMessage, setGpsMessage] = useState('');
  const [showPinPicker, setShowPinPicker] = useState(false);
  const [pickerSlotEl, setPickerSlotEl] = useState<HTMLDivElement | null>(null);
  const [placeSearchSlotEl, setPlaceSearchSlotEl] = useState<HTMLDivElement | null>(null);
  const [mapsRuntime, setMapsRuntime] = useState(() => getGoogleMapsRuntimeState());
  const [error, setError] = useState('');

  const wasOpenRef = useRef(false);
  const prevEditIdRef = useRef<string | null>(null);
  const ownsPlaceSearchRef = useRef(false);
  const ownsPinPickerRef = useRef(false);

  useEffect(() => {
    return subscribeGoogleMapsRuntimeState(setMapsRuntime);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setShowPinPicker(false);
      setPickerSlotEl(null);
      setPlaceSearchSlotEl(null);
      if (ownsPinPickerRef.current) {
        ownsPinPickerRef.current = false;
        onPinPickerChange(null);
      }
      if (ownsPlaceSearchRef.current) {
        ownsPlaceSearchRef.current = false;
        onPlaceSearchChange(null);
      }
    }
  }, [isOpen, onPinPickerChange, onPlaceSearchChange]);

  useEffect(() => {
    const targetKey = editingStation?.id ?? null;
    const shouldInit = isOpen && (!wasOpenRef.current || prevEditIdRef.current !== targetKey);
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      prevEditIdRef.current = null;
      return;
    }
    if (!shouldInit) return;
    prevEditIdRef.current = targetKey;

    setError('');
    setGpsMessage('');
    setShowPinPicker(false);
    setBypassApproval(false);

    if (editingStation) {
      setStationCode(editingStation.stationCode);
      setStationName(editingStation.stationName);
      setUnitLevel(editingStation.unitLevel);
      setDistrictId(editingStation.districtId);
      setSubdistrictId(editingStation.subdistrictId ?? '');
      setAgencyName(editingStation.agencyName);
      setAddressDetail(editingStation.addressDetail);
      setContactPhone(editingStation.contactPhone || '1669');
      setRadioChannel(editingStation.radioChannel || '');
      setVehicleCount(String(editingStation.vehicleCount || 1));
      setLatStr(editingStation.lat.toFixed(5));
      setLngStr(editingStation.lng.toFixed(5));
      setStatus(editingStation.status);
      setIs24Hours(editingStation.is24Hours);
      setDutyHours(
        editingStation.dutyHours?.trim() ||
          (editingStation.is24Hours
            ? '00:00–24:00 น. (ตลอด 24 ชม.)'
            : '08:30–16:30 น. (เวลาทำการ)')
      );
      setHasAed(Boolean(editingStation.hasAed));
      setNotes(editingStation.notes);
    } else {
      const baseDistrict = lockedDistrict ?? 'mueang';
      const distInfo = DISTRICT_MAP[baseDistrict];
      setStationCode('');
      setStationName('');
      setUnitLevel('BLS');
      setDistrictId(baseDistrict);
      setSubdistrictId('');
      setAgencyName(defaultAgencyName || '');
      setAddressDetail('');
      setContactPhone('1669');
      setRadioChannel('');
      setVehicleCount('1');
      setLatStr(distInfo ? distInfo.centerLat.toFixed(5) : '10.49320');
      setLngStr(distInfo ? distInfo.centerLng.toFixed(5) : '99.18060');
      setStatus('ready');
      setIs24Hours(true);
      setDutyHours('00:00–24:00 น. (ตลอด 24 ชม.)');
      setHasAed(false);
      setNotes('');
    }
  }, [isOpen, editingStation, lockedDistrict, defaultAgencyName]);

  const parsedLat = Number(latStr.trim());
  const parsedLng = Number(lngStr.trim());
  const validPickerCoords =
    Number.isFinite(parsedLat) && Number.isFinite(parsedLng) && latStr.trim() !== '' && lngStr.trim() !== ''
      ? { lat: parsedLat, lng: parsedLng }
      : {
          lat: DISTRICT_MAP[districtId]?.centerLat ?? 10.4932,
          lng: DISTRICT_MAP[districtId]?.centerLng ?? 99.1806,
        };

  const canRenderGooglePicker =
    isOnline && hasGoogleMapsApiKey() && !mapsRuntime.quotaExceeded && !mapsRuntime.errorMessage;

  const handleSelectCoords = useCallback(
    (nextLat: number, nextLng: number) => {
      setLatStr(nextLat.toFixed(5));
      setLngStr(nextLng.toFixed(5));
      const inferred = inferNearestSubdistrict(nextLat, nextLng, districtId);
      if (inferred) {
        setSubdistrictId(inferred.id);
      }
      setGpsMessage(`อัปเดตพิกัดจากแผนที่แล้ว (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`);
    },
    [districtId]
  );

  const handleSelectGooglePlace = useCallback(
    (place: GoogleMapsDiscoveredPlace) => {
      setLatStr(place.lat.toFixed(5));
      setLngStr(place.lng.toFixed(5));

      const targetDist = lockedDistrict ? districtId : place.inferredDistrictId;
      if (!lockedDistrict) {
        setDistrictId(targetDist);
      }

      const cleanAddress = formatPlaceAddressDetail(place.formattedAddress);
      const inferredSub =
        inferSubdistrictFromText(`${place.displayName} ${cleanAddress}`, targetDist) ??
        inferNearestSubdistrict(place.lat, place.lng, targetDist);
      if (inferredSub) {
        setSubdistrictId(inferredSub.id);
      }

      setStationName((prev) => (!editingStation || !prev.trim() ? place.displayName : prev));
      if (cleanAddress) {
        setAddressDetail((prev) => (!editingStation || !prev.trim() ? cleanAddress : prev));
      }

      setShowPinPicker(true);

      if (!place.withinChumphon) {
        setGpsMessage(
          `พบ "${place.displayName}" (${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}) แต่อยู่นอกเขต จ.ชุมพร กรุณาตรวจสอบตำแหน่งอีกครั้งก่อนบันทึก`
        );
      } else {
        setGpsMessage(
          `เลือกสถานที่ "${place.displayName}" จาก Google Maps เรียบร้อยแล้ว (${place.lat.toFixed(5)}, ${place.lng.toFixed(5)})`
        );
      }
    },
    [editingStation, lockedDistrict, districtId]
  );

  useEffect(() => {
    if (!isOpen || !placeSearchSlotEl || !canRenderGooglePicker) {
      if (ownsPlaceSearchRef.current) {
        ownsPlaceSearchRef.current = false;
        onPlaceSearchChange(null);
      }
      return;
    }
    onActivateGoogleMaps();
    ownsPlaceSearchRef.current = true;
    onPlaceSearchChange({
      slotEl: placeSearchSlotEl,
      initialQuery: '',
      localDevices: devices,
      localEmsStations: emsStations,
      onSelectPlace: handleSelectGooglePlace,
    });
  }, [
    isOpen,
    placeSearchSlotEl,
    canRenderGooglePicker,
    devices,
    emsStations,
    handleSelectGooglePlace,
    onActivateGoogleMaps,
    onPlaceSearchChange,
  ]);

  useEffect(() => {
    if (!isOpen || !showPinPicker || !pickerSlotEl || !canRenderGooglePicker) {
      if (ownsPinPickerRef.current) {
        ownsPinPickerRef.current = false;
        onPinPickerChange(null);
      }
      return;
    }
    onActivateGoogleMaps();
    ownsPinPickerRef.current = true;
    onPinPickerChange({
      slotEl: pickerSlotEl,
      lat: validPickerCoords.lat,
      lng: validPickerCoords.lng,
      onSelectCoords: handleSelectCoords,
    });
  }, [
    isOpen,
    showPinPicker,
    pickerSlotEl,
    canRenderGooglePicker,
    validPickerCoords.lat,
    validPickerCoords.lng,
    handleSelectCoords,
    onActivateGoogleMaps,
    onPinPickerChange,
  ]);

  const subdistricts = useMemo(() => getSubdistrictsByDistrict(districtId), [districtId]);

  if (!isOpen) return null;

  const handleDistrictChange = (nextDist: DistrictId) => {
    setDistrictId(nextDist);
    setSubdistrictId('');
    if (!editingStation) {
      const distInfo = DISTRICT_MAP[nextDist];
      if (distInfo) {
        setLatStr(distInfo.centerLat.toFixed(5));
        setLngStr(distInfo.centerLng.toFixed(5));
      }
    }
  };

  const handleUseDistrictCenter = () => {
    setGpsMessage('');
    const distInfo = DISTRICT_MAP[districtId];
    if (distInfo) {
      setLatStr(distInfo.centerLat.toFixed(5));
      setLngStr(distInfo.centerLng.toFixed(5));
    }
  };

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      setError('อุปกรณ์นี้ไม่รองรับการดึงพิกัด GPS');
      return;
    }
    setGpsLoading(true);
    setError('');
    setGpsMessage('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        setLatStr(nextLat.toFixed(5));
        setLngStr(nextLng.toFixed(5));
        setGpsLoading(false);
        const inferred = inferNearestSubdistrict(nextLat, nextLng, districtId);
        if (inferred) {
          setSubdistrictId(inferred.id);
        }
        setGpsMessage(
          `อัปเดตพิกัดจาก GPS ปัจจุบันแล้ว (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`
        );
      },
      () => {
        setError('ไม่สามารถดึงพิกัด GPS ได้ กรุณากรอกพิกัดหรือเลือกสถานที่จาก Google Maps');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleOfflineSvgPick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    const coords = unprojectSvgToLatLng(svgPt.x, svgPt.y);
    setLatStr(coords.lat.toFixed(5));
    setLngStr(coords.lng.toFixed(5));
    const inferred = inferNearestSubdistrict(coords.lat, coords.lng, districtId);
    if (inferred) {
      setSubdistrictId(inferred.id);
    }
    setGpsMessage(
      `ปักหมุดบนแผนที่ 8 อำเภอแล้ว (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const lat = Number(latStr.trim());
    const lng = Number(lngStr.trim());
    const count = Number.parseInt(vehicleCount, 10);

    if (!stationName.trim() || !agencyName.trim()) {
      setError('กรุณาระบุชื่อจุดจอดรถพยาบาลและหน่วยงานต้นสังกัด');
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      setError('กรุณาระบุจำนวนรถ/เรือพยาบาลระหว่าง 1 ถึง 50 คัน');
      return;
    }
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < 9.4 ||
      lat > 11.2 ||
      lng < 98.4 ||
      lng > 99.65
    ) {
      setError('พิกัดต้องอยู่ในพื้นที่จังหวัดชุมพร (Lat 9.40–11.20, Lng 98.40–99.65)');
      return;
    }

    const station: EmsStation = {
      id: editingStation ? editingStation.id : `ems-${Date.now().toString(36)}`,
      stationCode: stationCode.trim(),
      stationName: stationName.trim(),
      unitLevel,
      districtId,
      subdistrictId: subdistrictId || undefined,
      agencyName: agencyName.trim(),
      addressDetail: addressDetail.trim(),
      contactPhone: contactPhone.trim() || '1669',
      radioChannel: radioChannel.trim(),
      vehicleCount: count,
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
      status,
      is24Hours,
      dutyHours: dutyHours.trim() || (is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น.'),
      hasAed,
      notes: notes.trim(),
      updatedAt: new Date().toISOString(),
    };

    setSaving(true);
    try {
      await onSave(station, Boolean(editingStation), isAdmin ? bypassApproval : false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลจุดจอดรถพยาบาลได้');
    } finally {
      setSaving(false);
    }
  };

  const offlinePinSvg = projectLatLngToSvg(validPickerCoords.lat, validPickerCoords.lng);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ems-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Ambulance className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="ems-modal-title" className="text-base font-bold text-slate-900">
                {editingStation
                  ? 'แก้ไขข้อมูลจุดจอดรถพยาบาล EMS'
                  : 'เพิ่มจุดจอดรถพยาบาล / หน่วยกู้ชีพ EMS'}
              </h2>
              <p className="text-xs text-slate-500">
                {canModify
                  ? 'ค้นหาสถานที่จาก Google Maps เพื่อปักจุดจอด พร้อมละติจูด ลองจิจูด และเวลาปฏิบัติหน้าที่'
                  : 'ประชาชนทั่วไปสามารถแจ้งเพิ่มจุดจอดรถพยาบาลได้ทันที — ข้อมูลจะยังไม่แสดงจนกว่าแอดมินจะอนุญาต'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-sm">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          {/* Google Maps Place Search + Interactive Map Pin Picker + Lat/Lng */}
          <div className="p-3.5 bg-sky-50/60 border border-sky-200 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-blue-950 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                <span>ค้นหาสถานที่บน Google Maps และกำหนดพิกัด (Lat / Lng)</span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDetectGps}
                  disabled={gpsLoading}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{gpsLoading ? 'กำลังอ่าน GPS...' : 'ใช้ GPS ปัจจุบัน'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleUseDistrictCenter}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-white border border-slate-200 hover:bg-sky-50 rounded-lg"
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>กลางอำเภอ</span>
                </button>
              </div>
            </div>

            {canRenderGooglePicker ? (
              <div className="p-2.5 bg-white border border-sky-200 rounded-lg space-y-1.5">
                <label className="block text-[11px] font-semibold text-blue-900">
                  ค้นหาสถานที่ใน Google Maps (พิมพ์ชื่อโรงพยาบาล จุดตรวจ แยกถนน หรือวางลิงก์/พิกัดแล้วคลิกเลือกได้เลย)
                </label>
                <div ref={setPlaceSearchSlotEl} />
              </div>
            ) : (
              <ChumphonPlaceFallbackSearch
                devices={devices}
                emsStations={emsStations}
                isOnline={isOnline}
                hasGoogleKey={hasGoogleMapsApiKey()}
                quotaExceeded={mapsRuntime.quotaExceeded}
                mapsErrorMessage={mapsRuntime.errorMessage}
                onRetryGoogleMaps={() => {
                  clearGoogleMapsErrorForRetry();
                  onActivateGoogleMaps();
                }}
                onSelectPlace={handleSelectGooglePlace}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !showPinPicker;
                  if (next && canRenderGooglePicker) onActivateGoogleMaps();
                  setShowPinPicker(next);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  showPinPicker
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white text-blue-800 border-sky-200 hover:bg-sky-50'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {showPinPicker
                    ? 'ซ่อนแผนที่ปักหมุด'
                    : canRenderGooglePicker
                      ? 'เปิดแผนที่ปักหมุด Google Maps'
                      : 'เปิดแผนที่ปักหมุด 8 อำเภอ'}
                </span>
              </button>
            </div>

            {showPinPicker && canRenderGooglePicker && (
              <div
                ref={setPickerSlotEl}
                className="w-full h-56 rounded-lg overflow-hidden border border-slate-200 bg-sky-50"
              />
            )}

            {showPinPicker && !canRenderGooglePicker && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-blue-900">
                  แตะบนแผนที่จังหวัดชุมพรด้านล่างเพื่อกำหนดพิกัดจุดจอดรถพยาบาล
                </p>
                <svg
                  viewBox="0 0 440 700"
                  onClick={handleOfflineSvgPick}
                  className="w-full h-56 rounded-lg border border-sky-200 bg-sky-100 cursor-crosshair"
                  role="img"
                  aria-label="แผนที่ปักหมุดพิกัด 8 อำเภอจังหวัดชุมพร"
                >
                  <rect x="0" y="0" width="440" height="700" fill="#e0f2fe" />
                  {CHUMPHON_DISTRICTS.map((dist) => (
                    <g key={dist.id}>
                      <path
                        d={dist.svgPath}
                        fill={dist.id === districtId ? '#dbeafe' : '#ffffff'}
                        stroke="#38bdf8"
                        strokeWidth={1.4}
                      />
                      <text
                        x={dist.labelX}
                        y={dist.labelY}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill="#1e3a8a"
                        pointerEvents="none"
                      >
                        {dist.nameTh.replace('อำเภอ', 'อ.')}
                      </text>
                    </g>
                  ))}
                  <g transform={`translate(${offlinePinSvg.x}, ${offlinePinSvg.y})`}>
                    <circle r="10" fill="#dc2626" fillOpacity="0.22" />
                    <circle r="5.5" fill="#dc2626" stroke="#ffffff" strokeWidth="2" />
                  </g>
                </svg>
              </div>
            )}

            {gpsMessage && (
              <p className="text-xs text-blue-900 bg-white border border-sky-200 rounded-md px-3 py-1.5">
                {gpsMessage}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  ละติจูด (Latitude) *
                </label>
                <input
                  type="number"
                  step="0.00001"
                  required
                  value={latStr}
                  onChange={(e) => setLatStr(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs sm:text-sm font-mono tabular-nums border border-slate-200 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  ลองจิจูด (Longitude) *
                </label>
                <input
                  type="number"
                  step="0.00001"
                  required
                  value={lngStr}
                  onChange={(e) => setLngStr(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs sm:text-sm font-mono tabular-nums border border-slate-200 rounded-lg bg-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                รหัสหน่วย (เว้นว่างให้สร้างอัตโนมัติ)
              </label>
              <input
                type="text"
                value={stationCode}
                onChange={(e) => setStationCode(e.target.value)}
                placeholder="เช่น EMS-CPN-015"
                maxLength={60}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ชื่อจุดจอด / หน่วยปฏิบัติการ *
              </label>
              <input
                type="text"
                required
                value={stationName}
                onChange={(e) => setStationName(e.target.value)}
                placeholder="เช่น จุดสแตนด์บายกู้ชีพ แยก..."
                maxLength={180}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ระดับหน่วยปฏิบัติการ *
              </label>
              <select
                value={unitLevel}
                onChange={(e) => setUnitLevel(e.target.value as EmsUnitLevel)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {UNIT_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                สถานะความพร้อมปฏิบัติการ *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label="สถานะความพร้อมปฏิบัติการ">
                {STATUS_OPTIONS.map((opt) => {
                  const stVis = getEmsStatusVisual(opt.value);
                  const selected = status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setStatus(opt.value)}
                      className={`flex items-center gap-2 px-3 py-2 text-xs font-bold border rounded-lg text-left transition-all ${
                        selected ? stVis.optionSelectedClass : stVis.optionIdleClass
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${stVis.dotClass}`} aria-hidden="true" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">อำเภอ *</label>
              <select
                value={districtId}
                disabled={Boolean(lockedDistrict)}
                onChange={(e) => handleDistrictChange(e.target.value as DistrictId)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
              >
                {CHUMPHON_DISTRICTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nameTh}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">ตำบล</label>
              <select
                value={subdistrictId}
                onChange={(e) => setSubdistrictId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">-- เลือกตำบล (ไม่บังคับ) --</option>
                {subdistricts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nameTh}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                หน่วยงานต้นสังกัด *
              </label>
              <input
                type="text"
                required
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                placeholder="โรงพยาบาล / เทศบาล / อบต. / มูลนิธิ"
                maxLength={150}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ที่ตั้ง / จุดสังเกต
              </label>
              <input
                type="text"
                value={addressDetail}
                onChange={(e) => setAddressDetail(e.target.value)}
                placeholder="ถนน กม. จุดสังเกต"
                maxLength={250}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* Duty Hours & Shift Timing */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="ems-duty-hours" className="text-xs font-semibold text-slate-800">
                เวลาปฏิบัติหน้าที่ / เวรประจำจุด
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {DUTY_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setDutyHours(preset.value);
                      setIs24Hours(preset.is24);
                    }}
                    className="px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 hover:bg-sky-50 text-blue-900 rounded-md"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              id="ems-duty-hours"
              type="text"
              value={dutyHours}
              onChange={(e) => setDutyHours(e.target.value)}
              placeholder="เช่น 00:00–24:00 น. (ตลอด 24 ชม.) หรือ 08:30–16:30 น."
              maxLength={120}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                เบอร์โทรศัพท์ติดต่อ
              </label>
              <input
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="1669 / 077-..."
                maxLength={60}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ช่องสัญญาณวิทยุ
              </label>
              <input
                type="text"
                value={radioChannel}
                onChange={(e) => setRadioChannel(e.target.value)}
                placeholder="VHF 1669 / ช่อง ..."
                maxLength={60}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                จำนวนรถ/เรือ (คัน)
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={vehicleCount}
                onChange={(e) => setVehicleCount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={is24Hours}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIs24Hours(checked);
                  if (checked) {
                    setDutyHours('00:00–24:00 น. (ตลอด 24 ชม.)');
                  } else if (dutyHours.includes('24 ชม')) {
                    setDutyHours('08:30–16:30 น. (เวลาทำการ)');
                  }
                }}
                className="w-4 h-4 text-blue-700 border-slate-300 rounded"
              />
              <span>สแตนด์บายปฏิบัติการตลอด 24 ชั่วโมง</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-blue-900 cursor-pointer">
              <input
                type="checkbox"
                checked={hasAed}
                onChange={(e) => setHasAed(e.target.checked)}
                className="w-4 h-4 text-blue-700 border-slate-300 rounded"
              />
              <span>จุดจอดนี้มีเครื่อง AED (+AED)</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">หมายเหตุเพิ่มเติม</label>
            <textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="รายละเอียดพื้นที่รับผิดชอบ อุปกรณ์บนรถ หรือเส้นทางเข้าออก..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {!editingStation && (
            <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg space-y-2">
              <p className="text-xs text-blue-950 font-medium">
                {!isAdmin || !bypassApproval
                  ? canModify
                    ? 'การเพิ่มจุดจอดรถพยาบาลใหม่จะแจ้งเตือนผู้ดูแลระบบและส่งเข้าคิวรอตรวจสอบและอนุมัติก่อนเปิดใช้งานบนแผนที่ 1669'
                    : 'จุดจอดรถพยาบาลที่ท่านแจ้งเข้ามาจะยังไม่แสดงในระบบจนกว่าแอดมินจะตรวจสอบข้อมูลและอนุญาตเปิดใช้งาน'
                  : 'โหมดผู้ดูแลระบบ: จุดจอดรถพยาบาลนี้จะถูกเปิดใช้งานบนระบบทันทีโดยไม่ผ่านคิวรออนุมัติ'}
              </p>
              {isAdmin && (
                <label className="flex items-center gap-2 text-xs text-blue-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bypassApproval}
                    onChange={(e) => setBypassApproval(e.target.checked)}
                    className="w-4 h-4 text-blue-700 border-slate-300 rounded focus:ring-blue-600"
                  />
                  <span>อนุมัติและเปิดใช้งานทันที (เฉพาะผู้ดูแลระบบ — ค่าเริ่มต้นส่งเข้าคิวรออนุมัติ)</span>
                </label>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
            >
              {saving
                ? 'กำลังบันทึก...'
                : editingStation
                  ? 'บันทึกการแก้ไข'
                  : isAdmin && bypassApproval
                    ? 'เพิ่มและเปิดใช้งานทันที'
                    : 'ส่งคำขอเพิ่มจุดจอด EMS'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
