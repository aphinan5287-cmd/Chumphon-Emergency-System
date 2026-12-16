import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  Inbox,
  Lock,
  Pencil,
  Printer,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { CHUMPHON_DISTRICTS, DISTRICT_MAP } from '../data/chumphonDistricts';
import { SUBDISTRICT_MAP } from '../data/chumphonSubdistricts';
import { ApiAedRepository } from '../services/aedRepository';
import {
  AdminAlertSettings,
  AedDevice,
  AedInspection,
  AedIssueReport,
  AlertsSummary,
  AlertThresholds,
  DistrictId,
  EmsStation,
  InspectionResult,
  IssueReportReviewStatus,
  IssueReportType,
  PendingAedSubmission,
  PendingEmsSubmission,
  RegistrySection,
} from '../types/aed';
import type { SubdistrictCoverageReport } from '../utils/aedCoverageAnalysis';
import { exportCoveragePriorityToExcel } from '../utils/excelExport';
import { daysSince, daysUntil, formatThaiDate, formatThaiDateTime } from '../utils/formatters';
import { CoveragePrioritySection } from './CoveragePrioritySection';
import { InspectionResultIndicator } from './StatusText';

interface RegistryViewProps {
  devices: AedDevice[];
  inspections: AedInspection[];
  emsStations: EmsStation[];
  initialDistrictFilter: DistrictId | 'all';
  initialSection?: RegistrySection;
  sectionNonce?: number;
  canModify: boolean;
  canViewEms: boolean;
  isAdmin: boolean;
  userDistrictScope: DistrictId | 'all';
  alertThresholds: AlertThresholds;
  repository: ApiAedRepository;
  onDistrictFilterChange: (district: DistrictId | 'all') => void;
  onEditDevice: (device: AedDevice) => void;
  onDeleteDevice: (device: AedDevice) => void;
  onViewDevice: (device: AedDevice) => void;
  onLogInspection: (deviceId?: string) => void;
  onViewOnMap: (device: AedDevice) => void;
  onViewSubdistrictOnMap?: (report: SubdistrictCoverageReport) => void;
  onReportIssue: (device: AedDevice) => void;
  onEditEmsStation: (station: EmsStation) => void;
  onDeleteEmsStation: (station: EmsStation) => void;
  onExportDevicesExcel: (list: AedDevice[]) => void;
  onExportInspectionsExcel: (logs: AedInspection[]) => void;
  onExportEmsExcel: (stations: EmsStation[]) => void;
  onExportAllExcel: (params: {
    devices: AedDevice[];
    inspections: AedInspection[];
    emsStations: EmsStation[];
  }) => void;
  onThresholdsUpdated: () => Promise<void>;
  onShowToast: (message: string, type?: 'success' | 'info') => void;
}

const ISSUE_TYPE_LABELS: Record<IssueReportType, string> = {
  cabinet_damaged: 'ตู้ชำรุด / เปิดไม่ได้ / เสียงเตือนดัง',
  power_or_pad_issue: 'ไฟสถานะ / แบตฯ / แผ่นนำไฟฟ้ามีปัญหา',
  device_missing: 'ไม่พบเครื่องในจุดติดตั้ง',
  location_incorrect: 'ข้อมูลตำแหน่ง / จุดสังเกตคลาดเคลื่อน',
  other: 'ปัญหาอื่น ๆ',
};

