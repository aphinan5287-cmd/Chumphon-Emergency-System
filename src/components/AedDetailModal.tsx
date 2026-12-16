import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  Clock,
  ExternalLink,
  History,
  MapPin,
  Navigation,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { ApiAedRepository } from '../services/aedRepository';
import { AedDevice, AedInspection, AedStatusHistoryEntry, DistrictId } from '../types/aed';
import { daysUntil, formatThaiDate, formatThaiDateTime } from '../utils/formatters';
import { AedStatusIndicator, InspectionResultIndicator } from './StatusText';

interface AedDetailModalProps {
  device: AedDevice | null;
  inspections: AedInspection[];
  repository: ApiAedRepository;
  canModify: boolean;
  isAdmin: boolean;
  userDistrictScope?: DistrictId | 'all';
  onClose: () => void;
  onEdit: (device: AedDevice) => void;
  onDelete: (device: AedDevice) => void;
  onLogInspection: (deviceId: string) => void;
  onViewOnMap?: (device: AedDevice) => void;
  onReportIssue: (device: AedDevice) => void;
  onTrackNavigation?: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  create_device: 'ลงทะเบียนใหม่',
  edit_device: 'แก้ไขข้อมูลอุปกรณ์',
  inspection: 'ผลตรวจเช็ก',
  import_google_maps: 'นำเข้าจาก Google Maps',
  restore_backup: 'กู้คืนชุดสำรอง',
  reset_sample: 'คืนค่าข้อมูลตัวอย่าง',
};

