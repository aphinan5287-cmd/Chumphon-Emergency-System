import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Ambulance,
  ArchiveRestore,
  ArrowRight,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Crosshair,
  DatabaseBackup,
  Download,
  ExternalLink,
  Eye,
  FileJson,
  History,
  Inbox,
  MapPin,
  Navigation,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { CHUMPHON_DISTRICTS, DISTRICT_MAP } from '../data/chumphonDistricts';
import { getSubdistrictsByDistrict, SUBDISTRICT_MAP } from '../data/chumphonSubdistricts';
import { ApiAedRepository } from '../services/aedRepository';
import {
  AdminNotificationsSummary,
  AdminUserSummary,
  AedCreatorAuditRecord,
  AedDevice,
  AedInspection,
  AedStatusHistoryEntry,
  AppUsageStats,
  AuditLogEntry,
  BackupPayload,
  BackupSnapshotSummary,
  DistrictId,
  EmsStation,
  EmsUnitLevel,
  PendingAedApprovalStatus,
  PendingAedSubmission,
  PendingEmsApprovalStatus,
  PendingEmsSubmission,
} from '../types/aed';
import { formatThaiDateTime } from '../utils/formatters';
import { AedStatusIndicator } from './StatusText';

interface AdminViewProps {
  repository: ApiAedRepository;
  currentUserId: string;
  onShowToast: (message: string, type?: 'success' | 'info') => void;
  onDataReset: () => Promise<void>;
  onDataRestored: (result: { devices: AedDevice[]; inspections: AedInspection[] }) => Promise<void>;
  onPendingAedApproved?: (device: AedDevice) => Promise<void> | void;
  onPendingAedReviewed?: () => Promise<void> | void;
  onPendingEmsApproved?: (station: EmsStation) => Promise<void> | void;
  onPendingEmsReviewed?: () => Promise<void> | void;
  onNotificationsRead?: () => Promise<void> | void;
}

const ACTION_LABELS: Record<string, string> = {
  create_device: 'เพิ่มเครื่อง AED',
  update_device: 'แก้ไขเครื่อง AED',
  delete_device: 'ลบเครื่อง AED',
  status_change: 'เปลี่ยนสถานะเครื่อง AED',
  import_google_maps: 'นำเข้าข้อมูลจาก Google Maps',
  create_inspection: 'บันทึกผลตรวจ',
  update_user_role: 'ปรับสิทธิ์ผู้ใช้งาน',
  update_alert_settings: 'ตั้งค่าแจ้งเตือน',
  dispatch_alert: 'ส่งแจ้งเตือน Webhook',
  create_backup: 'สำรองข้อมูลระบบ',
  restore_backup: 'กู้คืนข้อมูลระบบ',
  reset_sample: 'คืนค่าข้อมูลตัวอย่าง',
  review_issue_report: 'ตรวจสอบเรื่องแจ้งปัญหา',
  submit_pending_aed: 'ส่งคำขอเพิ่มเครื่อง AED',
  approve_pending_aed: 'อนุมัติเพิ่มเครื่อง AED',
  reject_pending_aed: 'ไม่อนุมัติเพิ่มเครื่อง AED',
  submit_pending_ems: 'ส่งคำขอเพิ่มจุดจอดรถพยาบาล',
  approve_pending_ems: 'อนุมัติเพิ่มจุดจอดรถพยาบาล',
  reject_pending_ems: 'ไม่อนุมัติเพิ่มจุดจอดรถพยาบาล',
};

const SOURCE_LABELS: Record<string, string> = {
  create_device: 'ลงทะเบียนใหม่',
  edit_device: 'แก้ไขข้อมูลอุปกรณ์',
  inspection: 'ผลตรวจเช็ก',
  import_google_maps: 'นำเข้าจาก Google Maps',
  restore_backup: 'กู้คืนชุดสำรอง',
  reset_sample: 'คืนค่าข้อมูลตัวอย่าง',
};

