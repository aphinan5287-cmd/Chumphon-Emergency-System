import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Home,
  QrCode,
  RotateCcw,
  Share2,
  X,
} from 'lucide-react';
import { AedBrandLogo } from './AedSymbols';

export const APP_CANONICAL_PATH = '/chumphon-emergency-system';
const SAVED_PUBLIC_QR_URL_KEY = 'chumphon_public_qr_url_v1';

export function isAiStudioPreviewHostname(hostname: string): boolean {
  return hostname.startsWith('ais-dev-') || hostname.startsWith('ais-pre-');
}

export function getPublicCitizenUrl(): string {
  if (typeof window === 'undefined') return APP_CANONICAL_PATH;
  const { origin, hostname } = window.location;
  if (hostname.startsWith('ais-dev-')) {
    return `${origin.replace('://ais-dev-', '://ais-pre-')}${APP_CANONICAL_PATH}`;
  }
  return `${origin}${APP_CANONICAL_PATH}`;
}

export function buildInstallDeepLink(baseUrl: string): string {
  try {
    const u = new URL(baseUrl);
    u.searchParams.set('install', '1');
    u.searchParams.set('openExternalBrowser', '1');
    return u.toString();
  } catch {
    const clean = baseUrl.replace(/\/+$/, '');
    return `${clean}?install=1&openExternalBrowser=1`;
  }
}

export function buildMainSearchUrl(baseUrl: string, autoGps: boolean): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (!autoGps) return clean;
  try {
    const u = new URL(clean);
    u.searchParams.set('action', 'gps');
    return u.toString();
  } catch {
    return `${clean}?action=gps`;
  }
}

interface CitizenQrShareModalProps {
  open: boolean;
  onClose: () => void;
  onShareFeedback?: (message: string) => void;
}

