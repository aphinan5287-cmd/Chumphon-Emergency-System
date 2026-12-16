import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('viewer'), // 'viewer' | 'agency' | 'admin'
  displayName: text('display_name').notNull().default('ผู้ใช้ทั่วไป (รออนุมัติสิทธิ์)'),
  agencyName: text('agency_name').notNull().default('ผู้ใช้งานทั่วไป (ไม่มีสิทธิ์แก้ไขข้อมูล)'),
  districtScope: text('district_scope').notNull().default('all'), // 'all' | DistrictId
  isActive: boolean('is_active').notNull().default(true),
  isDispatcher: boolean('is_dispatcher').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const districts = pgTable('districts', {
  id: text('id').primaryKey(),
  code: text('code').notNull(),
  nameTh: text('name_th').notNull(),
  nameEn: text('name_en').notNull(),
  centerLat: doublePrecision('center_lat').notNull(),
  centerLng: doublePrecision('center_lng').notNull(),
});

export const aedDevices = pgTable('aed_devices', {
  id: text('id').primaryKey(),
  assetCode: text('asset_code').notNull().unique(),
  serialNumber: text('serial_number').notNull(),
  brandModel: text('brand_model').notNull(),
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  locationName: text('location_name').notNull(),
  locationCategory: text('location_category').notNull(),
  addressDetail: text('address_detail').notNull().default(''),
  agencyName: text('agency_name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  status: text('status').notNull().default('ready'), // 'ready' | 'warning' | 'out_of_service'
  batteryExpiry: text('battery_expiry').notNull(),
  padExpiry: text('pad_expiry').notNull(),
  lastInspectionDate: text('last_inspection_date').notNull(),
  is24Hours: boolean('is_24_hours').notNull().default(false),
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aedInspections = pgTable('aed_inspections', {
  id: text('id').primaryKey(),
  deviceId: text('device_id')
    .notNull()
    .references(() => aedDevices.id, { onDelete: 'cascade' }),
  assetCode: text('asset_code').notNull(),
  deviceLocation: text('device_location').notNull(),
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  inspectedAt: text('inspected_at').notNull(),
  inspectorRole: text('inspector_role').notNull(),
  batteryOk: boolean('battery_ok').notNull(),
  padsOk: boolean('pads_ok').notNull(),
  statusLightOk: boolean('status_light_ok').notNull(),
  cabinetAlarmOk: boolean('cabinet_alarm_ok').notNull(),
  result: text('result').notNull(), // 'normal' | 'needs_attention' | 'failed'
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  action: text('action').notNull(), // 'create_device' | 'update_device' | 'delete_device' | 'create_inspection' | 'update_user_role' | 'dispatch_alert' | 'reset_sample'
  targetType: text('target_type').notNull(), // 'device' | 'inspection' | 'user' | 'alert' | 'system'
  targetId: text('target_id').notNull(),
  targetLabel: text('target_label').notNull(),
  actorRole: text('actor_role').notNull(),
  actorUid: text('actor_uid').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const alertSettings = pgTable('alert_settings', {
  id: text('id').primaryKey(),
  expiryWarningDays: integer('expiry_warning_days').notNull().default(60),
  inspectionOverdueDays: integer('inspection_overdue_days').notNull().default(30),
  webhookEnabled: boolean('webhook_enabled').notNull().default(false),
  webhookUrl: text('webhook_url').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const appUsageCounters = pgTable('app_usage_counters', {
  id: text('id').primaryKey(),
  totalVisits: integer('total_visits').notNull().default(0),
  gpsSearches: integer('gps_searches').notNull().default(0),
  navigationClicks: integer('navigation_clicks').notNull().default(0),
  lastVisitedAt: timestamp('last_visited_at').defaultNow().notNull(),
});

export const aedStatusHistory = pgTable('aed_status_history', {
  id: text('id').primaryKey(),
  deviceId: text('device_id')
    .notNull()
    .references(() => aedDevices.id, { onDelete: 'cascade' }),
  assetCode: text('asset_code').notNull(),
  deviceLocation: text('device_location').notNull(),
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  previousStatus: text('previous_status'), // nullable on initial registration
  newStatus: text('new_status').notNull(), // 'ready' | 'warning' | 'out_of_service'
  changeSource: text('change_source').notNull(), // 'create_device' | 'edit_device' | 'inspection' | 'import_google_maps' | 'restore_backup' | 'reset_sample'
  reason: text('reason').notNull().default(''),
  changedByRole: text('changed_by_role').notNull(),
  changedByUid: text('changed_by_uid').notNull(),
  changedAt: timestamp('changed_at').defaultNow().notNull(),
});

export const aedBackups = pgTable('aed_backups', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  deviceCount: integer('device_count').notNull(),
  inspectionCount: integer('inspection_count').notNull(),
  statusHistoryCount: integer('status_history_count').notNull().default(0),
  createdByRole: text('created_by_role').notNull(),
  createdByUid: text('created_by_uid').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aedIssueReports = pgTable('aed_issue_reports', {
  id: text('id').primaryKey(),
  deviceId: text('device_id')
    .notNull()
    .references(() => aedDevices.id, { onDelete: 'cascade' }),
  assetCode: text('asset_code').notNull(),
  deviceLocation: text('device_location').notNull(),
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  issueType: text('issue_type').notNull(), // 'cabinet_damaged' | 'power_or_pad_issue' | 'device_missing' | 'location_incorrect' | 'other'
  description: text('description').notNull(),
  reporterNote: text('reporter_note').notNull().default(''),
  reviewStatus: text('review_status').notNull().default('pending'), // 'pending' | 'reviewed' | 'resolved' | 'dismissed'
  reviewedByRole: text('reviewed_by_role').notNull().default(''),
  reviewedByUid: text('reviewed_by_uid').notNull().default(''),
  resolutionNote: text('resolution_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const pendingAedSubmissions = pgTable('pending_aed_submissions', {
  id: text('id').primaryKey(),
  serialNumber: text('serial_number').notNull().default('-'),
  brandModel: text('brand_model').notNull().default('-'),
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  subdistrictId: text('subdistrict_id').notNull().default(''),
  locationName: text('location_name').notNull(),
  locationCategory: text('location_category').notNull(),
  addressDetail: text('address_detail').notNull().default(''),
  agencyName: text('agency_name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  requestedStatus: text('requested_status').notNull().default('ready'),
  batteryExpiry: text('battery_expiry').notNull().default('2099-12-31'),
  padExpiry: text('pad_expiry').notNull().default('2099-12-31'),
  lastInspectionDate: text('last_inspection_date').notNull(),
  is24Hours: boolean('is_24_hours').notNull().default(false),
  notes: text('notes').notNull().default(''),
  submitSource: text('submit_source').notNull().default('manual'),
  submittedByRole: text('submitted_by_role').notNull(),
  submittedByUid: text('submitted_by_uid').notNull(),
  approvalStatus: text('approval_status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  reviewNote: text('review_note').notNull().default(''),
  reviewedByRole: text('reviewed_by_role').notNull().default(''),
  reviewedByUid: text('reviewed_by_uid').notNull().default(''),
  approvedDeviceId: text('approved_device_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const emsStations = pgTable('ems_stations', {
  id: text('id').primaryKey(),
  stationCode: text('station_code').notNull().unique(),
  stationName: text('station_name').notNull(),
  unitLevel: text('unit_level').notNull().default('BLS'), // 'ALS' | 'BLS' | 'FR' | 'BOAT'
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  subdistrictId: text('subdistrict_id').notNull().default(''),
  agencyName: text('agency_name').notNull(),
  addressDetail: text('address_detail').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default('1669'),
  radioChannel: text('radio_channel').notNull().default(''),
  vehicleCount: integer('vehicle_count').notNull().default(1),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  status: text('status').notNull().default('ready'), // 'ready' | 'on_mission' | 'off_duty' | 'maintenance'
  is24Hours: boolean('is_24_hours').notNull().default(true),
  dutyHours: text('duty_hours').notNull().default(''),
  hasAed: boolean('has_aed').notNull().default(false),
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pendingEmsSubmissions = pgTable('pending_ems_submissions', {
  id: text('id').primaryKey(),
  stationCode: text('station_code').notNull().default(''),
  stationName: text('station_name').notNull(),
  unitLevel: text('unit_level').notNull().default('BLS'),
  districtId: text('district_id')
    .notNull()
    .references(() => districts.id),
  subdistrictId: text('subdistrict_id').notNull().default(''),
  agencyName: text('agency_name').notNull(),
  addressDetail: text('address_detail').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default('1669'),
  radioChannel: text('radio_channel').notNull().default(''),
  vehicleCount: integer('vehicle_count').notNull().default(1),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  requestedStatus: text('requested_status').notNull().default('ready'),
  is24Hours: boolean('is_24_hours').notNull().default(true),
  dutyHours: text('duty_hours').notNull().default(''),
  hasAed: boolean('has_aed').notNull().default(false),
  notes: text('notes').notNull().default(''),
  submittedByRole: text('submitted_by_role').notNull(),
  submittedByUid: text('submitted_by_uid').notNull(),
  approvalStatus: text('approval_status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  reviewNote: text('review_note').notNull().default(''),
  reviewedByRole: text('reviewed_by_role').notNull().default(''),
  reviewedByUid: text('reviewed_by_uid').notNull().default(''),
  approvedStationId: text('approved_station_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const adminNotifications = pgTable('admin_notifications', {
  id: text('id').primaryKey(),
  category: text('category').notNull(), // 'pending_aed' | 'pending_ems' | 'issue_report'
  title: text('title').notNull(),
  message: text('message').notNull(),
  targetType: text('target_type').notNull(), // 'pending_aed' | 'pending_ems' | 'issue_report' | 'device' | 'ems_station'
  targetId: text('target_id').notNull(),
  districtId: text('district_id').notNull().default('all'),
  actorRole: text('actor_role').notNull(),
  actorUid: text('actor_uid').notNull().default(''),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const districtsRelations = relations(districts, ({ many }) => ({
  devices: many(aedDevices),
  inspections: many(aedInspections),
  statusHistory: many(aedStatusHistory),
  issueReports: many(aedIssueReports),
  pendingSubmissions: many(pendingAedSubmissions),
  emsStations: many(emsStations),
  pendingEmsSubmissions: many(pendingEmsSubmissions),
}));

export const aedDevicesRelations = relations(aedDevices, ({ one, many }) => ({
  district: one(districts, {
    fields: [aedDevices.districtId],
    references: [districts.id],
  }),
  inspections: many(aedInspections),
  statusHistory: many(aedStatusHistory),
  issueReports: many(aedIssueReports),
}));

export const aedInspectionsRelations = relations(aedInspections, ({ one }) => ({
  device: one(aedDevices, {
    fields: [aedInspections.deviceId],
    references: [aedDevices.id],
  }),
  district: one(districts, {
    fields: [aedInspections.districtId],
    references: [districts.id],
  }),
}));

export const aedStatusHistoryRelations = relations(aedStatusHistory, ({ one }) => ({
  device: one(aedDevices, {
    fields: [aedStatusHistory.deviceId],
    references: [aedDevices.id],
  }),
  district: one(districts, {
    fields: [aedStatusHistory.districtId],
    references: [districts.id],
  }),
}));

export const aedIssueReportsRelations = relations(aedIssueReports, ({ one }) => ({
  device: one(aedDevices, {
    fields: [aedIssueReports.deviceId],
    references: [aedDevices.id],
  }),
  district: one(districts, {
    fields: [aedIssueReports.districtId],
    references: [districts.id],
  }),
}));

export const pendingAedSubmissionsRelations = relations(pendingAedSubmissions, ({ one }) => ({
  district: one(districts, {
    fields: [pendingAedSubmissions.districtId],
    references: [districts.id],
  }),
}));

export const pendingEmsSubmissionsRelations = relations(pendingEmsSubmissions, ({ one }) => ({
  district: one(districts, {
    fields: [pendingEmsSubmissions.districtId],
    references: [districts.id],
  }),
}));
