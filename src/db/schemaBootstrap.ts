import { pool, withDbRetry } from './index.ts';

let schemaReadyPromise: Promise<void> | null = null;

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id serial PRIMARY KEY,
    uid text NOT NULL UNIQUE,
    email text NOT NULL,
    role text NOT NULL DEFAULT 'viewer',
    display_name text NOT NULL DEFAULT 'ผู้ใช้ทั่วไป (รออนุมัติสิทธิ์)',
    agency_name text NOT NULL DEFAULT 'ผู้ใช้งานทั่วไป (ไม่มีสิทธิ์แก้ไขข้อมูล)',
    district_scope text NOT NULL DEFAULT 'all',
    is_active boolean NOT NULL DEFAULT true,
    is_dispatcher boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_dispatcher boolean NOT NULL DEFAULT false`,
  `CREATE TABLE IF NOT EXISTS districts (
    id text PRIMARY KEY,
    code text NOT NULL,
    name_th text NOT NULL,
    name_en text NOT NULL,
    center_lat double precision NOT NULL,
    center_lng double precision NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS aed_devices (
    id text PRIMARY KEY,
    asset_code text NOT NULL UNIQUE,
    serial_number text NOT NULL,
    brand_model text NOT NULL,
    district_id text NOT NULL REFERENCES districts(id),
    location_name text NOT NULL,
    location_category text NOT NULL,
    address_detail text NOT NULL DEFAULT '',
    agency_name text NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    status text NOT NULL DEFAULT 'ready',
    battery_expiry text NOT NULL,
    pad_expiry text NOT NULL,
    last_inspection_date text NOT NULL,
    is_24_hours boolean NOT NULL DEFAULT false,
    notes text NOT NULL DEFAULT '',
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS aed_inspections (
    id text PRIMARY KEY,
    device_id text NOT NULL REFERENCES aed_devices(id) ON DELETE CASCADE,
    asset_code text NOT NULL,
    device_location text NOT NULL,
    district_id text NOT NULL REFERENCES districts(id),
    inspected_at text NOT NULL,
    inspector_role text NOT NULL,
    battery_ok boolean NOT NULL,
    pads_ok boolean NOT NULL,
    status_light_ok boolean NOT NULL,
    cabinet_alarm_ok boolean NOT NULL,
    result text NOT NULL,
    notes text NOT NULL DEFAULT '',
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id text PRIMARY KEY,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id text NOT NULL,
    target_label text NOT NULL,
    actor_role text NOT NULL,
    actor_uid text NOT NULL,
    summary text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS alert_settings (
    id text PRIMARY KEY,
    expiry_warning_days integer NOT NULL DEFAULT 60,
    inspection_overdue_days integer NOT NULL DEFAULT 30,
    webhook_enabled boolean NOT NULL DEFAULT false,
    webhook_url text NOT NULL DEFAULT '',
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS app_usage_counters (
    id text PRIMARY KEY,
    total_visits integer NOT NULL DEFAULT 0,
    gps_searches integer NOT NULL DEFAULT 0,
    navigation_clicks integer NOT NULL DEFAULT 0,
    last_visited_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS aed_status_history (
    id text PRIMARY KEY,
    device_id text NOT NULL REFERENCES aed_devices(id) ON DELETE CASCADE,
    asset_code text NOT NULL,
    device_location text NOT NULL,
    district_id text NOT NULL REFERENCES districts(id),
    previous_status text,
    new_status text NOT NULL,
    change_source text NOT NULL,
    reason text NOT NULL DEFAULT '',
    changed_by_role text NOT NULL,
    changed_by_uid text NOT NULL,
    changed_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS aed_backups (
    id text PRIMARY KEY,
    label text NOT NULL,
    device_count integer NOT NULL,
    inspection_count integer NOT NULL,
    status_history_count integer NOT NULL DEFAULT 0,
    created_by_role text NOT NULL,
    created_by_uid text NOT NULL,
    payload_json text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE aed_backups ADD COLUMN IF NOT EXISTS status_history_count integer NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS aed_issue_reports (
    id text PRIMARY KEY,
    device_id text NOT NULL REFERENCES aed_devices(id) ON DELETE CASCADE,
    asset_code text NOT NULL,
    device_location text NOT NULL,
    district_id text NOT NULL REFERENCES districts(id),
    issue_type text NOT NULL,
    description text NOT NULL,
    reporter_note text NOT NULL DEFAULT '',
    review_status text NOT NULL DEFAULT 'pending',
    reviewed_by_role text NOT NULL DEFAULT '',
    reviewed_by_uid text NOT NULL DEFAULT '',
    resolution_note text NOT NULL DEFAULT '',
    created_at timestamp NOT NULL DEFAULT now(),
    reviewed_at timestamp
  )`,
  `CREATE TABLE IF NOT EXISTS pending_aed_submissions (
    id text PRIMARY KEY,
    serial_number text NOT NULL DEFAULT '-',
    brand_model text NOT NULL DEFAULT '-',
    district_id text NOT NULL REFERENCES districts(id),
    subdistrict_id text NOT NULL DEFAULT '',
    location_name text NOT NULL,
    location_category text NOT NULL,
    address_detail text NOT NULL DEFAULT '',
    agency_name text NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    requested_status text NOT NULL DEFAULT 'ready',
    battery_expiry text NOT NULL DEFAULT '2099-12-31',
    pad_expiry text NOT NULL DEFAULT '2099-12-31',
    last_inspection_date text NOT NULL,
    is_24_hours boolean NOT NULL DEFAULT false,
    notes text NOT NULL DEFAULT '',
    submit_source text NOT NULL DEFAULT 'manual',
    submitted_by_role text NOT NULL,
    submitted_by_uid text NOT NULL,
    approval_status text NOT NULL DEFAULT 'pending',
    review_note text NOT NULL DEFAULT '',
    reviewed_by_role text NOT NULL DEFAULT '',
    reviewed_by_uid text NOT NULL DEFAULT '',
    approved_device_id text,
    created_at timestamp NOT NULL DEFAULT now(),
    reviewed_at timestamp
  )`,
  `CREATE TABLE IF NOT EXISTS ems_stations (
    id text PRIMARY KEY,
    station_code text NOT NULL UNIQUE,
    station_name text NOT NULL,
    unit_level text NOT NULL DEFAULT 'BLS',
    district_id text NOT NULL REFERENCES districts(id),
    subdistrict_id text NOT NULL DEFAULT '',
    agency_name text NOT NULL,
    address_detail text NOT NULL DEFAULT '',
    contact_phone text NOT NULL DEFAULT '1669',
    radio_channel text NOT NULL DEFAULT '',
    vehicle_count integer NOT NULL DEFAULT 1,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    status text NOT NULL DEFAULT 'ready',
    is_24_hours boolean NOT NULL DEFAULT true,
    duty_hours text NOT NULL DEFAULT '',
    has_aed boolean NOT NULL DEFAULT false,
    notes text NOT NULL DEFAULT '',
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE ems_stations ADD COLUMN IF NOT EXISTS duty_hours text NOT NULL DEFAULT ''`,
  `CREATE TABLE IF NOT EXISTS pending_ems_submissions (
    id text PRIMARY KEY,
    station_code text NOT NULL DEFAULT '',
    station_name text NOT NULL,
    unit_level text NOT NULL DEFAULT 'BLS',
    district_id text NOT NULL REFERENCES districts(id),
    subdistrict_id text NOT NULL DEFAULT '',
    agency_name text NOT NULL,
    address_detail text NOT NULL DEFAULT '',
    contact_phone text NOT NULL DEFAULT '1669',
    radio_channel text NOT NULL DEFAULT '',
    vehicle_count integer NOT NULL DEFAULT 1,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    requested_status text NOT NULL DEFAULT 'ready',
    is_24_hours boolean NOT NULL DEFAULT true,
    duty_hours text NOT NULL DEFAULT '',
    has_aed boolean NOT NULL DEFAULT false,
    notes text NOT NULL DEFAULT '',
    submitted_by_role text NOT NULL,
    submitted_by_uid text NOT NULL,
    approval_status text NOT NULL DEFAULT 'pending',
    review_note text NOT NULL DEFAULT '',
    reviewed_by_role text NOT NULL DEFAULT '',
    reviewed_by_uid text NOT NULL DEFAULT '',
    approved_station_id text,
    created_at timestamp NOT NULL DEFAULT now(),
    reviewed_at timestamp
  )`,
  `CREATE TABLE IF NOT EXISTS admin_notifications (
    id text PRIMARY KEY,
    category text NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    target_type text NOT NULL,
    target_id text NOT NULL,
    district_id text NOT NULL DEFAULT 'all',
    actor_role text NOT NULL,
    actor_uid text NOT NULL DEFAULT '',
    is_read boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
];

/**
 * Ensures all required PostgreSQL tables/columns exist idempotently on fresh deployments
 * so production Cloud SQL instances self-initialize cleanly even before manual schema push.
 */
export async function ensureDatabaseSchemaReady(): Promise<void> {
  if (schemaReadyPromise) {
    return schemaReadyPromise;
  }

  schemaReadyPromise = (async () => {
    try {
      for (const stmt of SCHEMA_STATEMENTS) {
        try {
          await withDbRetry(() => pool.query(stmt), 2);
        } catch (err) {
          const code = String((err as { code?: string })?.code || '');
          // If the runtime DB user lacks DDL privilege (42501) on a pre-provisioned schema, continue to normal queries
          if (code === '42501') {
            continue;
          }
          throw err;
        }
      }
    } catch (error) {
      schemaReadyPromise = null;
      throw error;
    }
  })();

  return schemaReadyPromise;
}
