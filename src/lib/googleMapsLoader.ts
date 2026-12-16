export interface GoogleMapsRuntimeState {
  quotaExceeded: boolean;
  errorMessage: string | null;
  hasKey: boolean;
}

const BUILD_TIME_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
let runtimeLoadedApiKey = '';
let runtimeKeyFetchPromise: Promise<string> | null = null;

const QUOTA_ERROR_MARKERS = [
  'OverQuotaMapError',
  'OVER_QUERY_LIMIT',
  'RESOURCE_EXHAUSTED',
];

const FATAL_KEY_ERROR_MARKERS = [
  'ExpiredKeyMapError',
  'InvalidKeyMapError',
  'RefererNotAllowedMapError',
  'ApiNotActivatedMapError',
  'BillingNotEnabledMapError',
  'ApiProjectMapError',
];

const QUOTA_COOLDOWN_KEY = 'chumphon_aed_gmp_quota_until';
const QUOTA_COOLDOWN_MS = 2 * 60 * 1000;

const DEFAULT_QUOTA_THAI_MESSAGE =
  'ขณะนี้โควตาการใช้งาน Google Maps เต็มชั่วคราว ระบบได้สลับมาแสดงแผนที่ 8 อำเภอจังหวัดชุมพรอัตโนมัติ (ยังสามารถค้นหาสถานที่และนำทางได้ตามปกติ)';

let cooldownTimerId: number | null = null;

function resolveActiveKey(): string {
  return runtimeLoadedApiKey || BUILD_TIME_API_KEY;
}

function scheduleQuotaCooldownRecovery(delayMs: number): void {
  if (typeof window === 'undefined') return;
  if (cooldownTimerId !== null) {
    window.clearTimeout(cooldownTimerId);
    cooldownTimerId = null;
  }
  const safeDelay = Math.max(1000, delayMs);
  cooldownTimerId = window.setTimeout(() => {
    cooldownTimerId = null;
    clearGoogleMapsErrorForRetry();
  }, safeDelay);
}

