import type { ComputedGoogleRoute } from '../components/GoogleAedMap';

export interface CachedGoogleRoutePayload {
  route: ComputedGoogleRoute;
  path: google.maps.LatLngLiteral[];
  viewport: google.maps.LatLngBoundsLiteral | null;
}

interface RouteCacheEntry {
  payload: CachedGoogleRoutePayload;
  expiresAt: number;
}

const ROUTE_CACHE_STORAGE_KEY = 'chumphon_aed_route_cache_v2';
const ROUTE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ROUTE_CACHE_MAX_ENTRIES = 120;

const routeMemoryCache = new window.Map<string, RouteCacheEntry>();
const inFlightRouteRequests = new window.Map<
  string,
  Promise<CachedGoogleRoutePayload | null>
>();

let hydrated = false;

function readStorageRaw(): string | null {
  try {
    return (
      window.localStorage.getItem(ROUTE_CACHE_STORAGE_KEY) ||
      window.sessionStorage.getItem(ROUTE_CACHE_STORAGE_KEY)
    );
  } catch {
    try {
      return window.sessionStorage.getItem(ROUTE_CACHE_STORAGE_KEY);
    } catch {
      return null;
    }
  }
}

function writeStorageRaw(serialized: string): void {
  try {
    window.localStorage.setItem(ROUTE_CACHE_STORAGE_KEY, serialized);
  } catch {
    try {
      window.sessionStorage.setItem(ROUTE_CACHE_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage quota errors
    }
  }
}

function hydrateRouteCache() {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  try {
    const raw = readStorageRaw();
    if (!raw) return;
    const parsed = JSON.parse(raw) as Array<[string, RouteCacheEntry]>;
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const [k, entry] of parsed) {
      if (k && entry && entry.expiresAt > now && entry.payload) {
        routeMemoryCache.set(k, entry);
      }
    }
  } catch {
    // Ignore storage corruption
  }
}

function persistRouteCache() {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(routeMemoryCache.entries()).slice(-ROUTE_CACHE_MAX_ENTRIES);
    writeStorageRaw(JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildRouteCacheKey(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  travelMode: 'DRIVING' | 'WALKING'
): string {
  // Round origin to 4 decimal places (~11m) to avoid redundant API calls from minor GPS jitter
  return `${originLat.toFixed(4)},${originLng.toFixed(4)}->${destLat.toFixed(5)},${destLng.toFixed(5)}:${travelMode}`;
}

export function getCachedGoogleRoute(key: string): CachedGoogleRoutePayload | null {
  hydrateRouteCache();
  const entry = routeMemoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    routeMemoryCache.delete(key);
    persistRouteCache();
    return null;
  }
  // Refresh LRU recency
  routeMemoryCache.delete(key);
  routeMemoryCache.set(key, entry);
  return entry.payload;
}

export function setCachedGoogleRoute(
  key: string,
  payload: CachedGoogleRoutePayload
): void {
  hydrateRouteCache();
  if (routeMemoryCache.has(key)) {
    routeMemoryCache.delete(key);
  } else if (routeMemoryCache.size >= ROUTE_CACHE_MAX_ENTRIES) {
    const oldestKey = routeMemoryCache.keys().next().value;
    if (oldestKey) {
      routeMemoryCache.delete(oldestKey);
    }
  }
  routeMemoryCache.set(key, {
    payload,
    expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
  });
  persistRouteCache();
}

export async function runDeduplicatedRouteRequest(
  key: string,
  fetcher: () => Promise<CachedGoogleRoutePayload | null>
): Promise<CachedGoogleRoutePayload | null> {
  const cached = getCachedGoogleRoute(key);
  if (cached) {
    return cached;
  }

  const existing = inFlightRouteRequests.get(key);
  if (existing) {
    return existing;
  }

  const promise = fetcher()
    .then((result) => {
      if (result) {
        setCachedGoogleRoute(key, result);
      }
      return result;
    })
    .finally(() => {
      inFlightRouteRequests.delete(key);
    });

  inFlightRouteRequests.set(key, promise);
  return promise;
}