export function CitizenQrShareModal({
  open,
  onClose,
  onShareFeedback,
}: CitizenQrShareModalProps) {
  const defaultUrl = getPublicCitizenUrl();
  const [targetUrl, setTargetUrl] = useState(defaultUrl);
  const [autoGpsOnScan, setAutoGpsOnScan] = useState(false);
  const [homeQrDataUrl, setHomeQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [isExportingSingleQr, setIsExportingSingleQr] = useState(false);

  useEffect(() => {
    if (!open) return;
    const currentDefault = getPublicCitizenUrl();
    if (typeof window !== 'undefined' && !isAiStudioPreviewHostname(window.location.hostname)) {
      setTargetUrl(currentDefault);
      return;
    }
    try {
      const saved = window.localStorage.getItem(SAVED_PUBLIC_QR_URL_KEY);
      if (saved && saved.trim()) {
        setTargetUrl(saved.trim());
        return;
      }
    } catch {
      // Ignore storage access failures
    }
    setTargetUrl(currentDefault);
  }, [open]);

  const baseCleanUrl = (targetUrl.trim() || defaultUrl).replace(/\/+$/, '');
  const activeHomeUrl = buildMainSearchUrl(baseCleanUrl, autoGpsOnScan);

  let targetHostname = '';
  try {
    targetHostname = new URL(activeHomeUrl).hostname;
  } catch {
    targetHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  }
  const pointsToPreviewGate = isAiStudioPreviewHostname(targetHostname);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    QRCode.toDataURL(activeHomeUrl, {
      width: 560,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((homePng) => {
        if (!cancelled) {
          setHomeQrDataUrl(homePng);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHomeQrDataUrl('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeHomeUrl]);

  if (!open) return null;

  const handleUrlChange = (nextVal: string) => {
    setTargetUrl(nextVal);
    try {
      const trimmed = nextVal.trim();
      if (trimmed && trimmed !== defaultUrl) {
        window.localStorage.setItem(SAVED_PUBLIC_QR_URL_KEY, trimmed);
      } else {
        window.localStorage.removeItem(SAVED_PUBLIC_QR_URL_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  };

  const handleResetUrl = () => {
    setTargetUrl(defaultUrl);
    try {
      window.localStorage.removeItem(SAVED_PUBLIC_QR_URL_KEY);
    } catch {
      // Ignore storage failures
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeHomeUrl);
      setCopied(true);
      onShareFeedback?.('คัดลอกลิงก์เข้าหน้าหลักค้นหา AED แล้ว');
      window.setTimeout(() => {
        setCopied(false);
      }, 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Chumphon Emergency System — เข้าหน้าหลักค้นหา AED ทันที',
          text: 'สแกนหรือกดลิงก์เพื่อเข้าหน้าหลักค้นหาเครื่อง AED พร้อมใช้และนำทาง GPS ได้ทันที ไม่ต้องลงทะเบียน',
          url: activeHomeUrl,
        });
        return;
      } catch {
        // Fall back to copy
      }
    }
    await handleCopy();
  };

  const handleDownloadMainQr = async () => {
    setIsExportingSingleQr(true);
    try {
      const qrPng = await QRCode.toDataURL(activeHomeUrl, {
        width: 560,
        margin: 3,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = qrPng;
      });

      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const headerGrad = ctx.createLinearGradient(0, 0, 760, 155);
      headerGrad.addColorStop(0, '#1e3a8a');
      headerGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = headerGrad;
      ctx.fillRect(0, 0, canvas.width, 155);

      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 150, canvas.width, 6);

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
      ctx.fillText('Chumphon Emergency System', 380, 66);

      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 26px "IBM Plex Sans Thai", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('สแกนเพื่อเข้าหน้าหลัก ค้นหาเครื่อง AED ทันที', 380, 118);

      ctx.strokeStyle = '#bfdbfe';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(95, 195, 570, 570, 28);
      ctx.stroke();

      ctx.drawImage(img, 120, 220, 520, 520);

      ctx.fillStyle = '#1e3a8a';
      ctx.font = 'bold 24px "IBM Plex Sans Thai", "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        autoGpsOnScan
          ? 'เปิดหน้าหลักพร้อมค้นหา AED ด้วย GPS อัตโนมัติ'
          : 'สแกนด้วยกล้องมือถือหรือ LINE เข้าหน้าแอปได้ทันที',
        380,
        818
      );

      ctx.fillStyle = '#64748b';
      ctx.font = '19px "IBM Plex Sans Thai", "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        'ศูนย์รับแจ้งเหตุและสั่งการการแพทย์ฉุกเฉิน 1669 อบจ.ชุมพร',
        380,
        868
      );

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = 'Chumphon_AED_Main_QR.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onShareFeedback?.('ดาวน์โหลดภาพ QR Code เข้าหน้าหลักค้นหา AED แล้ว');
    } finally {
      setIsExportingSingleQr(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4 overflow-y-auto">
      <div
        className="w-full max-w-lg rounded-2xl bg-white border border-sky-200 p-5 sm:p-6 shadow-xl space-y-4 my-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="citizen-qr-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-700 to-sky-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <QrCode className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="citizen-qr-title" className="text-base sm:text-lg font-bold text-slate-900">
                QR Code เข้าหน้าหลักค้นหา AED ทันที
              </h3>
              <p className="text-xs text-slate-500">
                สแกนแล้วตรงเข้าหน้าหลักของแอปเพื่อค้นหา AED ได้เลย ไม่มีหน้าคั่นกลาง
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {pointsToPreviewGate && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex items-start gap-2.5 text-xs text-amber-950 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-bold">
                ลิงก์จาก Share / Publish ของ AI Studio ยังไม่ใช่ลิงก์ใช้งานจริงสำหรับประชาชน
              </p>
              <p>
                ลิงก์ <span className="font-mono">aistudio.google.com</span> หรือ{' '}
                <span className="font-mono">ais-pre-...</span> จะเปิดผ่านหน้า AI Studio และติดหน้ายืนยันคุกกี้ 2 ขั้นตอน หากต้องการลิงก์เว็บใช้งานจริงที่สแกนแล้วเข้าหน้าแอปทันที ให้กดไอคอนจรวด{' '}
                <strong>Deploy app (Cloud Run)</strong> ด้านบนขวาของ AI Studio แล้วนำลิงก์ <span className="font-mono">.run.app</span> ที่ได้จากการ Deploy มาเปิดใช้งานหรือวางในช่องด้านล่างครับ
              </p>
            </div>
          </div>
        )}

        {/* Single Direct Main-Page QR Card */}
        <div className="rounded-2xl bg-gradient-to-b from-sky-50 via-white to-white border-2 border-blue-200 p-4 sm:p-5 flex flex-col items-center text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-900">
            <Home className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
            <span>สแกนเข้าหน้าหลักค้นหา AED ได้ทันที</span>
          </div>

          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
            {homeQrDataUrl ? (
              <img
                src={homeQrDataUrl}
                alt="QR Code เข้าหน้าหลัก Chumphon Emergency System"
                className="w-48 h-48 object-contain"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-400">
                กำลังสร้าง...
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoGpsOnScan}
              onChange={(e) => setAutoGpsOnScan(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>ค้นหา AED ด้วย GPS อัตโนมัติทันทีที่เปิดแอป</span>
          </label>

          <div className="w-full grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleDownloadMainQr}
              disabled={isExportingSingleQr}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-blue-700 to-cyan-600 hover:from-blue-800 hover:to-cyan-700 disabled:opacity-50 rounded-xl whitespace-nowrap shadow-xs"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{isExportingSingleQr ? 'กำลังบันทึก...' : 'ดาวน์โหลดรูป QR หน้าหลัก (.png)'}</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-xl whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>แชร์ลิงก์</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-xl whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</span>
            </button>
          </div>
        </div>

        {/* Editable Base URL */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="citizen-share-url" className="text-xs font-semibold text-slate-700">
              ลิงก์ปลายทางของ QR Code (วางลิงก์สาธารณะหลัง Deploy ได้ที่นี่)
            </label>
            {targetUrl !== defaultUrl && (
              <button
                type="button"
                onClick={handleResetUrl}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>คืนค่าลิงก์ปัจจุบัน</span>
              </button>
            )}
          </div>
          <input
            id="citizen-share-url"
            type="url"
            value={targetUrl}
            onChange={(e) => handleUrlChange(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600 pt-0.5">
          <AedBrandLogo className="w-5 h-5 shrink-0" />
          <span>เหมาะสำหรับพิมพ์ติดป้ายประชาสัมพันธ์และหน้าตู้ AED</span>
        </div>
      </div>
    </div>
  );
}