function readInitialRuntimeState(): GoogleMapsRuntimeState {
  const hasKey = resolveActiveKey().length > 0;
  if (typeof window === 'undefined') {
    return { quotaExceeded: false, errorMessage: null, hasKey };
  }
  try {
    const rawUntil = window.sessionStorage.getItem(QUOTA_COOLDOWN_KEY);
    if (rawUntil) {
      const until = Number(rawUntil);
      const remaining = until - Date.now();
      if (!Number.isNaN(until) && remaining > 0 && remaining <= QUOTA_COOLDOWN_MS) {
        scheduleQuotaCooldownRecovery(remaining);
        return {
          quotaExceeded: true,
          errorMessage: DEFAULT_QUOTA_THAI_MESSAGE,
          hasKey,
        };
      }
      window.sessionStorage.removeItem(QUOTA_COOLDOWN_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
  return { quotaExceeded: false, errorMessage: null, hasKey };
}

let runtimeState: GoogleMapsRuntimeState = readInitialRuntimeState();

let monitorInstalled = false;
const listeners = new Set<(state: GoogleMapsRuntimeState) => void>();

export function getGoogleMapsApiKey(): string {
  return resolveActiveKey();
}

export function hasGoogleMapsApiKey(): boolean {
  return resolveActiveKey().length > 0;
}

export async function ensureGoogleMapsKeyLoaded(): Promise<string> {
  const existing = resolveActiveKey();
  if (existing) return existing;
  if (typeof window === 'undefined') return '';

  if (!runtimeKeyFetchPromise) {
    runtimeKeyFetchPromise = fetch('/api/public-config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return '';
        const data = (await res.json()) as { googleMapsApiKey?: unknown };
        const key = typeof data?.googleMapsApiKey === 'string' ? data.googleMapsApiKey.trim() : '';
        if (key) {
          runtimeLoadedApiKey = key;
          runtimeState = {
            ...runtimeState,
            hasKey: true,
          };
          notifyListeners();
        }
        return key;
      })
      .catch(() => '')
      .finally(() => {
        runtimeKeyFetchPromise = null;
      });
  }

  return runtimeKeyFetchPromise;
}

export function sanitizeGoogleMapsErrorMessage(raw: unknown): string {
  const text = raw instanceof Error ? raw.message : String(raw ?? '');
  return text.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

export function getGoogleMapsRuntimeState(): GoogleMapsRuntimeState {
  return runtimeState;
}

export function subscribeGoogleMapsRuntimeState(
  listener: (state: GoogleMapsRuntimeState) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  for (const listener of listeners) {
    listener(runtimeState);
  }
}

export function markGoogleMapsQuotaExceeded(customThaiMessage?: string): void {
  const nextMessage = customThaiMessage || DEFAULT_QUOTA_THAI_MESSAGE;

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(
        QUOTA_COOLDOWN_KEY,
        String(Date.now() + QUOTA_COOLDOWN_MS)
      );
    } catch {
      // Ignore storage restriction errors
    }
    scheduleQuotaCooldownRecovery(QUOTA_COOLDOWN_MS);
  }

  if (runtimeState.quotaExceeded && runtimeState.errorMessage === nextMessage) {
    return;
  }

  runtimeState = {
    quotaExceeded: true,
    errorMessage: nextMessage,
    hasKey: hasGoogleMapsApiKey(),
  };
  notifyListeners();

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export function markGoogleMapsFatalError(thaiMessage: string): void {
  if (runtimeState.errorMessage === thaiMessage && !runtimeState.quotaExceeded) {
    return;
  }
  runtimeState = {
    quotaExceeded: runtimeState.quotaExceeded,
    errorMessage: thaiMessage,
    hasKey: hasGoogleMapsApiKey(),
  };
  notifyListeners();
}

export function clearGoogleMapsErrorForRetry(): void {
  if (typeof window !== 'undefined') {
    if (cooldownTimerId !== null) {
      window.clearTimeout(cooldownTimerId);
      cooldownTimerId = null;
    }
    try {
      window.sessionStorage.removeItem(QUOTA_COOLDOWN_KEY);
    } catch {
      // Ignore storage restriction errors
    }
  }
  runtimeState = {
    quotaExceeded: false,
    errorMessage: null,
    hasKey: hasGoogleMapsApiKey(),
  };
  notifyListeners();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-retry-requested'));
  }
}

export function isQuotaErrorText(text: string): boolean {
  const lower = text.toLowerCase();
  if (
    QUOTA_ERROR_MARKERS.some((marker) => text.includes(marker)) ||
    lower.includes('over-quota-map-error')
  ) {
    return true;
  }
  if (text.includes('QuotaExceededError') || lower.includes('quota exceeded')) {
    return (
      lower.includes('google') ||
      lower.includes('maps') ||
      lower.includes('places') ||
      lower.includes('routes')
    );
  }
  return false;
}

export function isFatalKeyErrorText(text: string): boolean {
  return FATAL_KEY_ERROR_MARKERS.some((marker) => text.includes(marker));
}

export function installGoogleMapsErrorMonitor(): void {
  if (monitorInstalled || typeof window === 'undefined') return;
  monitorInstalled = true;

  const win = window as unknown as { gm_authFailure?: () => void };
  const prevAuthFailure = win.gm_authFailure;
  win.gm_authFailure = () => {
    prevAuthFailure?.();
    markGoogleMapsQuotaExceeded(
      'ไม่สามารถยืนยันสิทธิ์ Google Maps API หรือโควตาการใช้งานถูกจำกัด ระบบสลับมาแสดงแผนที่ 8 อำเภอชุมพรอัตโนมัติ'
    );
  };

  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const joined = args.map((a) => sanitizeGoogleMapsErrorMessage(a)).join(' ');
    origConsoleError.apply(console, args);

    if (isQuotaErrorText(joined)) {
      markGoogleMapsQuotaExceeded();
    } else if (isFatalKeyErrorText(joined)) {
      markGoogleMapsFatalError(
        'ไม่สามารถโหลด Google Maps ได้เนื่องจากข้อจำกัดสิทธิ์ API Key ระบบแสดงแผนที่ 8 อำเภอชุมพรแทนชั่วคราว'
      );
    }
  };
}
