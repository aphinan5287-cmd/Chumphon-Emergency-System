import { haversineDistanceKm } from '../data/chumphonDistricts';
import type { AedDevice } from '../types/aed';

export type GpsPrecisionLevel = 'high' | 'medium' | 'coarse';

export type GpsAcquireResult =
  | {
      ok: true;
      lat: number;
      lng: number;
      accuracy: number;
      precisionLevel: GpsPrecisionLevel;
      sourceMode: 'gps' | 'network';
    }
  | {
      ok: false;
      reason: 'unsupported' | 'denied' | 'unavailable' | 'timeout';
      message: string;
    };

export function classifyGpsPrecision(accuracyMeters: number): GpsPrecisionLevel {
  if (!Number.isFinite(accuracyMeters) || accuracyMeters <= 0) return 'medium';
  if (accuracyMeters <= 60) return 'high';
  if (accuracyMeters <= 400) return 'medium';
  return 'coarse';
}

function isValidCoordinatePair(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    (Math.abs(lat) > 0.1 || Math.abs(lng) > 0.1)
  );
}

function getCurrentPositionPromise(
  options: PositionOptions
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function isGeolocationError(err: unknown): err is GeolocationPositionError {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      typeof (err as { code: unknown }).code === 'number'
  );
}

/**
 * จับพิกัดความแม่นยำสูงแบบ watchPosition
 * ปฏิเสธค่าค้างแคชเก่า (>25 วินาที) เพื่อให้ได้ตำแหน่งจริงล่าสุด และรอสัญญาณดาวเทียมล็อกจริงสูงสุด ~5 วินาที
 */
function sampleBestHighAccuracyPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    const requestStartedAt = Date.now();
    let settled = false;
    let bestFreshPos: GeolocationPosition | null = null;
    let bestFreshAccuracy = Number.POSITIVE_INFINITY;
    let staleFallbackPos: GeolocationPosition | null = null;
    let staleFallbackAccuracy = Number.POSITIVE_INFINITY;
    let settleTimer: number | null = null;
    let watchId: number | null = null;

    const cleanup = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      window.clearTimeout(hardTimer);
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    };

    const finishSuccess = (pos: GeolocationPosition) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(pos);
    };

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const hardTimer = window.setTimeout(() => {
      if (bestFreshPos) {
        finishSuccess(bestFreshPos);
      } else if (staleFallbackPos) {
        finishSuccess(staleFallbackPos);
      } else {
        finishError({ code: 3, message: 'High-accuracy GPS timeout' });
      }
    }, 5500);

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (settled) return;
          const { latitude, longitude, accuracy } = pos.coords;
          if (!isValidCoordinatePair(latitude, longitude)) return;

          const acc =
            Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 9999;
          const fixAgeMs =
            typeof pos.timestamp === 'number' && pos.timestamp > 0
              ? requestStartedAt - pos.timestamp
              : 0;
          const isStaleFix = fixAgeMs > 25000;

          if (isStaleFix) {
            if (!staleFallbackPos || acc < staleFallbackAccuracy) {
              staleFallbackPos = pos;
              staleFallbackAccuracy = acc;
            }
            return;
          }

          if (
            !bestFreshPos ||
            acc < bestFreshAccuracy ||
            (acc === bestFreshAccuracy && pos.timestamp >= bestFreshPos.timestamp)
          ) {
            bestFreshPos = pos;
            bestFreshAccuracy = acc;
          }

          // True satellite GPS lock achieved: resolve immediately
          if (acc <= 25) {
            finishSuccess(bestFreshPos);
            return;
          }

          // If accuracy is <= 80m, give briefly 1.8s to see if satellite refines;
          // if accuracy > 80m (Wi-Fi/cell estimate), wait up to 5s for real GPS lock.
          if (settleTimer !== null && acc <= 80) {
            window.clearTimeout(settleTimer);
            settleTimer = window.setTimeout(() => {
              if (bestFreshPos) finishSuccess(bestFreshPos);
            }, 1800);
          } else if (settleTimer === null) {
            settleTimer = window.setTimeout(
              () => {
                if (bestFreshPos) {
                  finishSuccess(bestFreshPos);
                } else if (staleFallbackPos) {
                  finishSuccess(staleFallbackPos);
                }
              },
              acc <= 80 ? 1800 : 5000
            );
          }
        },
        (err) => {
          if (err.code === 1) {
            finishError(err);
            return;
          }
          if (bestFreshPos) {
            finishSuccess(bestFreshPos);
          } else if (staleFallbackPos) {
            finishSuccess(staleFallbackPos);
          } else {
            finishError(err);
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 5000,
        }
      );
    } catch (err) {
      finishError(err);
    }
  });
}

/**
 * ขอพิกัด GPS จากเบราว์เซอร์อย่างแม่นยำและเสถียร (2 ขั้นตอน: ดาวเทียมความแม่นยำสูง -> เครือข่ายสดใหม่)
 */
