import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { DISTRICT_MAP } from './src/data/chumphonDistricts.ts';
import {
  formatSubdistrictShortTag,
  inferNearestSubdistrict,
  inferSubdistrictFromText,
  SUBDISTRICT_MAP,
} from './src/data/chumphonSubdistricts.ts';
import { serverReadCache } from './src/lib/serverCache.ts';
import { checkDbHealth } from './src/db/index.ts';
import {
  approvePendingAedSubmissionInDb,
  buildLiveBackupPayloadFromDb,
  createAdminNotificationInDb,
  createBackupSnapshotInDb,
  createInspectionInDb,
  createIssueReportInDb,
  createPendingAedBatchInDb,
  createPendingAedSubmissionInDb,
  deleteBackupSnapshotInDb,
  deleteDeviceInDb,
  DeviceNotFoundError,
  DuplicateAssetCodeError,
  DuplicateDeviceIdError,
  DuplicateInspectionError,
  ensureSeededDatabase,
  getAdminAlertSettingsFromDb,
  getAlertSettingsRawFromDb,
  getAlertThresholdsFromDb,
  getBackupSnapshotByIdFromDb,
  getDeviceByIdFromDb,
  getIssueReportByIdFromDb,
  getUsageStatsFromDb,
  incrementUsageStatInDb,
  insertGoogleMapsDevicesBatchInDb,
  listAdminNotificationsFromDb,
  listAuditLogsFromDb,
  listBackupSnapshotsFromDb,
  listDeviceCreatorsAuditFromDb,
  listDevicesFromDb,
  listInspectionsFromDb,
  listIssueReportsFromDb,
  listPendingAedSubmissionsFromDb,
  listStatusHistoryFromDb,
  markAdminNotificationsReadInDb,
  PendingSubmissionAlreadyReviewedError,
  PendingSubmissionNotFoundError,
  recordAuditLog,
  rejectPendingAedSubmissionInDb,
  resetDatabaseToSample,
  restoreFromBackupPayloadInDb,
  updateAlertSettingsInDb,
  updateIssueReportStatusInDb,
  upsertDeviceInDb,
} from './src/db/aedData.ts';
import {
  listUsersForAdmin,
  updateUserAgencyProfile,
  updateUserPermissions,
} from './src/db/users.ts';
import {
  dispatchSafeHttpsWebhook,
  validateSafeHttpsWebhookUrl,
} from './src/lib/safeWebhook.ts';
import {
  invalidateCachedUserProfile,
  optionalAuth,
  requireAdmin,
  requireAuth,
  requireAuthorizedStaff,
  requireDispatcher,
  requireStaffOrDispatcher,
} from './src/middleware/auth.ts';
import type { AuthRequest } from './src/middleware/auth.ts';
import {
  approvePendingEmsSubmissionInDb,
  createPendingEmsSubmissionInDb,
  deleteEmsStationInDb,
  DuplicateEmsStationCodeError,
  DuplicateEmsStationIdError,
  getEmsStationByIdFromDb,
  listEmsStationsFromDb,
  listPendingEmsSubmissionsFromDb,
  PendingEmsAlreadyReviewedError,
  PendingEmsNotFoundError,
  rejectPendingEmsSubmissionInDb,
  upsertEmsStationInDb,
} from './src/db/emsData.ts';
import {
  listReadyAedsOverviewForDispatcherInDb,
  searchReadyAedsForDispatcherInDb,
} from './src/db/dispatcherData.ts';
import type {
  AdminNotificationCategory,
  AedDevice,
  AedInspection,
  AedStatus,
  AedStatusHistoryEntry,
  AlertDeviceItem,
  AlertsSummary,
  AlertThresholds,
  BackupPayload,
  DistrictId,
  EmsStation,
  EmsUnitLevel,
  EmsUnitStatus,
  IssueReportReviewStatus,
  IssueReportType,
  LocationCategory,
  StatusChangeSource,
  UserRole,
} from './src/types/aed.ts';
import {
  buildGmpNoteTag,
  findDuplicateDeviceForPlace,
  formatPlaceAddressDetail,
  inferDistrictIdFromPlace,
  inferLocationCategoryFromTypes,
  isWithinChumphonPlaceBounds,
} from './src/utils/chumphonPlaceMatcher.ts';
import { daysSince, daysUntil, getTodayIso } from './src/utils/formatters.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const ENABLE_AED_DISPATCHER = process.env.ENABLE_AED_DISPATCHER !== 'false';
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '5mb' }));

// Lightweight gzip compression for JSON API payloads (reduces bandwidth under heavy load)
app.use('/api', (req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (req.method === 'HEAD' || !acceptEncoding.includes('gzip')) {
    next();
    return;
  }

  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.headersSent || res.writableEnded) {
      return res;
    }

    const jsonStr = JSON.stringify(body);
    if (!jsonStr || Buffer.byteLength(jsonStr) < 1024) {
      return origJson(body);
    }

    try {
      const compressed = zlib.gzipSync(Buffer.from(jsonStr, 'utf8'));
      if (res.headersSent || res.writableEnded) {
        return res;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      return res.send(compressed);
    } catch {
      if (res.headersSent || res.writableEnded) {
        return res;
      }
      return origJson(body);
    }
  }) as typeof res.json;
  next();
});

// In-memory sliding-window rate limiter for API routes (protects DB under traffic surges)
interface RateBucket {
  count: number;
  resetAt: number;
}
const MAX_RATE_BUCKETS = 10000;
const apiRateBuckets = new Map<string, RateBucket>();
const issueReportRateBuckets = new Map<string, RateBucket>();
const publicSubmissionRateBuckets = new Map<string, RateBucket>();

function pruneRateBucketMap(map: Map<string, RateBucket>, now: number): void {
  for (const [k, bucket] of map.entries()) {
    if (bucket.resetAt <= now) {
      map.delete(k);
    }
  }
  while (map.size >= MAX_RATE_BUCKETS) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

function consumePublicSubmissionRateLimit(req: express.Request, res: express.Response): boolean {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  let bucket = publicSubmissionRateBuckets.get(clientIp);
  if (!bucket || bucket.resetAt <= now) {
    if (publicSubmissionRateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneRateBucketMap(publicSubmissionRateBuckets, now);
    }
    bucket = { count: 0, resetAt: now + windowMs };
    publicSubmissionRateBuckets.set(clientIp, bucket);
  }
  if (bucket.count >= 10) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: 'คุณส่งคำขอเพิ่มข้อมูลหลายครั้งในช่วงเวลาสั้น ๆ กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
    });
    return false;
  }
  bucket.count += 1;
  return true;
}

setInterval(() => {
  const now = Date.now();
  pruneRateBucketMap(apiRateBuckets, now);
  pruneRateBucketMap(issueReportRateBuckets, now);
  pruneRateBucketMap(publicSubmissionRateBuckets, now);
}, 60000).unref();

app.use('/api', (req, res, next) => {
  if (req.path === '/health') {
    next();
    return;
  }
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const isRead = req.method === 'GET' || req.method === 'HEAD';
  const windowMs = 60000;
  const maxRequests = isRead ? 240 : 60;
  const bucketKey = `${isRead ? 'r' : 'w'}:${clientIp}`;
  const now = Date.now();

  let bucket = apiRateBuckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    if (apiRateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneRateBucketMap(apiRateBuckets, now);
    }
    bucket = { count: 0, resetAt: now + windowMs };
    apiRateBuckets.set(bucketKey, bucket);
  }

  bucket.count += 1;
  if (bucket.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: 'มีผู้ใช้งานเรียกดูข้อมูลจำนวนมากในขณะนี้ กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
    });
    return;
  }

  next();
});

const VALID_DISTRICTS = new Set<DistrictId>([
  'mueang',
  'thasae',
  'pathio',
  'langsuan',
  'lamae',
  'phato',
  'sawi',
  'thungtako',
]);
const VALID_STATUSES = new Set(['ready', 'warning', 'out_of_service']);

function computeAlertsSummary(
  devices: AedDevice[],
  thresholds: AlertThresholds
): AlertsSummary {
  const today = getTodayIso();
  const items: AlertDeviceItem[] = [];
  let outOfServiceCount = 0;
  let expiringCount = 0;
  let overdueInspectionCount = 0;

  for (const d of devices) {
    const batDays = daysUntil(d.batteryExpiry, today);
    const padDays = daysUntil(d.padExpiry, today);
    const sinceInspection = daysSince(d.lastInspectionDate, today);

    const reasons: AlertDeviceItem['reasons'] = [];
    if (d.status === 'out_of_service') {
      reasons.push('out_of_service');
      outOfServiceCount++;
    } else if (d.status === 'warning') {
      reasons.push('warning_status');
    }

    if (batDays <= thresholds.expiryWarningDays) {
      reasons.push('battery_expiring');
    }
    if (padDays <= thresholds.expiryWarningDays) {
      reasons.push('pad_expiring');
    }
    if (
      batDays <= thresholds.expiryWarningDays ||
      padDays <= thresholds.expiryWarningDays
    ) {
      expiringCount++;
    }

    if (sinceInspection >= thresholds.inspectionOverdueDays) {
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
    thresholds,
    totalAlertDevices: items.length,
    outOfServiceCount,
    expiringCount,
    overdueInspectionCount,
    items,
  };
}

function checkDistrictPermission(
  dbUser: NonNullable<AuthRequest['dbUser']>,
  districtId: DistrictId
): string | null {
  if (dbUser.role !== 'admin' && dbUser.role !== 'agency') {
    return 'บัญชีผู้ใช้งานทั่วไปไม่ได้รับอนุญาตให้แก้ไขข้อมูล พิกัด หรือสถานะอุปกรณ์';
  }
  if (dbUser.role === 'admin' || dbUser.districtScope === 'all') {
    return null;
  }
  if (dbUser.districtScope !== districtId) {
    const allowedName =
      DISTRICT_MAP[dbUser.districtScope]?.nameTh || dbUser.districtScope;
    return `บัญชีของคุณได้รับสิทธิ์จัดการเฉพาะพื้นที่${allowedName}เท่านั้น`;
  }
  return null;
}

async function notifyAdminsAndWebhook(input: {
  category: AdminNotificationCategory;
  title: string;
  message: string;
  targetType: string;
  targetId: string;
  districtId: DistrictId | 'all';
  actorRole: string;
  actorUid?: string;
}): Promise<void> {
  try {
    await createAdminNotificationInDb(input);
    const rawSettings = await getAlertSettingsRawFromDb();
    if (rawSettings.webhookEnabled && rawSettings.webhookUrl.trim()) {
      void dispatchSafeHttpsWebhook(rawSettings.webhookUrl, {
        source: 'Chumphon Emergency System : CES',
        event: input.category,
        title: input.title,
        message: input.message,
        district:
          input.districtId === 'all'
            ? 'ทั้งจังหวัดชุมพร'
            : DISTRICT_MAP[input.districtId]?.nameTh ?? input.districtId,
        targetType: input.targetType,
        targetId: input.targetId,
        actorRole: input.actorRole,
        createdAt: new Date().toISOString(),
      }).catch(() => null);
    }
  } catch (err) {
    console.warn('Admin notification warning:', err);
  }
}

// Search-engine discovery routes (robots.txt & sitemap.xml)
function resolvePublicBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace('://ais-dev-', '://ais-pre-');
  }
  const host = String(req.get('host') || 'localhost:3000').trim();
  const proto = String(req.protocol || 'https').trim();
  return `${proto}://${host}`.replace('://ais-dev-', '://ais-pre-');
}