function triggerJsonDownload(payload: BackupPayload, filename: string) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function AdminView({
  repository,
  currentUserId,
  onShowToast,
  onDataReset,
  onDataRestored,
  onPendingAedApproved,
  onPendingAedReviewed,
  onPendingEmsApproved,
  onPendingEmsReviewed,
  onNotificationsRead,
}: AdminViewProps) {
  const [usersList, setUsersList] = useState<AdminUserSummary[]>([]);
  const [pendingSubmissions, setPendingSubmissions] = useState<PendingAedSubmission[]>([]);
  const [pendingEmsSubmissions, setPendingEmsSubmissions] = useState<PendingEmsSubmission[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotificationsSummary | null>(
    null
  );
  const [creatorAuditList, setCreatorAuditList] = useState<AedCreatorAuditRecord[]>([]);
  const [creatorSearch, setCreatorSearch] = useState('');
  const [markingRead, setMarkingRead] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [statusHistory, setStatusHistory] = useState<AedStatusHistoryEntry[]>([]);
  const [backups, setBackups] = useState<BackupSnapshotSummary[]>([]);
  const [usageStats, setUsageStats] = useState<AppUsageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingUid, setSavingUid] = useState<string | null>(null);

  // Pending AED Approval Queue state
  const [pendingFilter, setPendingFilter] = useState<PendingAedApprovalStatus | 'all'>('pending');
  const [pendingSubdistrictDrafts, setPendingSubdistrictDrafts] = useState<Record<string, string>>({});
  const [pending24hDrafts, setPending24hDrafts] = useState<Record<string, boolean>>({});
  const [pendingReviewNoteDrafts, setPendingReviewNoteDrafts] = useState<Record<string, string>>({});
  const [processingPendingId, setProcessingPendingId] = useState<string | null>(null);

  // Pending EMS Station Approval Queue state
  const [pendingEmsFilter, setPendingEmsFilter] = useState<PendingEmsApprovalStatus | 'all'>(
    'pending'
  );
  const [pendingEmsSubdistrictDrafts, setPendingEmsSubdistrictDrafts] = useState<
    Record<string, string>
  >({});
  const [pendingEmsLevelDrafts, setPendingEmsLevelDrafts] = useState<
    Record<string, EmsUnitLevel>
  >({});
  const [pendingEms24hDrafts, setPendingEms24hDrafts] = useState<Record<string, boolean>>({});
  const [pendingEmsHasAedDrafts, setPendingEmsHasAedDrafts] = useState<Record<string, boolean>>({});
  const [pendingEmsReviewNoteDrafts, setPendingEmsReviewNoteDrafts] = useState<
    Record<string, string>
  >({});
  const [processingPendingEmsId, setProcessingPendingEmsId] = useState<string | null>(null);

  // Inline profile edit for user displayName / agencyName
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editAgencyName, setEditAgencyName] = useState('');

  // Filters
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [historySearch, setHistorySearch] = useState<string>('');

  // Sample reset
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Backup & Restore state
  const [backupLabel, setBackupLabel] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [downloadingBackupId, setDownloadingBackupId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmDeleteBackupId, setConfirmDeleteBackupId] = useState<string | null>(null);
  const [deletingBackupId, setDeletingBackupId] = useState<string | null>(null);

  // JSON upload restore preview
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedBackup, setUploadedBackup] = useState<{
    fileName: string;
    payload: BackupPayload;
  } | null>(null);
  const [restoringFromJson, setRestoringFromJson] = useState(false);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [
        loadedUsers,
        loadedLogs,
        loadedUsage,
        loadedBackups,
        loadedStatusHistory,
        loadedPending,
        loadedPendingEms,
        loadedNotifications,
        loadedCreatorAudit,
      ] = await Promise.all([
        repository.getAdminUsers(),
        repository.getAuditLogs(),
        repository.getAdminUsageStats().catch(() => null),
        repository.getAdminBackups().catch(() => [] as BackupSnapshotSummary[]),
        repository.getStatusHistory(undefined, 120).catch(() => [] as AedStatusHistoryEntry[]),
        repository.getPendingAedSubmissions().catch(() => [] as PendingAedSubmission[]),
        repository.getPendingEmsSubmissions().catch(() => [] as PendingEmsSubmission[]),
        repository.getAdminNotifications().catch(() => null),
        repository.getDeviceCreatorsAudit().catch(() => [] as AedCreatorAuditRecord[]),
      ]);
      setUsersList(loadedUsers);
      setAuditLogs(loadedLogs);
      setBackups(loadedBackups);
      setStatusHistory(loadedStatusHistory);
      setPendingSubmissions(loadedPending);
      setPendingEmsSubmissions(loadedPendingEms);
      setAdminNotifications(loadedNotifications);
      setCreatorAuditList(loadedCreatorAudit);

      setPendingSubdistrictDrafts((prev) => {
        const next = { ...prev };
        for (const item of loadedPending) {
          if (next[item.id] === undefined) {
            next[item.id] =
              item.subdistrictId || getSubdistrictsByDistrict(item.districtId)[0]?.id || '';
          }
        }
        return next;
      });
      setPending24hDrafts((prev) => {
        const next = { ...prev };
        for (const item of loadedPending) {
          if (next[item.id] === undefined) {
            next[item.id] = item.is24Hours;
          }
        }
        return next;
      });

      setPendingEmsSubdistrictDrafts((prev) => {
        const next = { ...prev };
        for (const item of loadedPendingEms) {
          if (next[item.id] === undefined) {
            next[item.id] =
              item.subdistrictId || getSubdistrictsByDistrict(item.districtId)[0]?.id || '';
          }
        }
        return next;
      });
      setPendingEmsLevelDrafts((prev) => {
        const next = { ...prev };
        for (const item of loadedPendingEms) {
          if (next[item.id] === undefined) {
            next[item.id] = item.unitLevel;
          }
        }
        return next;
      });
      setPendingEms24hDrafts((prev) => {
        const next = { ...prev };
        for (const item of loadedPendingEms) {
          if (next[item.id] === undefined) {
            next[item.id] = item.is24Hours;
          }
        }
        return next;
      });
      setPendingEmsHasAedDrafts((prev) => {
        const next = { ...prev };
        for (const item of loadedPendingEms) {
          if (next[item.id] === undefined) {
            next[item.id] = item.hasAed;
          }
        }
        return next;
      });

      if (loadedUsage) {
        setUsageStats(loadedUsage);
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลผู้ดูแลระบบได้',
        'info'
      );
    } finally {
      setLoading(false);
    }
  }, [repository, onShowToast]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    setMarkingRead(true);
    try {
      const updated = await repository.markAdminNotificationsRead(notificationId);
      setAdminNotifications(updated);
      if (onNotificationsRead) {
        await onNotificationsRead();
      }
      if (!notificationId) {
        onShowToast('ทำเครื่องหมายอ่านการแจ้งเตือนทั้งหมดแล้ว');
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้',
        'info'
      );
    } finally {
      setMarkingRead(false);
    }
  };

  const handleApprovePendingAed = async (submission: PendingAedSubmission) => {
    setProcessingPendingId(submission.id);
    try {
      const selectedSubId =
        pendingSubdistrictDrafts[submission.id] ?? submission.subdistrictId ?? '';
      const selectedIs24h = pending24hDrafts[submission.id] ?? submission.is24Hours;
      const note = (pendingReviewNoteDrafts[submission.id] ?? '').trim();

      const res = await repository.approvePendingAedSubmission(submission.id, {
        districtId: submission.districtId,
        subdistrictId: selectedSubId || undefined,
        is24Hours: selectedIs24h,
        status: 'ready',
        reviewNote: note,
      });

      setPendingSubmissions((prev) =>
        prev.map((item) => (item.id === submission.id ? res.submission : item))
      );
      const [latestLogs, latestHistory, latestNotifications, latestCreators] = await Promise.all([
        repository.getAuditLogs().catch(() => auditLogs),
        repository.getStatusHistory(undefined, 120).catch(() => statusHistory),
        repository.getAdminNotifications().catch(() => adminNotifications),
        repository.getDeviceCreatorsAudit().catch(() => creatorAuditList),
      ]);
      setAuditLogs(latestLogs);
      setStatusHistory(latestHistory);
      if (latestNotifications) setAdminNotifications(latestNotifications);
      setCreatorAuditList(latestCreators);

      if (onPendingAedApproved) {
        await onPendingAedApproved(res.device);
      }
      if (onPendingAedReviewed) {
        await onPendingAedReviewed();
      }
      onShowToast(
        `อนุมัติเครื่อง "${res.device.locationName}" (${res.device.assetCode}) พร้อมใช้งานและอัปเดตฐานข้อมูล 70 ตำบลทันทีแล้ว`
      );
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถอนุมัติคำขอเพิ่มเครื่อง AED ได้',
        'info'
      );
    } finally {
      setProcessingPendingId(null);
    }
  };

  const handleRejectPendingAed = async (submission: PendingAedSubmission) => {
    setProcessingPendingId(submission.id);
    try {
      const note = (pendingReviewNoteDrafts[submission.id] ?? '').trim();
      const res = await repository.rejectPendingAedSubmission(submission.id, note);
      setPendingSubmissions((prev) =>
        prev.map((item) => (item.id === submission.id ? res.submission : item))
      );
      const [latestLogs, latestNotifications] = await Promise.all([
        repository.getAuditLogs().catch(() => auditLogs),
        repository.getAdminNotifications().catch(() => adminNotifications),
      ]);
      setAuditLogs(latestLogs);
      if (latestNotifications) setAdminNotifications(latestNotifications);
      if (onPendingAedReviewed) {
        await onPendingAedReviewed();
      }
      onShowToast(`ปฏิเสธคำขอเพิ่มเครื่อง "${submission.locationName}" เรียบร้อยแล้ว`, 'info');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถปฏิเสธคำขอเพิ่มเครื่อง AED ได้',
        'info'
      );
    } finally {
      setProcessingPendingId(null);
    }
  };

  const handleApprovePendingEms = async (submission: PendingEmsSubmission) => {
    setProcessingPendingEmsId(submission.id);
    try {
      const selectedSubId =
        pendingEmsSubdistrictDrafts[submission.id] ?? submission.subdistrictId ?? '';
      const selectedLevel = pendingEmsLevelDrafts[submission.id] ?? submission.unitLevel;
      const selectedIs24h = pendingEms24hDrafts[submission.id] ?? submission.is24Hours;
      const selectedHasAed = pendingEmsHasAedDrafts[submission.id] ?? submission.hasAed;
      const note = (pendingEmsReviewNoteDrafts[submission.id] ?? '').trim();

      const res = await repository.approvePendingEmsSubmission(submission.id, {
        districtId: submission.districtId,
        subdistrictId: selectedSubId || undefined,
        unitLevel: selectedLevel,
        is24Hours: selectedIs24h,
        hasAed: selectedHasAed,
        status: 'ready',
        reviewNote: note,
      });

      setPendingEmsSubmissions((prev) =>
        prev.map((item) => (item.id === submission.id ? res.submission : item))
      );
      const [latestLogs, latestNotifications] = await Promise.all([
        repository.getAuditLogs().catch(() => auditLogs),
        repository.getAdminNotifications().catch(() => adminNotifications),
      ]);
      setAuditLogs(latestLogs);
      if (latestNotifications) setAdminNotifications(latestNotifications);

      if (onPendingEmsApproved) {
        await onPendingEmsApproved(res.station);
      }
      if (onPendingEmsReviewed) {
        await onPendingEmsReviewed();
      }
      onShowToast(
        `อนุมัติจุดจอดรถพยาบาล "${res.station.stationName}" (${res.station.stationCode}) พร้อมปฏิบัติการบนแผนที่แล้ว`
      );
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถอนุมัติคำขอเพิ่มจุดจอดรถพยาบาลได้',
        'info'
      );
    } finally {
      setProcessingPendingEmsId(null);
    }
  };

  const handleRejectPendingEms = async (submission: PendingEmsSubmission) => {
    setProcessingPendingEmsId(submission.id);
    try {
      const note = (pendingEmsReviewNoteDrafts[submission.id] ?? '').trim();
      const res = await repository.rejectPendingEmsSubmission(submission.id, note);
      setPendingEmsSubmissions((prev) =>
        prev.map((item) => (item.id === submission.id ? res.submission : item))
      );
      const [latestLogs, latestNotifications] = await Promise.all([
        repository.getAuditLogs().catch(() => auditLogs),
        repository.getAdminNotifications().catch(() => adminNotifications),
      ]);
      setAuditLogs(latestLogs);
      if (latestNotifications) setAdminNotifications(latestNotifications);
      if (onPendingEmsReviewed) {
        await onPendingEmsReviewed();
      }
      onShowToast(`ปฏิเสธคำขอเพิ่มจุดจอดรถพยาบาล "${submission.stationName}" เรียบร้อยแล้ว`, 'info');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถปฏิเสธคำขอเพิ่มจุดจอดรถพยาบาลได้',
        'info'
      );
    } finally {
      setProcessingPendingEmsId(null);
    }
  };

  const pendingWaitingCount = useMemo(
    () => pendingSubmissions.filter((item) => item.approvalStatus === 'pending').length,
    [pendingSubmissions]
  );

  const filteredPendingSubmissions = useMemo(() => {
    if (pendingFilter === 'all') return pendingSubmissions;
    return pendingSubmissions.filter((item) => item.approvalStatus === pendingFilter);
  }, [pendingSubmissions, pendingFilter]);

  const pendingEmsWaitingCount = useMemo(
    () => pendingEmsSubmissions.filter((item) => item.approvalStatus === 'pending').length,
    [pendingEmsSubmissions]
  );

  const filteredPendingEmsSubmissions = useMemo(() => {
    if (pendingEmsFilter === 'all') return pendingEmsSubmissions;
    return pendingEmsSubmissions.filter((item) => item.approvalStatus === pendingEmsFilter);
  }, [pendingEmsSubmissions, pendingEmsFilter]);

  const filteredCreatorAuditList = useMemo(() => {
    const q = creatorSearch.trim().toLowerCase();
    if (!q) return creatorAuditList;
    return creatorAuditList.filter(
      (row) =>
        row.assetCode.toLowerCase().includes(q) ||
        row.locationName.toLowerCase().includes(q) ||
        row.agencyName.toLowerCase().includes(q) ||
        row.createdByRole.toLowerCase().includes(q) ||
        row.createdByEmailMasked.toLowerCase().includes(q) ||
        (DISTRICT_MAP[row.districtId]?.nameTh ?? '').toLowerCase().includes(q)
    );
  }, [creatorAuditList, creatorSearch]);

  const handleUpdateUser = async (
    targetUid: string,
    patch: {
      role?: 'admin' | 'agency' | 'viewer';
      districtScope?: DistrictId | 'all';
      isActive?: boolean;
      isDispatcher?: boolean;
      displayName?: string;
      agencyName?: string;
    }
  ) => {
    setSavingUid(targetUid);
    try {
      const updated = await repository.updateAdminUser(targetUid, patch);
      setUsersList((prev) => prev.map((u) => (u.uid === targetUid ? updated : u)));
      const latestLogs = await repository.getAuditLogs();
      setAuditLogs(latestLogs);
      onShowToast(`อัปเดตข้อมูลสิทธิ์ของ ${updated.displayName} เรียบร้อยแล้ว`);
      return true;
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสิทธิ์ผู้ใช้งานได้',
        'info'
      );
      return false;
    } finally {
      setSavingUid(null);
    }
  };

  const startEditUser = (u: AdminUserSummary) => {
    setEditingUid(u.uid);
    setEditDisplayName(u.displayName);
    setEditAgencyName(u.agencyName);
  };

  const handleSaveProfileEdit = async (uid: string) => {
    const trimmedName = editDisplayName.trim();
    const trimmedAgency = editAgencyName.trim();
    if (!trimmedName || !trimmedAgency) {
      onShowToast('กรุณากรอกชื่อผู้ใช้งานและชื่อหน่วยงานให้ครบถ้วน', 'info');
      return;
    }
    const ok = await handleUpdateUser(uid, {
      displayName: trimmedName,
      agencyName: trimmedAgency,
    });
    if (ok) {
      setEditingUid(null);
    }
  };

  const handleResetSample = async () => {
    setResetting(true);
    try {
      await onDataReset();
      setConfirmReset(false);
      await loadAdminData();
      onShowToast('คืนค่าข้อมูลตัวอย่าง 8 อำเภอเรียบร้อยแล้ว');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถคืนค่าข้อมูลตัวอย่างได้',
        'info'
      );
    } finally {
      setResetting(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const defaultLabel = `สำรองข้อมูลวันที่ ${new Date().toLocaleDateString('th-TH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })}`;
      const created = await repository.createAdminBackup(backupLabel.trim() || defaultLabel);
      setBackupLabel('');
      setBackups((prev) => [created, ...prev]);
      const latestLogs = await repository.getAuditLogs().catch(() => auditLogs);
      setAuditLogs(latestLogs);
      onShowToast(`สร้างชุดสำรองข้อมูล "${created.label}" เรียบร้อยแล้ว`);
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถสร้างชุดสำรองข้อมูลได้',
        'info'
      );
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleExportLiveJson = async () => {
    setExportingJson(true);
    try {
      const payload = await repository.exportLiveBackupJson();
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(payload, `chumphon-aed-backup-${dateStr}.json`);
      onShowToast(
        `ดาวน์โหลดไฟล์สำรองข้อมูลเรียบร้อย (${payload.devices.length} เครื่อง, ${payload.inspections.length} ประวัติตรวจ)`
      );
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถส่งออกไฟล์สำรองข้อมูลได้',
        'info'
      );
    } finally {
      setExportingJson(false);
    }
  };

  const handleDownloadSnapshotJson = async (snap: BackupSnapshotSummary) => {
    setDownloadingBackupId(snap.id);
    try {
      const payload = await repository.downloadBackupSnapshotJson(snap.id);
      const dateStr = snap.createdAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
      triggerJsonDownload(payload, `chumphon-aed-snapshot-${dateStr}-${snap.id.slice(0, 8)}.json`);
      onShowToast(`ดาวน์โหลดชุดสำรอง "${snap.label}" เรียบร้อยแล้ว`);
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถดาวน์โหลดชุดสำรองข้อมูลได้',
        'info'
      );
    } finally {
      setDownloadingBackupId(null);
    }
  };

  const handleRestoreSnapshot = async (snap: BackupSnapshotSummary) => {
    setRestoringId(snap.id);
    try {
      const res = await repository.restoreBackupSnapshot(snap.id);
      await onDataRestored({ devices: res.devices, inspections: res.inspections });
      setConfirmRestoreId(null);
      await loadAdminData();
      onShowToast(
        `กู้คืนข้อมูลจาก "${snap.label}" สำเร็จ (ระบบได้สำรองข้อมูลก่อนกู้คืนไว้ใน "${res.safetyBackup.label}" แล้ว)`
      );
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถกู้คืนข้อมูลจากชุดสำรองได้',
        'info'
      );
    } finally {
      setRestoringId(null);
    }
  };

  const handleDeleteSnapshot = async (snap: BackupSnapshotSummary) => {
    setDeletingBackupId(snap.id);
    try {
      await repository.deleteBackupSnapshot(snap.id);
      setBackups((prev) => prev.filter((item) => item.id !== snap.id));
      setConfirmDeleteBackupId(null);
      onShowToast(`ลบชุดสำรอง "${snap.label}" เรียบร้อยแล้ว`);
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถลบชุดสำรองข้อมูลได้',
        'info'
      );
    } finally {
      setDeletingBackupId(null);
    }
  };

  const handleBackupFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<BackupPayload>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.devices) ||
        !Array.isArray(parsed.inspections) ||
        !Array.isArray(parsed.statusHistory)
      ) {
        onShowToast(
          'รูปแบบไฟล์สำรองไม่ถูกต้อง กรุณาใช้ไฟล์ .json ที่ส่งออกจากระบบ CHUMPHON SMART AED เท่านั้น',
          'info'
        );
        return;
      }
      setUploadedBackup({
        fileName: file.name,
        payload: parsed as BackupPayload,
      });
    } catch {
      onShowToast('ไม่สามารถอ่านไฟล์ JSON ได้ กรุณาตรวจสอบความสมบูรณ์ของไฟล์', 'info');
    }
  };

  const handleConfirmJsonRestore = async () => {
    if (!uploadedBackup) return;
    setRestoringFromJson(true);
    try {
      const res = await repository.restoreBackupFromJson(uploadedBackup.payload);
      await onDataRestored({ devices: res.devices, inspections: res.inspections });
      setUploadedBackup(null);
      await loadAdminData();
      onShowToast(
        `กู้คืนข้อมูลจากไฟล์ ${uploadedBackup.fileName} เรียบร้อยแล้ว (สำรองข้อมูลก่อนหน้าไว้ใน "${res.safetyBackup.label}")`
      );
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'ไม่สามารถกู้คืนข้อมูลจากไฟล์ JSON ได้',
        'info'
      );
    } finally {
      setRestoringFromJson(false);
    }
  };

  const filteredLogs = useMemo(
    () =>
      actionFilter === 'all'
        ? auditLogs
        : auditLogs.filter((l) => l.action === actionFilter),
    [actionFilter, auditLogs]
  );

  const filteredStatusHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return statusHistory;
    return statusHistory.filter(
      (entry) =>
        entry.assetCode.toLowerCase().includes(q) ||
        entry.deviceLocation.toLowerCase().includes(q) ||
        entry.reason.toLowerCase().includes(q) ||
        (DISTRICT_MAP[entry.districtId]?.nameTh ?? '').toLowerCase().includes(q)
    );
  }, [historySearch, statusHistory]);

  return (
    <div className="space-y-6">
      {/* Header Summary Card */}
      <section className="bg-gradient-to-r from-[#EEF2FF] via-white to-[#ECFEFF] border border-indigo-200/90 rounded-2xl overflow-hidden shadow-xs">
        <div className="h-1 w-full bg-gradient-to-r from-indigo-600 via-blue-600 to-cyan-500" />
        <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-xs flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-extrabold bg-gradient-to-r from-indigo-950 via-blue-900 to-cyan-800 bg-clip-text text-transparent">
                จัดการผู้ใช้งาน ข้อมูลระบบ ประวัติสถานะ และสำรอง/กู้คืนข้อมูล
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                ผู้ดูแลระบบสามารถกำหนดสิทธิ์เจ้าหน้าที่ ตรวจสอบประวัติเปลี่ยนสถานะเครื่อง AED และสำรอง/กู้คืนข้อมูลทั้งระบบได้
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadAdminData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-blue-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>รีเฟรชข้อมูล</span>
            </button>

            {confirmReset ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleResetSample}
                  className="px-3 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg min-h-[38px]"
                >
                  {resetting ? 'กำลังคืนค่า...' : 'ยืนยันคืนค่าข้อมูลตัวอย่าง'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[38px]"
                >
                  ยกเลิก
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[38px]"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>คืนค่าข้อมูลตัวอย่าง</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Admin-Only App Usage & Visit Statistics */}
      <section
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        aria-label="สถิติการเข้าชมและการใช้งานระบบหลังบ้าน"
      >
        <div className="bg-gradient-to-br from-white to-sky-50/75 border border-sky-200 rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-700 to-sky-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Eye className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-600">ยอดเข้าชม / เปิดใช้งานรวมทั้งหมด</p>
            <p className="text-2xl font-bold text-slate-950 tabular-nums mt-0.5">
              {usageStats ? usageStats.totalVisits.toLocaleString('th-TH') : '—'}{' '}
              <span className="text-xs font-normal text-slate-500">ครั้ง</span>
            </p>
            {usageStats && (
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                {usageStats.lastVisitedAt
                  ? `ใช้งานล่าสุด: ${formatThaiDateTime(usageStats.lastVisitedAt)}`
                  : 'ยังไม่มีประวัติการเข้าใช้งาน'}
              </p>
            )}
          </div>
        </div>

        <div className="bg-gradient-to-br from-white to-rose-50/75 border border-rose-200 rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-rose-600 to-red-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Crosshair className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-600">ค้นหา AED ใกล้ฉันด้วย GPS</p>
            <p className="text-2xl font-bold text-rose-700 tabular-nums mt-0.5">
              {usageStats ? usageStats.gpsSearches.toLocaleString('th-TH') : '—'}{' '}
              <span className="text-xs font-normal text-slate-500">ครั้ง</span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">จำนวนครั้งที่กดค้นหาพิกัด GPS</p>
          </div>
        </div>

        <div className="bg-gradient-to-br from-white to-emerald-50/75 border border-emerald-200 rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Navigation className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-600">กดนำทาง Google Maps</p>
            <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
              {usageStats ? usageStats.navigationClicks.toLocaleString('th-TH') : '—'}{' '}
              <span className="text-xs font-normal text-slate-500">ครั้ง</span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
              <Activity className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>นับรวมต่อเนื่องในฐานข้อมูลกลาง</span>
            </p>
          </div>
        </div>
      </section>

      {/* Admin Notification Center */}
      <section className="bg-white border border-sky-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-sky-200/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-gradient-to-r from-sky-50 via-blue-50/40 to-white">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0 mt-0.5">
              <BellRing className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  กล่องแจ้งเตือนผู้ดูแลระบบ (Admin Notifications)
                </h3>
                {adminNotifications && adminNotifications.unreadCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-bold bg-rose-600 text-white rounded-md tabular-nums">
                    ยังไม่อ่าน {adminNotifications.unreadCount} รายการ
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                แจ้งเตือนทันทีเมื่อมีเจ้าหน้าที่เพิ่มเครื่อง AED จุดจอดรถพยาบาล EMS หรือประชาชนแจ้งปัญหาตู้
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {adminNotifications && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span className="px-2 py-1 rounded-md bg-amber-50 text-amber-900 border border-amber-200 tabular-nums">
                  AED รออนุมัติ {adminNotifications.pendingAedCount}
                </span>
                <span className="px-2 py-1 rounded-md bg-red-50 text-red-900 border border-red-200 tabular-nums">
                  EMS รออนุมัติ {adminNotifications.pendingEmsCount}
                </span>
                <span className="px-2 py-1 rounded-md bg-rose-50 text-rose-900 border border-rose-200 tabular-nums">
                  ปัญหาตู้รอตรวจ {adminNotifications.openIssueCount}
                </span>
              </div>
            )}

            {adminNotifications && adminNotifications.unreadCount > 0 && (
              <button
                type="button"
                disabled={markingRead}
                onClick={() => void handleMarkNotificationsRead()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-sky-50 disabled:opacity-50 rounded-lg"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{markingRead ? 'กำลังอัปเดต...' : 'อ่านทั้งหมดแล้ว'}</span>
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            กำลังโหลดการแจ้งเตือนผู้ดูแลระบบ...
          </div>
        ) : !adminNotifications || adminNotifications.notifications.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            ยังไม่มีการแจ้งเตือนใหม่สำหรับผู้ดูแลระบบในขณะนี้
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {adminNotifications.notifications.map((notif) => {
              const catMeta =
                notif.category === 'pending_ems'
                  ? {
                      label: 'คำขอรถพยาบาล EMS',
                      cls: 'bg-red-50 text-red-800 border-red-200',
                    }
                  : notif.category === 'pending_aed'
                    ? {
                        label: 'คำขอเพิ่ม AED',
                        cls: 'bg-amber-50 text-amber-900 border-amber-200',
                      }
                    : {
                        label: 'แจ้งปัญหาตู้ AED',
                        cls: 'bg-rose-50 text-rose-800 border-rose-200',
                      };

              return (
                <div
                  key={notif.id}
                  className={`px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                    notif.isRead ? 'bg-white' : 'bg-sky-50/45'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {!notif.isRead && (
                        <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" aria-hidden="true" />
                      )}
                      <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${catMeta.cls}`}>
                        {catMeta.label}
                      </span>
                      <span className="font-bold text-slate-900">{notif.title}</span>
                      {notif.districtId !== 'all' && (
                        <span className="text-slate-500">
                          ({DISTRICT_MAP[notif.districtId]?.nameTh ?? notif.districtId})
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">{notif.message}</p>
                    <p className="text-[11px] text-slate-400">
                      โดย {notif.actorRole} · {formatThaiDateTime(notif.createdAt)}
                    </p>
                  </div>

                  {!notif.isRead && (
                    <button
                      type="button"
                      disabled={markingRead}
                      onClick={() => void handleMarkNotificationsRead(notif.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-sky-50 disabled:opacity-50 rounded-md shrink-0 self-start sm:self-center"
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span>รับทราบ</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pending AED Approval Queue */}
      <section className="bg-white border border-amber-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-amber-200/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-gradient-to-r from-amber-50/90 via-orange-50/40 to-white">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Inbox className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  คิวรออนุมัติเพิ่มเครื่อง AED ใหม่ ({pendingSubmissions.length} รายการ)
                </h3>
                {pendingWaitingCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-bold bg-rose-600 text-white rounded-md tabular-nums">
                    รออนุมัติ {pendingWaitingCount} เครื่อง
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                เครื่อง AED ใหม่ทุกจุดจะรอผู้ดูแลระบบตรวจสอบพิกัดและตำบลก่อน — เมื่อกดอนุมัติระบบจะอัปเดตฐานข้อมูลกลางเป็น &quot;พร้อมใช้งาน&quot; และอัปเดตสถานะ 70 ตำบลทันที
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'pending',
                  label: `รออนุมัติ (${pendingWaitingCount})`,
                },
                {
                  id: 'approved',
                  label: `อนุมัติแล้ว (${pendingSubmissions.filter((s) => s.approvalStatus === 'approved').length})`,
                },
                {
                  id: 'rejected',
                  label: `ไม่อนุมัติ (${pendingSubmissions.filter((s) => s.approvalStatus === 'rejected').length})`,
                },
                {
                  id: 'all',
                  label: `ทั้งหมด (${pendingSubmissions.length})`,
                },
              ] as { id: PendingAedApprovalStatus | 'all'; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPendingFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  pendingFilter === tab.id
                    ? 'bg-amber-700 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-amber-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            กำลังโหลดรายการคำขอเพิ่มเครื่อง AED...
          </div>
        ) : filteredPendingSubmissions.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            {pendingFilter === 'pending'
              ? 'ไม่มีคำขอเพิ่มเครื่อง AED ที่รอการอนุมัติในขณะนี้'
              : 'ไม่มีรายการคำขอเพิ่มเครื่อง AED ในหมวดหมู่นี้'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 max-h-[540px] overflow-y-auto">
            {filteredPendingSubmissions.map((sub) => {
              const isBusy = processingPendingId === sub.id;
              const isPending = sub.approvalStatus === 'pending';
              const districtSubs = getSubdistrictsByDistrict(sub.districtId);
              const selectedSubId = pendingSubdistrictDrafts[sub.id] ?? sub.subdistrictId;
              const selectedSubName = selectedSubId ? SUBDISTRICT_MAP[selectedSubId]?.nameTh : '';
              const is24hChecked = pending24hDrafts[sub.id] ?? sub.is24Hours;
              const mapsPreviewUrl = `https://www.google.com/maps?q=${sub.lat},${sub.lng}`;

              return (
                <div key={sub.id} className="p-4 sm:px-5 space-y-3 bg-white hover:bg-amber-50/20">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-slate-900">
                          {sub.locationName}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-sky-50 text-blue-800 border border-sky-200 rounded">
                          {sub.submitSource === 'import_google_maps' || sub.submitSource === 'google_maps'
                            ? 'นำเข้าจาก Google Maps'
                            : 'ลงทะเบียนใหม่'}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                            sub.approvalStatus === 'pending'
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : sub.approvalStatus === 'approved'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          {sub.approvalStatus === 'pending'
                            ? 'รอแอดมินอนุมัติ'
                            : sub.approvalStatus === 'approved'
                              ? 'อนุมัติเปิดใช้งานแล้ว'
                              : 'ไม่อนุมัติ'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span className="font-semibold text-blue-900">
                          {DISTRICT_MAP[sub.districtId]?.nameTh ?? sub.districtId}
                          {selectedSubName ? ` · ${selectedSubName}` : ''}
                        </span>
                        <span>· {sub.locationCategory}</span>
                        <span>· หน่วยงาน: {sub.agencyName}</span>
                      </div>

                      {sub.addressDetail && (
                        <p className="text-xs text-slate-600">ที่ตั้ง: {sub.addressDetail}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <MapPin className="w-3 h-3 text-rose-600" aria-hidden="true" />
                          <span>
                            {sub.lat.toFixed(5)}, {sub.lng.toFixed(5)}
                          </span>
                        </span>
                        <a
                          href={mapsPreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                        >
                          <span>ตรวจพิกัดบน Google Maps</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <span>
                            ส่งโดย {sub.submittedByRole} · {formatThaiDateTime(sub.createdAt)}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {isPending ? (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-center">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            ยืนยัน / แก้ไขตำบลก่อนอนุมัติ
                          </label>
                          <select
                            value={selectedSubId}
                            disabled={isBusy}
                            onChange={(e) =>
                              setPendingSubdistrictDrafts((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            {districtSubs.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.nameTh}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <span className="block text-[11px] font-semibold text-slate-700 mb-1">
                            เวลาที่เปิดให้บริการ
                          </span>
                          <div
                            role="radiogroup"
                            aria-label="เวลาที่เปิดให้บริการ"
                            className="grid grid-cols-2 gap-1.5"
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={is24hChecked}
                              disabled={isBusy}
                              onClick={() =>
                                setPending24hDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: true,
                                }))
                              }
                              className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                is24hChecked
                                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              ตลอด 24 ชม.
                            </button>
                            <button
                              type="button"
                              role="radio"
                              aria-checked={!is24hChecked}
                              disabled={isBusy}
                              onClick={() =>
                                setPending24hDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: false,
                                }))
                              }
                              className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                !is24hChecked
                                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              ตามเวลาทำการ
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            หมายเหตุการตรวจสอบ (ถ้ามี)
                          </label>
                          <input
                            type="text"
                            maxLength={400}
                            disabled={isBusy}
                            value={pendingReviewNoteDrafts[sub.id] ?? ''}
                            onChange={(e) =>
                              setPendingReviewNoteDrafts((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value,
                              }))
                            }
                            placeholder="ระบุเหตุผล/หมายเหตุการอนุมัติ..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectPendingAed(sub)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-50 rounded-lg"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>ไม่อนุมัติ</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprovePendingAed(sub)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg shadow-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {isBusy ? 'กำลังดำเนินการ...' : 'อนุมัติ (พร้อมใช้งานทันที)'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      พิจารณาโดย <strong className="text-slate-700">{sub.reviewedByRole}</strong>
                      {sub.reviewedAt ? ` · ${formatThaiDateTime(sub.reviewedAt)}` : ''}
                      {sub.reviewNote ? ` · หมายเหตุ: ${sub.reviewNote}` : ''}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pending EMS / Ambulance Station Approval Queue */}
      <section className="bg-white border border-red-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-red-200/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-gradient-to-r from-red-50/85 via-rose-50/40 to-white">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Ambulance className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  คิวรออนุมัติจุดจอดรถพยาบาล / EMS ใหม่ ({pendingEmsSubmissions.length} รายการ)
                </h3>
                {pendingEmsWaitingCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-bold bg-rose-600 text-white rounded-md tabular-nums">
                    รออนุมัติ {pendingEmsWaitingCount} จุด
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                จุดจอดรถพยาบาลที่เพิ่มเข้ามาใหม่ทุกจุดจะแจ้งเตือนแอดมินเพื่อตรวจสอบพิกัด ระดับหน่วย (ALS/BLS/FR/เรือพยาบาล) และอนุมัติก่อนเผยแพร่บนแผนที่และศูนย์สั่งการ 1669
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'pending',
                  label: `รออนุมัติ (${pendingEmsWaitingCount})`,
                },
                {
                  id: 'approved',
                  label: `อนุมัติแล้ว (${pendingEmsSubmissions.filter((s) => s.approvalStatus === 'approved').length})`,
                },
                {
                  id: 'rejected',
                  label: `ไม่อนุมัติ (${pendingEmsSubmissions.filter((s) => s.approvalStatus === 'rejected').length})`,
                },
                {
                  id: 'all',
                  label: `ทั้งหมด (${pendingEmsSubmissions.length})`,
                },
              ] as { id: PendingEmsApprovalStatus | 'all'; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPendingEmsFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  pendingEmsFilter === tab.id
                    ? 'bg-red-700 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-red-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            กำลังโหลดรายการคำขอเพิ่มจุดจอดรถพยาบาล...
          </div>
        ) : filteredPendingEmsSubmissions.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
            {pendingEmsFilter === 'pending'
              ? 'ไม่มีคำขอเพิ่มจุดจอดรถพยาบาลที่รอการอนุมัติในขณะนี้'
              : 'ไม่มีรายการคำขอเพิ่มจุดจอดรถพยาบาลในหมวดหมู่นี้'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 max-h-[540px] overflow-y-auto">
            {filteredPendingEmsSubmissions.map((sub) => {
              const isBusy = processingPendingEmsId === sub.id;
              const isPending = sub.approvalStatus === 'pending';
              const districtSubs = getSubdistrictsByDistrict(sub.districtId);
              const selectedSubId = pendingEmsSubdistrictDrafts[sub.id] ?? sub.subdistrictId;
              const selectedSubName = selectedSubId ? SUBDISTRICT_MAP[selectedSubId]?.nameTh : '';
              const selectedLevel = pendingEmsLevelDrafts[sub.id] ?? sub.unitLevel;
              const is24hChecked = pendingEms24hDrafts[sub.id] ?? sub.is24Hours;
              const hasAedChecked = pendingEmsHasAedDrafts[sub.id] ?? sub.hasAed;
              const mapsPreviewUrl = `https://www.google.com/maps?q=${sub.lat},${sub.lng}`;

              return (
                <div key={sub.id} className="p-4 sm:px-5 space-y-3 bg-white hover:bg-rose-50/20">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-slate-900">
                          {sub.stationName}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-bold bg-red-50 text-red-800 border border-red-200 rounded">
                          {selectedLevel} · รถ {sub.vehicleCount} คัน
                        </span>
                        {hasAedChecked && (
                          <span className="px-2 py-0.5 text-[11px] font-bold bg-blue-700 text-white rounded">
                            +AED ประจำจุด
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                            sub.approvalStatus === 'pending'
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : sub.approvalStatus === 'approved'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          {sub.approvalStatus === 'pending'
                            ? 'รอแอดมินอนุมัติ'
                            : sub.approvalStatus === 'approved'
                              ? 'อนุมัติเปิดปฏิบัติการแล้ว'
                              : 'ไม่อนุมัติ'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span className="font-semibold text-blue-900">
                          {DISTRICT_MAP[sub.districtId]?.nameTh ?? sub.districtId}
                          {selectedSubName ? ` · ${selectedSubName}` : ''}
                        </span>
                        <span>· หน่วยงาน: {sub.agencyName}</span>
                        {sub.contactPhone && <span>· โทร {sub.contactPhone}</span>}
                        {sub.radioChannel && <span>· ว. {sub.radioChannel}</span>}
                      </div>

                      {sub.addressDetail && (
                        <p className="text-xs text-slate-600">ที่ตั้ง: {sub.addressDetail}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <MapPin className="w-3 h-3 text-rose-600" aria-hidden="true" />
                          <span>
                            {sub.lat.toFixed(5)}, {sub.lng.toFixed(5)}
                          </span>
                        </span>
                        <a
                          href={mapsPreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                        >
                          <span>ตรวจพิกัดบน Google Maps</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <span>
                            ส่งโดย {sub.submittedByRole} · {formatThaiDateTime(sub.createdAt)}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {isPending ? (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-center">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            ระดับหน่วยปฏิบัติการ
                          </label>
                          <select
                            value={selectedLevel}
                            disabled={isBusy}
                            onChange={(e) =>
                              setPendingEmsLevelDrafts((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value as EmsUnitLevel,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-600"
                          >
                            <option value="ALS">ALS · ขั้นสูง (แดง)</option>
                            <option value="BLS">BLS · พื้นฐาน (เหลือง)</option>
                            <option value="FR">FR · กู้ชีพ/มูลนิธิ (เขียว)</option>
                            <option value="BOAT">เรือพยาบาล (ฟ้า)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            ยืนยัน / แก้ไขตำบลก่อนอนุมัติ
                          </label>
                          <select
                            value={selectedSubId}
                            disabled={isBusy}
                            onChange={(e) =>
                              setPendingEmsSubdistrictDrafts((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-600"
                          >
                            {districtSubs.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.nameTh}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1 pt-2 md:pt-4">
                          <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={is24hChecked}
                              disabled={isBusy}
                              onChange={(e) =>
                                setPendingEms24hDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 text-red-600 border-slate-300 rounded focus:ring-red-600"
                            />
                            <span>ปฏิบัติการ 24 ชม.</span>
                          </label>
                          <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hasAedChecked}
                              disabled={isBusy}
                              onChange={(e) =>
                                setPendingEmsHasAedDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 text-blue-700 border-slate-300 rounded focus:ring-blue-600"
                            />
                            <span>มีเครื่อง AED (+AED)</span>
                          </label>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            หมายเหตุการตรวจสอบ (ถ้ามี)
                          </label>
                          <input
                            type="text"
                            maxLength={400}
                            disabled={isBusy}
                            value={pendingEmsReviewNoteDrafts[sub.id] ?? ''}
                            onChange={(e) =>
                              setPendingEmsReviewNoteDrafts((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value,
                              }))
                            }
                            placeholder="ระบุเหตุผล/หมายเหตุการอนุมัติ..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-600"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectPendingEms(sub)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-50 rounded-lg"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>ไม่อนุมัติ</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprovePendingEms(sub)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg shadow-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {isBusy ? 'กำลังดำเนินการ...' : 'อนุมัติ (เปิดใช้งานบนแผนที่ทันที)'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      พิจารณาโดย <strong className="text-slate-700">{sub.reviewedByRole}</strong>
                      {sub.reviewedAt ? ` · ${formatThaiDateTime(sub.reviewedAt)}` : ''}
                      {sub.reviewNote ? ` · หมายเหตุ: ${sub.reviewNote}` : ''}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Users Management Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-gradient-to-r from-sky-50/70 to-white">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                จัดการผู้ใช้งานและสิทธิ์การแก้ไขข้อมูล ({usersList.length} บัญชี)
              </h3>
              <p className="text-xs text-slate-500">
                บัญชีใหม่จะเริ่มเป็น &quot;ผู้ใช้ทั่วไป (ดูอย่างเดียว)&quot; เพื่อความปลอดภัย ต้องให้ผู้ดูแลระบบอนุมัติเป็นเจ้าหน้าที่ก่อนจึงจะแก้ไขข้อมูลได้
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">กำลังโหลดรายชื่อผู้ใช้งาน...</div>
        ) : usersList.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">ยังไม่มีบัญชีผู้ใช้งานที่ลงทะเบียน</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">บทบาท / หน่วยงาน</th>
                  <th className="py-3 px-4 whitespace-nowrap">ระดับสิทธิ์</th>
                  <th className="py-3 px-4 whitespace-nowrap">ขอบเขตพื้นที่ (อำเภอ)</th>
                  <th className="py-3 px-4 whitespace-nowrap text-center">ศูนย์สั่งการ 1669</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">สถานะบัญชี</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersList.map((u) => {
                  const isSelf = u.uid === currentUserId;
                  const isBusy = savingUid === u.uid;
                  const isEditing = editingUid === u.uid;
                  return (
                    <tr key={u.uid} className="hover:bg-sky-50/40">
                      <td className="py-3.5 px-4 align-middle">
                        {isEditing ? (
                          <div className="space-y-2 max-w-sm">
                            <input
                              type="text"
                              value={editDisplayName}
                              onChange={(e) => setEditDisplayName(e.target.value)}
                              placeholder="ชื่อตำแหน่ง / บทบาทผู้ใช้งาน"
                              aria-label="แก้ไขชื่อผู้ใช้งาน"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            <input
                              type="text"
                              value={editAgencyName}
                              onChange={(e) => setEditAgencyName(e.target.value)}
                              placeholder="ชื่อหน่วยงาน / มูลนิธิ"
                              aria-label="แก้ไขชื่อหน่วยงาน"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveProfileEdit(u.uid)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
                              >
                                <Check className="w-3 h-3" aria-hidden="true" />
                                บันทึก
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUid(null)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                                ยกเลิก
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-slate-900">{u.displayName}</p>
                              {isSelf && (
                                <span className="px-2 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-800 rounded-md">
                                  บัญชีของคุณ
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => startEditUser(u)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-blue-700 hover:bg-sky-50 rounded"
                                title="แก้ไขชื่อ / หน่วยงาน"
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                                <span>แก้ไข</span>
                              </button>
                            </div>
                            <p className="text-xs text-slate-600">{u.agencyName}</p>
                            <p className="text-[11px] font-mono text-slate-400">
                              {u.emailMasked} · เข้าระบบเมื่อ {formatThaiDateTime(u.createdAt)}
                            </p>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-middle whitespace-nowrap">
                        <select
                          aria-label={`กำหนดสิทธิ์ ${u.displayName}`}
                          value={u.role}
                          disabled={isBusy || isSelf}
                          onChange={(e) =>
                            handleUpdateUser(u.uid, {
                              role: e.target.value as 'admin' | 'agency' | 'viewer',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="admin">ผู้ดูแลระบบจังหวัด (Admin)</option>
                          <option value="agency">เจ้าหน้าที่หน่วยงาน (Agency)</option>
                          <option value="viewer">ผู้ใช้ทั่วไป (ดูอย่างเดียว / รออนุมัติ)</option>
                        </select>
                      </td>

                      <td className="py-3.5 px-4 align-middle whitespace-nowrap">
                        <select
                          aria-label={`กำหนดพื้นที่ของ ${u.displayName}`}
                          value={u.districtScope}
                          disabled={isBusy || u.role !== 'agency'}
                          onChange={(e) =>
                            handleUpdateUser(u.uid, {
                              districtScope: e.target.value as DistrictId | 'all',
                            })
                          }
                          className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="all">ทุกอำเภอ (ทั้งจังหวัด)</option>
                          {CHUMPHON_DISTRICTS.map((d) => (
                            <option key={d.id} value={d.id}>
                              เฉพาะ {d.nameTh}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3.5 px-4 align-middle whitespace-nowrap text-center">
                        {u.role === 'admin' ? (
                          <span className="inline-flex items-center px-2.5 py-1 text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-md">
                            เข้าถึงอัตโนมัติ (Admin)
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || !u.isActive}
                            onClick={() =>
                              handleUpdateUser(u.uid, { isDispatcher: !u.isDispatcher })
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors disabled:opacity-50 ${
                              u.isDispatcher
                                ? 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span>{u.isDispatcher ? 'เปิดสิทธิ์ 1669' : 'ปิด'}</span>
                          </button>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-middle whitespace-nowrap text-right">
                        <button
                          type="button"
                          disabled={isBusy || isSelf}
                          onClick={() =>
                            handleUpdateUser(u.uid, { isActive: !u.isActive })
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors disabled:opacity-50 ${
                            u.isActive
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          {u.isActive ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>เปิดใช้งาน</span>
                            </>
                          ) : (
                            <>
                              <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>ระงับสิทธิ์</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* AED Creator Audit Registry */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-indigo-50/60 via-white to-sky-50/40">
          <div className="flex items-center gap-2.5">
            <UserCheck className="w-5 h-5 text-indigo-700 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                ทะเบียนตรวจสอบผู้เพิ่มข้อมูลเครื่อง AED ({filteredCreatorAuditList.length} เครื่อง)
              </h3>
              <p className="text-xs text-slate-500">
                ตรวจสอบแหล่งที่มาและบัญชีผู้เพิ่มเครื่อง AED ทั้ง 8 อำเภอ (ฐานข้อมูลเดิมและคำขอที่ได้รับอนุมัติ)
              </p>
            </div>
          </div>

          <div className="relative min-w-[230px]">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={creatorSearch}
              onChange={(e) => setCreatorSearch(e.target.value)}
              placeholder="ค้นหารหัส สถานที่ อำเภอ ผู้เพิ่ม..."
              aria-label="ค้นหาผู้เพิ่มเครื่อง AED"
              className="w-full pl-8 pr-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-center text-sm text-slate-500">
            กำลังโหลดทะเบียนผู้เพิ่มข้อมูลเครื่อง AED...
          </div>
        ) : filteredCreatorAuditList.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            ไม่พบข้อมูลเครื่อง AED ตามเงื่อนไขที่ค้นหา
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
                <tr>
                  <th className="py-2.5 px-4">รหัส / สถานที่ติดตั้ง</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">อำเภอ</th>
                  <th className="py-2.5 px-4">ผู้เพิ่มข้อมูล (บทบาท / บัญชี)</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">ช่องทาง / วันที่เพิ่ม</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCreatorAuditList.map((row) => (
                  <tr key={row.deviceId} className="hover:bg-sky-50/40">
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900">{row.locationName}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {row.assetCode} · {row.agencyName}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium text-slate-700">
                      {DISTRICT_MAP[row.districtId]?.nameTh ?? row.districtId}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-semibold text-slate-800">{row.createdByRole}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {row.createdByEmailMasked || '—'}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded mb-0.5">
                        {SOURCE_LABELS[row.changeSource] || row.changeSource}
                      </span>
                      <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {formatThaiDateTime(row.createdAt)}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-right">
                      <AedStatusIndicator status={row.status} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Backup & Restore System */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-gradient-to-r from-emerald-50/60 via-white to-sky-50/50">
          <div className="flex items-center gap-2.5">
            <DatabaseBackup className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                ระบบสำรองและกู้คืนข้อมูล (Backup &amp; Restore)
              </h3>
              <p className="text-xs text-slate-500">
                สำรองข้อมูลทะเบียนเครื่อง AED ผลตรวจเช็ก ประวัติเปลี่ยนสถานะ และค่าแจ้งเตือนลงฐานข้อมูลกลาง หรือส่งออก/นำเข้าเป็นไฟล์ JSON (สำรองอัตโนมัติก่อนกู้คืนทุกครั้ง)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingJson}
              onClick={handleExportLiveJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg min-h-[38px]"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{exportingJson ? 'กำลังส่งออก...' : 'ดาวน์โหลดไฟล์สำรอง (.json)'}</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileSelected}
              className="hidden"
              aria-label="เลือกไฟล์สำรอง JSON เพื่อนำเข้ากู้คืน"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg min-h-[38px]"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>นำเข้าไฟล์สำรอง (.json)</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Create snapshot form */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={backupLabel}
              onChange={(e) => setBackupLabel(e.target.value)}
              placeholder="ระบุชื่อชุดสำรองข้อมูล (เช่น สำรองก่อนปรับปรุงทะเบียนประจำเดือน)"
              aria-label="ชื่อชุดสำรองข้อมูล"
              className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="button"
              disabled={creatingBackup}
              onClick={handleCreateBackup}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg min-h-[40px] shrink-0"
            >
              <DatabaseBackup className="w-4 h-4" aria-hidden="true" />
              <span>{creatingBackup ? 'กำลังสำรอง...' : 'สร้างชุดสำรองบนฐานข้อมูล'}</span>
            </button>
          </div>

          {/* Pending JSON File Upload Restore Preview */}
          {uploadedBackup && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <FileJson className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-amber-950">
                      พร้อมกู้คืนข้อมูลจากไฟล์: {uploadedBackup.fileName}
                    </p>
                    <p className="text-amber-900">
                      พบเครื่อง AED {uploadedBackup.payload.devices.length} เครื่อง · ประวัติตรวจเช็ก{' '}
                      {uploadedBackup.payload.inspections.length} รายการ · ประวัติเปลี่ยนสถานะ{' '}
                      {uploadedBackup.payload.statusHistory.length} รายการ
                    </p>
                    <p className="text-amber-800">
                      ส่งออกเมื่อ: {formatThaiDateTime(uploadedBackup.payload.exportedAt)} · ระบบจะสำรองข้อมูลปัจจุบันอัตโนมัติก่อนเขียนทับ
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={restoringFromJson}
                  onClick={handleConfirmJsonRestore}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
                >
                  <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{restoringFromJson ? 'กำลังกู้คืน...' : 'ยืนยันกู้คืนข้อมูลจากไฟล์นี้'}</span>
                </button>
                <button
                  type="button"
                  disabled={restoringFromJson}
                  onClick={() => setUploadedBackup(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          )}

          {/* Snapshots List */}
          {backups.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              ยังไม่มีชุดสำรองข้อมูลที่บันทึกไว้ในฐานข้อมูล — กด &quot;สร้างชุดสำรองบนฐานข้อมูล&quot; เพื่อเริ่มต้นสำรองข้อมูล
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {backups.map((snap) => {
                const isConfirmingRestore = confirmRestoreId === snap.id;
                const isConfirmingDelete = confirmDeleteBackupId === snap.id;
                const isBusy =
                  restoringId === snap.id ||
                  deletingBackupId === snap.id ||
                  downloadingBackupId === snap.id;

                return (
                  <div
                    key={snap.id}
                    className="px-4 py-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-slate-900">{snap.label}</p>
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-sky-50 text-blue-800 border border-sky-200 rounded-md tabular-nums">
                          {snap.deviceCount} เครื่อง · {snap.inspectionCount} ผลตรวจ · {snap.statusHistoryCount} ประวัติสถานะ
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        สำรองโดย {snap.createdByRole} · เมื่อ {formatThaiDateTime(snap.createdAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDownloadSnapshotJson(snap)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{downloadingBackupId === snap.id ? 'กำลังโหลด...' : 'ดาวน์โหลด .json'}</span>
                      </button>

                      {isConfirmingRestore ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRestoreSnapshot(snap)}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
                          >
                            {restoringId === snap.id ? 'กำลังกู้คืน...' : 'ยืนยันกู้คืน'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRestoreId(null)}
                            className="px-2.5 py-1.5 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteBackupId(null);
                            setConfirmRestoreId(snap.id);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 disabled:opacity-50 rounded-lg"
                        >
                          <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>กู้คืนข้อมูล</span>
                        </button>
                      )}

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteSnapshot(snap)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
                          >
                            {deletingBackupId === snap.id ? 'กำลังลบ...' : 'ยืนยันลบ'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteBackupId(null)}
                            className="px-2 py-1.5 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmRestoreId(null);
                            setConfirmDeleteBackupId(snap.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 disabled:opacity-50 rounded-lg"
                          aria-label={`ลบชุดสำรอง ${snap.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Global AED Status Change History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-sky-50/60 to-white">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                ประวัติการเปลี่ยนสถานะเครื่อง AED ทั้งหมด ({filteredStatusHistory.length} รายการ)
              </h3>
              <p className="text-xs text-slate-500">
                บันทึกทุกครั้งที่มีการลงทะเบียนหรือเปลี่ยนสถานะอุปกรณ์ (พร้อมใช้งาน / เฝ้าระวัง / ชำรุด)
              </p>
            </div>
          </div>

          <input
            type="search"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="ค้นหาจากสถานที่ อำเภอ หรือสาเหตุ..."
            aria-label="ค้นหาประวัติการเปลี่ยนสถานะเครื่อง AED"
            className="px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white min-w-[230px]"
          />
        </div>

        {filteredStatusHistory.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            ยังไม่มีประวัติการเปลี่ยนสถานะเครื่อง AED ที่ตรงกับเงื่อนไข
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {filteredStatusHistory.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 hover:bg-slate-50/70"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900">{entry.deviceLocation}</span>
                    <span className="text-slate-500">
                      ({DISTRICT_MAP[entry.districtId]?.nameTh ?? entry.districtId})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {entry.previousStatus ? (
                      <>
                        <AedStatusIndicator status={entry.previousStatus} compact />
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        <AedStatusIndicator status={entry.newStatus} compact />
                      </>
                    ) : (
                      <>
                        <span className="text-slate-500">สถานะเริ่มต้น:</span>
                        <AedStatusIndicator status={entry.newStatus} compact />
                      </>
                    )}
                    <span className="text-slate-400">·</span>
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-medium">
                      {SOURCE_LABELS[entry.changeSource] || entry.changeSource}
                    </span>
                  </div>

                  {entry.reason && (
                    <p className="text-xs text-slate-600">สาเหตุ / หมายเหตุ: {entry.reason}</p>
                  )}
                </div>

                <div className="text-left lg:text-right text-[11px] text-slate-500 shrink-0">
                  <p className="font-medium text-slate-700">{entry.changedByRole}</p>
                  <p className="font-mono tabular-nums">{formatThaiDateTime(entry.changedAt)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Audit Log Viewer */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                บันทึกประวัติการแก้ไขข้อมูล (Audit Log)
              </h3>
              <p className="text-xs text-slate-500">
                แสดงประวัติการเพิ่ม แก้ไข ลบเครื่อง AED การบันทึกผลตรวจ การปรับสิทธิ์ และการสำรอง/กู้คืน ({filteredLogs.length} รายการ)
              </p>
            </div>
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="กรองตามประเภทกิจกรรม"
            className="px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">ทุกกิจกรรม</option>
            {Object.entries(ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            ยังไม่มีบันทึกประวัติการใช้งานตามตัวกรองที่เลือก
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
            {filteredLogs.map((log) => (
              <div key={log.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-slate-50/70">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 text-blue-800 border border-sky-200 font-semibold">
                      {ACTION_LABELS[log.action] || log.action}
                    </span>
                    <span className="font-semibold text-slate-900 truncate">
                      {log.targetLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{log.summary}</p>
                </div>
                <div className="text-left sm:text-right text-[11px] text-slate-500 shrink-0">
                  <p className="font-medium text-slate-700">{log.actorRole}</p>
                  <p className="font-mono tabular-nums">{formatThaiDateTime(log.createdAt)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* District Reference Note */}
      <p className="text-xs text-slate-500 text-center">
        ข้อมูลครอบคลุมทั้ง {Object.keys(DISTRICT_MAP).length} อำเภอของจังหวัดชุมพร · จัดเก็บบนฐานข้อมูลกลาง Cloud SQL
      </p>
    </div>
  );
}