export function AedDetailModal({
  device,
  inspections,
  repository,
  canModify,
  isAdmin,
  userDistrictScope = 'all',
  onClose,
  onEdit,
  onDelete,
  onLogInspection,
  onViewOnMap,
  onReportIssue,
  onTrackNavigation,
}: AedDetailModalProps) {
  const isOnline = useOnlineStatus();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusHistory, setStatusHistory] = useState<AedStatusHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    if (!device?.id) {
      setStatusHistory([]);
      return;
    }
    let active = true;
    setLoadingHistory(true);
    repository
      .getStatusHistory(device.id, 100)
      .then((rows) => {
        if (active) setStatusHistory(rows);
      })
      .catch(() => {
        if (active) setStatusHistory([]);
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [device?.id, device?.updatedAt, repository]);

  if (!device) return null;

  const districtName = DISTRICT_MAP[device.districtId]?.nameTh ?? device.districtId;
  const deviceLogs = inspections.filter((i) => i.deviceId === device.id);
  const batteryDays = daysUntil(device.batteryExpiry);
  const padDays = daysUntil(device.padExpiry);
  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${device.lat},${device.lng}&travelmode=driving`;
  const offlineGeoUrl = `geo:${device.lat},${device.lng}?q=${device.lat},${device.lng}(${encodeURIComponent(device.locationName)})`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div
        className="bg-white border border-slate-200 rounded-xl shadow-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-modal-title"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-sky-50/50">
          <div className="min-w-0">
            <p className="text-xs font-medium text-blue-800 mb-1">
              {device.locationCategory} · {districtName}
            </p>
            <h2 id="detail-modal-title" className="text-base sm:text-lg font-bold text-slate-900">
              {device.locationName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {/* Status & District Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <AedStatusIndicator status={device.status} />
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span>{districtName}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                {device.is24Hours ? 'เข้าถึงได้ 24 ชั่วโมง' : 'ตามเวลาทำการหน่วยงาน'}
              </span>
            </div>
          </div>

          {/* Specifications Grid */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">หน่วยงานผู้รับผิดชอบ</dt>
              <dd className="font-medium text-slate-900">{device.agencyName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">ประเภทสถานที่</dt>
              <dd className="text-slate-800">{device.locationCategory}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">จุดติดตั้ง / ที่ตั้ง</dt>
              <dd className="text-slate-800 break-words">{device.addressDetail || districtName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">วันหมดอายุแบตเตอรี่</dt>
              {device.batteryExpiry < '2090-01-01' ? (
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatThaiDate(device.batteryExpiry)}{' '}
                  <span
                    className={`text-xs font-sans ${
                      batteryDays <= 0
                        ? 'text-red-600 font-semibold'
                        : batteryDays <= 60
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-500'
                    }`}
                  >
                    ({batteryDays <= 0 ? 'หมดอายุแล้ว' : `อีก ${batteryDays} วัน`})
                  </span>
                </dd>
              ) : (
                <dd className="text-slate-400 text-xs">ยังไม่ระบุวันหมดอายุ</dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">วันหมดอายุแผ่นนำไฟฟ้า</dt>
              {device.padExpiry < '2090-01-01' ? (
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatThaiDate(device.padExpiry)}{' '}
                  <span
                    className={`text-xs font-sans ${
                      padDays <= 0
                        ? 'text-red-600 font-semibold'
                        : padDays <= 60
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-500'
                    }`}
                  >
                    ({padDays <= 0 ? 'หมดอายุแล้ว' : `อีก ${padDays} วัน`})
                  </span>
                </dd>
              ) : (
                <dd className="text-slate-400 text-xs">ยังไม่ระบุวันหมดอายุ</dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">พิกัดตำแหน่ง GPS</dt>
              <dd className="font-mono tabular-nums text-slate-800">
                {device.lat.toFixed(4)}, {device.lng.toFixed(4)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 mb-0.5">ตรวจสอบครั้งล่าสุด</dt>
              <dd className="font-mono tabular-nums text-slate-800">
                {formatThaiDate(device.lastInspectionDate)}
              </dd>
            </div>
          </dl>

          {device.notes && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-xs font-medium text-slate-500 mb-1">หมายเหตุจุดติดตั้ง</p>
              <p className="text-sm text-slate-800">{device.notes}</p>
            </div>
          )}

          {/* Device Status Change History */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <History className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">
                ประวัติการเปลี่ยนสถานะเครื่อง ({statusHistory.length} รายการ)
              </h3>
            </div>
            {loadingHistory ? (
              <p className="text-xs text-slate-500 py-4 text-center border border-slate-200 rounded-lg">
                กำลังโหลดประวัติการเปลี่ยนสถานะ...
              </p>
            ) : statusHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center border border-slate-200 rounded-lg">
                ยังไม่มีประวัติการเปลี่ยนสถานะที่บันทึกไว้
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg max-h-56 overflow-y-auto">
                {statusHistory.map((item) => (
                  <div key={item.id} className="p-3.5 space-y-1.5 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {item.previousStatus ? (
                          <>
                            <AedStatusIndicator status={item.previousStatus} compact />
                            <span className="text-slate-400 font-bold" aria-hidden="true">
                              →
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-500">เริ่มต้น:</span>
                        )}
                        <AedStatusIndicator status={item.newStatus} compact />
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-sky-50 text-blue-800 border border-sky-200 rounded">
                          {SOURCE_LABELS[item.changeSource] || item.changeSource}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {formatThaiDateTime(item.changedAt)}
                      </span>
                    </div>
                    {item.reason && (
                      <p className="text-xs text-slate-700">{item.reason}</p>
                    )}
                    <p className="text-[11px] text-slate-500">โดย: {item.changedByRole}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Device Inspection History */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              ประวัติการตรวจสอบของเครื่องนี้ ({deviceLogs.length} ครั้ง)
            </h3>
            {deviceLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center border border-slate-200 rounded-lg">
                ยังไม่มีประวัติการตรวจสอบที่บันทึกไว้
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {deviceLogs.map((log) => (
                  <div key={log.id} className="p-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono tabular-nums text-slate-600">
                        {formatThaiDate(log.inspectedAt)} · {log.inspectorRole}
                      </span>
                      <InspectionResultIndicator result={log.result} />
                    </div>
                    <p className="text-xs text-slate-700">{log.notes}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={isOnline ? googleMapsUrl : offlineGeoUrl}
              target={isOnline ? '_blank' : undefined}
              rel={isOnline ? 'noopener noreferrer' : undefined}
              onClick={onTrackNavigation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-700 hover:to-sky-700 rounded-lg transition-colors min-h-[40px] whitespace-nowrap"
            >
              <Navigation className="w-4 h-4" aria-hidden="true" />
              <span>{isOnline ? 'นำทาง Google Maps' : 'เปิดแผนที่ออฟไลน์ (GPS)'}</span>
              {isOnline && <ExternalLink className="w-3.5 h-3.5 opacity-85" aria-hidden="true" />}
            </a>

            {onViewOnMap && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewOnMap(device);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-blue-800 bg-white border border-slate-200 hover:bg-sky-50 rounded-lg transition-colors min-h-[40px]"
              >
                <MapPin className="w-4 h-4" aria-hidden="true" />
                <span>ดูตำแหน่งบนแผนที่</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onReportIssue(device);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors min-h-[40px]"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
              <span>แจ้งปัญหาตู้ AED</span>
            </button>

            {isAdmin &&
              (confirmDelete ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDelete(device);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors min-h-[40px]"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    <span>ยืนยันลบถาวร</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg min-h-[40px]"
                  >
                    ยกเลิก
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors min-h-[40px]"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>ลบเครื่อง AED</span>
                </button>
              ))}
          </div>

          <div className="flex items-center gap-2">
            {canModify &&
              (isAdmin || userDistrictScope === 'all' || userDistrictScope === device.districtId) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(device);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors min-h-[40px]"
                >
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                  <span>แก้ไขข้อมูล</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogInspection(device.id);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors min-h-[40px]"
                >
                  <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                  <span>บันทึกผลตรวจ</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
