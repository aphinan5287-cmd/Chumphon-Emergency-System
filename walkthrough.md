# Security Summary

**Reviewed Files**: 27
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Cross-District Overwrite on Device Create | `server.ts` / `src/db/aedData.ts` | 559 | `POST /api/devices` used an upsert path (`onConflictDoUpdate`) without checking whether the supplied internal `id` already belonged to another district, allowing a district-scoped staff user to overwrite an existing record in another district via `POST`. | High | Fixed | Checked `getDeviceByIdFromDb(device.id)` before writing and enforced `createOnly: true` inside the transaction in `upsertDeviceInDb`, returning `409 Conflict` (`DuplicateDeviceIdError`) if the ID exists. |
| Inspection Target Trust & Duplicate Handling | `server.ts` / `src/db/aedData.ts` | 885 | `POST /api/inspections` accepted client-supplied `assetCode` and `deviceLocation` strings alongside `deviceId`, and duplicate inspection IDs surfaced as generic `500` database errors instead of `409`. | Medium | Fixed | Forced `assetCode`, `deviceLocation`, and `districtId` from the authoritative `targetDevice` row loaded from Cloud SQL, validated safe entity ID patterns (`SAFE_ENTITY_ID_RE`), and mapped unique violations to `409 Conflict`. |
| Least-Privilege Database Schema Defaults | `src/db/schema.ts` | 16 | The `users` table schema defaulted `role` to `'agency'`, so any direct row insertion omitting `role` would default to privileged staff instead of `'viewer'`. | Medium | Fixed | Changed schema defaults for `role`, `display_name`, and `agency_name` to `'viewer'` and read-only general user labels, and applied the migration to Cloud SQL. |
| Unsafe External Map Link Scheme | `server.ts` / `src/components/GoogleMapsChumphonSyncModal.tsx` | 450 / 34 | Google Maps URIs supplied to the import endpoint and sync modal were not strictly validated against `https:` and Google Maps hostnames before storing or rendering links. | Medium | Fixed | Added `validateGoogleMapsUri` on the backend import handler and `getSafeGoogleMapsHref` in the modal to allow only `https:` links targeting Google Maps domains. |
| Admin Middleware Consistency & Path ID Validation | `server.ts` | 251, 323, 1032 | Some admin routes checked `req.dbUser?.role !== 'admin'` inline instead of unified middleware, `checkDistrictPermission` did not explicitly reject `'viewer'`, and device ID route params lacked strict format validation. | Low | Fixed | Standardized admin routes on `requireAuth, requireAdmin`, tightened `checkDistrictPermission` to allow only `'admin'` or `'agency'`, and validated device ID parameters with `SAFE_ENTITY_ID_RE`. |
| Batch Import Atomicity & Offline Sync Reliability | `src/db/aedData.ts` / `src/services/aedRepository.ts` | 49, 319 | Google Maps batch imports executed up to 60 separate transactions/cache invalidations; offline device queueing dropped `statusReason`, did not refresh tokens per queue item, and could stall on slow batch imports. | Medium | Fixed | Added atomic `insertGoogleMapsDevicesBatchInDb` transaction, preserved `statusReason` in `offlineStore`, refreshed Firebase tokens per synced item, handled duplicate offline inspections idempotently (`409`), and raised batch import timeout to `45s`. |
| UI Form Reset & District Scope Friction | `src/components/AedFormModal.tsx` / `src/components/InspectionModal.tsx` / `src/components/MapView.tsx` | 95 / 46 / 1566 | Background refreshes reset user edits inside open AED/Inspection modals, `InspectionModal` swallowed submit errors without message display, and `MapView` showed the inspection button to out-of-district agency users. | Medium | Fixed | Gated modal initialization strictly to open/target transitions, added inline error display in `InspectionModal`, and hid out-of-district inspection actions in `MapView`. |
| External API Key & Auth Domain Restrictions | Google Cloud Console / Firebase Console | — | Browser Maps keys (`VITE_GOOGLE_MAPS_API_KEY`) and Firebase Authorized Domains rely on cloud console origin restrictions to prevent unauthorized third-party domain usage. | Low | Needs Follow-Up | Restrict `VITE_GOOGLE_MAPS_API_KEY` via HTTP Referrers + API allowlists in Google Cloud Console and confirm Firebase Authorized Domains include only trusted app domains. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firebase Token Verification & Account Status | `src/middleware/auth.ts` | All staff and admin API routes verify Firebase ID tokens server-side with `firebase-admin`, enforce `isActive === true`, and resolve institutional roles from Cloud SQL (never trusting client claims). |
| Webhook SSRF Prevention | `src/lib/safeWebhook.ts` | Enforces `https:` only, blocks credentials in URLs, resolves DNS records (`A`/`AAAA`), rejects private/loopback/link-local/metadata IP ranges, and disables automatic HTTP redirects (`redirect: 'manual'`). |
| Parameterized Database Queries | `src/db/aedData.ts` | Uses Drizzle ORM parameterized queries and transactional safety backups (`createBackupSnapshotInDb`) before restore or sample-reset operations. |
| Security Headers & Rate Limiting | `server.ts` | Disables `x-powered-by`, sets `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`, and enforces sliding-window read/write rate limits under `/api`. |
| Dependency Audit (`bun audit`) | `package.json` | Audited all dependencies; flagged advisories (`xlsx` parser prototype pollution, unused Firestore/RTDB `@grpc/grpc-js` / `websocket-driver`, dev-only `esbuild`/`glob`) are not reachable because the app only exports `.xlsx` files via `XLSX.write` and imports only `firebase/auth` and `firebase-admin/auth`. |

