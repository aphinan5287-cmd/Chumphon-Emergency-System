export type DistrictId =
  | 'mueang'
  | 'thasae'
  | 'pathio'
  | 'langsuan'
  | 'lamae'
  | 'phato'
  | 'sawi'
  | 'thungtako';

export interface DistrictInfo {
  id: DistrictId;
  code: string;
  nameTh: string;
  nameEn: string;
  centerLat: number;
  centerLng: number;
  labelX: number;
  labelY: number;
  svgPath: string;
  areaSqKm: number;
}

export type AedStatus = 'ready' | 'warning' | 'out_of_service';

export type LocationCategory =
  | 'โรงพยาบาล/สาธารณสุข'
  | 'สถานที่ราชการ'
  | 'สถานีขนส่ง/ท่าเรือ/สนามบิน'
  | 'สถานศึกษา'
  | 'ตลาด/ศูนย์การค้า'
  | 'แหล่งท่องเที่ยว/อุทยาน'
  | 'มูลนิธิ/สมาคม';

export interface AedDevice {
  id: string;
  assetCode: string;
  serialNumber: string;
  brandModel: string;
  districtId: DistrictId;
  subdistrictId?: string;
  locationName: string;
  locationCategory: LocationCategory;
  addressDetail: string;
  agencyName: string;
  lat: number;
  lng: number;
  status: AedStatus;
  batteryExpiry: string; // YYYY-MM-DD
  padExpiry: string; // YYYY-MM-DD
  lastInspectionDate: string; // YYYY-MM-DD
  is24Hours: boolean;
  notes: string;
  updatedAt: string;
}

export type InspectionResult = 'normal' | 'needs_attention' | 'failed';

export interface AedInspection {
  id: string;
  deviceId: string;
  assetCode: string;
  deviceLocation: string;
  districtId: DistrictId;
  inspectedAt: string; // YYYY-MM-DD
  inspectorRole: string; // Institutional role only (no personal PII)
  batteryOk: boolean;
  padsOk: boolean;
  statusLightOk: boolean;
  cabinetAlarmOk: boolean;
  result: InspectionResult;
  notes: string;
}

export type UserRole = 'guest' | 'viewer' | 'agency' | 'admin';

export interface AuthUser {
  id: string;
  role: UserRole;
  displayName: string;
  agencyName: string;
  districtScope: DistrictId | 'all';
  isDispatcher?: boolean;
  dispatcherEnabled?: boolean;
}

export interface AdminUserSummary {
  uid: string;
  emailMasked: string;
  role: 'admin' | 'agency' | 'viewer';
  displayName: string;
  agencyName: string;
  districtScope: DistrictId | 'all';
  isActive: boolean;
  isDispatcher: boolean;
  createdAt: string;
}

export type AuditActionType =
  | 'create_device'
  | 'update_device'
  | 'delete_device'
  | 'status_change'
  | 'import_google_maps'
  | 'create_inspection'
  | 'update_user_role'
  | 'update_alert_settings'
  | 'dispatch_alert'
  | 'create_backup'
  | 'restore_backup'
  | 'reset_sample'
  | 'review_issue_report'
  | 'submit_pending_aed'
  | 'approve_pending_aed'
  | 'reject_pending_aed'
  | 'create_ems_station'
  | 'update_ems_station'
  | 'delete_ems_station'
  | 'submit_pending_ems'
  | 'approve_pending_ems'
  | 'reject_pending_ems';

