import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, Clock, Crosshair, Map as MapIcon, MapPin, X } from 'lucide-react';
import {
  CHUMPHON_DISTRICTS,
  DISTRICT_MAP,
  projectLatLngToSvg,
  unprojectSvgToLatLng,
} from '../data/chumphonDistricts';
import {
  formatSubdistrictShortTag,
  getSubdistrictsByDistrict,
  inferNearestSubdistrict,
  inferSubdistrictFromText,
  SUBDISTRICT_MAP,
} from '../data/chumphonSubdistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  clearGoogleMapsErrorForRetry,
  getGoogleMapsRuntimeState,
  hasGoogleMapsApiKey,
  subscribeGoogleMapsRuntimeState,
} from '../lib/googleMapsLoader';
import type { AedDevice, AedStatus, DistrictId, EmsStation, LocationCategory } from '../types/aed';
import { matchDeviceToSubdistrictId } from '../utils/aedCoverageAnalysis';
import {
  formatPlaceAddressDetail,
  type GoogleMapsDiscoveredPlace,
} from '../utils/chumphonPlaceMatcher';
import { daysUntil, formatThaiDate, getTodayIso } from '../utils/formatters';
import { ChumphonPlaceFallbackSearch } from './ChumphonPlaceFallbackSearch';
import type {
  PinPickerPortalRequest,
  PlaceSearchPortalRequest,
} from './GoogleMapsSingletonHost';

interface AedFormModalProps {
  isOpen: boolean;
  editingDevice: AedDevice | null;
  devices?: AedDevice[];
  emsStations?: EmsStation[];
  suggestedAssetCode: string;
  allowedDistrictScope?: DistrictId | 'all';
  isAdmin?: boolean;
  canModify?: boolean;
  onActivateGoogleMaps: () => void;
  onPinPickerChange: (request: PinPickerPortalRequest | null) => void;
  onPlaceSearchChange: (request: PlaceSearchPortalRequest | null) => void;
  onClose: () => void;
  onSave: (device: AedDevice, statusReason?: string, bypassApproval?: boolean) => Promise<void>;
}

const CATEGORIES: LocationCategory[] = [
  'โรงพยาบาล/สาธารณสุข',
  'สถานที่ราชการ',
  'สถานีขนส่ง/ท่าเรือ/สนามบิน',
  'สถานศึกษา',
  'ตลาด/ศูนย์การค้า',
  'แหล่งท่องเที่ยว/อุทยาน',
  'มูลนิธิ/สมาคม',
];

function toEditableExpiryInput(raw?: string): string {
  if (!raw || raw >= '2090-01-01') return '';
  return raw.split('T')[0];
}