## PoC Verification

### Cross-District Device Overwrite via Create Endpoint
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Object-Level Authorization / Upsert Overwrite |
| Impact | High |
| Affected File | `server.ts:559` |
| Test Scenario | Attempt `upsertDeviceInDb` with `createOnly: true` targeting an existing device record (`aed-1796119966518` / `AED-CPN-001`). |

#### How It Was Fixed
`POST /api/devices` now verifies the device `id` does not already exist via `getDeviceByIdFromDb(device.id)` and passes `createOnly: true` into `upsertDeviceInDb`, which throws `DuplicateDeviceIdError` inside the database transaction instead of running `onConflictDoUpdate`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | A `POST /api/devices` payload arrives with an existing `id` belonging to another district (`aed-1796119966518`). | Request enters `POST /api/devices` after token auth (`server.ts:545`). |
| 2 | `getDeviceByIdFromDb(device.id)` (`server.ts:559`) and the transactional guard in `upsertDeviceInDb(..., { createOnly: true })` detect the existing row before any `UPDATE`. | Throws `DuplicateDeviceIdError`. |
| 3 | The route catches `DuplicateDeviceIdError` (`server.ts:585`) and returns `409 Conflict`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Live test against Cloud SQL confirmed `upsertDeviceInDb(..., { createOnly: true })` throws `DuplicateDeviceIdError` and blocks overwrites on existing device `aed-1796119966518`.

### Unauthenticated Protected Route & Path Input Enforcement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication & Unvalidated Path Parameters |
| Impact | High |
| Affected File | `server.ts:323, 545, 1032` |
| Test Scenario | Unauthenticated `POST`/`PUT`/`DELETE` requests to `/api/devices*`, `/api/inspections`, `/api/admin/*`, and malformed path ID `GET /api/devices/%3Cscript%3E/status-history`. |

#### How It Was Fixed
All write and admin endpoints require `requireAuth` paired with `requireAuthorizedStaff` or `requireAdmin`, and device ID parameters are checked against `SAFE_ENTITY_ID_RE` (`^[a-zA-Z0-9._:-]{1,120}$`) before querying PostgreSQL.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/devices`, `DELETE /api/devices/aed-001`, and `GET /api/admin/audit-logs` hit Express without a Bearer token. | `requireAuth` rejects with HTTP `401`. |
| 2 | `GET /api/devices/%3Cscript%3E/status-history` reaches `server.ts:323`. | Fails `SAFE_ENTITY_ID_RE.test(deviceId)`. |
| 3 | Route immediately returns HTTP `400` without querying PostgreSQL. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Live HTTP verification against `http://127.0.0.1:3000` confirmed `401` on all 11 tested unauthenticated write/admin routes and `400` on invalid path IDs while public reads (`/api/health`, `/api/devices`) returned `200`.

### Webhook SSRF & Unsafe URI Blocking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery / Unsafe External Link |
| Impact | Medium |
| Affected File | `src/lib/safeWebhook.ts`, `server.ts:450` |
| Test Scenario | Supply `http://169.254.169.254/latest/meta-data/`, `https://127.0.0.1/webhook`, `https://10.0.0.5/webhook`, and `javascript:alert(1)` to `validateSafeHttpsWebhookUrl`. |

#### How It Was Fixed
`validateSafeHttpsWebhookUrl` restricts outbound webhooks to public `https:` hosts after DNS IP verification, and `validateGoogleMapsUri` / `getSafeGoogleMapsHref` restrict imported map links to `https:` Google Maps domains.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Test payloads enter `validateSafeHttpsWebhookUrl` before any settings write or outbound fetch. | Protocol check rejects `http:` and `javascript:`. |
| 2 | IP literal / DNS checks inspect `127.0.0.1` and `10.0.0.5`. | Blocked as loopback/private network IP. |
| 3 | All 4 unsafe URLs throw Thai validation errors (`400 Bad Request`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Executed all 4 unsafe URL vectors directly against `validateSafeHttpsWebhookUrl`; all 4 were rejected before any network request.
