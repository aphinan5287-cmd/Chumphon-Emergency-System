import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Send, ShieldCheck, X } from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { AedDevice, IssueReportType } from '../types/aed';

interface ReportIssueModalProps {
  device: AedDevice | null;
  onClose: () => void;
  onSubmitReport: (payload: {
    deviceId: string;
    issueType: IssueReportType;
    description: string;
    reporterNote?: string;
  }) => Promise<{ id: string }>;
}

const ISSUE_TYPE_OPTIONS: { value: IssueReportType; label: string; hint: string }[] = [
  {
    value: 'cabinet_damaged',
    label: 'ตู้ชำรุด / เปิดตู้ไม่ได้ / สัญญาณเตือนดัง',
    hint: 'ประตูกระจกแตก กลอนติด ขัดข้อง หรือเสียงเตือนดังผิดปกติ',
  },
  {
    value: 'power_or_pad_issue',
    label: 'ไฟสถานะเครื่องผิดปกติ / แบตเตอรี่หรือแผ่นนำไฟฟ้ามีปัญหา',
    hint: 'ไฟเครื่องแสดงสีแดง/กะพริบ หรือพบอุปกรณ์ประกอบชำรุด/หมดอายุ',
  },
  {
    value: 'device_missing',
    label: 'ไม่พบเครื่อง AED ในจุดติดตั้ง',
    hint: 'เปิดตู้หรือตรวจสอบจุดติดตั้งแล้วไม่พบเครื่องอยู่ภายใน',
  },
  {
    value: 'location_incorrect',
    label: 'ข้อมูลตำแหน่ง / จุดสังเกตคลาดเคลื่อน',
    hint: 'พิกัดแผนที่ ชื่อจุดติดตั้ง หรือเวลาทำการไม่ตรงกับหน้างานจริง',
  },
  {
    value: 'other',
    label: 'ปัญหาอื่น ๆ',
    hint: 'รายละเอียดความผิดปกติอื่นที่ต้องการแจ้งเจ้าหน้าที่พื้นที่ตรวจสอบ',
  },
];

export function ReportIssueModal({
  device,
  onClose,
  onSubmitReport,
}: ReportIssueModalProps) {
  const [issueType, setIssueType] = useState<IssueReportType>('cabinet_damaged');
  const [description, setDescription] = useState('');
  const [reporterNote, setReporterNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedRefId, setSubmittedRefId] = useState<string | null>(null);

  useEffect(() => {
    setIssueType('cabinet_damaged');
    setDescription('');
    setReporterNote('');
    setSubmitting(false);
    setErrorMsg('');
    setSubmittedRefId(null);
  }, [device?.id]);

  if (!device) return null;

  const districtName = DISTRICT_MAP[device.districtId]?.nameTh ?? device.districtId;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedDesc = description.trim();
    if (trimmedDesc.length < 5) {
      setErrorMsg('กรุณาระบุรายละเอียดปัญหาที่พบอย่างน้อย 5 ตัวอักษร');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSubmitReport({
        deviceId: device.id,
        issueType,
        description: trimmedDesc,
        reporterNote: reporterNote.trim() || undefined,
      });
      setSubmittedRefId(res.id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'ไม่สามารถส่งรายงานปัญหาได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div
        className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-issue-modal-title"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-amber-50/70">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="report-issue-modal-title" className="text-base font-bold text-slate-900">
                แจ้งปัญหาตู้ / เครื่อง AED
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 leading-snug break-words">
                <span>{device.locationName}</span>
                {' · '}
                <span>{districtName}</span>
              </p>
            </div>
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

        {submittedRefId ? (
          <div className="p-6 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-slate-900">
                ส่งเรื่องแจ้งปัญหาเข้ากล่องรอตรวจสอบแล้ว
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                ข้อมูลถูกส่งไปยังเจ้าหน้าที่ผู้รับผิดชอบพื้นที่{districtName}เพื่อตรวจสอบหน้างานเรียบร้อยแล้ว
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 space-y-1">
              <p>
                รหัสอ้างอิงเรื่อง:{' '}
                <strong className="font-mono text-blue-800">{submittedRefId}</strong>
              </p>
              <p>
                สถานะปัจจุบัน: <strong className="text-amber-700">รอเจ้าหน้าที่ตรวจสอบ</strong>
              </p>
            </div>
            <p className="text-[11px] text-slate-500">
              หมายเหตุ: ข้อมูลพิกัดและสถานะอุปกรณ์จริงในระบบสาธารณะจะยังคงเดิมจนกว่าเจ้าหน้าที่จะตรวจสอบและยืนยัน
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
            <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 flex items-start gap-2.5 text-xs text-blue-950 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                ประชาชนสามารถแจ้งปัญหาได้โดยไม่ต้องเข้าสู่ระบบ โดยรายการจะถูกส่งเข้า
                <strong>กล่องรอเจ้าหน้าที่ตรวจสอบ</strong>
                และจะยังไม่เปลี่ยนแปลงพิกัดหรือสถานะเครื่องจริงจนกว่าเจ้าหน้าที่จะตรวจสอบ
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                1. เลือกประเภทปัญหาที่พบ <span className="text-rose-600">*</span>
              </label>
              <div className="space-y-1.5">
                {ISSUE_TYPE_OPTIONS.map((opt) => {
                  const selected = issueType === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        selected
                          ? 'border-amber-400 bg-amber-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="issueType"
                        value={opt.value}
                        checked={selected}
                        onChange={() => setIssueType(opt.value)}
                        className="mt-0.5 text-amber-600 focus:ring-amber-500"
                      />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900">{opt.label}</p>
                        <p className="text-[11px] text-slate-500">{opt.hint}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="issue-description"
                  className="block text-xs font-bold text-slate-800"
                >
                  2. รายละเอียดปัญหาที่พบ <span className="text-rose-600">*</span>
                </label>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {description.trim().length}/600
                </span>
              </div>
              <textarea
                id="issue-description"
                rows={3}
                maxLength={600}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="เช่น ตู้เก็บเครื่องหน้าอาคารล็อกติดเปิดไม่ออก หรือไฟสถานะเครื่องกะพริบสีแดง..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="issue-reporter-note"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                ข้อมูลเพิ่มเติม / ช่องทางติดต่อกลับ (ไม่บังคับ)
              </label>
              <input
                id="issue-reporter-note"
                type="text"
                maxLength={160}
                value={reporterNote}
                onChange={(e) => setReporterNote(e.target.value)}
                placeholder="เช่น อาสาสมัครกู้ภัย / เบอร์โทรศัพท์สำหรับสอบถามจุดติดตั้งเพิ่มเติม"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700 flex items-center gap-2"
              >
                <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[40px]"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg min-h-[40px]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'กำลังส่งเรื่อง...' : 'ส่งแจ้งปัญหาตู้ AED'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