export type PendingAedApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface PendingAedSubmission {
  id: string;
  serialNumber: string;
  brandModel: string;
  districtId: DistrictId;
  subdistrictId: string;
  locationName: string;
  locationCategory: LocationCategory;
  addressDetail: string;
  agencyName: string;
  lat: number;
  lng: number;
  requestedStatus: AedStatus;
  batteryExpiry: string;
  padExpiry: string;
  lastInspectionDate: string;
  is24Hours: boolean;
  notes: string;
  submitSource: 'manual' | 'import_google_maps' | 'google_maps';
  submittedByRole: string;
  submittedByUid: string;
  approvalStatus: PendingAedApprovalStatus;
  reviewNote: string;
  reviewedByRole: string;
  approvedDeviceId: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export type IssueReportType =
  | 'cabinet_damaged'
  | 'power_or_pad_issue'
  | 'device_missing'
  | 'location_incorrect'
  | 'other';

export type IssueReportReviewStatus = 'pending' | 'reviewed' | 'resolved' | 'dismissed';

export interface AedIssueReport {
  id: string;
  deviceId: string;
  assetCode: string;
  deviceLocation: string;
  districtId: DistrictId;
  issueType: IssueReportType;
  description: string;
  reporterNote: string;
  reviewStatus: IssueReportReviewStatus;
  reviewedByRole: string;
  resolutionNote: string;
  createdAt: string;
  reviewedAt: string | null;
}

export type StatusChangeSource =
  | 'create_device'
  | 'edit_device'
  | 'inspection'
  | 'import_google_maps'
  | 'restore_backup'
  | 'reset_sample';

export interface AedStatusHistoryEntry {
  id: string;
  deviceId: string;
  assetCode: string;
  deviceLocation: string;
  districtId: DistrictId;
  previousStatus: AedStatus | null;
  newStatus: AedStatus;
  changeSource: StatusChangeSource | string;
  reason: string;
  changedByRole: string;
  changedAt: string;
}

export interface BackupSnapshotSummary {
  id: string;
  label: string;
  deviceCount: number;
  inspectionCount: number;
  statusHistoryCount: number;
  createdByRole: string;
  createdAt: string;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  label?: string;
  devices: AedDevice[];
  inspections: AedInspection[];
  statusHistory: AedStatusHistoryEntry[];
  alertThresholds?: AlertThresholds;
}

export interface AuditLogEntry {
  id: string;
  action: AuditActionType | string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  actorRole: string;
  actorUid: string;
  summary: string;
  createdAt: string;
}

export interface AlertThresholds {
  expiryWarningDays: number;
  inspectionOverdueDays: number;
}

export interface AdminAlertSettings extends AlertThresholds {
  webhookEnabled: boolean;
  hasWebhookUrl: boolean;
  webhookPreview: string;
  updatedAt: string;
}

export interface AlertDeviceItem {
  id: string;
  assetCode: string;
  locationName: string;
  districtId: DistrictId;
  agencyName: string;
  status: AedStatus;
  batteryExpiry: string;
  padExpiry: string;
  lastInspectionDate: string;
  batteryDaysLeft: number;
  padDaysLeft: number;
  daysSinceInspection: number;
  reasons: ('out_of_service' | 'warning_status' | 'battery_expiring' | 'pad_expiring' | 'inspection_overdue')[];
}

export interface AlertsSummary {
  thresholds: AlertThresholds;
  totalAlertDevices: number;
  outOfServiceCount: number;
  expiringCount: number;
  overdueInspectionCount: number;
  items: AlertDeviceItem[];
}

export interface AppUsageStats {
  totalVisits: number;
  gpsSearches: number;
  navigationClicks: number;
  lastVisitedAt: string | null;
}

export type EmsUnitLevel = 'ALS' | 'BLS' | 'FR' | 'BOAT';

export type EmsUnitStatus = 'ready' | 'on_mission' | 'off_duty' | 'maintenance';

export interface EmsStation {
  id: string;
  stationCode: string;
  stationName: string;
  unitLevel: EmsUnitLevel;
  districtId: DistrictId;
  subdistrictId?: string;
  agencyName: string;
  addressDetail: string;
  contactPhone: string;
  radioChannel: string;
  vehicleCount: number;
  lat: number;
  lng: number;
  status: EmsUnitStatus;
  is24Hours: boolean;
  dutyHours?: string;
  hasAed: boolean;
  notes: string;
  updatedAt: string;
}

export type PendingEmsApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface PendingEmsSubmission {
  id: string;
  stationCode: string;
  stationName: string;
  unitLevel: EmsUnitLevel;
  districtId: DistrictId;
  subdistrictId: string;
  agencyName: string;
  addressDetail: string;
  contactPhone: string;
  radioChannel: string;
  vehicleCount: number;
  lat: number;
  lng: number;
  requestedStatus: EmsUnitStatus;
  is24Hours: boolean;
  dutyHours: string;
  hasAed: boolean;
  notes: string;
  submittedByRole: string;
  submittedByUid: string;
  approvalStatus: PendingEmsApprovalStatus;
  reviewNote: string;
  reviewedByRole: string;
  approvedStationId: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export type AdminNotificationCategory = 'pending_aed' | 'pending_ems' | 'issue_report';

export interface AdminNotificationItem {
  id: string;
  category: AdminNotificationCategory;
  title: string;
  message: string;
  targetType: string;
  targetId: string;
  districtId: DistrictId | 'all';
  actorRole: string;
  isRead: boolean;
  createdAt: string;
}

export interface AdminNotificationsSummary {
  unreadCount: number;
  pendingAedCount: number;
  pendingEmsCount: number;
  openIssueCount: number;
  notifications: AdminNotificationItem[];
}

export interface AedCreatorAuditRecord {
  deviceId: string;
  assetCode: string;
  locationName: string;
  districtId: DistrictId;
  agencyName: string;
  status: AedStatus;
  createdByRole: string;
  createdByEmailMasked: string;
  createdAt: string;
  changeSource: string;
}

export type AppTab =
  | 'dashboard'
  | 'smart_aed_ambulance'
  | 'registry'
  | 'admin'
  | 'dispatcher';

export type RegistrySection =
  | 'all'
  | 'devices'
  | 'ems'
  | 'summary'
  | 'inspections'
  | 'issues'
  | 'coverage';

export interface DispatcherOverviewDevice {
  id: string;
  assetCode: string;
  locationName: string;
  locationCategory: LocationCategory;
  addressDetail: string;
  agencyName: string;
  districtId: DistrictId;
  lat: number;
  lng: number;
  status: 'ready';
  is24Hours: boolean;
  notes: string;
}

export interface DispatcherCandidateItem extends DispatcherOverviewDevice {
  straightKm: number;
}

export interface DispatcherEmsCandidateItem extends EmsStation {
  straightKm: number;
}

export interface DispatcherOverviewResponse {
  fetchedAt: string;
  totalReadyCount: number;
  excludedByOpenIssueCount: number;
  devices: DispatcherOverviewDevice[];
  totalReadyEmsCount?: number;
  emsStations?: EmsStation[];
}

export interface DispatcherSearchResponse {
  searchedAt: string;
  outsideChumphonBounds: boolean;
  totalReadyCount: number;
  excludedByOpenIssueCount: number;
  eligibleCount: number;
  candidates: DispatcherCandidateItem[];
  eligibleEmsCount?: number;
  emsCandidates?: DispatcherEmsCandidateItem[];
}

export interface MapOriginPoint {
  lat: number;
  lng: number;
  label: string;
  source: 'gps' | 'map' | 'district';
  accuracy?: number;
  sourceMode?: 'gps' | 'network';
}

export interface EmergencySearchState {
  tick: number;
  status: 'idle' | 'locating' | 'found' | 'error';
  origin: MapOriginPoint | null;
  nearestDeviceId: string | null;
  errorMessage: string | null;
}