function applySubdistrictToAddress(prevAddr: string, subId: string): string {
  const sub = SUBDISTRICT_MAP[subId];
  if (!sub) return prevAddr;
  const shortTag = formatSubdistrictShortTag(sub);
  const cleanName = sub.nameTh.replace(/^ตำบล/, '');
  if (
    prevAddr.includes(`ต.${cleanName}`) ||
    prevAddr.includes(`ต. ${cleanName}`) ||
    prevAddr.includes(`ตำบล${cleanName}`) ||
    prevAddr.includes(`ตำบล ${cleanName}`)
  ) {
    return prevAddr;
  }
  const stripped = prevAddr
    .replace(/\s*\((?:ต\.|ตำบล)\s*[\u0E00-\u0E7F]+\)\s*/g, ' ')
    .replace(/(?:^|\s)(?:ต\.|ตำบล)\s*[\u0E00-\u0E7F]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return stripped ? `${stripped} (${shortTag})` : shortTag;
}

export function AedFormModal({
  isOpen,
  editingDevice,
  devices = [],
  emsStations = [],
  suggestedAssetCode,
  allowedDistrictScope = 'all',
  isAdmin = false,
  canModify = false,
  onActivateGoogleMaps,
  onPinPickerChange,
  onPlaceSearchChange,
  onClose,
  onSave,
}: AedFormModalProps) {
  const isOnline = useOnlineStatus();
  const [districtId, setDistrictId] = useState<DistrictId>('mueang');
  const [subdistrictId, setSubdistrictId] = useState<string>('mueang-thataphao');
  const [locationName, setLocationName] = useState('');
  const [locationCategory, setLocationCategory] = useState<LocationCategory>('สถานที่ราชการ');
  const [addressDetail, setAddressDetail] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [lat, setLat] = useState('10.4930');
  const [lng, setLng] = useState('99.1800');
  const [status, setStatus] = useState<AedStatus>('ready');
  const [statusReason, setStatusReason] = useState('');
  const [bypassApproval, setBypassApproval] = useState(false);
  const [batteryExpiry, setBatteryExpiry] = useState('');
  const [padExpiry, setPadExpiry] = useState('');
  const [lastInspectionDate, setLastInspectionDate] = useState(getTodayIso());
  const [is24Hours, setIs24Hours] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsMessage, setGpsMessage] = useState('');
  const [showPinPicker, setShowPinPicker] = useState(false);
  const [pickerSlotEl, setPickerSlotEl] = useState<HTMLDivElement | null>(null);
  const [placeSearchSlotEl, setPlaceSearchSlotEl] = useState<HTMLDivElement | null>(null);
  const [mapsRuntime, setMapsRuntime] = useState(() => getGoogleMapsRuntimeState());
  const [showOptionalExpiry, setShowOptionalExpiry] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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
    const targetKey = editingDevice?.id ?? null;
    const shouldInit = isOpen && (!wasOpenRef.current || prevEditIdRef.current !== targetKey);
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      prevEditIdRef.current = null;
      return;
    }
    if (!shouldInit) return;
    prevEditIdRef.current = targetKey;

    setErrorMsg('');
    setGpsMessage('');
    setStatusReason('');
    setBypassApproval(false);
    setShowPinPicker(false);

    if (editingDevice) {
      const editDist: DistrictId = DISTRICT_MAP[editingDevice.districtId]
        ? editingDevice.districtId
        : 'mueang';
      setDistrictId(editDist);
      const matchedSubId =
        (editingDevice.subdistrictId &&
        SUBDISTRICT_MAP[editingDevice.subdistrictId]?.districtId === editDist
          ? editingDevice.subdistrictId
          : matchDeviceToSubdistrictId(editingDevice)) ||
        getSubdistrictsByDistrict(editDist)[0]?.id ||
        '';
      setSubdistrictId(matchedSubId);
      setLocationName(editingDevice.locationName);
      setLocationCategory(
        CATEGORIES.includes(editingDevice.locationCategory)
          ? editingDevice.locationCategory
          : 'สถานที่ราชการ'
      );
      setAddressDetail(editingDevice.addressDetail);
      setAgencyName(editingDevice.agencyName);
      setLat(editingDevice.lat.toFixed(5));
      setLng(editingDevice.lng.toFixed(5));
      setStatus(editingDevice.status);
      const editBattery = toEditableExpiryInput(editingDevice.batteryExpiry);
      const editPad = toEditableExpiryInput(editingDevice.padExpiry);
      setBatteryExpiry(editBattery);
      setPadExpiry(editPad);
      setShowOptionalExpiry(Boolean(editBattery || editPad));
      setLastInspectionDate(editingDevice.lastInspectionDate);
      setIs24Hours(editingDevice.is24Hours);
      setNotes(editingDevice.notes);
    } else {
      const defaultDist: DistrictId =
        allowedDistrictScope !== 'all' && DISTRICT_MAP[allowedDistrictScope]
          ? allowedDistrictScope
          : 'mueang';
      setDistrictId(defaultDist);
      const firstSub = getSubdistrictsByDistrict(defaultDist)[0]?.id ?? '';
      setSubdistrictId(firstSub);
      setLocationName('');
      setLocationCategory('สถานที่ราชการ');
      setAddressDetail('');
      setAgencyName('');
      setLat((DISTRICT_MAP[defaultDist]?.centerLat ?? 10.493).toFixed(5));
      setLng((DISTRICT_MAP[defaultDist]?.centerLng ?? 99.18).toFixed(5));
      setStatus('ready');
      setBatteryExpiry('');
      setPadExpiry('');
      setShowOptionalExpiry(false);
      setLastInspectionDate(getTodayIso());
      setIs24Hours(false);
      setNotes('');
    }
  }, [isOpen, editingDevice, suggestedAssetCode, allowedDistrictScope]);

  const parsedLat = parseFloat(lat);
  const parsedLng = parseFloat(lng);
  const validPickerCoords =
    !Number.isNaN(parsedLat) && !Number.isNaN(parsedLng)
      ? { lat: parsedLat, lng: parsedLng }
      : {
          lat: DISTRICT_MAP[districtId]?.centerLat ?? 10.493,
          lng: DISTRICT_MAP[districtId]?.centerLng ?? 99.18,
        };

  const handleSelectCoords = useCallback(
    (nextLat: number, nextLng: number) => {
      setLat(nextLat.toFixed(5));
      setLng(nextLng.toFixed(5));
      const inferred = inferNearestSubdistrict(nextLat, nextLng, districtId);
      if (inferred) {
        setSubdistrictId(inferred.id);
        setAddressDetail((prev) => (prev.trim() ? applySubdistrictToAddress(prev, inferred.id) : prev));
      }
      setGpsMessage('');
    },
    [districtId]
  );

  const isDistrictLocked = allowedDistrictScope !== 'all';

  const handleSelectGooglePlace = useCallback(
    (place: GoogleMapsDiscoveredPlace) => {
      setLat(place.lat.toFixed(5));
      setLng(place.lng.toFixed(5));

      const targetDist = isDistrictLocked ? districtId : place.inferredDistrictId;
      if (!isDistrictLocked) {
        setDistrictId(targetDist);
      }

      const cleanAddress = formatPlaceAddressDetail(place.formattedAddress);
      const inferredSub =
        inferSubdistrictFromText(`${place.displayName} ${cleanAddress}`, targetDist) ??
        inferNearestSubdistrict(place.lat, place.lng, targetDist);
      if (inferredSub) {
        setSubdistrictId(inferredSub.id);
      }

      setLocationName((prev) => (!editingDevice || !prev.trim() ? place.displayName : prev));
      if (cleanAddress) {
        setAddressDetail((prev) => {
          const base = !editingDevice || !prev.trim() ? cleanAddress : prev;
          return inferredSub ? applySubdistrictToAddress(base, inferredSub.id) : base;
        });
      } else if (inferredSub && !editingDevice) {
        setAddressDetail((prev) =>
          prev.trim() ? applySubdistrictToAddress(prev, inferredSub.id) : formatSubdistrictShortTag(inferredSub)
        );
      }

      if (!editingDevice) {
        setLocationCategory(place.inferredCategory);
      }

      setShowPinPicker(true);

      if (!place.withinChumphon) {
        setGpsMessage(
          `พบ "${place.displayName}" (${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}) แต่อยู่นอกเขต จ.ชุมพร กรุณาตรวจสอบตำแหน่งอีกครั้งก่อนบันทึก`
        );
      } else {
        setGpsMessage(
          `ดึงพิกัดสถานที่ "${place.displayName}" จาก Google Maps เรียบร้อยแล้ว (${place.lat.toFixed(5)}, ${place.lng.toFixed(5)})`
        );
      }
    },
    [editingDevice, isDistrictLocked, districtId]
  );

  const canRenderGooglePicker =
    isOnline && hasGoogleMapsApiKey() && !mapsRuntime.quotaExceeded && !mapsRuntime.errorMessage;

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

  if (!isOpen) return null;

  const districtSubdistricts = getSubdistrictsByDistrict(districtId);

  const handleDistrictChange = (nextDistrict: DistrictId) => {
    setDistrictId(nextDistrict);
    const subs = getSubdistrictsByDistrict(nextDistrict);
    const nextSub = subs[0];
    if (nextSub) {
      setSubdistrictId(nextSub.id);
      if (!editingDevice) {
        setAddressDetail((prev) => (prev.trim() ? applySubdistrictToAddress(prev, nextSub.id) : ''));
      }
    } else {
      setSubdistrictId('');
    }
    if (!editingDevice) {
      const info = DISTRICT_MAP[nextDistrict];
      setLat(info.centerLat.toFixed(5));
      setLng(info.centerLng.toFixed(5));
    }
  };

  const handleSubdistrictChange = (nextSubId: string) => {
    setSubdistrictId(nextSubId);
    const sub = SUBDISTRICT_MAP[nextSubId];
    if (sub) {
      setAddressDetail((prev) => applySubdistrictToAddress(prev, nextSubId));
      if (!editingDevice) {
        setLat(sub.centerLat.toFixed(5));
        setLng(sub.centerLng.toFixed(5));
      }
    }
  };

  const handleUseDistrictCenter = () => {
    setGpsMessage('');
    const info = DISTRICT_MAP[districtId];
    setLat(info.centerLat.toFixed(5));
    setLng(info.centerLng.toFixed(5));
  };

  const handleUseCurrentGps = () => {
    setGpsMessage('');
    if (!navigator.geolocation) {
      setGpsMessage('เบราว์เซอร์ไม่รองรับ GPS กรุณาแตะปักหมุดบนแผนที่แทน');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLng = Number(pos.coords.longitude.toFixed(5));
        setLat(nextLat.toFixed(5));
        setLng(nextLng.toFixed(5));
        const inChumphon =
          nextLat >= 9.4 && nextLat <= 11.2 && nextLng >= 98.4 && nextLng <= 99.6;
        if (!inChumphon) {
          setGpsMessage(
            `พิกัด GPS (${nextLat.toFixed(4)}, ${nextLng.toFixed(4)}) อยู่นอกเขต จ.ชุมพร กรุณาเลื่อนหมุดมาที่ตำแหน่งติดตั้งจริงในชุมพรก่อนบันทึก`
          );
        } else {
          const inferred = inferNearestSubdistrict(nextLat, nextLng, districtId);
          if (inferred) {
            setSubdistrictId(inferred.id);
            setAddressDetail((prev) =>
              prev.trim() ? applySubdistrictToAddress(prev, inferred.id) : formatSubdistrictShortTag(inferred)
            );
          }
          setGpsMessage(
            `อัปเดตพิกัดจาก GPS ปัจจุบันเรียบร้อยแล้ว${inferred ? ` (${inferred.nameTh})` : ''}`
          );
        }
      },
      () => {
        setLocatingGps(false);
        setGpsMessage('ไม่สามารถอ่านพิกัด GPS ได้ กรุณาแตะปักหมุดบนแผนที่หรือกรอกพิกัดด้วยตนเอง');
      },
      { enableHighAccuracy: true, timeout: 8000 }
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
    setLat(coords.lat.toFixed(5));
    setLng(coords.lng.toFixed(5));
    const inferred = inferNearestSubdistrict(coords.lat, coords.lng, districtId);
    if (inferred) {
      setSubdistrictId(inferred.id);
      setAddressDetail((prev) => (prev.trim() ? applySubdistrictToAddress(prev, inferred.id) : prev));
    }
    setGpsMessage(
      `ปักหมุดบนแผนที่ 8 อำเภอเรียบร้อย (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}${inferred ? ` · ${inferred.nameTh}` : ''})`
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!locationName.trim() || !agencyName.trim()) {
      setErrorMsg('กรุณากรอกชื่อสถานที่ติดตั้ง และหน่วยงานผู้รับผิดชอบให้ครบถ้วน');
      return;
    }
    if (!subdistrictId || SUBDISTRICT_MAP[subdistrictId]?.districtId !== districtId) {
      setErrorMsg('กรุณาเลือกตำบลที่ตั้งเครื่อง AED ให้สอดคล้องกับอำเภอ');
      return;
    }
    if (
      Number.isNaN(parsedLat) ||
      Number.isNaN(parsedLng) ||
      parsedLat < 9.4 ||
      parsedLat > 11.2 ||
      parsedLng < 98.4 ||
      parsedLng > 99.6
    ) {
      setErrorMsg('กรุณาระบุพิกัดละติจูด/ลองจิจูดให้อยู่ในเขตจังหวัดชุมพร (เช่น 10.4930, 99.1800)');
      return;
    }

    setSaving(true);
    try {
      const resolvedAssetCode =
        (editingDevice ? editingDevice.assetCode : suggestedAssetCode).trim() ||
        `AED-CPN-${Date.now().toString().slice(-4)}`;
      const normalizedAddress = applySubdistrictToAddress(addressDetail.trim(), subdistrictId);
      const payload: AedDevice = {
        id: editingDevice ? editingDevice.id : `aed-${Date.now()}`,
        assetCode: resolvedAssetCode,
        serialNumber: editingDevice?.serialNumber?.trim() || '-',
        brandModel: editingDevice?.brandModel?.trim() || '-',
        districtId,
        subdistrictId,
        locationName: locationName.trim(),
        locationCategory,
        addressDetail: normalizedAddress,
        agencyName: agencyName.trim(),
        lat: parsedLat,
        lng: parsedLng,
        status,
        batteryExpiry: batteryExpiry.trim() || '2099-12-31',
        padExpiry: padExpiry.trim() || '2099-12-31',
        lastInspectionDate,
        is24Hours,
        notes: notes.trim(),
        updatedAt: new Date().toISOString(),
      };
      await onSave(
        payload,
        statusReason.trim() || undefined,
        !editingDevice && isAdmin ? bypassApproval : false
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setSaving(false);
    }
  };

  const batteryDaysLeft = batteryExpiry ? daysUntil(batteryExpiry) : null;
  const padDaysLeft = padExpiry ? daysUntil(padExpiry) : null;
  const offlinePinSvg = projectLatLngToSvg(validPickerCoords.lat, validPickerCoords.lng);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div
        className="bg-white border border-slate-200 rounded-xl shadow-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="aed-form-title"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-sky-50/50">
          <div>
            <h2 id="aed-form-title" className="text-base font-bold text-slate-900">
              {editingDevice
                ? 'แก้ไขข้อมูลเครื่อง AED'
                : canModify
                  ? 'ลงทะเบียนเครื่อง AED ใหม่'
                  : 'แจ้งเพิ่มจุดติดตั้งเครื่อง AED ใหม่'}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {canModify
                ? isOnline
                  ? 'โหมดเจ้าหน้าที่ · ทุกการเปลี่ยนสถานะจะถูกบันทึกประวัติอัตโนมัติ'
                  : 'โหมดออฟไลน์ (เจ้าหน้าที่) — บันทึกข้อมูลลงเครื่องได้และจะซิงค์อัตโนมัติเมื่อมีสัญญาณ'
                : 'ประชาชนทั่วไปสามารถเพิ่มข้อมูลได้ทันที — ข้อมูลจะยังไม่แสดงจนกว่าแอดมินจะตรวจสอบและอนุญาต'}
            </p>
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ชื่อสถานที่ติดตั้ง *
              </label>
              <input
                type="text"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="เช่น อาคารผู้โดยสารสถานีขนส่ง..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                อำเภอ (จังหวัดชุมพร) *
              </label>
              <select
                value={districtId}
                disabled={isDistrictLocked}
                onChange={(e) => handleDistrictChange(e.target.value as DistrictId)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CHUMPHON_DISTRICTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nameTh}
                  </option>
                ))}
              </select>
              {isDistrictLocked && (
                <p className="text-[11px] text-slate-500 mt-1">
                  บัญชีของคุณได้รับสิทธิ์จัดการเฉพาะ{DISTRICT_MAP[districtId]?.nameTh ?? districtId}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ประเภทสถานที่
              </label>
              <select
                value={locationCategory}
                onChange={(e) => setLocationCategory(e.target.value as LocationCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                หน่วยงานผู้รับผิดชอบดูแล * (ห้ามใส่ชื่อบุคคล)
              </label>
              <input
                type="text"
                required
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                placeholder="เช่น เทศบาลตำบล... / มูลนิธิ..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="aed-subdistrict-select" className="block text-xs font-medium text-slate-700 mb-1">
                ตำบล (ครอบคลุม 70 ตำบล) *
              </label>
              <select
                id="aed-subdistrict-select"
                value={subdistrictId}
                onChange={(e) => handleSubdistrictChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {districtSubdistricts.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.nameTh}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                รายละเอียดจุดติดตั้ง / ที่ตั้งเพิ่มเติม
              </label>
              <input
                type="text"
                value={addressDetail}
                onChange={(e) => setAddressDetail(e.target.value)}
                placeholder="เช่น อาคารผู้ป่วยนอก ชั้น 1 (ต.ท่าตะเภา)"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Collapsible Optional Battery & Electrode Pads Expiration Dates */}
          <div className="bg-sky-50/60 border border-sky-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOptionalExpiry((prev) => !prev)}
              aria-expanded={showOptionalExpiry}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-sky-100/50 transition-colors"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Calendar className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold text-blue-950">
                  ข้อมูลเพิ่มเติม (ถ้ามี) — วันหมดอายุแบตเตอรี่และแผ่นนำไฟฟ้า
                </span>
                {batteryExpiry || padExpiry ? (
                  <span className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-100 text-emerald-800 rounded">
                    ระบุวันที่แล้ว
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">เว้นว่างได้</span>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 shrink-0 whitespace-nowrap">
                <span>{showOptionalExpiry ? 'ซ่อน' : 'ระบุวันหมดอายุ'}</span>
                {showOptionalExpiry ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
            </button>

            {showOptionalExpiry && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-sky-200/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="aed-battery-expiry" className="block text-xs font-medium text-slate-700">
                      วันหมดอายุของแบตเตอรี่
                    </label>
                    {batteryExpiry && (
                      <button
                        type="button"
                        onClick={() => setBatteryExpiry('')}
                        className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                      >
                        ล้างวันที่
                      </button>
                    )}
                  </div>
                  <input
                    id="aed-battery-expiry"
                    type="date"
                    value={batteryExpiry}
                    onChange={(e) => setBatteryExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {batteryExpiry && batteryDaysLeft !== null ? (
                    <p
                      className={`text-[11px] mt-1 font-medium ${
                        batteryDaysLeft <= 0
                          ? 'text-red-600'
                          : batteryDaysLeft <= 60
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {formatThaiDate(batteryExpiry)} ·{' '}
                      {batteryDaysLeft <= 0 ? 'หมดอายุแล้ว' : `เหลือ ${batteryDaysLeft} วัน`}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 mt-1">
                      ระบุตามฉลากแบตเตอรี่ (เว้นว่างได้หากยังไม่ทราบ)
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="aed-pad-expiry" className="block text-xs font-medium text-slate-700">
                      วันหมดอายุของแผ่นนำไฟฟ้า (Pads)
                    </label>
                    {padExpiry && (
                      <button
                        type="button"
                        onClick={() => setPadExpiry('')}
                        className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                      >
                        ล้างวันที่
                      </button>
                    )}
                  </div>
                  <input
                    id="aed-pad-expiry"
                    type="date"
                    value={padExpiry}
                    onChange={(e) => setPadExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {padExpiry && padDaysLeft !== null ? (
                    <p
                      className={`text-[11px] mt-1 font-medium ${
                        padDaysLeft <= 0
                          ? 'text-red-600'
                          : padDaysLeft <= 60
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {formatThaiDate(padExpiry)} ·{' '}
                      {padDaysLeft <= 0 ? 'หมดอายุแล้ว' : `เหลือ ${padDaysLeft} วัน`}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 mt-1">
                      ระบุตามซองแผ่นนำไฟฟ้า (เว้นว่างได้หากยังไม่ทราบ)
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Google Maps Place Search + Interactive Pin Picker (Online Google Maps or Offline 8-District SVG) & GPS Coordinates */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-slate-800 block">
                  พิกัดที่ตั้งเครื่อง AED (ค้นหา Google Maps, ดึง GPS หรือปักหมุดแผนที่)
                </span>
                <span className="text-[11px] text-slate-500">
                  {isOnline
                    ? 'พิมพ์ชื่อสถานที่เพื่อดึงพิกัดจาก Google Maps กดใช้ GPS ปัจจุบัน หรือปักหมุดบนแผนที่'
                    : 'ออฟไลน์: กดใช้ GPS ปัจจุบันจากดาวเทียม ปักหมุดแผนที่ 8 อำเภอ หรือกรอกพิกัดได้ทันที'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseCurrentGps}
                  disabled={locatingGps}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{locatingGps ? 'กำลังหาพิกัด...' : 'ใช้พิกัด GPS ปัจจุบัน'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleUseDistrictCenter}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-white border border-slate-200 hover:bg-sky-50 rounded-lg transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ใช้พิกัดกลางอำเภอ</span>
                </button>
              </div>
            </div>

            {canRenderGooglePicker ? (
              <div className="p-2.5 bg-sky-50/70 border border-sky-200 rounded-lg space-y-1.5">
                <label className="block text-[11px] font-semibold text-blue-900">
                  ค้นหาตำแหน่งจากชื่อใน Google Maps (เลือกสถานที่แล้วขึ้นพิกัดและปักหมุดให้อัตโนมัติ)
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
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
                      : 'เปิดแผนที่ปักหมุด 8 อำเภอ (ออฟไลน์)'}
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
                  แตะบนแผนที่จังหวัดชุมพรด้านล่างเพื่อย้ายหมุดพิกัดติดตั้ง (ใช้งานได้แม้ไม่มีอินเทอร์เน็ต)
                </p>
                <svg
                  viewBox="0 0 440 700"
                  onClick={handleOfflineSvgPick}
                  className="w-full h-60 rounded-lg border border-sky-200 bg-sky-100 cursor-crosshair"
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
              <p className="text-xs text-blue-900 bg-sky-50 border border-sky-200 rounded-md px-3 py-1.5">
                {gpsMessage}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">ละติจูด (Latitude)</label>
                <input
                  type="number"
                  step="0.00001"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">ลองจิจูด (Longitude)</label>
                <input
                  type="number"
                  step="0.00001"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                สถานะความพร้อมใช้งาน
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AedStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[42px]"
              >
                <option value="ready">พร้อมใช้งาน</option>
                <option value="warning">รอตรวจสอบ / ใกล้หมดอายุ</option>
                <option value="out_of_service">ชำรุด / งดใช้งาน</option>
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1">
                เวลาที่เปิดให้บริการ
              </span>
              <div
                role="radiogroup"
                aria-label="เวลาที่เปิดให้บริการ"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={is24Hours}
                  onClick={() => setIs24Hours(true)}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors min-h-[42px] cursor-pointer ${
                    is24Hours
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500/30'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>ตลอด 24 ชม.</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!is24Hours}
                  onClick={() => setIs24Hours(false)}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors min-h-[42px] cursor-pointer ${
                    !is24Hours
                      ? 'border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500/30'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>ตามเวลาทำการ</span>
                </button>
              </div>
            </div>
          </div>

          {editingDevice && status !== editingDevice.status && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-1.5">
              <label
                htmlFor="aed-status-reason"
                className="block text-xs font-semibold text-amber-950"
              >
                เหตุผลในการเปลี่ยนสถานะ (จะบันทึกไว้ในประวัติการเปลี่ยนสถานะอุปกรณ์)
              </label>
              <input
                id="aed-status-reason"
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="เช่น เปลี่ยนแบตเตอรี่ใหม่เรียบร้อย / แผ่นนำไฟฟ้าใกล้หมดอายุ / ส่งซ่อมบำรุง"
                className="w-full px-3 py-2 text-sm border border-amber-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">หมายเหตุเพิ่มเติม</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="รายละเอียดจุดติดตั้ง เช่น บริเวณโถงชั้น 1 ข้างลิฟต์"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {!editingDevice && (
            <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg space-y-2">
              <p className="text-xs text-blue-950 font-medium">
                {!isAdmin || !bypassApproval
                  ? canModify
                    ? 'การเพิ่มเครื่อง AED ใหม่จะส่งเข้าคิวรอผู้ดูแลระบบตรวจสอบและอนุมัติก่อน เมื่อแอดมินอนุมัติแล้วระบบจะเปิดใช้งานและอัปเดตฐานข้อมูล 70 ตำบลทันที'
                    : 'ข้อมูลเครื่อง AED ที่ท่านแจ้งเข้ามาจะยังไม่แสดงในระบบจนกว่าแอดมินจะตรวจสอบพิกัดและอนุญาตเปิดใช้งาน'
                  : 'โหมดผู้ดูแลระบบ: เครื่อง AED นี้จะถูกเพิ่มและเปิดใช้งานลงฐานข้อมูลทันทีโดยไม่ผ่านคิวรออนุมัติ'}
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

          {errorMsg && <p className="text-xs text-red-600 font-medium">{errorMsg}</p>}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg min-h-[40px]"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors min-h-[40px]"
            >
              {saving
                ? 'กำลังบันทึก...'
                : editingDevice
                  ? 'บันทึกการแก้ไข'
                  : isAdmin && bypassApproval
                    ? 'เพิ่มและเปิดใช้งานทันที'
                    : 'ส่งคำขอเพิ่มเครื่อง AED'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