app.get('/robots.txt', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Allow: /chumphon-emergency-system',
      'Disallow: /api/',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  const lastMod = getTodayIso();
  const urls = [
    { loc: `${baseUrl}/chumphon-emergency-system`, priority: '1.0' },
    { loc: `${baseUrl}/chumphon-emergency-system?tab=smart_aed_ambulance`, priority: '0.9' },
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (entry) =>
        `  <url>\n    <loc>${entry.loc}</loc>\n    <lastmod>${lastMod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    ),
    '</urlset>',
  ].join('\n');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(xml);
});

// Public health check (verifies PostgreSQL connectivity)
app.get('/api/health', async (_req, res) => {
  const dbOk = await checkDbHealth();
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    db: dbOk ? 'connected' : 'disconnected',
  });
});

// Public browser-only configuration (never exposes private server secrets)
app.get('/api/public-config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.json({
    googleMapsApiKey: (process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim(),
  });
});

// Public read endpoints (no personal PII exposed; no HTTP cache so edits reflect immediately)
app.get('/api/devices', async (_req, res) => {
  try {
    const devices = await listDevicesFromDb();
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(devices);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดข้อมูลเครื่อง AED ได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/inspections', async (_req, res) => {
  try {
    const inspections = await listInspectionsFromDb();
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(inspections);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดประวัติการตรวจสอบได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/status-history', async (req, res) => {
  try {
    const deviceId =
      typeof req.query?.deviceId === 'string' && req.query.deviceId.trim()
        ? req.query.deviceId.trim()
        : undefined;
    const rawLimit = Number(req.query?.limit);
    const limitCount =
      Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 300) : 120;
    const history = await listStatusHistoryFromDb(deviceId, limitCount);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(history);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดประวัติการเปลี่ยนสถานะได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/devices/:id/status-history', async (req, res) => {
  try {
    const deviceId = String(req.params.id || '').trim();
    if (!SAFE_ENTITY_ID_RE.test(deviceId)) {
      res.status(400).json({ error: 'รหัสเครื่อง AED ไม่ถูกต้อง' });
      return;
    }
    const history = await listStatusHistoryFromDb(deviceId, 100);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(history);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดประวัติการเปลี่ยนสถานะเครื่อง AED ได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/alerts/summary', async (_req, res) => {
  try {
    const summary = await serverReadCache.getOrLoad(
      'aed:alerts-summary',
      15000,
      async () => {
        const [devices, thresholds] = await Promise.all([
          listDevicesFromDb(),
          getAlertThresholdsFromDb(),
        ]);
        return computeAlertsSummary(devices, thresholds);
      }
    );
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(summary);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดสรุปการแจ้งเตือนได้';
    res.status(500).json({ error: message });
  }
});

// Public lightweight usage tracking (visit / GPS search / Maps navigation click — no personal PII)
app.post('/api/metrics/track', async (req, res) => {
  const metricType = String(req.body?.type ?? '').trim();
  if (
    metricType !== 'visit' &&
    metricType !== 'gps_search' &&
    metricType !== 'navigation'
  ) {
    res.status(400).json({ error: 'ประเภทสถิติไม่ถูกต้อง' });
    return;
  }
  try {
    await incrementUsageStatInDb(metricType);
    res.status(204).end();
  } catch (error) {
    console.warn('Metrics track skipped:', error);
    res.status(204).end();
  }
});

const VALID_ISSUE_TYPES = new Set<IssueReportType>([
  'cabinet_damaged',
  'power_or_pad_issue',
  'device_missing',
  'location_incorrect',
  'other',
]);

const VALID_REVIEW_STATUSES = new Set<IssueReportReviewStatus>([
  'pending',
  'reviewed',
  'resolved',
  'dismissed',
]);

const ISSUE_REVIEW_STATUS_TH: Record<IssueReportReviewStatus, string> = {
  pending: 'รอเจ้าหน้าที่ตรวจสอบ',
  reviewed: 'กำลังตรวจสอบ',
  resolved: 'ดำเนินการแก้ไขแล้ว',
  dismissed: 'ปิดเรื่อง / ไม่พบปัญหา',
};

// Public citizen AED cabinet issue reporting (strictly isolated to pending inbox; never modifies live devices or coordinates)
app.post('/api/issue-reports', async (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  let bucket = issueReportRateBuckets.get(clientIp);
  if (!bucket || bucket.resetAt <= now) {
    if (issueReportRateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneRateBucketMap(issueReportRateBuckets, now);
    }
    bucket = { count: 0, resetAt: now + windowMs };
    issueReportRateBuckets.set(clientIp, bucket);
  }
  if (bucket.count >= 8) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: 'คุณส่งแจ้งปัญหาหลายครั้งในช่วงเวลาสั้น ๆ กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
    });
    return;
  }
  bucket.count += 1;

  const deviceId = String(req.body?.deviceId ?? '').trim();
  const rawIssueType = String(req.body?.issueType ?? '').trim() as IssueReportType;
  const description = String(req.body?.description ?? '').trim();
  const reporterNote = String(req.body?.reporterNote ?? '').trim().slice(0, 160);

  if (!SAFE_ENTITY_ID_RE.test(deviceId)) {
    res.status(400).json({ error: 'รหัสอ้างอิงเครื่อง AED ไม่ถูกต้อง' });
    return;
  }
  if (!VALID_ISSUE_TYPES.has(rawIssueType)) {
    res.status(400).json({ error: 'ประเภทปัญหาตู้ AED ไม่ถูกต้อง' });
    return;
  }
  if (description.length < 5 || description.length > 600) {
    res.status(400).json({
      error: 'กรุณาระบุรายละเอียดปัญหาที่พบระหว่าง 5 ถึง 600 ตัวอักษร',
    });
    return;
  }

  try {
    const created = await createIssueReportInDb({
      deviceId,
      issueType: rawIssueType,
      description,
      reporterNote,
    });
    await notifyAdminsAndWebhook({
      category: 'issue_report',
      title: `แจ้งปัญหาตู้ AED: ${created.assetCode}`,
      message: `${created.deviceLocation} (${DISTRICT_MAP[created.districtId]?.nameTh ?? created.districtId}) · ${description}`,
      targetType: 'issue_report',
      targetId: created.id,
      districtId: created.districtId,
      actorRole: 'ประชาชน/ผู้ใช้งาน',
    });
    res.status(201).json({
      id: created.id,
      deviceId: created.deviceId,
      assetCode: created.assetCode,
      deviceLocation: created.deviceLocation,
      districtId: created.districtId,
      issueType: created.issueType,
      reviewStatus: created.reviewStatus,
      createdAt: created.createdAt,
    });
  } catch (error) {
    if (error instanceof DeviceNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถส่งแจ้งปัญหาตู้ AED ได้';
    res.status(500).json({ error: message });
  }
});

// Authorized staff / admin only: view pending citizen issue inbox (scoped by district)
app.get('/api/issue-reports', requireAuth, requireAuthorizedStaff, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const scope: DistrictId | 'all' =
    dbUser.role === 'admin' || dbUser.districtScope === 'all'
      ? 'all'
      : dbUser.districtScope;
  try {
    const reports = await listIssueReportsFromDb(scope, 150);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(reports);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดกล่องรับแจ้งปัญหาตู้ AED ได้';
    res.status(500).json({ error: message });
  }
});

// Authorized staff / admin only: update review status of a citizen issue report
app.patch('/api/issue-reports/:id', requireAuth, requireAuthorizedStaff, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const reportId = String(req.params.id || '').trim();
  if (!SAFE_ENTITY_ID_RE.test(reportId)) {
    res.status(400).json({ error: 'รหัสรายการแจ้งปัญหาไม่ถูกต้อง' });
    return;
  }
  const reviewStatus = String(req.body?.reviewStatus ?? '').trim() as IssueReportReviewStatus;
  if (!VALID_REVIEW_STATUSES.has(reviewStatus)) {
    res.status(400).json({ error: 'สถานะการตรวจสอบไม่ถูกต้อง' });
    return;
  }
  const resolutionNote =
    req.body?.resolutionNote !== undefined
      ? String(req.body.resolutionNote).trim().slice(0, 400)
      : undefined;

  try {
    const existing = await getIssueReportByIdFromDb(reportId);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบรายการแจ้งปัญหาที่ต้องการอัปเดต' });
      return;
    }
    const scopeError = checkDistrictPermission(dbUser, existing.districtId);
    if (scopeError) {
      res.status(403).json({ error: scopeError });
      return;
    }

    const updated = await updateIssueReportStatusInDb(
      reportId,
      { reviewStatus, resolutionNote },
      { roleName: dbUser.displayName, uid: dbUser.uid }
    );
    if (!updated) {
      res.status(404).json({ error: 'ไม่พบรายการแจ้งปัญหาที่ต้องการอัปเดต' });
      return;
    }

    await recordAuditLog({
      action: 'review_issue_report',
      targetType: 'issue_report',
      targetId: updated.id,
      targetLabel: `${updated.assetCode} — ${updated.deviceLocation}`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `อัปเดตสถานะเรื่องแจ้งปัญหาเป็น "${ISSUE_REVIEW_STATUS_TH[updated.reviewStatus]}"${
        updated.resolutionNote ? ` (${updated.resolutionNote})` : ''
      }`,
    });

    res.json(updated);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถอัปเดตสถานะเรื่องแจ้งปัญหาได้';
    res.status(500).json({ error: message });
  }
});

function normalizeSessionRole(rawRole: string): UserRole {
  if (rawRole === 'admin') return 'admin';
  if (rawRole === 'agency') return 'agency';
  return 'viewer';
}

const STATUS_LABEL_TH: Record<string, string> = {
  ready: 'พร้อมใช้งาน',
  warning: 'รอตรวจสอบ/ใกล้หมดอายุ',
  out_of_service: 'ชำรุด/งดใช้งาน',
};

function formatStatusLabelTh(status: AedStatus | string | null | undefined): string {
  if (!status) return 'เริ่มต้นระบบ';
  return STATUS_LABEL_TH[status] ?? status;
}

app.use(['/api/auth', '/api/admin'], (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  next();
});

// Authenticated user session profile (returns institutional role & scope only, no email/PII)
app.post('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'ไม่พบข้อมูลผู้ใช้งาน' });
    return;
  }
  res.json({
    id: req.dbUser.uid,
    role: normalizeSessionRole(req.dbUser.role),
    displayName: req.dbUser.displayName,
    agencyName: req.dbUser.agencyName,
    districtScope: req.dbUser.districtScope || 'all',
    isDispatcher: Boolean(req.dbUser.isDispatcher),
    dispatcherEnabled: ENABLE_AED_DISPATCHER,
  });
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'ไม่พบข้อมูลผู้ใช้งาน' });
    return;
  }
  const displayName = String(req.body?.displayName ?? '').trim().slice(0, 120);
  const agencyName = String(req.body?.agencyName ?? '').trim().slice(0, 120);
  if (!displayName || !agencyName) {
    res.status(400).json({ error: 'กรุณาระบุชื่อบทบาทและชื่อหน่วยงานให้ครบถ้วน' });
    return;
  }
  try {
    const updated = await updateUserAgencyProfile(req.dbUser.uid, displayName, agencyName);
    invalidateCachedUserProfile(req.dbUser.uid);
    res.json({
      id: updated.uid,
      role: normalizeSessionRole(updated.role),
      displayName: updated.displayName,
      agencyName: updated.agencyName,
      districtScope: (updated.districtScope || 'all') as DistrictId | 'all',
      isDispatcher: Boolean(updated.isDispatcher),
      dispatcherEnabled: ENABLE_AED_DISPATCHER,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถอัปเดตข้อมูลหน่วยงานได้';
    res.status(500).json({ error: message });
  }
});

function parseStrictCoordinate(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && raw.trim() !== '') return Number(raw.trim());
  return Number.NaN;
}

// 1669 AED Dispatcher: provincial ready AED overview (read-only, no logging)
app.get(
  '/api/dispatcher/overview',
  (_req, res, next) => {
    if (!ENABLE_AED_DISPATCHER) {
      res.status(503).json({ error: 'ระบบ AED Dispatcher ถูกปิดใช้งานชั่วคราว' });
      return;
    }
    next();
  },
  requireAuth,
  requireDispatcher,
  async (_req: AuthRequest, res) => {
    try {
      await ensureSeededDatabase();
      const result = await listReadyAedsOverviewForDispatcherInDb();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json(result);
    } catch {
      res.status(500).json({ error: 'ไม่สามารถโหลดภาพรวมเครื่อง AED และหน่วย EMS ในจังหวัดได้ในขณะนี้' });
    }
  }
);

// 1669 AED Dispatcher: fresh read-only search without history logging or expiry checks
app.post(
  '/api/dispatcher/search',
  (_req, res, next) => {
    if (!ENABLE_AED_DISPATCHER) {
      res.status(503).json({ error: 'ระบบ AED Dispatcher ถูกปิดใช้งานชั่วคราว' });
      return;
    }
    next();
  },
  requireAuth,
  requireDispatcher,
  async (req: AuthRequest, res) => {
    const lat = parseStrictCoordinate(req.body?.lat);
    const lng = parseStrictCoordinate(req.body?.lng);
    const rawLimit =
      req.body?.candidateLimit !== undefined &&
      req.body?.candidateLimit !== null &&
      req.body?.candidateLimit !== ''
        ? Number(req.body.candidateLimit)
        : 30;
    const candidateLimit = Number.isFinite(rawLimit) ? rawLimit : 30;

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'พิกัดละติจูด/ลองจิจูดของจุดเกิดเหตุไม่ถูกต้อง' });
      return;
    }

    try {
      await ensureSeededDatabase();
      const result = await searchReadyAedsForDispatcherInDb({
        lat,
        lng,
        candidateLimit,
      });
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json(result);
    } catch {
      res.status(500).json({ error: 'ไม่สามารถค้นหาเครื่อง AED และหน่วย EMS ที่พร้อมใช้งานได้ในขณะนี้' });
    }
  }
);

const VALID_CATEGORIES = new Set<LocationCategory>([
  'โรงพยาบาล/สาธารณสุข',
  'สถานที่ราชการ',
  'สถานีขนส่ง/ท่าเรือ/สนามบิน',
  'สถานศึกษา',
  'ตลาด/ศูนย์การค้า',
  'แหล่งท่องเที่ยว/อุทยาน',
  'มูลนิธิ/สมาคม',
]);

const SAFE_ENTITY_ID_RE = /^[a-zA-Z0-9._:-]{1,120}$/;

function validateGoogleMapsUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'maps.google.com' ||
      host === 'www.google.com' ||
      host === 'maps.app.goo.gl' ||
      host === 'goo.gl' ||
      (host.endsWith('.google.com') && parsed.pathname.startsWith('/maps'))
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeIsoDate(raw: unknown, fallback: string): string {
  const str = String(raw ?? '').trim().split('T')[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return fallback;
  const parsed = new Date(`${str}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? fallback : str;
}

function normalizeDeviceAddressWithSubdistrict(
  rawAddress: string,
  districtId: DistrictId,
  subdistrictId?: string
): { subdistrictId?: string; addressDetail: string } {
  const trimmedAddr = rawAddress.trim().slice(0, 300);
  const sub = subdistrictId ? SUBDISTRICT_MAP[subdistrictId] : undefined;
  if (!sub || sub.districtId !== districtId) {
    return { subdistrictId: undefined, addressDetail: trimmedAddr };
  }
  const cleanName = sub.nameTh.replace(/^ตำบล/, '');
  const hasTag =
    trimmedAddr.includes(`ต.${cleanName}`) ||
    trimmedAddr.includes(`ต. ${cleanName}`) ||
    trimmedAddr.includes(`ตำบล${cleanName}`) ||
    trimmedAddr.includes(`ตำบล ${cleanName}`);

  if (hasTag) {
    return { subdistrictId: sub.id, addressDetail: trimmedAddr };
  }
  const shortTag = formatSubdistrictShortTag(sub);
  return {
    subdistrictId: sub.id,
    addressDetail: (trimmedAddr ? `${trimmedAddr} (${shortTag})` : shortTag).slice(0, 300),
  };
}

function validateDeviceBody(body: unknown): AedDevice | null {
  if (!body || typeof body !== 'object') return null;
  const d = body as Record<string, unknown>;
  const id = String(d.id ?? '').trim();
  const assetCode = String(d.assetCode ?? '').trim();
  const serialNumber = (String(d.serialNumber ?? '').trim() || '-').slice(0, 100);
  const brandModel = (String(d.brandModel ?? '').trim() || '-').slice(0, 120);
  const districtId = String(d.districtId ?? '').trim() as DistrictId;
  const rawSubdistrictId = String(d.subdistrictId ?? '').trim();
  const locationName = String(d.locationName ?? '').trim();
  const agencyName = String(d.agencyName ?? '').trim();
  const status = String(d.status ?? 'ready').trim();
  const rawCategory = String(d.locationCategory ?? 'สถานที่ราชการ').trim() as LocationCategory;
  const locationCategory = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'สถานที่ราชการ';
  const lat = Number(d.lat);
  const lng = Number(d.lng);

  if (
    !SAFE_ENTITY_ID_RE.test(id) ||
    assetCode.length > 64 ||
    !VALID_DISTRICTS.has(districtId) ||
    !locationName ||
    locationName.length > 200 ||
    !agencyName ||
    agencyName.length > 160 ||
    !VALID_STATUSES.has(status) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < 9.4 ||
    lat > 11.2 ||
    lng < 98.4 ||
    lng > 99.6
  ) {
    return null;
  }

  const normalizedLocation = normalizeDeviceAddressWithSubdistrict(
    String(d.addressDetail ?? ''),
    districtId,
    rawSubdistrictId
  );

  return {
    id,
    assetCode,
    serialNumber,
    brandModel,
    districtId,
    subdistrictId: normalizedLocation.subdistrictId,
    locationName,
    locationCategory,
    addressDetail: normalizedLocation.addressDetail,
    agencyName,
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
    status: status as AedDevice['status'],
    batteryExpiry: normalizeIsoDate(d.batteryExpiry, '2099-12-31'),
    padExpiry: normalizeIsoDate(d.padExpiry, '2099-12-31'),
    lastInspectionDate: normalizeIsoDate(d.lastInspectionDate, getTodayIso()),
    is24Hours: Boolean(d.is24Hours),
    notes: String(d.notes ?? '').trim().slice(0, 1000),
    updatedAt: new Date().toISOString(),
  };
}

// Public citizens & staff may submit new AEDs (always queued for admin approval unless an admin explicitly opts into direct bypass); edits/deletes remain staff/admin only
app.post('/api/devices', optionalAuth, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser;
  const isStaff = Boolean(dbUser && (dbUser.role === 'admin' || dbUser.role === 'agency'));
  if (!isStaff && !consumePublicSubmissionRateLimit(req, res)) {
    return;
  }

  const device = validateDeviceBody(req.body);
  if (!device) {
    res.status(400).json({ error: 'ข้อมูลหรือพิกัดเครื่อง AED ไม่ครบถ้วนหรือไม่ถูกต้อง' });
    return;
  }

  if (isStaff && dbUser) {
    const scopeError = checkDistrictPermission(dbUser, device.districtId);
    if (scopeError) {
      res.status(403).json({ error: scopeError });
      return;
    }
  }

  const statusReason = String(req.body?.statusReason ?? '').trim().slice(0, 300);
  // Only admins may explicitly opt into immediate bypass; citizens, viewers, and agency staff always enter the admin approval queue
  const isAdminDirectBypass = dbUser?.role === 'admin' && req.body?.bypassApproval === true;
  const actorRoleLabel = dbUser ? dbUser.displayName : 'ประชาชนทั่วไป';
  const actorUidValue = dbUser ? dbUser.uid : 'public-citizen';

  try {
    if (!isAdminDirectBypass) {
      const inferredSub =
        device.subdistrictId ||
        inferSubdistrictFromText(
          `${device.addressDetail} ${device.locationName} ${device.notes}`,
          device.districtId
        )?.id ||
        inferNearestSubdistrict(device.lat, device.lng, device.districtId)?.id ||
        '';

      const submission = await createPendingAedSubmissionInDb({
        serialNumber: device.serialNumber,
        brandModel: device.brandModel,
        districtId: device.districtId,
        subdistrictId: inferredSub,
        locationName: device.locationName,
        locationCategory: device.locationCategory,
        addressDetail: device.addressDetail,
        agencyName: device.agencyName,
        lat: device.lat,
        lng: device.lng,
        requestedStatus: device.status,
        batteryExpiry: device.batteryExpiry,
        padExpiry: device.padExpiry,
        lastInspectionDate: device.lastInspectionDate,
        is24Hours: device.is24Hours,
        notes: device.notes,
        submitSource: 'manual',
        submittedByRole: actorRoleLabel,
        submittedByUid: actorUidValue,
      });

      const subNameTh = inferredSub ? SUBDISTRICT_MAP[inferredSub]?.nameTh : '';
      const districtNameTh = DISTRICT_MAP[submission.districtId]?.nameTh ?? submission.districtId;
      await recordAuditLog({
        action: 'submit_pending_aed',
        targetType: 'pending_aed',
        targetId: submission.id,
        targetLabel: submission.locationName,
        actorRole: actorRoleLabel,
        actorUid: actorUidValue,
        summary: `${isStaff ? 'ส่งคำขอเพิ่มเครื่อง AED ใหม่' : 'ประชาชนแจ้งเพิ่มเครื่อง AED ใหม่'}เข้าคิวรออนุมัติ (${districtNameTh}${
          subNameTh ? ` · ${subNameTh}` : ''
        })`,
      });
      await notifyAdminsAndWebhook({
        category: 'pending_aed',
        title: isStaff
          ? 'คำขอเพิ่มเครื่อง AED ใหม่รออนุมัติ'
          : 'ประชาชนแจ้งเพิ่มเครื่อง AED ใหม่รออนุมัติ',
        message: `${submission.locationName} (${districtNameTh}${subNameTh ? ` · ${subNameTh}` : ''}) โดย ${actorRoleLabel}`,
        targetType: 'pending_aed',
        targetId: submission.id,
        districtId: submission.districtId,
        actorRole: actorRoleLabel,
        actorUid: dbUser?.uid,
      });

      res.status(202).json({
        pendingApproval: true,
        submission,
      });
      return;
    }

    if (!dbUser) {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบผู้ดูแลระบบก่อนดำเนินการ' });
      return;
    }

    const existing = await getDeviceByIdFromDb(device.id);
    if (existing) {
      res.status(409).json({
        error: 'รหัสอ้างอิงภายใน (ID) ของเครื่อง AED นี้มีอยู่ในระบบแล้ว กรุณาใช้โหมดแก้ไขข้อมูล',
      });
      return;
    }

    if (!device.assetCode) {
      const allDevices = await listDevicesFromDb();
      let maxNum = 0;
      for (const dev of allDevices) {
        const m = dev.assetCode.match(/(\d+)$/);
        if (m) {
          const n = Number(m[1]);
          if (!Number.isNaN(n) && n > maxNum) maxNum = n;
        }
      }
      device.assetCode = `AED-CPN-${String(maxNum + 1).padStart(3, '0')}`;
    }

    const saved = await upsertDeviceInDb(device, {
      roleName: dbUser.displayName,
      uid: dbUser.uid,
      source: 'create_device',
      reason: statusReason || undefined,
      createOnly: true,
    });
    await recordAuditLog({
      action: 'create_device',
      targetType: 'device',
      targetId: saved.device.id,
      targetLabel: `${saved.device.assetCode} — ${saved.device.locationName}`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `ลงทะเบียนเครื่อง AED ใหม่ใน${DISTRICT_MAP[saved.device.districtId]?.nameTh ?? saved.device.districtId} (${formatStatusLabelTh(saved.device.status)})`,
    });
    res.status(201).json(saved.device);
  } catch (error) {
    if (error instanceof DuplicateDeviceIdError || error instanceof DuplicateAssetCodeError) {
      res.status(409).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'ไม่สามารถบันทึกข้อมูลเครื่อง AED ได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/pending-aeds', requireAuth, requireAuthorizedStaff, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  try {
    const list = await listPendingAedSubmissionsFromDb({
      districtScope: dbUser.role === 'admin' ? 'all' : dbUser.districtScope,
      submittedByUid: dbUser.uid,
      isAdmin: dbUser.role === 'admin',
      limitCount: 150,
    });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(list);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดรายการคำขอเพิ่มเครื่อง AED รออนุมัติได้';
    res.status(500).json({ error: message });
  }
});

app.post(
  '/api/admin/pending-aeds/:id/approve',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const dbUser = req.dbUser!;
    const submissionId = String(req.params.id || '').trim();
    if (!SAFE_ENTITY_ID_RE.test(submissionId)) {
      res.status(400).json({ error: 'รหัสคำขอเพิ่มเครื่อง AED ไม่ถูกต้อง' });
      return;
    }

    const rawDist =
      req.body?.districtId !== undefined ? String(req.body.districtId).trim() : undefined;
    if (rawDist !== undefined && !VALID_DISTRICTS.has(rawDist as DistrictId)) {
      res.status(400).json({ error: 'รหัสอำเภอไม่ถูกต้อง' });
      return;
    }

    const rawSubdist =
      req.body?.subdistrictId !== undefined ? String(req.body.subdistrictId).trim() : undefined;
    if (rawSubdist && !SUBDISTRICT_MAP[rawSubdist]) {
      res.status(400).json({ error: 'รหัสตำบลไม่ถูกต้อง' });
      return;
    }

    const rawStatus =
      req.body?.status !== undefined ? String(req.body.status).trim() : undefined;
    if (rawStatus !== undefined && !VALID_STATUSES.has(rawStatus)) {
      res.status(400).json({ error: 'สถานะเครื่อง AED ไม่ถูกต้อง' });
      return;
    }

    const locationNameOverride =
      typeof req.body?.locationName === 'string' && req.body.locationName.trim()
        ? req.body.locationName.trim().slice(0, 200)
        : undefined;
    const addressDetailOverride =
      typeof req.body?.addressDetail === 'string'
        ? req.body.addressDetail.trim().slice(0, 300)
        : undefined;
    const is24HoursOverride =
      typeof req.body?.is24Hours === 'boolean' ? req.body.is24Hours : undefined;
    const reviewNote =
      typeof req.body?.reviewNote === 'string' ? req.body.reviewNote.trim().slice(0, 400) : '';

    try {
      const result = await approvePendingAedSubmissionInDb(
        submissionId,
        { roleName: dbUser.displayName, uid: dbUser.uid },
        {
          districtId: rawDist as DistrictId | undefined,
          subdistrictId: rawSubdist,
          locationName: locationNameOverride,
          addressDetail: addressDetailOverride,
          is24Hours: is24HoursOverride,
          status: (rawStatus as AedStatus | undefined) ?? 'ready',
          reviewNote,
        }
      );

      const subNameTh = result.submission.subdistrictId
        ? SUBDISTRICT_MAP[result.submission.subdistrictId]?.nameTh
        : '';

      await recordAuditLog({
        action: 'approve_pending_aed',
        targetType: 'device',
        targetId: result.device.id,
        targetLabel: `${result.device.assetCode} — ${result.device.locationName}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `แอดมินอนุมัติขึ้นทะเบียนเครื่อง AED ใหม่ (${DISTRICT_MAP[result.device.districtId]?.nameTh ?? result.device.districtId}${
          subNameTh ? ` · ${subNameTh}` : ''
        }) สถานะ: ${formatStatusLabelTh(result.device.status)}`,
      });

      res.json(result);
    } catch (error) {
      if (error instanceof PendingSubmissionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      if (error instanceof PendingSubmissionAlreadyReviewedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถอนุมัติคำขอเพิ่มเครื่อง AED ได้';
      res.status(500).json({ error: message });
    }
  }
);

app.post(
  '/api/admin/pending-aeds/:id/reject',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const dbUser = req.dbUser!;
    const submissionId = String(req.params.id || '').trim();
    if (!SAFE_ENTITY_ID_RE.test(submissionId)) {
      res.status(400).json({ error: 'รหัสคำขอเพิ่มเครื่อง AED ไม่ถูกต้อง' });
      return;
    }
    const reviewNote = String(req.body?.reviewNote ?? '').trim().slice(0, 400);

    try {
      const submission = await rejectPendingAedSubmissionInDb(
        submissionId,
        { roleName: dbUser.displayName, uid: dbUser.uid },
        reviewNote
      );

      await recordAuditLog({
        action: 'reject_pending_aed',
        targetType: 'pending_aed',
        targetId: submission.id,
        targetLabel: submission.locationName,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `ไม่อนุมัติคำขอเพิ่มเครื่อง AED${reviewNote ? ` (${reviewNote})` : ''}`,
      });

      res.json({ submission });
    } catch (error) {
      if (error instanceof PendingSubmissionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      if (error instanceof PendingSubmissionAlreadyReviewedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถปฏิเสธคำขอเพิ่มเครื่อง AED ได้';
      res.status(500).json({ error: message });
    }
  }
);

app.post(
  '/api/devices/import-google-maps',
  requireAuth,
  requireAuthorizedStaff,
  async (req: AuthRequest, res) => {
    const rawPlaces = Array.isArray(req.body?.places) ? req.body.places : null;
    if (!rawPlaces || rawPlaces.length === 0) {
      res.status(400).json({ error: 'ไม่มีรายการสถานที่จาก Google Maps ที่ต้องการนำเข้า' });
      return;
    }
    if (rawPlaces.length > 60) {
      res.status(400).json({ error: 'สามารถนำเข้าได้สูงสุด 60 รายการต่อครั้ง' });
      return;
    }

    const dbUser = req.dbUser!;
    const actorRole = dbUser.displayName;
    const actorUid = dbUser.uid;
    const defaultAgencyName = (dbUser.agencyName || 'เครือข่ายเครื่อง AED จ.ชุมพร').slice(0, 160);
    const shouldQueueForApproval = dbUser.role !== 'admin' || req.body?.queueForApproval === true;

    try {
      const existingDevices = await listDevicesFromDb();
      const knownDevices = [...existingDevices];

      let maxCodeNum = 0;
      for (const dev of knownDevices) {
        const m = dev.assetCode.match(/(\d+)$/);
        if (m) {
          const n = Number(m[1]);
          if (!Number.isNaN(n) && n > maxCodeNum) {
            maxCodeNum = n;
          }
        }
      }

      let skippedDuplicates = 0;
      let skippedOutOfScope = 0;
      const candidateDevices: AedDevice[] = [];
      const todayIso = getTodayIso();

      for (let i = 0; i < rawPlaces.length; i++) {
        const item = rawPlaces[i] as Record<string, unknown>;
        const placeId = String(item?.placeId ?? '').trim().slice(0, 160);
        const displayName = String(item?.displayName ?? '').trim().slice(0, 200);
        const formattedAddress = String(item?.formattedAddress ?? '').trim().slice(0, 300);
        const lat = Number(item?.lat);
        const lng = Number(item?.lng);
        const rawTypes = Array.isArray(item?.types)
          ? item.types.slice(0, 20).map((t) => String(t).slice(0, 64))
          : [];
        const googleMapsUri = validateGoogleMapsUri(item?.googleMapsUri);

        if (
          !placeId ||
          !displayName ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          !isWithinChumphonPlaceBounds(lat, lng)
        ) {
          continue;
        }

        const rawDist = String(item?.inferredDistrictId ?? '').trim() as DistrictId;
        const districtId = VALID_DISTRICTS.has(rawDist)
          ? rawDist
          : inferDistrictIdFromPlace(displayName, formattedAddress, lat, lng);

        if (checkDistrictPermission(dbUser, districtId) !== null) {
          skippedOutOfScope++;
          continue;
        }

        const dup = findDuplicateDeviceForPlace(
          { placeId, displayName, lat, lng },
          knownDevices
        );
        if (dup) {
          skippedDuplicates++;
          continue;
        }

        const rawCat = String(item?.inferredCategory ?? '').trim() as LocationCategory;
        const locationCategory = VALID_CATEGORIES.has(rawCat)
          ? rawCat
          : inferLocationCategoryFromTypes(rawTypes, displayName);

        const baseAddress = formatPlaceAddressDetail(formattedAddress).slice(0, 300);
        const inferredSub =
          inferSubdistrictFromText(`${displayName} ${baseAddress}`, districtId) ??
          inferNearestSubdistrict(lat, lng, districtId);
        const normalizedAddr = normalizeDeviceAddressWithSubdistrict(
          baseAddress,
          districtId,
          inferredSub?.id
        );

        maxCodeNum += 1;
        const assetCode = `AED-CPN-${String(maxCodeNum).padStart(3, '0')}`;
        const sanitizedPlaceSlug =
          placeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(-12) || String(i);
        const id = `aed-gmp-${sanitizedPlaceSlug}-${Date.now().toString(36).slice(-4)}${i}`;

        const newDevice: AedDevice = {
          id,
          assetCode,
          serialNumber: '-',
          brandModel: '-',
          districtId,
          subdistrictId: normalizedAddr.subdistrictId,
          locationName: displayName,
          locationCategory,
          addressDetail: normalizedAddr.addressDetail,
          agencyName: defaultAgencyName,
          lat: Number(lat.toFixed(5)),
          lng: Number(lng.toFixed(5)),
          status: 'ready',
          batteryExpiry: '2099-12-31',
          padExpiry: '2099-12-31',
          lastInspectionDate: todayIso,
          is24Hours: false,
          notes: `${buildGmpNoteTag(placeId)} นำเข้าข้อมูลจุดติดตั้งจาก Google Maps${
            googleMapsUri ? ` · ${googleMapsUri}` : ''
          }`.slice(0, 1000),
          updatedAt: new Date().toISOString(),
        };

        knownDevices.push(newDevice);
        candidateDevices.push(newDevice);
      }

      if (shouldQueueForApproval) {
        const queued = await createPendingAedBatchInDb(
          candidateDevices.map((d) => ({
            serialNumber: d.serialNumber,
            brandModel: d.brandModel,
            districtId: d.districtId,
            subdistrictId: d.subdistrictId || '',
            locationName: d.locationName,
            locationCategory: d.locationCategory,
            addressDetail: d.addressDetail,
            agencyName: d.agencyName,
            lat: d.lat,
            lng: d.lng,
            requestedStatus: 'ready',
            batteryExpiry: d.batteryExpiry,
            padExpiry: d.padExpiry,
            lastInspectionDate: d.lastInspectionDate,
            is24Hours: d.is24Hours,
            notes: d.notes,
            submitSource: 'import_google_maps',
            submittedByRole: actorRole,
            submittedByUid: actorUid,
          }))
        );

        if (queued.length > 0) {
          await recordAuditLog({
            action: 'submit_pending_aed',
            targetType: 'pending_aed',
            targetId: queued.map((q) => q.id).slice(0, 5).join(', '),
            targetLabel: `คำขอเพิ่ม ${queued.length} จุดจาก Google Maps`,
            actorRole,
            actorUid,
            summary: `ส่งคำขอเพิ่มจุดติดตั้ง AED จาก Google Maps จำนวน ${queued.length} จุด เข้าคิวรอแอดมินอนุมัติ`,
          });
          await notifyAdminsAndWebhook({
            category: 'pending_aed',
            title: `คำขอเพิ่มจุด AED จาก Google Maps (${queued.length} จุด)`,
            message: `นำเข้าจาก Google Maps รอตรวจสอบและอนุมัติ (${queued
              .slice(0, 2)
              .map((q) => q.locationName)
              .join(', ')}${queued.length > 2 ? ` และอีก ${queued.length - 2} จุด` : ''})`,
            targetType: 'pending_aed',
            targetId: queued[0].id,
            districtId: queued[0].districtId,
            actorRole,
            actorUid,
          });
        }

        res.status(queued.length > 0 ? 202 : 200).json({
          added: 0,
          pendingAdded: queued.length,
          skippedDuplicates,
          skippedOutOfScope,
          devices: existingDevices,
          pendingSubmissions: queued,
        });
        return;
      }

      const addedDevices =
        candidateDevices.length > 0
          ? await insertGoogleMapsDevicesBatchInDb(candidateDevices, {
              roleName: actorRole,
              uid: actorUid,
              reason: 'นำเข้าจุดติดตั้ง AED จาก Google Maps',
            })
          : [];

      if (addedDevices.length > 0) {
        await recordAuditLog({
          action: 'import_google_maps',
          targetType: 'device',
          targetId: addedDevices.map((d) => d.assetCode).slice(0, 5).join(', '),
          targetLabel: `นำเข้า ${addedDevices.length} จุดจาก Google Maps`,
          actorRole,
          actorUid,
          summary: `ค้นหาและเพิ่มจุดติดตั้ง AED จาก Google Maps จังหวัดชุมพร จำนวน ${addedDevices.length} จุด (ข้ามซ้ำ ${skippedDuplicates} จุด)`,
        });
      }

      const latestDevices = await listDevicesFromDb();
      res.status(addedDevices.length > 0 ? 201 : 200).json({
        added: addedDevices.length,
        pendingAdded: 0,
        skippedDuplicates,
        skippedOutOfScope,
        devices: latestDevices,
      });
    } catch (error) {
      if (error instanceof DuplicateAssetCodeError) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'ไม่สามารถนำเข้าข้อมูลจุดติดตั้ง AED จาก Google Maps ได้';
      res.status(500).json({ error: message });
    }
  }
);

app.put('/api/devices/:id', requireAuth, requireAuthorizedStaff, async (req: AuthRequest, res) => {
  const device = validateDeviceBody({ ...req.body, id: req.params.id });
  if (!device) {
    res.status(400).json({ error: 'ข้อมูลเครื่อง AED ไม่ครบถ้วนหรือไม่ถูกต้อง' });
    return;
  }
  const dbUser = req.dbUser!;
  try {
    const existing = await getDeviceByIdFromDb(device.id);
    if (existing) {
      const existingScopeErr = checkDistrictPermission(dbUser, existing.districtId);
      if (existingScopeErr) {
        res.status(403).json({ error: existingScopeErr });
        return;
      }
    }
    const targetScopeErr = checkDistrictPermission(dbUser, device.districtId);
    if (targetScopeErr) {
      res.status(403).json({ error: targetScopeErr });
      return;
    }

    if (!device.assetCode) {
      device.assetCode = existing?.assetCode || `AED-CPN-${Date.now().toString().slice(-4)}`;
    }

    const statusReason = String(req.body?.statusReason ?? '').trim().slice(0, 300);
    const saved = await upsertDeviceInDb(device, {
      roleName: dbUser.displayName,
      uid: dbUser.uid,
      source: 'edit_device',
      reason: statusReason || undefined,
    });
    await recordAuditLog({
      action: 'update_device',
      targetType: 'device',
      targetId: saved.device.id,
      targetLabel: `${saved.device.assetCode} — ${saved.device.locationName}`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `อัปเดตข้อมูลเครื่อง AED (${DISTRICT_MAP[saved.device.districtId]?.nameTh ?? saved.device.districtId}) สถานะ: ${formatStatusLabelTh(saved.device.status)}`,
    });
    if (saved.statusChanged && !saved.isNew) {
      await recordAuditLog({
        action: 'status_change',
        targetType: 'device',
        targetId: saved.device.id,
        targetLabel: `${saved.device.assetCode} — ${saved.device.locationName}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `เปลี่ยนสถานะจาก "${formatStatusLabelTh(saved.previousStatus)}" เป็น "${formatStatusLabelTh(saved.device.status)}"${
          statusReason ? ` (เหตุผล: ${statusReason})` : ''
        }`,
      });
    }
    res.json(saved.device);
  } catch (error) {
    if (error instanceof DuplicateAssetCodeError) {
      res.status(409).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'ไม่สามารถอัปเดตข้อมูลเครื่อง AED ได้';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/devices/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const targetId = String(req.params.id || '').trim();
  if (!SAFE_ENTITY_ID_RE.test(targetId)) {
    res.status(400).json({ error: 'รหัสเครื่อง AED ไม่ถูกต้อง' });
    return;
  }
  try {
    const existing = await getDeviceByIdFromDb(targetId);
    await deleteDeviceInDb(targetId);
    await recordAuditLog({
      action: 'delete_device',
      targetType: 'device',
      targetId,
      targetLabel: existing ? `${existing.assetCode} — ${existing.locationName}` : targetId,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: 'ลบรายการเครื่อง AED ออกจากทะเบียนถาวร',
    });
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถลบข้อมูลเครื่อง AED ได้';
    res.status(500).json({ error: message });
  }
});

app.post('/api/inspections', requireAuth, requireAuthorizedStaff, async (req: AuthRequest, res) => {
  const b = req.body as Record<string, unknown>;
  const id = String(b?.id ?? '').trim();
  const deviceId = String(b?.deviceId ?? '').trim();
  const assetCode = String(b?.assetCode ?? '').trim();
  const deviceLocation = String(b?.deviceLocation ?? '').trim();
  const districtId = String(b?.districtId ?? '').trim() as DistrictId;
  const inspectedAt = String(b?.inspectedAt ?? '').trim();
  const inspectorRole = String(b?.inspectorRole ?? '').trim();
  const result = String(b?.result ?? 'normal').trim();

  if (
    !SAFE_ENTITY_ID_RE.test(id) ||
    !SAFE_ENTITY_ID_RE.test(deviceId) ||
    !assetCode ||
    assetCode.length > 64 ||
    !deviceLocation ||
    deviceLocation.length > 200 ||
    !VALID_DISTRICTS.has(districtId) ||
    !inspectedAt ||
    !inspectorRole ||
    inspectorRole.length > 120 ||
    !['normal', 'needs_attention', 'failed'].includes(result)
  ) {
    res.status(400).json({ error: 'ข้อมูลผลการตรวจสอบไม่ครบถ้วนหรือไม่ถูกต้อง' });
    return;
  }

  const dbUser = req.dbUser!;
  try {
    const targetDevice = await getDeviceByIdFromDb(deviceId);
    if (!targetDevice) {
      res.status(404).json({ error: 'ไม่พบเครื่อง AED ที่ต้องการบันทึกผลการตรวจสอบ' });
      return;
    }
    const effectiveDistrict = targetDevice.districtId;
    const scopeError = checkDistrictPermission(dbUser, effectiveDistrict);
    if (scopeError) {
      res.status(403).json({ error: scopeError });
      return;
    }

    const inspection: AedInspection = {
      id,
      deviceId,
      assetCode: targetDevice.assetCode,
      deviceLocation: targetDevice.locationName,
      districtId: effectiveDistrict,
      inspectedAt: normalizeIsoDate(inspectedAt, getTodayIso()),
      inspectorRole,
      batteryOk: Boolean(b?.batteryOk),
      padsOk: Boolean(b?.padsOk),
      statusLightOk: Boolean(b?.statusLightOk),
      cabinetAlarmOk: Boolean(b?.cabinetAlarmOk),
      result: result as AedInspection['result'],
      notes: String(b?.notes ?? '').trim().slice(0, 1000),
    };

    const saved = await createInspectionInDb(inspection, {
      roleName: dbUser.displayName,
      uid: dbUser.uid,
    });
    await recordAuditLog({
      action: 'create_inspection',
      targetType: 'inspection',
      targetId: saved.inspection.id,
      targetLabel: `${saved.inspection.assetCode} — ${saved.inspection.deviceLocation}`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `บันทึกผลการตรวจเครื่อง (${saved.inspection.result}) โดย ${saved.inspection.inspectorRole}`,
    });
    if (saved.statusChanged) {
      await recordAuditLog({
        action: 'status_change',
        targetType: 'device',
        targetId: saved.inspection.deviceId,
        targetLabel: `${saved.inspection.assetCode} — ${saved.inspection.deviceLocation}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `ผลตรวจเช็กเปลี่ยนสถานะจาก "${formatStatusLabelTh(saved.previousStatus)}" เป็น "${formatStatusLabelTh(saved.newStatus)}"`,
      });
    }
    res.status(201).json(saved.inspection);
  } catch (error) {
    if (error instanceof DuplicateInspectionError) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (error instanceof DeviceNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'ไม่สามารถบันทึกผลการตรวจสอบได้';
    res.status(500).json({ error: message });
  }
});

const VALID_EMS_LEVELS = new Set<EmsUnitLevel>(['ALS', 'BLS', 'FR', 'BOAT']);
const VALID_EMS_STATUSES = new Set<EmsUnitStatus>(['ready', 'on_mission', 'off_duty', 'maintenance']);

const EMS_STATUS_TH: Record<EmsUnitStatus, string> = {
  ready: 'พร้อมออกเหตุ',
  on_mission: 'ไม่พร้อม / ปฏิบัติภารกิจ',
  off_duty: 'หยุดปฏิบัติหน้าที่',
  maintenance: 'ซ่อมบำรุง / พักรถ',
};

function validateEmsStationBody(body: unknown): EmsStation | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const id = String(b.id ?? '').trim();
  const stationCode = String(b.stationCode ?? '').trim().slice(0, 64);
  const stationName = String(b.stationName ?? '').trim().slice(0, 200);
  const agencyName = String(b.agencyName ?? '').trim().slice(0, 160);
  const districtId = String(b.districtId ?? '').trim() as DistrictId;
  const rawSub = String(b.subdistrictId ?? '').trim();
  const unitLevel = String(b.unitLevel ?? 'BLS').trim() as EmsUnitLevel;
  const status = String(b.status ?? 'ready').trim() as EmsUnitStatus;
  const vehicleCount = Number(b.vehicleCount ?? 1);
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  const is24Hours = b.is24Hours !== undefined ? Boolean(b.is24Hours) : true;
  const dutyHours =
    String(b.dutyHours ?? '').trim().slice(0, 120) ||
    (is24Hours ? '00:00–24:00 น. (ตลอด 24 ชม.)' : '08:30–16:30 น. (เวลาทำการ)');

  if (
    !SAFE_ENTITY_ID_RE.test(id) ||
    !stationName ||
    !agencyName ||
    !VALID_DISTRICTS.has(districtId) ||
    !VALID_EMS_LEVELS.has(unitLevel) ||
    !VALID_EMS_STATUSES.has(status) ||
    !Number.isInteger(vehicleCount) ||
    vehicleCount < 1 ||
    vehicleCount > 50 ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < 9.4 ||
    lat > 11.2 ||
    lng < 98.4 ||
    lng > 99.65
  ) {
    return null;
  }

  const sub = rawSub && SUBDISTRICT_MAP[rawSub]?.districtId === districtId ? rawSub : undefined;
  return {
    id,
    stationCode,
    stationName,
    unitLevel,
    districtId,
    subdistrictId: sub,
    agencyName,
    addressDetail: String(b.addressDetail ?? '').trim().slice(0, 300),
    contactPhone: (String(b.contactPhone ?? '').trim() || '1669').slice(0, 80),
    radioChannel: String(b.radioChannel ?? '').trim().slice(0, 80),
    vehicleCount,
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
    status,
    is24Hours,
    dutyHours,
    hasAed: b.hasAed !== undefined ? Boolean(b.hasAed) : false,
    notes: String(b.notes ?? '').trim().slice(0, 600),
    updatedAt: new Date().toISOString(),
  };
}

// Provincial EMS / Ambulance standby stations (public read-only for citizens; mutations strictly require staff/admin)
app.get('/api/ems-stations', async (_req, res) => {
  try {
    try {
      await ensureSeededDatabase();
    } catch (seedErr) {
      console.warn('GET /api/ems-stations seed warmup warning:', seedErr);
    }
    const stations = await listEmsStationsFromDb();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(stations);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดข้อมูลจุดจอดรถพยาบาล EMS ได้';
    res.status(500).json({ error: message });
  }
});

app.post(
  '/api/ems-stations',
  optionalAuth,
  async (req: AuthRequest, res) => {
    const dbUser = req.dbUser;
    const isStaff = Boolean(dbUser && (dbUser.role === 'admin' || dbUser.role === 'agency'));
    if (!isStaff && !consumePublicSubmissionRateLimit(req, res)) {
      return;
    }

    const station = validateEmsStationBody(req.body);
    if (!station) {
      res.status(400).json({ error: 'ข้อมูลหรือพิกัดจุดจอดรถพยาบาล EMS ไม่ครบถ้วนหรือไม่ถูกต้อง' });
      return;
    }

    if (isStaff && dbUser) {
      const scopeError = checkDistrictPermission(dbUser, station.districtId);
      if (scopeError) {
        res.status(403).json({ error: scopeError });
        return;
      }
    }

    const isAdminDirectBypass = dbUser?.role === 'admin' && req.body?.bypassApproval === true;
    const actorRoleLabel = dbUser ? dbUser.displayName : 'ประชาชนทั่วไป';
    const actorUidValue = dbUser ? dbUser.uid : 'public-citizen';

    try {
      await ensureSeededDatabase();

      if (!isAdminDirectBypass) {
        const subNameTh = station.subdistrictId ? SUBDISTRICT_MAP[station.subdistrictId]?.nameTh : '';
        const districtNameTh = DISTRICT_MAP[station.districtId]?.nameTh ?? station.districtId;
        const submission = await createPendingEmsSubmissionInDb({
          stationCode: station.stationCode,
          stationName: station.stationName,
          unitLevel: station.unitLevel,
          districtId: station.districtId,
          subdistrictId: station.subdistrictId || '',
          agencyName: station.agencyName,
          addressDetail: station.addressDetail,
          contactPhone: station.contactPhone,
          radioChannel: station.radioChannel,
          vehicleCount: station.vehicleCount,
          lat: station.lat,
          lng: station.lng,
          requestedStatus: station.status,
          is24Hours: station.is24Hours,
          dutyHours: station.dutyHours || '',
          hasAed: station.hasAed,
          notes: station.notes,
          submittedByRole: actorRoleLabel,
          submittedByUid: actorUidValue,
        });

        await recordAuditLog({
          action: 'submit_pending_ems',
          targetType: 'pending_ems',
          targetId: submission.id,
          targetLabel: `${submission.unitLevel} — ${submission.stationName}`,
          actorRole: actorRoleLabel,
          actorUid: actorUidValue,
          summary: `${isStaff ? 'ส่งคำขอเพิ่มจุดจอดรถพยาบาล' : 'ประชาชนแจ้งเพิ่มจุดจอดรถพยาบาล'} (${submission.unitLevel}) ใน${districtNameTh}${
            subNameTh ? ` · ${subNameTh}` : ''
          } เข้าคิวรอแอดมินตรวจสอบและอนุมัติ`,
        });

        await notifyAdminsAndWebhook({
          category: 'pending_ems',
          title: isStaff
            ? `คำขอเพิ่มจุดจอดรถพยาบาลใหม่รออนุมัติ (${submission.unitLevel})`
            : `ประชาชนแจ้งเพิ่มจุดจอดรถพยาบาลใหม่รออนุมัติ (${submission.unitLevel})`,
          message: `${submission.stationName} (${districtNameTh}${subNameTh ? ` · ${subNameTh}` : ''}) โดย ${actorRoleLabel}`,
          targetType: 'pending_ems',
          targetId: submission.id,
          districtId: submission.districtId,
          actorRole: actorRoleLabel,
          actorUid: dbUser?.uid,
        });

        res.status(202).json({
          pendingApproval: true,
          submission,
        });
        return;
      }

      if (!dbUser) {
        res.status(401).json({ error: 'กรุณาเข้าสู่ระบบผู้ดูแลระบบก่อนดำเนินการ' });
        return;
      }

      const existing = await getEmsStationByIdFromDb(station.id);
      if (existing) {
        res.status(409).json({
          error: 'รหัสอ้างอิงจุดจอดรถพยาบาลนี้มีอยู่ในระบบแล้ว กรุณาใช้โหมดแก้ไขข้อมูล',
        });
        return;
      }

      if (!station.stationCode) {
        const allStations = await listEmsStationsFromDb();
        let maxNum = 0;
        for (const s of allStations) {
          const m = s.stationCode.match(/(\d+)$/);
          if (m) {
            const n = Number(m[1]);
            if (!Number.isNaN(n) && n > maxNum) maxNum = n;
          }
        }
        station.stationCode = `EMS-CPN-${String(maxNum + 1).padStart(3, '0')}`;
      }

      const saved = await upsertEmsStationInDb(station, true);
      await recordAuditLog({
        action: 'create_ems_station',
        targetType: 'ems_station',
        targetId: saved.id,
        targetLabel: `${saved.stationCode} — ${saved.stationName}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `เพิ่มจุดจอดรถพยาบาล (${saved.unitLevel}) ใน${DISTRICT_MAP[saved.districtId]?.nameTh ?? saved.districtId} · สถานะ ${EMS_STATUS_TH[saved.status]}`,
      });
      res.status(201).json(saved);
    } catch (error) {
      if (
        error instanceof DuplicateEmsStationCodeError ||
        error instanceof DuplicateEmsStationIdError
      ) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถบันทึกข้อมูลจุดจอดรถพยาบาล EMS ได้';
      res.status(500).json({ error: message });
    }
  }
);

app.get('/api/pending-ems', requireAuth, requireAuthorizedStaff, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  try {
    const list = await listPendingEmsSubmissionsFromDb({
      districtScope: dbUser.role === 'admin' ? 'all' : dbUser.districtScope,
      submittedByUid: dbUser.uid,
      isAdmin: dbUser.role === 'admin',
      limitCount: 150,
    });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(list);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถโหลดรายการคำขอเพิ่มจุดจอดรถพยาบาลรออนุมัติได้';
    res.status(500).json({ error: message });
  }
});

app.post(
  '/api/admin/pending-ems/:id/approve',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const dbUser = req.dbUser!;
    const submissionId = String(req.params.id || '').trim();
    if (!SAFE_ENTITY_ID_RE.test(submissionId)) {
      res.status(400).json({ error: 'รหัสคำขอเพิ่มจุดจอดรถพยาบาลไม่ถูกต้อง' });
      return;
    }

    const rawDist =
      req.body?.districtId !== undefined ? String(req.body.districtId).trim() : undefined;
    if (rawDist !== undefined && !VALID_DISTRICTS.has(rawDist as DistrictId)) {
      res.status(400).json({ error: 'รหัสอำเภอไม่ถูกต้อง' });
      return;
    }

    const rawSubdist =
      req.body?.subdistrictId !== undefined ? String(req.body.subdistrictId).trim() : undefined;
    if (rawSubdist && !SUBDISTRICT_MAP[rawSubdist]) {
      res.status(400).json({ error: 'รหัสตำบลไม่ถูกต้อง' });
      return;
    }

    const rawLevel =
      req.body?.unitLevel !== undefined ? String(req.body.unitLevel).trim() : undefined;
    if (rawLevel !== undefined && !VALID_EMS_LEVELS.has(rawLevel as EmsUnitLevel)) {
      res.status(400).json({ error: 'ระดับชุดปฏิบัติการ EMS ไม่ถูกต้อง' });
      return;
    }

    const rawStatus =
      req.body?.status !== undefined ? String(req.body.status).trim() : undefined;
    if (rawStatus !== undefined && !VALID_EMS_STATUSES.has(rawStatus as EmsUnitStatus)) {
      res.status(400).json({ error: 'สถานะจุดจอดรถพยาบาลไม่ถูกต้อง' });
      return;
    }

    const stationNameOverride =
      typeof req.body?.stationName === 'string' && req.body.stationName.trim()
        ? req.body.stationName.trim().slice(0, 200)
        : undefined;
    const addressDetailOverride =
      typeof req.body?.addressDetail === 'string'
        ? req.body.addressDetail.trim().slice(0, 300)
        : undefined;
    const is24HoursOverride =
      typeof req.body?.is24Hours === 'boolean' ? req.body.is24Hours : undefined;
    const hasAedOverride =
      typeof req.body?.hasAed === 'boolean' ? req.body.hasAed : undefined;
    const reviewNote =
      typeof req.body?.reviewNote === 'string' ? req.body.reviewNote.trim().slice(0, 400) : '';

    try {
      const result = await approvePendingEmsSubmissionInDb(
        submissionId,
        { roleName: dbUser.displayName, uid: dbUser.uid },
        {
          districtId: rawDist as DistrictId | undefined,
          subdistrictId: rawSubdist,
          stationName: stationNameOverride,
          unitLevel: rawLevel as EmsUnitLevel | undefined,
          addressDetail: addressDetailOverride,
          is24Hours: is24HoursOverride,
          hasAed: hasAedOverride,
          status: rawStatus as EmsUnitStatus | undefined,
          reviewNote,
        }
      );

      await recordAuditLog({
        action: 'approve_pending_ems',
        targetType: 'ems_station',
        targetId: result.station.id,
        targetLabel: `${result.station.stationCode} — ${result.station.stationName}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `แอดมินอนุมัติขึ้นทะเบียนจุดจอดรถพยาบาลใหม่ (${result.station.unitLevel} · ${DISTRICT_MAP[result.station.districtId]?.nameTh ?? result.station.districtId})`,
      });

      res.json(result);
    } catch (error) {
      if (error instanceof PendingEmsNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      if (error instanceof PendingEmsAlreadyReviewedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถอนุมัติคำขอเพิ่มจุดจอดรถพยาบาลได้';
      res.status(500).json({ error: message });
    }
  }
);

app.post(
  '/api/admin/pending-ems/:id/reject',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const dbUser = req.dbUser!;
    const submissionId = String(req.params.id || '').trim();
    if (!SAFE_ENTITY_ID_RE.test(submissionId)) {
      res.status(400).json({ error: 'รหัสคำขอเพิ่มจุดจอดรถพยาบาลไม่ถูกต้อง' });
      return;
    }
    const reviewNote = String(req.body?.reviewNote ?? '').trim().slice(0, 400);

    try {
      const submission = await rejectPendingEmsSubmissionInDb(
        submissionId,
        { roleName: dbUser.displayName, uid: dbUser.uid },
        reviewNote
      );

      await recordAuditLog({
        action: 'reject_pending_ems',
        targetType: 'pending_ems',
        targetId: submission.id,
        targetLabel: `${submission.unitLevel} — ${submission.stationName}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `ไม่อนุมัติคำขอเพิ่มจุดจอดรถพยาบาล${reviewNote ? ` (${reviewNote})` : ''}`,
      });

      res.json({ submission });
    } catch (error) {
      if (error instanceof PendingEmsNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      if (error instanceof PendingEmsAlreadyReviewedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถปฏิเสธคำขอเพิ่มจุดจอดรถพยาบาลได้';
      res.status(500).json({ error: message });
    }
  }
);

app.put(
  '/api/ems-stations/:id',
  requireAuth,
  requireAuthorizedStaff,
  async (req: AuthRequest, res) => {
    const station = validateEmsStationBody({ ...req.body, id: req.params.id });
    if (!station) {
      res.status(400).json({ error: 'ข้อมูลจุดจอดรถพยาบาล EMS ไม่ครบถ้วนหรือไม่ถูกต้อง' });
      return;
    }
    const dbUser = req.dbUser!;

    try {
      await ensureSeededDatabase();
      const existing = await getEmsStationByIdFromDb(station.id);
      if (existing) {
        const existingScopeErr = checkDistrictPermission(dbUser, existing.districtId);
        if (existingScopeErr) {
          res.status(403).json({ error: existingScopeErr });
          return;
        }
      }
      const targetScopeErr = checkDistrictPermission(dbUser, station.districtId);
      if (targetScopeErr) {
        res.status(403).json({ error: targetScopeErr });
        return;
      }
      if (!station.stationCode) {
        station.stationCode = existing?.stationCode || `EMS-CPN-${Date.now().toString().slice(-4)}`;
      }

      const saved = await upsertEmsStationInDb(station, false);
      await recordAuditLog({
        action: 'update_ems_station',
        targetType: 'ems_station',
        targetId: saved.id,
        targetLabel: `${saved.stationCode} — ${saved.stationName}`,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: `อัปเดตจุดจอดรถพยาบาล (${saved.unitLevel}) ใน${DISTRICT_MAP[saved.districtId]?.nameTh ?? saved.districtId} · สถานะ ${EMS_STATUS_TH[saved.status]}`,
      });
      res.json(saved);
    } catch (error) {
      if (error instanceof DuplicateEmsStationCodeError) {
        res.status(409).json({ error: error.message });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถอัปเดตข้อมูลจุดจอดรถพยาบาล EMS ได้';
      res.status(500).json({ error: message });
    }
  }
);

app.delete(
  '/api/ems-stations/:id',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const dbUser = req.dbUser!;
    const targetId = String(req.params.id || '').trim();
    if (!SAFE_ENTITY_ID_RE.test(targetId)) {
      res.status(400).json({ error: 'รหัสจุดจอดรถพยาบาลไม่ถูกต้อง' });
      return;
    }
    try {
      await ensureSeededDatabase();
      const existing = await getEmsStationByIdFromDb(targetId);
      const removed = await deleteEmsStationInDb(targetId);
      if (!removed) {
        res.status(404).json({ error: 'ไม่พบจุดจอดรถพยาบาลที่ต้องการลบ' });
        return;
      }
      await recordAuditLog({
        action: 'delete_ems_station',
        targetType: 'ems_station',
        targetId,
        targetLabel: existing ? `${existing.stationCode} — ${existing.stationName}` : targetId,
        actorRole: dbUser.displayName,
        actorUid: dbUser.uid,
        summary: 'ลบจุดจอดรถพยาบาลออกจากทะเบียนเครือข่าย EMS จังหวัด',
      });
      res.json({ ok: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'ไม่สามารถลบจุดจอดรถพยาบาล EMS ได้';
      res.status(500).json({ error: message });
    }
  }
);

// Admin endpoints (Strict role === 'admin' check)
app.get('/api/admin/users', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const list = await listUsersForAdmin();
    res.json(list);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดรายชื่อผู้ใช้งานได้';
    res.status(500).json({ error: message });
  }
});

app.patch('/api/admin/users/:uid', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const targetUid = String(req.params.uid || '').trim();
  const nextRole = req.body?.role !== undefined ? String(req.body.role).trim() : undefined;
  const nextScope =
    req.body?.districtScope !== undefined
      ? String(req.body.districtScope).trim()
      : undefined;
  const nextActive =
    typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
  const nextDispatcher =
    typeof req.body?.isDispatcher === 'boolean' ? req.body.isDispatcher : undefined;
  const nextDisplayName =
    typeof req.body?.displayName === 'string' && req.body.displayName.trim()
      ? req.body.displayName.trim().slice(0, 120)
      : undefined;
  const nextAgencyName =
    typeof req.body?.agencyName === 'string' && req.body.agencyName.trim()
      ? req.body.agencyName.trim().slice(0, 120)
      : undefined;

  if (
    nextRole !== undefined &&
    nextRole !== 'admin' &&
    nextRole !== 'agency' &&
    nextRole !== 'viewer'
  ) {
    res.status(400).json({ error: 'บทบาทผู้ใช้งานไม่ถูกต้อง' });
    return;
  }
  if (
    nextScope !== undefined &&
    nextScope !== 'all' &&
    !VALID_DISTRICTS.has(nextScope as DistrictId)
  ) {
    res.status(400).json({ error: 'ขอบเขตอำเภอไม่ถูกต้อง' });
    return;
  }

  if (targetUid === dbUser.uid) {
    if (nextRole && nextRole !== 'admin') {
      res.status(400).json({ error: 'ไม่สามารถลดระดับสิทธิ์ของบัญชีที่กำลังใช้งานอยู่ได้' });
      return;
    }
    if (nextActive === false) {
      res.status(400).json({ error: 'ไม่สามารถระงับการใช้งานบัญชีของตนเองได้' });
      return;
    }
  }

  try {
    const updated = await updateUserPermissions(targetUid, {
      role: nextRole as 'admin' | 'agency' | 'viewer' | undefined,
      districtScope: nextScope as DistrictId | 'all' | undefined,
      isActive: nextActive,
      isDispatcher: nextDispatcher,
      displayName: nextDisplayName,
      agencyName: nextAgencyName,
    });
    if (!updated) {
      res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้งานที่ต้องการแก้ไข' });
      return;
    }
    invalidateCachedUserProfile(updated.uid);

    await recordAuditLog({
      action: 'update_user_role',
      targetType: 'user',
      targetId: updated.uid,
      targetLabel: `${updated.displayName} (${updated.emailMasked})`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `กำหนดสิทธิ์: ${updated.role}, พื้นที่: ${updated.districtScope}, 1669 Dispatcher: ${
        updated.isDispatcher ? 'เปิด' : 'ปิด'
      }, สถานะ: ${updated.isActive ? 'เปิดใช้งาน' : 'ระงับสิทธิ์'}`,
    });

    res.json(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถอัปเดตสิทธิ์ผู้ใช้งานได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/audit-logs', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const logs = await listAuditLogsFromDb(120);
    res.json(logs);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดประวัติการใช้งานระบบได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/notifications', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const summary = await listAdminNotificationsFromDb(40);
    res.json(summary);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดการแจ้งเตือนผู้ดูแลระบบได้';
    res.status(500).json({ error: message });
  }
});

app.post('/api/admin/notifications/read', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const notificationId =
    typeof req.body?.notificationId === 'string' && req.body.notificationId.trim()
      ? req.body.notificationId.trim()
      : undefined;
  if (notificationId && !SAFE_ENTITY_ID_RE.test(notificationId)) {
    res.status(400).json({ error: 'รหัสการแจ้งเตือนไม่ถูกต้อง' });
    return;
  }
  try {
    await markAdminNotificationsReadInDb(notificationId);
    const summary = await listAdminNotificationsFromDb(40);
    res.json(summary);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/device-creators', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const creators = await listDeviceCreatorsAuditFromDb();
    res.json(creators);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดข้อมูลผู้เพิ่มเครื่อง AED ได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/usage-stats', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const stats = await getUsageStatsFromDb();
    res.json(stats);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดสถิติการเข้าชมระบบได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/alert-settings', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const settings = await getAdminAlertSettingsFromDb();
    res.json(settings);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดตั้งค่าการแจ้งเตือนได้';
    res.status(500).json({ error: message });
  }
});

app.put('/api/admin/alert-settings', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;

  const expiryWarningDays = Number(req.body?.expiryWarningDays);
  const inspectionOverdueDays = Number(req.body?.inspectionOverdueDays);
  const webhookEnabled = Boolean(req.body?.webhookEnabled);
  const webhookUrlInput =
    typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : undefined;
  const clearWebhookUrl = Boolean(req.body?.clearWebhookUrl);

  if (
    !Number.isInteger(expiryWarningDays) ||
    expiryWarningDays < 7 ||
    expiryWarningDays > 365 ||
    !Number.isInteger(inspectionOverdueDays) ||
    inspectionOverdueDays < 7 ||
    inspectionOverdueDays > 365
  ) {
    res.status(400).json({
      error: 'กรุณาระบุจำนวนวันแจ้งเตือนล่วงหน้าและรอบตรวจเช็กระหว่าง 7 ถึง 365 วัน',
    });
    return;
  }

  try {
    let nextWebhookUrl: string | undefined;
    if (clearWebhookUrl) {
      nextWebhookUrl = '';
    } else if (webhookUrlInput && webhookUrlInput.length > 0) {
      const validated = await validateSafeHttpsWebhookUrl(webhookUrlInput);
      nextWebhookUrl = validated.toString();
    }

    const updated = await updateAlertSettingsInDb({
      expiryWarningDays,
      inspectionOverdueDays,
      webhookEnabled,
      webhookUrl: nextWebhookUrl,
    });

    await recordAuditLog({
      action: 'update_alert_settings',
      targetType: 'alert',
      targetId: 'default',
      targetLabel: 'การตั้งค่าแจ้งเตือนระบบ AED',
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `อัปเดตเกณฑ์แจ้งเตือน: หมดอายุ ${expiryWarningDays} วัน, เกินรอบตรวจ ${inspectionOverdueDays} วัน, Webhook: ${
        webhookEnabled ? 'เปิด' : 'ปิด'
      }`,
    });

    res.json(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถบันทึกตั้งค่าการแจ้งเตือนได้';
    res.status(400).json({ error: message });
  }
});

app.post('/api/admin/alerts/dispatch', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  try {
    const [rawSettings, devices] = await Promise.all([
      getAlertSettingsRawFromDb(),
      listDevicesFromDb(),
    ]);

    if (!rawSettings.webhookUrl.trim()) {
      res.status(400).json({ error: 'ยังไม่ได้ตั้งค่า Webhook URL สำหรับส่งการแจ้งเตือน' });
      return;
    }

    const summary = computeAlertsSummary(devices, {
      expiryWarningDays: rawSettings.expiryWarningDays,
      inspectionOverdueDays: rawSettings.inspectionOverdueDays,
    });

    const payload = {
      source: 'Chumphon SMART AED',
      province: 'จังหวัดชุมพร',
      generatedAt: new Date().toISOString(),
      thresholds: summary.thresholds,
      counts: {
        totalDevices: devices.length,
        totalAlertDevices: summary.totalAlertDevices,
        outOfServiceCount: summary.outOfServiceCount,
        expiringCount: summary.expiringCount,
        overdueInspectionCount: summary.overdueInspectionCount,
      },
      alerts: summary.items.slice(0, 15).map((item) => ({
        assetCode: item.assetCode,
        locationName: item.locationName,
        district: DISTRICT_MAP[item.districtId]?.nameTh ?? item.districtId,
        status: item.status,
        reasons: item.reasons,
      })),
    };

    const result = await dispatchSafeHttpsWebhook(rawSettings.webhookUrl, payload);
    if (!result.ok) {
      res.status(502).json({
        error: `ปลายทาง Webhook ตอบกลับด้วยสถานะ HTTP ${result.status}`,
      });
      return;
    }

    await recordAuditLog({
      action: 'dispatch_alert',
      targetType: 'alert',
      targetId: 'webhook',
      targetLabel: `แจ้งเตือน ${summary.totalAlertDevices} เครื่อง`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `ส่งรายงานแจ้งเตือนไปยัง Webhook สำเร็จ (HTTP ${result.status})`,
    });

    res.json({
      ok: true,
      httpStatus: result.status,
      alertCount: summary.totalAlertDevices,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถส่งแจ้งเตือนไปยัง Webhook ได้';
    res.status(400).json({ error: message });
  }
});

function validateBackupPayload(raw: unknown): { ok: true; payload: BackupPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'โครงสร้างไฟล์สำรองข้อมูลไม่ถูกต้อง' };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.devices) || obj.devices.length === 0) {
    return { ok: false, error: 'ไม่พบข้อมูลเครื่อง AED ในไฟล์สำรองข้อมูล' };
  }
  if (obj.devices.length > 2000) {
    return { ok: false, error: 'ไฟล์สำรองข้อมูลมีจำนวนเครื่อง AED เกินขีดจำกัดที่รองรับ (2,000 เครื่อง)' };
  }

  const devices: AedDevice[] = [];
  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  for (let i = 0; i < obj.devices.length; i++) {
    const validated = validateDeviceBody(obj.devices[i]);
    if (!validated) {
      return {
        ok: false,
        error: `ข้อมูลเครื่อง AED ลำดับที่ ${i + 1} ในไฟล์สำรองไม่สมบูรณ์หรือพิกัดอยู่นอกเขต จ.ชุมพร`,
      };
    }
    if (seenIds.has(validated.id) || seenCodes.has(validated.assetCode.toLowerCase())) {
      return {
        ok: false,
        error: `พบรหัสเครื่องหรือไอดีซ้ำกันในไฟล์สำรอง (${validated.assetCode})`,
      };
    }
    seenIds.add(validated.id);
    seenCodes.add(validated.assetCode.toLowerCase());
    devices.push(validated);
  }

  const inspections: AedInspection[] = [];
  const rawInspections = Array.isArray(obj.inspections) ? obj.inspections.slice(0, 5000) : [];
  for (const item of rawInspections) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const id = String(b.id ?? '').trim();
    const deviceId = String(b.deviceId ?? '').trim();
    const assetCode = String(b.assetCode ?? '').trim();
    const deviceLocation = String(b.deviceLocation ?? '').trim();
    const districtId = String(b.districtId ?? '').trim() as DistrictId;
    const result = String(b.result ?? 'normal').trim();
    if (
      !id ||
      !seenIds.has(deviceId) ||
      !assetCode ||
      !deviceLocation ||
      !VALID_DISTRICTS.has(districtId) ||
      !['normal', 'needs_attention', 'failed'].includes(result)
    ) {
      continue;
    }
    inspections.push({
      id,
      deviceId,
      assetCode,
      deviceLocation,
      districtId,
      inspectedAt: normalizeIsoDate(b.inspectedAt, getTodayIso()),
      inspectorRole: String(b.inspectorRole ?? 'เจ้าหน้าที่หน่วยงาน').trim() || 'เจ้าหน้าที่หน่วยงาน',
      batteryOk: Boolean(b.batteryOk),
      padsOk: Boolean(b.padsOk),
      statusLightOk: Boolean(b.statusLightOk),
      cabinetAlarmOk: Boolean(b.cabinetAlarmOk),
      result: result as AedInspection['result'],
      notes: String(b.notes ?? '').trim(),
    });
  }

  const statusHistory: AedStatusHistoryEntry[] = [];
  const rawHistory = Array.isArray(obj.statusHistory) ? obj.statusHistory.slice(0, 10000) : [];
  const VALID_SOURCES = new Set<StatusChangeSource>([
    'create_device',
    'edit_device',
    'inspection',
    'import_google_maps',
    'restore_backup',
    'reset_sample',
  ]);
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') continue;
    const h = item as Record<string, unknown>;
    const id = String(h.id ?? '').trim();
    const deviceId = String(h.deviceId ?? '').trim();
    const assetCode = String(h.assetCode ?? '').trim();
    const deviceLocation = String(h.deviceLocation ?? '').trim();
    const districtId = String(h.districtId ?? '').trim() as DistrictId;
    const newStatus = String(h.newStatus ?? '').trim();
    const prevRaw = h.previousStatus !== null && h.previousStatus !== undefined ? String(h.previousStatus).trim() : null;
    if (
      !id ||
      !seenIds.has(deviceId) ||
      !assetCode ||
      !deviceLocation ||
      !VALID_DISTRICTS.has(districtId) ||
      !VALID_STATUSES.has(newStatus)
    ) {
      continue;
    }
    const rawSource = String(h.changeSource ?? 'edit_device').trim() as StatusChangeSource;
    const changedDate = typeof h.changedAt === 'string' && !Number.isNaN(new Date(h.changedAt).getTime())
      ? new Date(h.changedAt).toISOString()
      : new Date().toISOString();
    statusHistory.push({
      id,
      deviceId,
      assetCode,
      deviceLocation,
      districtId,
      previousStatus: prevRaw && VALID_STATUSES.has(prevRaw) ? (prevRaw as AedStatus) : null,
      newStatus: newStatus as AedStatus,
      changeSource: VALID_SOURCES.has(rawSource) ? rawSource : 'edit_device',
      reason: String(h.reason ?? '').trim().slice(0, 300),
      changedByRole: String(h.changedByRole ?? 'เจ้าหน้าที่ระบบ').trim().slice(0, 120) || 'เจ้าหน้าที่ระบบ',
      changedAt: changedDate,
    });
  }

  let alertThresholds: AlertThresholds | undefined;
  if (obj.alertThresholds && typeof obj.alertThresholds === 'object') {
    const t = obj.alertThresholds as Record<string, unknown>;
    const ew = Number(t.expiryWarningDays);
    const io = Number(t.inspectionOverdueDays);
    if (Number.isInteger(ew) && Number.isInteger(io)) {
      alertThresholds = {
        expiryWarningDays: Math.min(365, Math.max(7, ew)),
        inspectionOverdueDays: Math.min(365, Math.max(7, io)),
      };
    }
  }

  return {
    ok: true,
    payload: {
      version: 1,
      exportedAt:
        typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      label: typeof obj.label === 'string' ? obj.label.slice(0, 140) : undefined,
      devices,
      inspections,
      statusHistory,
      alertThresholds,
    },
  };
}