const REVIEW_STATUS_META: Record<
  IssueReportReviewStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'รอเจ้าหน้าที่ตรวจสอบ',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  reviewed: {
    label: 'กำลังตรวจสอบ',
    badgeClass: 'bg-sky-50 text-blue-900 border-sky-200',
  },
  resolved: {
    label: 'ดำเนินการแก้ไขแล้ว',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  dismissed: {
    label: 'ปิดเรื่อง / ไม่พบปัญหา',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export function RegistryView({
  devices,
  inspections,
  emsStations,
  initialDistrictFilter,
  initialSection = 'all',
  sectionNonce = 0,
  canModify,
  canViewEms,
  isAdmin,
  userDistrictScope,
  alertThresholds,
  repository,
  onDistrictFilterChange,
  onEditDevice,
  onViewDevice,
  onLogInspection,
  onViewOnMap,
  onViewSubdistrictOnMap,
  onExportDevicesExcel,
  onExportInspectionsExcel,
  onExportEmsExcel,
  onExportAllExcel,
  onThresholdsUpdated,
  onShowToast,
}: RegistryViewProps) {
  const [activeSection, setActiveSection] = useState<RegistrySection>(initialSection);
  const [resultFilter, setResultFilter] = useState<InspectionResult | 'all'>('all');
  const [copiedLineText, setCopiedLineText] = useState(false);

  // Admin alert settings state
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [adminSettings, setAdminSettings] = useState<AdminAlertSettings | null>(null);
  const [expiryDaysInput, setExpiryDaysInput] = useState(alertThresholds.expiryWarningDays);
  const [overdueDaysInput, setOverdueDaysInput] = useState(alertThresholds.inspectionOverdueDays);
  const [webhookEnabledInput, setWebhookEnabledInput] = useState(false);
  const [webhookUrlInput, setWebhookUrlInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [dispatchingWebhook, setDispatchingWebhook] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  // Staff citizen issue inbox & pending AED / EMS approval status state
  const [issueReports, setIssueReports] = useState<AedIssueReport[]>([]);
  const [pendingAedSubmissions, setPendingAedSubmissions] = useState<PendingAedSubmission[]>([]);
  const [pendingEmsSubmissions, setPendingEmsSubmissions] = useState<PendingEmsSubmission[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [issuesError, setIssuesError] = useState('');
  const [issueFilter, setIssueFilter] = useState<IssueReportReviewStatus | 'all'>('all');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [updatingIssueId, setUpdatingIssueId] = useState<string | null>(null);
  const [issuesExpandedInAll, setIssuesExpandedInAll] = useState(false);

  useEffect(() => {
    if (initialSection === 'devices' || initialSection === 'ems') {
      setActiveSection('all');
    } else {
      setActiveSection(initialSection);
    }
  }, [initialSection, sectionNonce]);

  useEffect(() => {
    if ((activeSection === 'ems' && !canViewEms) || (activeSection === 'issues' && !canModify)) {
      setActiveSection('all');
    } else if (activeSection === 'devices' || activeSection === 'ems') {
      setActiveSection('all');
    }
  }, [activeSection, canViewEms, canModify]);

  const loadIssueReports = useCallback(async () => {
    if (!canModify) {
      setIssueReports([]);
      setPendingAedSubmissions([]);
      setPendingEmsSubmissions([]);
      return;
    }
    setLoadingIssues(true);
    setIssuesError('');
    try {
      const [list, pendingList, pendingEmsList] = await Promise.all([
        repository.getIssueReports(),
        repository.getPendingAedSubmissions().catch(() => [] as PendingAedSubmission[]),
        repository.getPendingEmsSubmissions().catch(() => [] as PendingEmsSubmission[]),
      ]);
      setIssueReports(list);
      setPendingAedSubmissions(pendingList);
      setPendingEmsSubmissions(pendingEmsList);
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const item of list) {
          if (next[item.id] === undefined) {
            next[item.id] = item.resolutionNote;
          }
        }
        return next;
      });
    } catch (err) {
      setIssuesError(
        err instanceof Error ? err.message : 'ไม่สามารถโหลดกล่องรับแจ้งปัญหาตู้ AED ได้'
      );
    } finally {
      setLoadingIssues(false);
    }
  }, [canModify, repository]);

  useEffect(() => {
    void loadIssueReports();
  }, [loadIssueReports, devices.length, emsStations.length]);

  const pendingAedsWaiting = useMemo(
    () => pendingAedSubmissions.filter((item) => item.approvalStatus === 'pending'),
    [pendingAedSubmissions]
  );

  const pendingEmsWaiting = useMemo(
    () => pendingEmsSubmissions.filter((item) => item.approvalStatus === 'pending'),
    [pendingEmsSubmissions]
  );

  const pendingIssueCount = useMemo(
    () => issueReports.filter((r) => r.reviewStatus === 'pending').length,
    [issueReports]
  );

  useEffect(() => {
    if (pendingIssueCount > 0) {
      setIssuesExpandedInAll(true);
    }
  }, [pendingIssueCount]);

  useEffect(() => {
    setExpiryDaysInput(alertThresholds.expiryWarningDays);
    setOverdueDaysInput(alertThresholds.inspectionOverdueDays);
  }, [alertThresholds]);

  useEffect(() => {
    if (!isAdmin || !showSettingsPanel) return;
    let active = true;
    repository
      .getAdminAlertSettings()
      .then((s) => {
        if (!active) return;
        setAdminSettings(s);
        setExpiryDaysInput(s.expiryWarningDays);
        setOverdueDaysInput(s.inspectionOverdueDays);
        setWebhookEnabledInput(s.webhookEnabled);
      })
      .catch(() => {
        // Silent fallback
      });
    return () => {
      active = false;
    };
  }, [isAdmin, showSettingsPanel, repository]);

  const deviceById = useMemo(() => {
    const map = new Map<string, AedDevice>();
    for (const d of devices) map.set(d.id, d);
    return map;
  }, [devices]);

  const districtScopedDevices = useMemo(() => {
    if (initialDistrictFilter === 'all') return devices;
    return devices.filter((d) => d.districtId === initialDistrictFilter);
  }, [devices, initialDistrictFilter]);

  // Unified alert computation across devices (avoids duplicating a second flagged-device table)
  const alertSummary = useMemo((): AlertsSummary => {
    const items: AlertsSummary['items'] = [];
    let outOfServiceCount = 0;
    let expiringCount = 0;
    let overdueInspectionCount = 0;

    for (const d of districtScopedDevices) {
      const batDays = daysUntil(d.batteryExpiry);
      const padDays = daysUntil(d.padExpiry);
      const sinceInspection = daysSince(d.lastInspectionDate);
      const reasons: AlertsSummary['items'][number]['reasons'] = [];

      if (d.status === 'out_of_service') {
        reasons.push('out_of_service');
        outOfServiceCount++;
      } else if (d.status === 'warning') {
        reasons.push('warning_status');
      }
      if (batDays <= alertThresholds.expiryWarningDays) {
        reasons.push('battery_expiring');
      }
      if (padDays <= alertThresholds.expiryWarningDays) {
        reasons.push('pad_expiring');
      }
      if (
        batDays <= alertThresholds.expiryWarningDays ||
        padDays <= alertThresholds.expiryWarningDays
      ) {
        expiringCount++;
      }
      if (sinceInspection >= alertThresholds.inspectionOverdueDays) {
        reasons.push('inspection_overdue');
        overdueInspectionCount++;
      }

      if (reasons.length > 0) {
        items.push({
          id: d.id,
          assetCode: d.assetCode,
          locationName: d.locationName,
          districtId: d.districtId,
          agencyName: d.agencyName,
          status: d.status,
          batteryExpiry: d.batteryExpiry,
          padExpiry: d.padExpiry,
          lastInspectionDate: d.lastInspectionDate,
          batteryDaysLeft: batDays,
          padDaysLeft: padDays,
          daysSinceInspection: sinceInspection,
          reasons,
        });
      }
    }

    return {
      thresholds: alertThresholds,
      totalAlertDevices: items.length,
      outOfServiceCount,
      expiringCount,
      overdueInspectionCount,
      items,
    };
  }, [districtScopedDevices, alertThresholds]);

  const alertItemByDeviceId = useMemo(() => {
    const map = new Map<string, AlertsSummary['items'][number]>();
    for (const item of alertSummary.items) {
      map.set(item.id, item);
    }
    return map;
  }, [alertSummary.items]);

  const statusCounts = useMemo(() => {
    let ready = 0;
    let ready24h = 0;
    let warning = 0;
    let out = 0;
    for (const d of districtScopedDevices) {
      if (d.status === 'ready') {
        ready++;
        if (d.is24Hours) ready24h++;
      } else if (d.status === 'warning') {
        warning++;
      } else {
        out++;
      }
    }
    return { ready, ready24h, warning, out };
  }, [districtScopedDevices]);

  const filteredDevices = districtScopedDevices;

  const districtSummary = useMemo(() => {
    return CHUMPHON_DISTRICTS.map((dist) => {
      const list = devices.filter((d) => d.districtId === dist.id);
      const ready = list.filter((d) => d.status === 'ready').length;
      const warning = list.filter((d) => d.status === 'warning').length;
      const out = list.filter((d) => d.status === 'out_of_service').length;
      const pct = list.length > 0 ? Math.round((ready / list.length) * 100) : 0;
      const logsCount = inspections.filter((i) => i.districtId === dist.id).length;
      return {
        district: dist,
        total: list.length,
        ready,
        warning,
        out,
        pct,
        logsCount,
      };
    });
  }, [devices, inspections]);

  const filteredLogs = useMemo(() => {
    return inspections.filter((log) => {
      if (initialDistrictFilter !== 'all' && log.districtId !== initialDistrictFilter) return false;
      if (resultFilter !== 'all' && log.result !== resultFilter) return false;
      return true;
    });
  }, [inspections, initialDistrictFilter, resultFilter]);

  const districtScopedEms = useMemo(() => {
    if (!canViewEms) return [];
    if (initialDistrictFilter === 'all') return emsStations;
    return emsStations.filter((s) => s.districtId === initialDistrictFilter);
  }, [canViewEms, emsStations, initialDistrictFilter]);

  const filteredEmsStations = districtScopedEms;

  const emsReadyCount = useMemo(
    () => districtScopedEms.filter((s) => s.status === 'ready').length,
    [districtScopedEms]
  );

  const emsWithAedCount = useMemo(
    () => districtScopedEms.filter((s) => s.hasAed).length,
    [districtScopedEms]
  );

  const emsLevelCounts = useMemo(() => {
    const counts = { ALS: 0, BLS: 0, FR: 0, BOAT: 0 };
    for (const s of districtScopedEms) {
      counts[s.unitLevel] = (counts[s.unitLevel] || 0) + 1;
    }
    return counts;
  }, [districtScopedEms]);

  const filteredIssueReports = useMemo(() => {
    if (issueFilter === 'all') return issueReports;
    return issueReports.filter((r) => r.reviewStatus === issueFilter);
  }, [issueReports, issueFilter]);

  const handleUpdateIssueStatus = async (
    report: AedIssueReport,
    nextStatus: IssueReportReviewStatus
  ) => {
    setUpdatingIssueId(report.id);
    try {
      const draftNote = (noteDrafts[report.id] ?? report.resolutionNote).trim();
      const updated = await repository.updateIssueReportStatus(report.id, {
        reviewStatus: nextStatus,
        resolutionNote: draftNote,
      });
      setIssueReports((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setNoteDrafts((prev) => ({ ...prev, [updated.id]: updated.resolutionNote }));
      onShowToast(
        `อัปเดตเรื่อง "${updated.deviceLocation}" เป็น "${REVIEW_STATUS_META[updated.reviewStatus].label}" แล้ว`
      );
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสถานะเรื่องแจ้งปัญหาได้',
        'info'
      );
    } finally {
      setUpdatingIssueId(null);
    }
  };

  const handleCopyLineAlert = async () => {
    const scopeText =
      initialDistrictFilter === 'all'
        ? 'จังหวัดชุมพร'
        : DISTRICT_MAP[initialDistrictFilter]?.nameTh ?? initialDistrictFilter;
    const lines: string[] = [
      `[CHUMPHON SMART AED] สรุปแจ้งเตือนความพร้อมเครื่อง AED (${scopeText})`,
      `- เครื่องชำรุด/งดใช้: ${alertSummary.outOfServiceCount} เครื่อง`,
      `- แบตฯ/แผ่นนำไฟฟ้าใกล้หมดอายุ (≤ ${alertThresholds.expiryWarningDays} วัน): ${alertSummary.expiringCount} เครื่อง`,
      `- เกินรอบตรวจเช็ก (≥ ${alertThresholds.inspectionOverdueDays} วัน): ${alertSummary.overdueInspectionCount} เครื่อง`,
    ];

    if (alertSummary.items.length > 0) {
      lines.push('', 'รายการที่ต้องติดตาม:');
      alertSummary.items.slice(0, 12).forEach((item, idx) => {
        const tags: string[] = [];
        if (item.reasons.includes('out_of_service')) tags.push('ชำรุด/งดใช้');
        if (item.reasons.includes('battery_expiring')) {
          tags.push(item.batteryDaysLeft <= 0 ? 'แบตฯ หมดอายุ' : `แบตฯ ${item.batteryDaysLeft} วัน`);
        }
        if (item.reasons.includes('pad_expiring')) {
          tags.push(item.padDaysLeft <= 0 ? 'แผ่นฯ หมดอายุ' : `แผ่นฯ ${item.padDaysLeft} วัน`);
        }
        if (item.reasons.includes('inspection_overdue')) {
          tags.push(`เกินรอบตรวจ ${item.daysSinceInspection} วัน`);
        }
        if (tags.length === 0 && item.reasons.includes('warning_status')) {
          tags.push('รอตรวจสอบ');
        }
        lines.push(
          `${idx + 1}. ${item.locationName} (${DISTRICT_MAP[item.districtId]?.nameTh ?? item.districtId}) — ${tags.join(', ')}`
        );
      });
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedLineText(true);
      onShowToast('คัดลอกข้อความแจ้งเตือนสำหรับ LINE / 1669 แล้ว');
      window.setTimeout(() => setCopiedLineText(false), 2500);
    } catch {
      onShowToast('ไม่สามารถคัดลอกข้อความอัตโนมัติได้', 'info');
    }
  };

  const handleSaveAlertSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError('');
    setSavingSettings(true);
    try {
      const updated = await repository.updateAdminAlertSettings({
        expiryWarningDays: Number(expiryDaysInput),
        inspectionOverdueDays: Number(overdueDaysInput),
        webhookEnabled: webhookEnabledInput,
        webhookUrl: webhookUrlInput.trim() || undefined,
      });
      setAdminSettings(updated);
      setWebhookUrlInput('');
      await onThresholdsUpdated();
      onShowToast('บันทึกเกณฑ์แจ้งเตือนและ Webhook เรียบร้อยแล้ว');
    } catch (err) {
      setSettingsError(
        err instanceof Error ? err.message : 'ไม่สามารถบันทึกตั้งค่าการแจ้งเตือนได้'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearWebhookUrl = async () => {
    setSettingsError('');
    setSavingSettings(true);
    try {
      const updated = await repository.updateAdminAlertSettings({
        expiryWarningDays: Number(expiryDaysInput),
        inspectionOverdueDays: Number(overdueDaysInput),
        webhookEnabled: false,
        clearWebhookUrl: true,
      });
      setAdminSettings(updated);
      setWebhookEnabledInput(false);
      setWebhookUrlInput('');
      onShowToast('ล้างค่า Webhook URL เรียบร้อยแล้ว', 'info');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'ไม่สามารถล้าง Webhook ได้');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDispatchWebhook = async () => {
    setSettingsError('');
    setDispatchingWebhook(true);
    try {
      const res = await repository.dispatchAlertWebhook();
      onShowToast(`ส่งรายงานแจ้งเตือน ${res.alertCount} เครื่องไปยัง Webhook สำเร็จ`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'ไม่สามารถส่งแจ้งเตือนไปยัง Webhook ได้';
      setSettingsError(msg);
      onShowToast(msg, 'info');
    } finally {
      setDispatchingWebhook(false);
    }
  };

  const exportFlaggedAttentionDevices = () => {
    const flagged = districtScopedDevices.filter((d) => alertItemByDeviceId.has(d.id));
    if (flagged.length === 0) {
      onShowToast('ไม่พบเครื่อง AED ที่ต้องติดตามในขอบเขตอำเภอที่เลือก', 'info');
      return;
    }
    onExportDevicesExcel(flagged);
  };

  const CheckItem = ({ label, ok }: { label: string; ok: boolean }) => (
    <span className="inline-flex items-center gap-1 text-xs text-slate-700">
      {ok ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
      ) : (
        <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );

  const showIssues = canModify && (activeSection === 'all' || activeSection === 'issues');
  const showOverviewCards = activeSection === 'all';
  const showSummary = activeSection === 'all' || activeSection === 'summary';
  const showInspections = activeSection === 'inspections';
  const showCoverage = activeSection === 'coverage';

  const sectionTabs: {
    id: RegistrySection;
    label: string;
    badge?: number;
  }[] = [
    {
      id: 'all',
      label: 'ภาพรวม & ดาวน์โหลด Excel',
    },
    {
      id: 'summary',
      label: 'สรุป 8 อำเภอ & แจ้งเตือน',
    },
    {
      id: 'inspections',
      label: `ประวัติตรวจเช็ก (${filteredLogs.length})`,
    },
    {
      id: 'coverage',
      label: 'ตาราง 70 ตำบล (ขาดแคลน)',
    },
    ...(canModify
      ? [
          {
            id: 'issues' as RegistrySection,
            label: 'แจ้งปัญหาตู้',
            badge: pendingIssueCount,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* Unified Excel Export & Data Command Hub */}
      <section className="bg-gradient-to-br from-[#EAF2FF] via-white to-[#ECFDF5] border border-sky-300/80 rounded-2xl overflow-hidden shadow-xs no-print">
        <div className="h-1 w-full bg-gradient-to-r from-indigo-600 via-cyan-500 to-emerald-500" />
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-700 to-cyan-600 text-white shadow-xs flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold bg-gradient-to-r from-blue-950 via-indigo-800 to-emerald-700 bg-clip-text text-transparent">
                  คลังข้อมูลและรายงาน Excel จังหวัดชุมพร
                </h2>
                <p className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                  <span>
                    เครื่อง AED <strong className="text-slate-900">{districtScopedDevices.length}</strong> จุด
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    พร้อมใช้ <strong className="text-emerald-700">{statusCounts.ready}</strong>
                  </span>
                  {canViewEms && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span>
                        จุดจอด EMS <strong className="text-rose-700">{emsReadyCount}/{districtScopedEms.length}</strong> แห่ง (มี +AED <strong className="text-blue-700">{emsWithAedCount}</strong>)
                      </span>
                    </>
                  )}
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    ประวัติตรวจ <strong className="text-blue-700">{filteredLogs.length}</strong> ครั้ง
                  </span>
                  {initialDistrictFilter !== 'all' && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => onDistrictFilterChange('all')}
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        {DISTRICT_MAP[initialDistrictFilter]?.nameTh ?? initialDistrictFilter} (ล้างกรอง)
                      </button>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canModify && (
                <button
                  type="button"
                  onClick={() => onLogInspection()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-900 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
                  <span>บันทึกผลตรวจ</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
              >
                <Printer className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <span>พิมพ์หน้านี้</span>
              </button>
            </div>
          </div>

          {/* Consolidated Excel Downloads Bar */}
          <div className="p-3 bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-sky-50/90 border border-emerald-300/75 rounded-xl flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>ศูนย์รวมดาวน์โหลดรายงาน Excel (.xlsx)</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onExportAllExcel({
                    devices: filteredDevices,
                    inspections: filteredLogs,
                    emsStations: filteredEmsStations,
                  })
                }
                disabled={filteredDevices.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 rounded-lg shadow-xs transition-all whitespace-nowrap shrink-0"
                title={
                  canModify
                    ? 'รวมทุกชีตไว้ในไฟล์เดียว (AED, สรุปรายอำเภอ, ประวัติตรวจ, EMS/70 ตำบล ตามสิทธิ์)'
                    : 'เฉพาะเจ้าหน้าที่ที่ได้รับอนุญาตเท่านั้น'
                }
              >
                {canModify ? (
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>ส่งออกรวมทุกตาราง (.xlsx)</span>
              </button>

              <button
                type="button"
                onClick={() => onExportDevicesExcel(filteredDevices)}
                disabled={filteredDevices.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-white border border-emerald-200 hover:bg-emerald-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>เฉพาะเครื่อง AED</span>
              </button>

              <button
                type="button"
                onClick={() => onExportInspectionsExcel(filteredLogs)}
                disabled={filteredLogs.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-white border border-sky-200 hover:bg-sky-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                <span>เฉพาะประวัติตรวจ</span>
              </button>

              {canViewEms && (
                <button
                  type="button"
                  onClick={() => onExportEmsExcel(filteredEmsStations)}
                  disabled={filteredEmsStations.length === 0}
                  title={
                    canModify
                      ? 'ส่งออกไฟล์ Excel จุดจอดรถพยาบาล EMS'
                      : 'เฉพาะเจ้าหน้าที่ที่ได้รับอนุญาตเท่านั้น'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-800 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {canModify ? (
                    <Download className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                  )}
                  <span>เฉพาะจุดจอด EMS</span>
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    exportCoveragePriorityToExcel(devices);
                    onShowToast('ส่งออกรายงานประเมิน 8 อำเภอ 70 ตำบล (.xlsx) เรียบร้อยแล้ว');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                  <span>เฉพาะ 70 ตำบล (Admin)</span>
                </button>
              )}
            </div>
          </div>

          {/* Section Switcher Bar & District Scope Filter */}
          <div className="pt-2 border-t border-sky-200/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
              {sectionTabs.map((tab) => {
                const active = activeSection === tab.id;
                const activeClass =
                  tab.id === 'coverage'
                    ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-xs'
                    : tab.id === 'summary'
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                      : 'bg-gradient-to-r from-blue-700 to-indigo-600 text-white shadow-xs';
                const inactiveClass =
                  tab.id === 'coverage'
                    ? 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                    : 'bg-white text-slate-700 border border-sky-200 hover:bg-sky-50';

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveSection(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                      active ? activeClass : inactiveClass
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.badge === 'number' && tab.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.2 text-[11px] font-bold rounded tabular-nums ${
                          active ? 'bg-white/25 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="registry-district-scope" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                ขอบเขตอำเภอ:
              </label>
              <select
                id="registry-district-scope"
                value={initialDistrictFilter}
                onChange={(e) => onDistrictFilterChange(e.target.value as DistrictId | 'all')}
                className="h-9 px-3 text-xs sm:text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="all">ทุกอำเภอ (8 อำเภอ)</option>
                {CHUMPHON_DISTRICTS.map((dist) => (
                  <option key={dist.id} value={dist.id}>
                    {dist.nameTh}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Compact Excel Dataset Summary Cards (No verbose AED / EMS lists) */}
      {showOverviewCards && (
        <section
          aria-label="สรุปชุดข้อมูลพร้อมดาวน์โหลด Excel"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          {/* Card 1: AED Registry Dataset */}
          <div className="bg-white border border-emerald-200/90 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-800 uppercase tracking-wide">
                  ชุดข้อมูลเครื่อง AED
                </span>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 tabular-nums">
                  {districtScopedDevices.length} เครื่อง
                </span>
              </div>
              <p className="text-sm font-bold text-slate-900">
                ทะเบียนเครื่อง AED จังหวัดชุมพร
              </p>
              <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                พร้อมใช้งาน <strong className="text-emerald-700">{statusCounts.ready}</strong> · เปิด 24 ชม.{' '}
                <strong className="text-blue-700">{statusCounts.ready24h}</strong> · รอตรวจ{' '}
                <strong className="text-amber-700">{statusCounts.warning}</strong> · ชำรุด{' '}
                <strong className="text-rose-700">{statusCounts.out}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onExportDevicesExcel(filteredDevices)}
              disabled={filteredDevices.length === 0}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-xl transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>ดาวน์โหลดทะเบียน AED (.xlsx)</span>
            </button>
          </div>

          {/* Card 2: EMS Ambulance Dataset */}
          <div className="bg-white border border-rose-200/90 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-rose-800 uppercase tracking-wide">
                  ชุดข้อมูลรถ / เรือพยาบาล
                </span>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 tabular-nums">
                  {districtScopedEms.length} หน่วย
                </span>
              </div>
              <p className="text-sm font-bold text-slate-900">
                จุดจอดรถพยาบาลและหน่วยกู้ชีพ 1669
              </p>
              {canViewEms ? (
                <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                  พร้อมออกเหตุ <strong className="text-emerald-700">{emsReadyCount}</strong> · มี +AED{' '}
                  <strong className="text-blue-700">{emsWithAedCount}</strong> · ALS {emsLevelCounts.ALS} · BLS{' '}
                  {emsLevelCounts.BLS} · FR {emsLevelCounts.FR} · เรือ {emsLevelCounts.BOAT}
                </p>
              ) : (
                <p className="text-xs text-slate-500">
                  ข้อมูลจุดจอดรถพยาบาลสงวนสิทธิ์สำหรับเจ้าหน้าที่และศูนย์สั่งการ 1669
                </p>
              )}
            </div>
            {canViewEms ? (
              <button
                type="button"
                onClick={() => onExportEmsExcel(filteredEmsStations)}
                disabled={filteredEmsStations.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-rose-900 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 rounded-xl transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-rose-700" aria-hidden="true" />
                <span>ดาวน์โหลดจุดจอด EMS (.xlsx)</span>
              </button>
            ) : (
              <div className="px-3 py-2 text-center text-xs font-medium text-slate-500 bg-slate-50 border border-slate-200 rounded-xl">
                กรุณาเข้าสู่ระบบเจ้าหน้าที่เพื่อดาวน์โหลด
              </div>
            )}
          </div>

          {/* Card 3: Inspections + 70 Subdistricts Coverage */}
          <div className="bg-white border border-sky-200/90 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-blue-800 uppercase tracking-wide">
                  ประวัติตรวจ &amp; 70 ตำบล
                </span>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-sky-50 text-blue-800 border border-sky-200 tabular-nums">
                  {filteredLogs.length} ครั้ง
                </span>
              </div>
              <p className="text-sm font-bold text-slate-900">
                สมุดตรวจเช็กประจำเดือนและ 70 ตำบล
              </p>
              <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                ประวัติตรวจ <strong className="text-blue-700">{filteredLogs.length}</strong> รายการ · ต้องติดตาม{' '}
                <strong className="text-amber-700">{alertSummary.totalAlertDevices}</strong> เครื่อง · ครอบคลุม 8 อำเภอ 70 ตำบล
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onExportInspectionsExcel(filteredLogs)}
                disabled={filteredLogs.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold text-blue-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 disabled:opacity-50 rounded-xl transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                <span>ประวัติตรวจ (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('coverage')}
                className="inline-flex items-center justify-center px-3 py-2.5 text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-xl transition-colors whitespace-nowrap"
              >
                <span>70 ตำบล</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 70 Subdistricts Priority Table Section */}
      {showCoverage && (
        <CoveragePrioritySection
          devices={devices}
          selectedDistrictFilter={initialDistrictFilter}
          onDistrictFilterChange={onDistrictFilterChange}
          onViewDeviceOnMap={onViewOnMap}
          onViewSubdistrictOnMap={onViewSubdistrictOnMap}
          canExportExcel={isAdmin}
          onShowToast={onShowToast}
        />
      )}

      {/* Pending AED Submissions Status Banner (Staff / Admin) */}
      {canModify && pendingAedsWaiting.length > 0 && (
        <section className="bg-amber-50/85 border border-amber-200 rounded-2xl px-4 py-3.5 space-y-2 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-950">
              <Clock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                คำขอเพิ่มเครื่อง AED ใหม่ที่รอผู้ดูแลระบบอนุมัติ ({pendingAedsWaiting.length} รายการ)
              </span>
            </div>
            <span className="text-[11px] font-medium text-amber-900">
              {isAdmin
                ? 'ผู้ดูแลระบบสามารถตรวจและกดอนุมัติได้ที่เมนู "จัดการสิทธิ์และระบบ"'
                : 'เมื่อผู้ดูแลระบบอนุมัติแล้ว ระบบจะเปิดใช้งานและอัปเดตทะเบียนทันที'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingAedsWaiting.slice(0, 6).map((item) => {
              const subName = item.subdistrictId ? SUBDISTRICT_MAP[item.subdistrictId]?.nameTh : '';
              return (
                <div
                  key={item.id}
                  className="px-3 py-1.5 bg-white border border-amber-200 rounded-lg text-xs text-slate-800 flex items-center gap-2"
                >
                  <span className="font-semibold text-slate-900">{item.locationName}</span>
                  <span className="text-slate-500">
                    ({DISTRICT_MAP[item.districtId]?.nameTh ?? item.districtId}
                    {subName ? ` · ${subName}` : ''})
                  </span>
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 rounded">
                    รออนุมัติ
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Pending EMS Submissions Status Banner (Staff / Admin) */}
      {canModify && pendingEmsWaiting.length > 0 && (
        <section className="bg-rose-50/85 border border-rose-200 rounded-2xl px-4 py-3.5 space-y-2 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-rose-950">
              <Ambulance className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
              <span>
                คำขอเพิ่มจุดจอดรถพยาบาล / EMS ที่รอผู้ดูแลระบบอนุมัติ ({pendingEmsWaiting.length} รายการ)
              </span>
            </div>
            <span className="text-[11px] font-medium text-rose-900">
              {isAdmin
                ? 'ผู้ดูแลระบบสามารถตรวจและกดอนุมัติได้ที่เมนู "จัดการสิทธิ์และระบบ"'
                : 'เมื่อผู้ดูแลระบบอนุมัติแล้ว ระบบจะเปิดใช้งานบนแผนที่และศูนย์สั่งการ 1669 ทันที'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingEmsWaiting.slice(0, 6).map((item) => {
              const subName = item.subdistrictId ? SUBDISTRICT_MAP[item.subdistrictId]?.nameTh : '';
              return (
                <div
                  key={item.id}
                  className="px-3 py-1.5 bg-white border border-rose-200 rounded-lg text-xs text-slate-800 flex items-center gap-2"
                >
                  <span className="font-semibold text-slate-900">{item.stationName}</span>
                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-red-50 text-red-800 border border-red-200 rounded">
                    {item.unitLevel}
                  </span>
                  <span className="text-slate-500">
                    ({DISTRICT_MAP[item.districtId]?.nameTh ?? item.districtId}
                    {subName ? ` · ${subName}` : ''})
                  </span>
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 rounded">
                    รออนุมัติ
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 1. Staff Citizen Issue Report Review Inbox (Compact collapsible in 'all', expanded when pending > 0 or in 'issues') */}
      {showIssues && (
        <section className="bg-white border border-rose-200/90 rounded-2xl overflow-hidden shadow-xs no-print">
          <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500" />
          <div className="px-5 py-3.5 border-b border-amber-200/70 flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-gradient-to-r from-amber-50/85 via-orange-50/40 to-white">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-rose-500 text-white shadow-xs flex items-center justify-center shrink-0 mt-0.5">
                <Inbox className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-amber-950">
                    กล่องรับแจ้งปัญหาตู้ AED จากประชาชน ({issueReports.length} เรื่อง)
                  </h3>
                  {pendingIssueCount > 0 && (
                    <span className="px-2 py-0.5 text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-md tabular-nums">
                      รอตรวจสอบ {pendingIssueCount} เรื่อง
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  พื้นที่ที่รับผิดชอบ:{' '}
                  <strong className="text-amber-900">
                    {isAdmin || userDistrictScope === 'all'
                      ? 'ทุกอำเภอ (8 อำเภอ)'
                      : DISTRICT_MAP[userDistrictScope]?.nameTh ?? userDistrictScope}
                  </strong>
                  {' · '}
                  การแจ้งปัญหาจากประชาชนจะไม่เปลี่ยนพิกัดหรือสถานะเครื่องจริงจนกว่าเจ้าหน้าที่จะตรวจสอบ
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start md:self-auto">
              <button
                type="button"
                onClick={() => void loadIssueReports()}
                disabled={loadingIssues}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-slate-200 hover:bg-sky-50 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingIssues ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{loadingIssues ? 'กำลังโหลด...' : 'รีเฟรช'}</span>
              </button>

              {activeSection === 'all' && (
                <button
                  type="button"
                  onClick={() => setIssuesExpandedInAll((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <span>{issuesExpandedInAll ? 'ย่อกล่องข้อความ' : 'เปิดดูรายการ'}</span>
                  {issuesExpandedInAll ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>

          {(activeSection === 'issues' || issuesExpandedInAll) && (
            <>
              <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${issueReports.length})` },
                    {
                      id: 'pending',
                      label: `รอตรวจสอบ (${issueReports.filter((r) => r.reviewStatus === 'pending').length})`,
                    },
                    {
                      id: 'reviewed',
                      label: `กำลังตรวจสอบ (${issueReports.filter((r) => r.reviewStatus === 'reviewed').length})`,
                    },
                    {
                      id: 'resolved',
                      label: `แก้ไขแล้ว (${issueReports.filter((r) => r.reviewStatus === 'resolved').length})`,
                    },
                    {
                      id: 'dismissed',
                      label: `ปิดเรื่อง (${issueReports.filter((r) => r.reviewStatus === 'dismissed').length})`,
                    },
                  ] as { id: IssueReportReviewStatus | 'all'; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setIssueFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      issueFilter === tab.id
                        ? 'bg-blue-700 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {issuesError ? (
                <div className="p-6 text-center text-xs sm:text-sm text-rose-700 bg-rose-50/50">
                  {issuesError}
                </div>
              ) : loadingIssues && issueReports.length === 0 ? (
                <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                  กำลังโหลดรายการแจ้งปัญหาตู้ AED...
                </div>
              ) : filteredIssueReports.length === 0 ? (
                <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                  ไม่มีรายการแจ้งปัญหาจากประชาชนในหมวดหมู่นี้
                </div>
              ) : (
                <div className="divide-y divide-slate-200 max-h-[480px] overflow-y-auto">
                  {filteredIssueReports.map((report) => {
                    const statusMeta = REVIEW_STATUS_META[report.reviewStatus];
                    const linkedDevice = deviceById.get(report.deviceId);
                    const canManageDevice =
                      Boolean(linkedDevice) &&
                      (isAdmin ||
                        userDistrictScope === 'all' ||
                        userDistrictScope === report.districtId);
                    const isBusy = updatingIssueId === report.id;

                    return (
                      <div key={report.id} className="p-4 sm:px-5 space-y-3 bg-white">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-900">
                                {report.deviceLocation}
                              </span>
                              <span className="text-slate-500">
                                ({DISTRICT_MAP[report.districtId]?.nameTh ?? report.districtId})
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-900 font-semibold">
                                <AlertTriangle className="w-3 h-3 text-amber-700" aria-hidden="true" />
                                <span>{ISSUE_TYPE_LABELS[report.issueType] || report.issueType}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-slate-500 font-mono tabular-nums">
                                <Clock className="w-3 h-3" aria-hidden="true" />
                                <span>แจ้งเมื่อ {formatThaiDateTime(report.createdAt)}</span>
                              </span>
                            </div>
                          </div>

                          <span
                            className={`px-2.5 py-1 text-xs font-semibold border rounded-lg shrink-0 self-start ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>

                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                          <p className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap">
                            {report.description}
                          </p>
                          {report.reporterNote && (
                            <p className="text-[11px] text-slate-500">
                              ข้อมูลติดต่อ/หมายเหตุผู้แจ้ง: {report.reporterNote}
                            </p>
                          )}
                        </div>

                        {report.reviewedAt && report.reviewedByRole && (
                          <p className="text-[11px] text-slate-500">
                            ผู้ตรวจสอบล่าสุด:{' '}
                            <strong className="text-slate-700">{report.reviewedByRole}</strong> ·{' '}
                            {formatThaiDateTime(report.reviewedAt)}
                          </p>
                        )}

                        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                          <input
                            type="text"
                            maxLength={400}
                            value={noteDrafts[report.id] ?? report.resolutionNote}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [report.id]: e.target.value,
                              }))
                            }
                            placeholder="บันทึกหมายเหตุการตรวจสอบหน้างานของเจ้าหน้าที่..."
                            className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {report.reviewStatus !== 'reviewed' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateIssueStatus(report, 'reviewed')}
                                className="px-2.5 py-1.5 text-xs font-semibold text-blue-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 disabled:opacity-50 rounded-lg"
                              >
                                รับเรื่องตรวจ
                              </button>
                            )}
                            {report.reviewStatus !== 'resolved' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateIssueStatus(report, 'resolved')}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
                              >
                                แก้ไขแล้ว
                              </button>
                            )}
                            {report.reviewStatus !== 'dismissed' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateIssueStatus(report, 'dismissed')}
                                className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 hover:bg-slate-200 disabled:opacity-50 rounded-lg"
                              >
                                ปิดเรื่อง
                              </button>
                            )}
                            {report.reviewStatus !== 'pending' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateIssueStatus(report, 'pending')}
                                className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 disabled:opacity-50 rounded-lg"
                              >
                                ตั้งเป็นรอตรวจ
                              </button>
                            )}
                          </div>
                        </div>

                        {linkedDevice && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => onViewDevice(linkedDevice)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-800 bg-white border border-slate-200 hover:bg-sky-50 rounded-md"
                            >
                              <Eye className="w-3 h-3" aria-hidden="true" />
                              <span>ดูข้อมูลเครื่อง</span>
                            </button>
                            {canManageDevice && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onLogInspection(linkedDevice.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                                >
                                  <ClipboardCheck className="w-3 h-3" aria-hidden="true" />
                                  <span>บันทึกผลตรวจเครื่องนี้</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditDevice(linkedDevice)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                  <span>แก้ไขสถานะ / พิกัด</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* 3. District Readiness Summary & Alert Notification Bar (Deduplicated) */}
      {showSummary && (
        <section className="bg-white border border-amber-200/80 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-amber-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-gradient-to-r from-[#FFFBF2] to-white">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  สรุปความพร้อม 8 อำเภอ &amp; แจ้งเตือนความพร้อม ({alertSummary.totalAlertDevices} เครื่องต้องติดตาม)
                </h3>
                <p className="text-xs text-slate-600">
                  เกณฑ์แจ้งเตือนล่วงหน้า {alertThresholds.expiryWarningDays} วัน · เกินรอบตรวจ{' '}
                  {alertThresholds.inspectionOverdueDays} วัน
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={handleCopyLineAlert}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors min-h-[38px] whitespace-nowrap"
              >
                {copiedLineText ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {copiedLineText
                    ? 'คัดลอกข้อความแล้ว'
                    : 'คัดลอกแจ้งเตือน LINE 1669'}
                </span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowSettingsPanel((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors min-h-[38px] whitespace-nowrap"
                >
                  <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ตั้งค่าแจ้งเตือน &amp; Webhook</span>
                </button>
              )}
            </div>
          </div>

          {/* Alert Counters Strip (Clicking exports flagged Excel list directly) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-amber-200/60 text-xs no-print">
            <button
              type="button"
              onClick={exportFlaggedAttentionDevices}
              className="px-5 py-3.5 flex items-center justify-between bg-gradient-to-r from-rose-50/75 to-white hover:from-rose-100/70 transition-colors text-left"
              title="กดเพื่อส่งออกรายการเครื่องที่ต้องติดตามเป็น Excel"
            >
              <span className="font-medium text-rose-950">ชำรุด / งดใช้งาน</span>
              <strong className="text-sm font-bold text-rose-700 tabular-nums">
                {alertSummary.outOfServiceCount} เครื่อง
              </strong>
            </button>
            <button
              type="button"
              onClick={exportFlaggedAttentionDevices}
              className="px-5 py-3.5 flex items-center justify-between bg-gradient-to-r from-amber-50/75 to-white hover:from-amber-100/70 transition-colors text-left"
              title="กดเพื่อส่งออกรายการเครื่องที่ต้องติดตามเป็น Excel"
            >
              <span className="font-medium text-amber-950">
                แบตฯ/แผ่นฯ ใกล้หมด (≤ {alertThresholds.expiryWarningDays} วัน)
              </span>
              <strong className="text-sm font-bold text-amber-700 tabular-nums">
                {alertSummary.expiringCount} เครื่อง
              </strong>
            </button>
            <button
              type="button"
              onClick={exportFlaggedAttentionDevices}
              className="px-5 py-3.5 flex items-center justify-between bg-gradient-to-r from-sky-50/75 to-white hover:from-sky-100/70 transition-colors text-left"
              title="กดเพื่อส่งออกรายการเครื่องที่ต้องติดตามเป็น Excel"
            >
              <span className="font-medium text-blue-950">
                เกินรอบตรวจ (≥ {alertThresholds.inspectionOverdueDays} วัน)
              </span>
              <strong className="text-sm font-bold text-blue-800 tabular-nums">
                {alertSummary.overdueInspectionCount} เครื่อง
              </strong>
            </button>
          </div>

          {/* Admin Webhook & Threshold Settings Drawer */}
          {isAdmin && showSettingsPanel && (
            <form
              onSubmit={handleSaveAlertSettings}
              className="p-5 bg-sky-50/50 border-t border-slate-200 space-y-4 no-print"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-blue-950">
                  ตั้งค่าเกณฑ์แจ้งเตือนและการเชื่อมต่อ Webhook (เฉพาะผู้ดูแลระบบ)
                </p>
                {adminSettings?.hasWebhookUrl && (
                  <button
                    type="button"
                    disabled={dispatchingWebhook}
                    onClick={handleDispatchWebhook}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {dispatchingWebhook ? 'กำลังส่งแจ้งเตือน...' : 'ส่งแจ้งเตือนทดสอบทันที'}
                    </span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    เตือนก่อนแบตฯ/แผ่นฯ หมดอายุ (วัน)
                  </label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={expiryDaysInput}
                    onChange={(e) => setExpiryDaysInput(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    รอบตรวจเช็กสูงสุด (วัน)
                  </label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={overdueDaysInput}
                    onChange={(e) => setOverdueDaysInput(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Webhook URL (ต้องขึ้นต้นด้วย https:// เท่านั้น)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={webhookUrlInput}
                      onChange={(e) => setWebhookUrlInput(e.target.value)}
                      placeholder={
                        adminSettings?.hasWebhookUrl
                          ? `บันทึกไว้แล้ว (${adminSettings.webhookPreview}) — พิมพ์ใหม่เพื่อเปลี่ยน`
                          : 'https://example.com/webhook/aed-alerts'
                      }
                      className="flex-1 px-3 py-2 text-xs sm:text-sm font-mono border border-slate-200 rounded-lg bg-white"
                    />
                    {adminSettings?.hasWebhookUrl && (
                      <button
                        type="button"
                        onClick={handleClearWebhookUrl}
                        className="px-2.5 py-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg shrink-0"
                      >
                        ล้าง URL
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webhookEnabledInput}
                    onChange={(e) => setWebhookEnabledInput(e.target.checked)}
                    className="w-4 h-4 text-blue-700 border-slate-300 rounded"
                  />
                  <span>เปิดใช้งานการส่งแจ้งเตือนอัตโนมัติผ่าน Webhook</span>
                </label>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
                >
                  {savingSettings ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
                </button>
              </div>

              {settingsError && <p className="text-xs text-red-600 font-medium">{settingsError}</p>}
            </form>
          )}

          {/* District Summary Table */}
          <div className="overflow-x-auto border-t border-slate-200">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-700">
                  <th className="py-3 px-4">อำเภอ</th>
                  <th className="py-3 px-4 text-right">ทั้งหมด</th>
                  <th className="py-3 px-4 text-right">พร้อมใช้</th>
                  <th className="py-3 px-4 text-right">รอตรวจ</th>
                  <th className="py-3 px-4 text-right">ชำรุด</th>
                  <th className="py-3 px-4 text-right">ความพร้อม</th>
                  <th className="py-3 px-4 text-right">ตรวจแล้ว</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {districtSummary.map((row) => {
                  const isSelected = initialDistrictFilter === row.district.id;
                  return (
                    <tr
                      key={row.district.id}
                      onClick={() =>
                        onDistrictFilterChange(isSelected ? 'all' : row.district.id)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-50 font-semibold' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {row.district.nameTh}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900">
                        {row.total}
                      </td>
                      <td className="py-3 px-4 text-right text-emerald-700 font-semibold">
                        {row.ready}
                      </td>
                      <td className="py-3 px-4 text-right text-amber-700 font-semibold">
                        {row.warning}
                      </td>
                      <td className="py-3 px-4 text-right text-rose-700 font-semibold">
                        {row.out}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2 justify-end">
                          <div className="hidden sm:block w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.pct >= 80
                                  ? 'bg-emerald-500'
                                  : row.pct >= 50
                                    ? 'bg-amber-400'
                                    : 'bg-rose-500'
                              }`}
                              style={{ width: `${row.pct}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold text-blue-800">{row.pct}%</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-slate-700">
                        {row.logsCount} ครั้ง
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 4. Inspection History Log */}
      {showInspections && (
        <section className="bg-white border border-emerald-200/80 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-emerald-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-[#F2FBF6] to-white">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                ประวัติการตรวจสอบเครื่อง AED ({filteredLogs.length} รายการ)
              </h3>
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80 no-print">
              {(
                [
                  {
                    id: 'all',
                    label: 'ทุกผลการตรวจ',
                    activeClass: 'bg-blue-700 text-white',
                    inactiveClass: 'text-slate-700 hover:bg-white',
                  },
                  {
                    id: 'normal',
                    label: 'ปกติ',
                    activeClass: 'bg-emerald-600 text-white',
                    inactiveClass: 'text-emerald-800 hover:bg-emerald-50',
                  },
                  {
                    id: 'needs_attention',
                    label: 'พบข้อสังเกต',
                    activeClass: 'bg-amber-600 text-white',
                    inactiveClass: 'text-amber-800 hover:bg-amber-50',
                  },
                  {
                    id: 'failed',
                    label: 'ไม่พร้อมใช้',
                    activeClass: 'bg-rose-600 text-white',
                    inactiveClass: 'text-rose-800 hover:bg-rose-50',
                  },
                ] as {
                  id: InspectionResult | 'all';
                  label: string;
                  activeClass: string;
                  inactiveClass: string;
                }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setResultFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    resultFilter === tab.id ? tab.activeClass : tab.inactiveClass
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center space-y-2.5">
              <p className="text-sm text-slate-500">ไม่พบประวัติการตรวจสอบตามเงื่อนไขที่เลือก</p>
              {(resultFilter !== 'all' || initialDistrictFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setResultFilter('all');
                    onDistrictFilterChange('all');
                  }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-blue-800 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors"
                >
                  แสดงประวัติตรวจทั้งหมด
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 sm:px-5 space-y-2 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-blue-800">
                        {DISTRICT_MAP[log.districtId]?.nameTh ?? log.districtId}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        ตรวจเมื่อ {formatThaiDate(log.inspectedAt)}
                      </span>
                    </div>
                    <InspectionResultIndicator result={log.result} />
                  </div>

                    <p className="text-sm font-bold text-slate-900">{log.deviceLocation}</p>

                    <div className="flex flex-wrap items-center gap-2">
                      <CheckItem label="แบตเตอรี่" ok={log.batteryOk} />
                      <CheckItem label="แผ่นนำไฟฟ้า" ok={log.padsOk} />
                      <CheckItem label="ไฟสถานะ" ok={log.statusLightOk} />
                      <CheckItem label="ตู้เก็บเครื่อง" ok={log.cabinetAlarmOk} />
                    </div>

                    <p className="text-xs text-slate-600">
                      <span className="font-medium text-teal-800">ผู้ตรวจ:</span> {log.inspectorRole}
                      {log.notes ? ` · หมายเหตุ: ${log.notes}` : ''}
                    </p>
                  </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
