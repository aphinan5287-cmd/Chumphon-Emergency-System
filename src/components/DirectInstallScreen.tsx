import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
} from 'lucide-react';
import { buildExternalBrowserInstallHref, usePWAInstall } from '../hooks/usePWAInstall';
import { getPublicCitizenUrl } from './CitizenQrShareModal';

interface DirectInstallScreenProps {
  onEnterHome: () => void;
}

export function DirectInstallScreen({ onEnterHome }: DirectInstallScreenProps) {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isMobile,
    isInAppBrowser,
    isNonSafariIOS,
    install,
  } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const [installDone, setInstallDone] = useState(false);
  const [copied, setCopied] = useState(false);

  const citizenBaseUrl = getPublicCitizenUrl();
  const externalBrowserHref = buildExternalBrowserInstallHref(citizenBaseUrl, {
    isAndroid,
    isInAppBrowser,
  });
  const plainInstallLink = `${citizenBaseUrl}?install=1&openExternalBrowser=1`;

  const handleOneTapInstall = async () => {
    setInstalling(true);
    try {
      const accepted = await install();
      if (accepted) {
        setInstallDone(true);
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyInstallUrl = async () => {
    try {
      await navigator.clipboard.writeText(plainInstallLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const needsBrowserSwitch = isInAppBrowser || isNonSafariIOS;

  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-50 via-white to-emerald-50/40 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-sky-200 rounded-3xl shadow-xl p-6 sm:p-7 space-y-5 text-center">
        {/* App Icon + Title */}
        <div className="flex flex-col items-center space-y-2.5">
          <img
            src="/pwa-512x512.png?v=ces3"
            alt="ไอคอนแอป Chumphon Emergency System"
            className="w-24 h-24 rounded-2xl object-contain shadow-md ring-4 ring-sky-200"
          />
          <div className="space-y-1">
            <h1 className="font-brand text-xl sm:text-2xl font-extrabold text-blue-950">
              Chumphon Emergency System
            </h1>
            <p className="text-sm font-semibold text-blue-700">
              ติดตั้งเป็นแอปลงหน้าจอมือถือ
            </p>
          </div>
        </div>

        {/* Installed State */}
        {(isInstalled || installDone) && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-3">
            <div className="inline-flex items-center gap-2 text-emerald-800 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>ติดตั้งเรียบร้อยแล้ว!</span>
            </div>
            <button
              type="button"
              onClick={onEnterHome}
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-sm shadow-sm min-h-[48px]"
            >
              <span>เปิดเข้าใช้งานเลย</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* 1-Tap Native Install (Android Chrome / Samsung / Edge / Desktop Chromium) */}
        {!isInstalled && !installDone && isInstallable && (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleOneTapInstall}
              disabled={installing}
              className="w-full inline-flex items-center justify-center gap-2.5 py-4 px-5 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:from-emerald-700 hover:via-teal-700 hover:to-sky-700 text-white font-bold text-base shadow-md transition-all active:scale-[0.98] min-h-[54px]"
            >
              <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{installing ? 'กำลังติดตั้ง...' : 'แตะ 1 ครั้ง ติดตั้งแอปทันที'}</span>
            </button>
            <p className="text-xs text-slate-500">
              กดปุ่มด้านบนแล้วเลือก <strong>ติดตั้ง (Install)</strong> เพื่อสร้างไอคอนบนหน้าจอ
            </p>
          </div>
        )}

        {/* Fast Minimal Fallback when OS doesn't allow direct 1-tap JS prompt */}
        {!isInstalled && !installDone && !isInstallable && (
          <div className="space-y-3 text-left">
            {needsBrowserSwitch && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2.5">
                <a
                  href={externalBrowserHref}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-bold text-sm shadow-sm min-h-[46px]"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>เปิดใน {isIOS ? 'Safari' : 'Chrome'} เพื่อกดติดตั้ง (1 แตะ)</span>
                </a>
                <div className="flex items-center justify-between gap-2 text-xs text-amber-950">
                  <span>หรือคัดลอกลิงก์ไปวางใน {isIOS ? 'Safari' : 'Chrome'}</span>
                  <button
                    type="button"
                    onClick={handleCopyInstallUrl}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 font-semibold text-amber-950 whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                  </button>
                </div>
              </div>
            )}

            {isIOS ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-1.5 text-center">
                  <div className="w-9 h-9 mx-auto rounded-xl bg-blue-700 text-white flex items-center justify-center shadow-xs">
                    <Share className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-bold text-blue-950">1. แตะปุ่มแชร์</p>
                  <p className="text-[11px] text-slate-600">ด้านล่างจอ Safari</p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1.5 text-center">
                  <div className="w-9 h-9 mx-auto rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <PlusSquare className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-bold text-emerald-950">2. เพิ่มไปยังหน้าจอโฮม</p>
                  <p className="text-[11px] text-slate-600">แล้วกด เพิ่ม (Add)</p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-1.5 text-center">
                  <div className="w-9 h-9 mx-auto rounded-xl bg-blue-700 text-white flex items-center justify-center shadow-xs">
                    <MoreVertical className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-bold text-blue-950">1. แตะจุด 3 จุด</p>
                  <p className="text-[11px] text-slate-600">
                    {isMobile ? 'มุมขวาบนเบราว์เซอร์' : 'มุมขวาบนหรือแถบ URL'}
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1.5 text-center">
                  <div className="w-9 h-9 mx-auto rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <Download className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-bold text-emerald-950">2. กด &ldquo;ติดตั้งแอป&rdquo;</p>
                  <p className="text-[11px] text-slate-600">สร้างไอคอนหน้าจอทันที</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Always-available button straight to Main Page */}
        <div className="pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onEnterHome}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 hover:from-blue-800 hover:to-sky-700 text-white font-bold text-sm shadow-xs transition-colors min-h-[46px]"
          >
            <span>เข้าใช้งานหน้าหลักทันที</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