app.get('/api/admin/backups', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const backups = await listBackupSnapshotsFromDb(30);
    res.json(backups);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถโหลดรายการชุดสำรองข้อมูลได้';
    res.status(500).json({ error: message });
  }
});

app.post('/api/admin/backups', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const label = String(req.body?.label ?? '').trim().slice(0, 140);
  try {
    const snapshot = await createBackupSnapshotInDb({
      label,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
    });
    await recordAuditLog({
      action: 'create_backup',
      targetType: 'backup',
      targetId: snapshot.id,
      targetLabel: snapshot.label,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `สำรองข้อมูลบนฐานข้อมูลกลาง (${snapshot.deviceCount} เครื่อง, ${snapshot.inspectionCount} ผลตรวจ, ${snapshot.statusHistoryCount} ประวัติสถานะ)`,
    });
    res.status(201).json(snapshot);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถสร้างชุดสำรองข้อมูลได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/backup/export', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  try {
    const payload = await buildLiveBackupPayloadFromDb(`ส่งออกไฟล์สำรองข้อมูล (${getTodayIso()})`);
    await recordAuditLog({
      action: 'create_backup',
      targetType: 'backup',
      targetId: 'json-export',
      targetLabel: `chumphon-aed-backup-${getTodayIso()}.json`,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `ดาวน์โหลดไฟล์สำรองข้อมูล JSON (${payload.devices.length} เครื่อง, ${payload.inspections.length} ผลตรวจ)`,
    });
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="chumphon-aed-backup-${getTodayIso()}.json"`
    );
    res.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถส่งออกไฟล์สำรองข้อมูลได้';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/backups/:id/download', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const backupId = String(req.params.id || '').trim();
  if (!backupId) {
    res.status(400).json({ error: 'ไม่พบรหัสชุดสำรองข้อมูล' });
    return;
  }
  try {
    const snap = await getBackupSnapshotByIdFromDb(backupId);
    if (!snap) {
      res.status(404).json({ error: 'ไม่พบชุดสำรองข้อมูลที่ต้องการดาวน์โหลด' });
      return;
    }
    const safeFilename = backupId.replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="chumphon-aed-${safeFilename}.json"`
    );
    res.json(snap.payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถดาวน์โหลดไฟล์สำรองข้อมูลได้';
    res.status(500).json({ error: message });
  }
});