export async function requestCurrentGpsPosition(): Promise<GpsAcquireResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'เบราว์เซอร์นี้ไม่รองรับการอ่านพิกัด GPS กรุณาเลือกอำเภอตั้งต้นหรือปักจุดบนแผนที่แทนครับ',
    };
  }

  try {
    const pos = await sampleBestHighAccuracyPosition();
    const accuracy = Math.round(pos.coords.accuracy || 0);
    const sourceMode: 'gps' | 'network' = accuracy > 250 ? 'network' : 'gps';
    return {
      ok: true,
      lat: Number(pos.coords.latitude.toFixed(6)),
      lng: Number(pos.coords.longitude.toFixed(6)),
      accuracy,
      precisionLevel: classifyGpsPrecision(accuracy),
      sourceMode,
    };
  } catch (err) {
    if (isGeolocationError(err) && err.code === 1) {
      return {
        ok: false,
        reason: 'denied',
        message:
          'กรุณากด "อนุญาต (Allow)" การเข้าถึงตำแหน่ง GPS ของเบราว์เซอร์ แล้วกดค้นหาฉุกเฉินอีกครั้งครับ',
      };
    }

    // Fallback: Network / Wi-Fi positioning when high-accuracy GPS times out indoors
    try {
      const fallbackPos = await getCurrentPositionPromise({
        enableHighAccuracy: false,
        timeout: 3500,
        maximumAge: 15000,
      });
      if (!isValidCoordinatePair(fallbackPos.coords.latitude, fallbackPos.coords.longitude)) {
        return {
          ok: false,
          reason: 'unavailable',
          message:
            'พิกัด GPS ที่ได้รับไม่สมบูรณ์ กรุณาลองกดจับ GPS ใหม่อีกครั้งหรือปักจุดบนแผนที่ครับ',
        };
      }
      const accuracy = Math.round(fallbackPos.coords.accuracy || 0);
      return {
        ok: true,
        lat: Number(fallbackPos.coords.latitude.toFixed(6)),
        lng: Number(fallbackPos.coords.longitude.toFixed(6)),
        accuracy,
        precisionLevel: classifyGpsPrecision(accuracy),
        sourceMode: 'network',
      };
    } catch (fallbackErr) {
      if (isGeolocationError(fallbackErr) && fallbackErr.code === 1) {
        return {
          ok: false,
          reason: 'denied',
          message:
            'กรุณากด "อนุญาต (Allow)" การเข้าถึงตำแหน่ง GPS ของเบราว์เซอร์ แล้วกดค้นหาฉุกเฉินอีกครั้งครับ',
        };
      }
      if (isGeolocationError(fallbackErr) && fallbackErr.code === 3) {
        return {
          ok: false,
          reason: 'timeout',
          message:
            'สัญญาณ GPS ใช้เวลานานกว่าปกติ กรุณาเปิดบริการตำแหน่ง (Location Service) บนอุปกรณ์แล้วลองกดอีกครั้งครับ',
        };
      }
      return {
        ok: false,
        reason: 'unavailable',
        message:
          'ไม่สามารถอ่านพิกัด GPS ปัจจุบันได้ กรุณาตรวจสอบการเปิดตำแหน่งบนอุปกรณ์ หรือเลือกอำเภอตั้งต้นด้านล่างครับ',
      };
    }
  }
}

export function isWithinChumphonBounds(lat: number, lng: number): boolean {
  return lat >= 9.4 && lat <= 11.15 && lng >= 98.5 && lng <= 99.65;
}

export function findNearestReadyAeds(
  origin: { lat: number; lng: number },
  devices: AedDevice[],
  limit = 3
): Array<{ device: AedDevice; straightKm: number }> {
  if (!isValidCoordinatePair(origin.lat, origin.lng)) return [];

  const readyList = devices.filter(
    (d) => d.status === 'ready' && isValidCoordinatePair(d.lat, d.lng)
  );
  if (readyList.length === 0) return [];

  return readyList
    .map((device) => ({
      device,
      straightKm: haversineDistanceKm(origin.lat, origin.lng, device.lat, device.lng),
    }))
    .filter((entry) => Number.isFinite(entry.straightKm))
    .sort((a, b) => {
      if (Math.abs(a.straightKm - b.straightKm) > 1e-6) {
        return a.straightKm - b.straightKm;
      }
      if (a.device.is24Hours !== b.device.is24Hours) {
        return a.device.is24Hours ? -1 : 1;
      }
      return a.device.locationName.localeCompare(b.device.locationName, 'th');
    })
    .slice(0, Math.max(1, limit));
}

export function findNearestReadyAed(
  origin: { lat: number; lng: number },
  devices: AedDevice[]
): { device: AedDevice; straightKm: number } | null {
  return findNearestReadyAeds(origin, devices, 1)[0] ?? null;
}
