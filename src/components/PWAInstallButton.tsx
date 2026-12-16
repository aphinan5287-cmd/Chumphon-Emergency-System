import { useState } from 'react';
import {
  Apple,
  Check,
  Copy,
  Crown,
  Download,
  ExternalLink,
  FileDown,
  Globe,
  MonitorDown,
  MoreVertical,
  PlusSquare,
  QrCode,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { buildExternalBrowserInstallHref, usePWAInstall } from '../hooks/usePWAInstall';
import {
  downloadDesktopUrlShortcut,
  downloadExecutiveMacInstaller,
  downloadExecutiveUrlShortcut,
  downloadExecutiveWindowsInstaller,
  downloadMacDesktopInstaller,
  downloadWindowsDesktopInstaller,
} from '../utils/desktopInstaller';
import { buildInstallDeepLink, getPublicCitizenUrl } from './CitizenQrShareModal';

interface MobileInstallModalProps {
  open: boolean;
  onClose: () => void;
  onOpenQrModal?: () => void;
}

export function MobileInstallModal({ open, onClose, onOpenQrModal }: MobileInstallModalProps) {
  const {
    isInstallable,
    isIOS,
    isAndroid,
    isInAppBrowser,
    isNonSafariIOS,
    install,
  } = usePWAInstall();
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!open) return null;

  const citizenPublicUrl = getPublicCitizenUrl();
  const directBrowserHref = buildExternalBrowserInstallHref(citizenPublicUrl, {
    isAndroid,
    isInAppBrowser,
  });
  const plainInstallLink = buildInstallDeepLink(citizenPublicUrl);

  const handleCopyUrl = async (target: string) => {
    try {
      await navigator.clipboard.writeText(target);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-0 sm:p-4 overflow-y-auto">
      <div
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-sky-200 p-5 shadow-2xl space-y-4 sm:my-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-install-title"
      >
        <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-700 to-sky-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Smartphone className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="mobile-install-title" className="text-base font-bold text-slate-900">
                {isIOS ? 'เพิ่มแอปลงหน้าจอ iPhone' : 'ติดตั้งแอปลงมือถือ'}
              </h3>
              <p className="text-xs text-slate-500">
                เปิดค้นหา AED ได้ใน 1 แตะจากหน้าจอหลัก
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInstallable && (
          <button
            type="button"
            onClick={async () => {
              const accepted = await install();
              if (accepted) {
                onClose();
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-sm font-bold text-white shadow-sm min-h-[48px]"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>ติดตั้งแอปทันที (1 แตะ)</span>
          </button>
        )}

        {(isInAppBrowser || isNonSafariIOS) && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs text-amber-950">
            <a
              href={directBrowserHref}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white rounded-xl font-bold whitespace-nowrap min-h-[44px]"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span>เปิดใน {isIOS ? 'Safari' : 'Chrome'} เพื่อกดติดตั้งทันที</span>
            </a>
            <button
              type="button"
              onClick={() => handleCopyUrl(plainInstallLink)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg font-semibold text-amber-950 whitespace-nowrap"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>คัดลอกลิงก์แล้ว</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>หรือคัดลอกลิงก์ไปวางใน {isIOS ? 'Safari' : 'Chrome'}</span>
                </>
              )}
            </button>
          </div>
        )}

        {isIOS ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-center space-y-1.5">
              <div className="w-8 h-8 mx-auto rounded-lg bg-blue-700 text-white flex items-center justify-center">
                <Share className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="text-xs font-bold text-blue-950">1. แตะปุ่มแชร์</p>
              <p className="text-[11px] text-slate-600">ด้านล่าง Safari</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-center space-y-1.5">
              <div className="w-8 h-8 mx-auto rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                <PlusSquare className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="text-xs font-bold text-emerald-950">2. เพิ่มไปยังหน้าจอโฮม</p>
              <p className="text-[11px] text-slate-600">แล้วกด เพิ่ม (Add)</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-center space-y-1.5">
              <div className="w-8 h-8 mx-auto rounded-lg bg-blue-700 text-white flex items-center justify-center">
                <MoreVertical className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="text-xs font-bold text-blue-950">1. แตะจุด 3 จุด</p>
              <p className="text-[11px] text-slate-600">มุมขวาบนเบราว์เซอร์</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-center space-y-1.5">
              <div className="w-8 h-8 mx-auto rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                <Download className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="text-xs font-bold text-emerald-950">2. กด &ldquo;ติดตั้งแอป&rdquo;</p>
              <p className="text-[11px] text-slate-600">เพิ่มลงหน้าจอหลัก</p>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          {onOpenQrModal && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQrModal();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 hover:bg-sky-100 py-2.5 text-xs font-bold text-blue-900 min-h-[44px]"
            >
              <QrCode className="w-4 h-4" aria-hidden="true" />
              <span>QR / แชร์ลิงก์</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl bg-blue-700 hover:bg-blue-800 py-2.5 text-xs sm:text-sm font-semibold text-white transition-colors min-h-[44px]"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}

interface DesktopInstallModalProps {
  open: boolean;
  onClose: () => void;
  onOpenQrModal?: () => void;
}

export function DesktopInstallModal({
  open,
  onClose,
  onOpenQrModal,
}: DesktopInstallModalProps) {
  const { isInstallable, install } = usePWAInstall();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [downloadedLabel, setDownloadedLabel] = useState<string | null>(null);

  if (!open) return null;

  const isEmbeddedFrame =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const appOriginUrl =
    typeof window !== 'undefined' ? window.location.origin : '';
  const citizenPublicUrl = getPublicCitizenUrl();

  const handleCopyUrl = async (target = citizenPublicUrl || window.location.href) => {
    try {
      await navigator.clipboard.writeText(target);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const notifyDownloaded = (label: string) => {
    setDownloadedLabel(label);
    window.setTimeout(() => {
      setDownloadedLabel((prev) => (prev === label ? null : prev));
    }, 5000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4 overflow-y-auto">
      <div
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4 my-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="desktop-install-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-700 to-sky-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <MonitorDown className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="desktop-install-title" className="text-base sm:text-lg font-bold text-slate-900">
                ติดตั้งโปรแกรม Chumphon SMART AED บนคอมพิวเตอร์
              </h3>
              <p className="text-xs text-slate-500">
                ดาวน์โหลดไฟล์ติดตั้งพร้อมไอคอน หรือส่ง QR Code ให้ชาวบ้านเปิดและติดตั้งบนมือถือ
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

        {onOpenQrModal && (
          <div className="bg-gradient-to-r from-sky-50 via-white to-emerald-50/70 border border-sky-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-blue-950">
              <QrCode className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-bold">สำหรับโทรศัพท์มือถือประชาชนทั่วไป</p>
                <p className="text-slate-600 mt-0.5">
                  สแกน QR Code เพื่อเปิดใช้งานและติดตั้งเป็นแอปลงมือถือได้ทันที
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQrModal();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-blue-900 bg-white border border-sky-300 hover:bg-sky-100 rounded-lg whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ดู QR Code &amp; แชร์ลิงก์</span>
            </button>
          </div>
        )}

        {isInstallable && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-blue-950">
              <p className="font-bold">ติดตั้งแบบ 1 คลิกผ่านเบราว์เซอร์ (แนะนำ)</p>
              <p className="text-blue-800 mt-0.5">สร้างไอคอนโปรแกรมบน Desktop / Start Menu ทันที</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await install();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ติดตั้งทันที</span>
            </button>
          </div>
        )}

        {/* Downloadable Desktop Installer Files Section */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-800">
              1. สำหรับใช้งานทั่วไป (Chumphon SMART AED)
            </p>
            <img
              src="/chumphon-aed.ico?v=ces3"
              alt="ไอคอน Chumphon SMART AED"
              className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain border border-sky-200 shrink-0"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                downloadWindowsDesktopInstaller(citizenPublicUrl);
                notifyDownloaded(
                  'ดาวน์โหลดตัวติดตั้ง Windows แล้ว — ดับเบิลคลิกไฟล์เพื่อสร้างไอคอนบนหน้าจอ Desktop ทันที'
                );
              }}
              className="flex items-start gap-3 p-3.5 text-left bg-gradient-to-br from-sky-50 to-white border border-sky-200 hover:border-blue-500 hover:shadow-sm rounded-xl transition-all"
            >
              <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <FileDown className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">
                  ตัวติดตั้ง Windows 10/11
                </p>
                <p className="text-[11px] font-mono text-blue-700 mt-0.5">
                  Setup_Windows.cmd
                </p>
                <p className="text-[11px] text-slate-600 mt-1">
                  ฝังไอคอนในตัว ขึ้นหน้าจอ Desktop ทันที ดับเบิลคลิกเข้าใช้งานได้เลย
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                downloadMacDesktopInstaller(citizenPublicUrl);
                notifyDownloaded(
                  'ดาวน์โหลดตัวติดตั้ง macOS แล้ว — คลิกขวาเลือก Open เพื่อสร้างไอคอนบน Desktop'
                );
              }}
              className="flex items-start gap-3 p-3.5 text-left bg-gradient-to-br from-slate-50 to-white border border-slate-200 hover:border-slate-500 hover:shadow-sm rounded-xl transition-all"
            >
              <div className="w-9 h-9 rounded-lg bg-slate-800 text-white flex items-center justify-center shrink-0">
                <Apple className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">
                  ตัวติดตั้ง macOS (Mac)
                </p>
                <p className="text-[11px] font-mono text-slate-700 mt-0.5">
                  Setup_Mac.command
                </p>
                <p className="text-[11px] text-slate-600 mt-1">
                  สร้างไอคอนบน Desktop และ Applications พร้อมเปิดหน้าต่างแอป
                </p>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              downloadDesktopUrlShortcut(citizenPublicUrl);
              notifyDownloaded(
                'ดาวน์โหลดไฟล์ทางลัด .url แล้ว — ย้ายวางบนหน้าจอ Desktop แล้วดับเบิลคลิกเปิดได้เลย'
              );
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Globe className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">
                  ทางลัดหน้าจอแบบเบา (.url)
                </p>
              </div>
            </div>
            <Download className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
          </button>

          {/* Executive Unified Dashboard Installer */}
          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <p className="text-xs font-bold text-blue-950">
                  2. สำหรับคอมพิวเตอร์ผู้บริหาร (รวมข้อมูลทั้งหมดในแดชบอร์ดเดียว ไม่รวม Excel)
                </p>
              </div>
              <img
                src="/chumphon-aed-exec.ico?v=ces3"
                alt="ไอคอนผู้บริหาร Chumphon AED Executive"
                className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain border border-amber-300 shrink-0"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  downloadExecutiveWindowsInstaller(citizenPublicUrl);
                  notifyDownloaded(
                    'ดาวน์โหลดตัวติดตั้งสำหรับผู้บริหาร (Windows) แล้ว — ดับเบิลคลิกเพื่อสร้างไอคอนขอบทองบน Desktop ทันที'
                  );
                }}
                className="flex items-start gap-3 p-3.5 text-left bg-gradient-to-br from-amber-50/70 via-white to-sky-50/50 border border-amber-300 hover:border-amber-500 hover:shadow-sm rounded-xl transition-all"
              >
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-950 to-blue-800 border border-amber-400 text-amber-300 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    ผู้บริหาร Windows 10/11
                  </p>
                  <p className="text-[11px] font-mono text-amber-800 mt-0.5">
                    Executive_Setup.cmd
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1">
                    ไอคอนขอบทองต่างจากชุดเดิม เปิดหน้าสรุปผู้บริหารครบทุกส่วนทันที
                  </p>
                </div>
              </button>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    downloadExecutiveMacInstaller(citizenPublicUrl);
                    notifyDownloaded(
                      'ดาวน์โหลดตัวติดตั้งผู้บริหาร macOS แล้ว — คลิกขวาเลือก Open เพื่อติดตั้ง'
                    );
                  }}
                  className="flex-1 flex items-center gap-2.5 px-3 py-2 text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors"
                >
                  <Apple className="w-4 h-4 text-slate-800 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">ผู้บริหาร macOS (.command)</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    downloadExecutiveUrlShortcut(citizenPublicUrl);
                    notifyDownloaded(
                      'ดาวน์โหลดทางลัดผู้บริหาร (.url) แล้ว — วางบน Desktop แล้วดับเบิลคลิกเปิดได้เลย'
                    );
                  }}
                  className="flex-1 flex items-center gap-2.5 px-3 py-2 text-left bg-amber-50/50 hover:bg-amber-100/60 border border-amber-200 rounded-xl transition-colors"
                >
                  <Globe className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">ทางลัดผู้บริหาร (.url)</p>
                  </div>
                </button>
              </div>
            </div>
          </div>

          {downloadedLabel && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>{downloadedLabel}</span>
            </div>
          )}
        </div>

        {isEmbeddedFrame && appOriginUrl && (
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 space-y-2 text-xs text-blue-950">
            <p className="font-semibold">
              หรือเปิดหน้าต่างเต็มเพื่อกดปุ่มติดตั้ง PWA ของ Chrome / Edge โดยตรง:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={appOriginUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
              >
                <span>เปิดหน้าต่างติดตั้งโดยตรง</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => handleCopyUrl(appOriginUrl)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-white border border-sky-300 hover:bg-sky-100 rounded-lg whitespace-nowrap"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>คัดลอกแล้ว</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>คัดลอกลิงก์</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex items-start gap-2.5 text-[11px] sm:text-xs text-emerald-950 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            รองรับข้อมูลออฟไลน์ (Offline Cache) เมื่อติดตั้งและเปิดใช้งานครั้งแรก ข้อมูลจุดติดตั้ง AED ล่าสุดจะถูกสำรองในเครื่องให้อัตโนมัติ (หาก Windows แจ้งเตือนสคริปต์ใหม่ ให้กด ข้อมูลเพิ่มเติม → เรียกใช้ต่อไป)
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-lg bg-slate-900 hover:bg-slate-800 py-2.5 text-sm font-semibold text-white transition-colors"
        >
          ปิดหน้าต่าง
        </button>
      </div>
    </div>
  );
}

interface PWAInstallButtonProps {
  onOpenQrModal?: () => void;
  mode?: 'auto' | 'desktop-only';
  className?: string;
}

export function PWAInstallButton({
  onOpenQrModal,
  mode = 'auto',
  className,
}: PWAInstallButtonProps) {
  const {
    isInstallable,
    isInstalled,
    isMobile,
    install,
  } = usePWAInstall();

  const [showMobileModal, setShowMobileModal] = useState(false);
  const [showDesktopModal, setShowDesktopModal] = useState(false);

  if (isInstalled && mode === 'auto') {
    return null;
  }

  const handleMobileButtonClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowMobileModal(true);
  };

  if (isMobile && mode === 'auto') {
    return (
      <>
        <button
          type="button"
          onClick={handleMobileButtonClick}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 rounded-lg shadow-xs transition-all min-h-[40px] whitespace-nowrap shrink-0"
          title="ติดตั้ง Chumphon SMART AED ลงบนหน้าจอโทรศัพท์มือถือ"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{isInstallable ? 'ติดตั้งทันที' : 'ติดตั้งลงมือถือ'}</span>
        </button>

        <MobileInstallModal
          open={showMobileModal}
          onClose={() => setShowMobileModal(false)}
          onOpenQrModal={onOpenQrModal}
        />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowDesktopModal(true)}
        className={
          className ??
          'inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-blue-900 bg-sky-50 border border-sky-300 hover:bg-sky-100 rounded-xl transition-colors min-h-[44px] whitespace-nowrap shrink-0'
        }
        title="ดาวน์โหลดไฟล์ติดตั้งหรือติดตั้ง Chumphon SMART AED ลงบนคอมพิวเตอร์และมือถือ"
      >
        <MonitorDown className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
        <span>ไฟล์ติดตั้งบนคอมฯ</span>
      </button>

      <DesktopInstallModal
        open={showDesktopModal}
        onClose={() => setShowDesktopModal(false)}
        onOpenQrModal={onOpenQrModal}
      />
    </>
  );
}
