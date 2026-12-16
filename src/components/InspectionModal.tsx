import React, { useState } from 'react';
import { ClipboardCheck, X } from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { AedDevice, AedInspection, DistrictId, InspectionResult } from '../types/aed';
import { getTodayIso } from '../utils/formatters';

interface InspectionModalProps {
  isOpen: boolean;
  devices: AedDevice[];
  preselectedDeviceId?: string | null;
  defaultInspectorRole: string;
  allowedDistrictScope?: DistrictId | 'all';
  onClose: () => void;
  onSubmitInspection: (inspection: AedInspection) => Promise<void>;
}

export function InspectionModal({
  isOpen,
  devices,
  preselectedDeviceId,
  defaultInspectorRole,
  allowedDistrictScope = 'all',
  onClose,
  onSubmitInspection,
}: InspectionModalProps) {
  const scopedDevices = React.useMemo(
    () =>
      allowedDistrictScope === 'all'
        ? devices
        : devices.filter((d) => d.districtId === allowedDistrictScope),
    [devices, allowedDistrictScope]
  );

  const initialDeviceId = preselectedDeviceId || scopedDevices[0]?.id || '';
  const [deviceId, setDeviceId] = useState(initialDeviceId);
  const [inspectedAt, setInspectedAt] = useState(getTodayIso());
  const [inspectorRole, setInspectorRole] = useState(defaultInspectorRole);
  const [batteryOk, setBatteryOk] = useState(true);
  const [padsOk, setPadsOk] = useState(true);
  const [statusLightOk, setStatusLightOk] = useState(true);
  const [cabinetAlarmOk, setCabinetAlarmOk] = useState(true);
  const [result, setResult] = useState<InspectionResult>('normal');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const wasOpenRef = React.useRef(false);
  const prevPreselectedRef = React.useRef<string | null | undefined>(undefined);

  React.useEffect(() => {
    const shouldInit =
      isOpen && (!wasOpenRef.current || prevPreselectedRef.current !== preselectedDeviceId);
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      prevPreselectedRef.current = undefined;
      return;
    }
    if (!shouldInit) return;
    prevPreselectedRef.current = preselectedDeviceId;

    setErrorMsg('');
    setDeviceId(preselectedDeviceId || scopedDevices[0]?.id || '');
    setInspectedAt(getTodayIso());
    setInspectorRole(defaultInspectorRole);
    setBatteryOk(true);
    setPadsOk(true);
    setStatusLightOk(true);
    setCabinetAlarmOk(true);
    setResult('normal');
    setNotes('');
  }, [isOpen, preselectedDeviceId, scopedDevices, defaultInspectorRole]);

  if (!isOpen) return null;

  const selectedDevice = devices.find((d) => d.id === deviceId);

  const handleToggleCheck = (
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    nextVal: boolean,
    otherValues: boolean[]
  ) => {
    setter(nextVal);
    const allOk = nextVal && otherValues.every(Boolean);
    if (!nextVal && result === 'normal') {
      setResult('needs_attention');
    } else if (allOk) {
      setResult('normal');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDevice) return;

    setErrorMsg('');
    setSubmitting(true);
    try {
      const inspection: AedInspection = {
        id: `insp-${Date.now()}`,
        deviceId: selectedDevice.id,
        assetCode: selectedDevice.assetCode,
        deviceLocation: selectedDevice.locationName,
        districtId: selectedDevice.districtId,
        inspectedAt,
        inspectorRole: inspectorRole.trim() || 'เจ้าหน้าที่ประจำหน่วยงาน',
        batteryOk,
        padsOk,
        statusLightOk,
        cabinetAlarmOk,
        result,
        notes: notes.trim() || 'ตรวจเช็กตามรอบปกติ',
      };
      await onSubmitInspection(inspection);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'ไม่สามารถบันทึกผลการตรวจสอบได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div
        className="bg-white border border-slate-200 rounded-xl shadow-lg w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inspection-modal-title"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-sky-50/50">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-blue-700" aria-hidden="true" />
            <h2 id="inspection-modal-title" className="text-base font-bold text-slate-900">
              บันทึกผลการตรวจสอบเครื่อง AED
            </h2>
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              เลือกเครื่อง AED ที่ตรวจสอบ
            </label>
            {scopedDevices.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg">
                ยังไม่มีเครื่อง AED ในพื้นที่รับผิดชอบของคุณ — กรุณาลงทะเบียนเครื่อง AED ก่อนบันทึกผลตรวจ
              </div>
            ) : (
              <select
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {scopedDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.locationName} ({DISTRICT_MAP[d.districtId]?.nameTh ?? d.districtId})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                วันที่ตรวจสอบ
              </label>
              <input
                type="date"
                required
                value={inspectedAt}
                onChange={(e) => setInspectedAt(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ตำแหน่ง/หน่วยงานผู้ตรวจ (ห้ามระบุชื่อบุคคล)
              </label>
              <input
                type="text"
                required
                value={inspectorRole}
                onChange={(e) => setInspectorRole(e.target.value)}
                placeholder="เช่น เจ้าหน้าที่กลุ่มงานฉุกเฉิน"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">รายการตรวจเช็กความพร้อม</p>
            <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={batteryOk}
                onChange={(e) =>
                  handleToggleCheck(setBatteryOk, e.target.checked, [
                    padsOk,
                    statusLightOk,
                    cabinetAlarmOk,
                  ])
                }
                className="w-4 h-4 text-blue-700 rounded border-slate-300"
              />
              <span>แบตเตอรี่มีประจุเพียงพอ และยังไม่หมดอายุ</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={padsOk}
                onChange={(e) =>
                  handleToggleCheck(setPadsOk, e.target.checked, [
                    batteryOk,
                    statusLightOk,
                    cabinetAlarmOk,
                  ])
                }
                className="w-4 h-4 text-blue-700 rounded border-slate-300"
              />
              <span>แผ่นนำไฟฟ้า (Pads) อยู่ในบรรจุภัณฑ์ปิดสนิทและไม่หมดอายุ</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={statusLightOk}
                onChange={(e) =>
                  handleToggleCheck(setStatusLightOk, e.target.checked, [
                    batteryOk,
                    padsOk,
                    cabinetAlarmOk,
                  ])
                }
                className="w-4 h-4 text-blue-700 rounded border-slate-300"
              />
              <span>ไฟสถานะเครื่อง (Status Indicator) แสดงผลปกติ</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={cabinetAlarmOk}
                onChange={(e) =>
                  handleToggleCheck(setCabinetAlarmOk, e.target.checked, [
                    batteryOk,
                    padsOk,
                    statusLightOk,
                  ])
                }
                className="w-4 h-4 text-blue-700 rounded border-slate-300"
              />
              <span>ตู้เก็บเครื่อง AED และสัญญาณแจ้งเตือนเปิดตู้ทำงานปกติ</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              สรุปผลการตรวจสอบ (จะอัปเดตสถานะเครื่องในทะเบียนอัตโนมัติ)
            </label>
            <select
              value={result}
              onChange={(e) => setResult(e.target.value as InspectionResult)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="normal">ปกติ — เครื่องพร้อมใช้งาน</option>
              <option value="needs_attention">พบข้อสังเกต — รอตรวจสอบ / ใกล้หมดอายุ</option>
              <option value="failed">ไม่พร้อมใช้งาน — ชำรุด / งดใช้งานชั่วคราว</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              บันทึกเพิ่มเติม / การดำเนินการแก้ไข
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ระบุรายละเอียดผลการตรวจ หรืออุปกรณ์ที่ต้องจัดหาทดแทน"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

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
              disabled={submitting || !selectedDevice}
              className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors min-h-[40px]"
            >
              {submitting ? 'กำลังบันทึก...' : 'บันทึกผลการตรวจสอบ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