app.post('/api/admin/backups/:id/restore', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const backupId = String(req.params.id || '').trim();
  if (!backupId) {
    res.status(400).json({ error: 'ไม่พบรหัสชุดสำรองข้อมูล' });
    return;
  }
  try {
    const snap = await getBackupSnapshotByIdFromDb(backupId);
    if (!snap) {
      res.status(404).json({ error: 'ไม่พบชุดสำรองข้อมูลที่ต้องการกู้คืน' });
      return;
    }
    const validation = validateBackupPayload(snap.payload);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const restored = await restoreFromBackupPayloadInDb(validation.payload, {
      roleName: dbUser.displayName,
      uid: dbUser.uid,
      label: snap.summary.label,
    });
    await recordAuditLog({
      action: 'restore_backup',
      targetType: 'backup',
      targetId: snap.summary.id,
      targetLabel: snap.summary.label,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `กู้คืนข้อมูลจากชุดสำรอง "${snap.summary.label}" สำเร็จ (${restored.devices.length} เครื่อง, ${restored.inspections.length} ผลตรวจ)`,
    });
    res.json({ ok: true, ...restored });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถกู้คืนข้อมูลจากชุดสำรองได้';
    res.status(500).json({ error: message });
  }
});

app.post('/api/admin/backup/restore-json', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const validation = validateBackupPayload(req.body?.payload ?? req.body);
  if (!validation.ok) {
    res.status(400).json({ error: validation.error });
    return;
  }
  const sourceLabel =
    validation.payload.label || `นำเข้าไฟล์สำรอง (${getTodayIso()})`;
  try {
    const restored = await restoreFromBackupPayloadInDb(validation.payload, {
      roleName: dbUser.displayName,
      uid: dbUser.uid,
      label: sourceLabel,
    });
    await recordAuditLog({
      action: 'restore_backup',
      targetType: 'backup',
      targetId: 'json-restore',
      targetLabel: sourceLabel,
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: `กู้คืนข้อมูลจากไฟล์ JSON สำเร็จ (${restored.devices.length} เครื่อง, ${restored.inspections.length} ผลตรวจ)`,
    });
    res.json({ ok: true, ...restored });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถกู้คืนข้อมูลจากไฟล์ JSON ได้';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/admin/backups/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const backupId = String(req.params.id || '').trim();
  if (!backupId) {
    res.status(400).json({ error: 'ไม่พบรหัสชุดสำรองข้อมูล' });
    return;
  }
  try {
    const removed = await deleteBackupSnapshotInDb(backupId);
    if (!removed) {
      res.status(404).json({ error: 'ไม่พบชุดสำรองข้อมูลที่ต้องการลบ' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถลบชุดสำรองข้อมูลได้';
    res.status(500).json({ error: message });
  }
});

app.post('/api/admin/reset-sample', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  try {
    const result = await resetDatabaseToSample();
    await recordAuditLog({
      action: 'reset_sample',
      targetType: 'system',
      targetId: 'sample-data',
      targetLabel: 'ข้อมูลตัวอย่าง 8 อำเภอ',
      actorRole: dbUser.displayName,
      actorUid: dbUser.uid,
      summary: 'คืนค่าทะเบียนเครื่อง AED และประวัติตรวจเป็นข้อมูลตัวอย่างเริ่มต้น',
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่สามารถคืนค่าข้อมูลตัวอย่างได้';
    res.status(500).json({ error: message });
  }
});

// Express error handler (prevents malformed JSON or unexpected errors from leaking stack traces)
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.parse.failed'
    ) {
      res.status(400).json({ error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' });
      return;
    }
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง' });
  }
);

async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.requestTimeout = 45000;
  httpServer.on('error', (err) => {
    console.error('HTTP server error:', err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: false,
        watch: null,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'Not found' });
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Chumphon SMART AED server listening on http://0.0.0.0:${port}`);
    void ensureSeededDatabase().catch((err) => {
      console.warn('Startup database warmup deferred (will retry on first request):', err);
    });
  });

  const shutdown = () => {
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 3000);
    forceTimer.unref();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
    httpServer.closeIdleConnections?.();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection (process kept alive):', reason);
});

startServer();
