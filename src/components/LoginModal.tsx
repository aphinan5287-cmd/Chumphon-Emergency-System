import React, { useEffect, useMemo, useState } from 'react';
import { signInWithPopup, signInWithRedirect } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import { AuthUser } from '../types/aed';

interface LoginModalProps {
  isOpen: boolean;
  currentUser: AuthUser;
  onClose: () => void;
  onAuthComplete: () => Promise<void>;
  onUpdateProfile: (displayName: string, agencyName: string) => Promise<void>;
}

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /\b(Line|FBAN|FBAV|FB_IAB|Instagram|Messenger|MicroMessenger|Twitter|TikTok)\b/i.test(
    ua
  );
}

function detectMobileOrStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const isMobileUa = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
  return isStandalone || isMobileUa;
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user') {
    return 'หน้าต่างลงชื่อเข้าใช้ถูกปิดก่อนเสร็จสมบูรณ์ — หากใช้มือถือ กรุณาลองกด "เข้าสู่ระบบแบบเปลี่ยนหน้า" ด้านล่างแทนครับ';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'มีการกดเปิดหน้าต่างเข้าสู่ระบบซ้อนกัน กรุณารอสักครู่แล้วกดลองใหม่อีกครั้ง';
  }
  if (code === 'auth/popup-blocked') {
    return 'เบราว์เซอร์บนอุปกรณ์บล็อกหน้าต่างป๊อปอัป กรุณากด "เข้าสู่ระบบแบบเปลี่ยนหน้า" ด้านล่างแทนครับ';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `โดเมน ${host} ยังไม่ได้รับอนุญาตใน Firebase Auth กรุณาเปิดผ่านลิงก์หลักหรือตรวจสอบ Authorized domains`;
  }
  if (code === 'auth/network-request-failed') {
    return 'การเชื่อมต่ออินเทอร์เน็ตขัดข้องระหว่างยืนยันตัวตน กรุณาตรวจสอบสัญญาณแล้วลองใหม่อีกครั้ง';
  }
  if (code === 'auth/web-storage-unsupported') {
    return 'เบราว์เซอร์ปิดการจัดเก็บข้อมูล (Cookies/Storage) กรุณาเปิดใช้งานในตั้งค่า Safari/Chrome แล้วลองใหม่';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return 'เบราว์เซอร์นี้ไม่รองรับหน้าต่างป๊อปอัป กรุณากด "เข้าสู่ระบบแบบเปลี่ยนหน้า" หรือเปิดใน Safari / Chrome';
  }
  if (err instanceof Error && err.message && !code) {
    return err.message;
  }
  return code
    ? `ไม่สามารถเข้าสู่ระบบด้วยบัญชี Google ได้ (${code}) กรุณาลองเปิดใน Safari / Chrome หรือลองแบบเปลี่ยนหน้า`
    : 'ไม่สามารถเข้าสู่ระบบด้วยบัญชี Google ได้ กรุณาลองใหม่อีกครั้ง';
}

export function LoginModal({
  isOpen,
  currentUser,
  onClose,
  onAuthComplete,
  onUpdateProfile,
}: LoginModalProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [agencyName, setAgencyName] = useState(currentUser.agencyName);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isInAppBrowser = useMemo(() => detectInAppBrowser(), []);
  const isMobileOrApp = useMemo(() => detectMobileOrStandalone(), []);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setCopiedUrl(false);
      setDisplayName(currentUser.displayName);
      setAgencyName(currentUser.agencyName);
    }
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  const isAuthenticated = currentUser.role !== 'guest';

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setErrorMsg(`กรุณาคัดลอกลิงก์นี้ไปเปิดใน Safari หรือ Chrome: ${window.location.href}`);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setErrorMsg('');
    setRedirecting(true);
    try {
      await signInWithRedirect(auth, googleAuthProvider);
    } catch (err: unknown) {
      setRedirecting(false);
      setErrorMsg(mapFirebaseAuthError(err));
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      await onAuthComplete();
      onClose();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        // Automatically fall back to redirect sign-in on mobile / PWA standalone environments
        setSigningIn(false);
        await handleGoogleRedirectSignIn();
        return;
      }
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!displayName.trim() || !agencyName.trim()) {
      setErrorMsg('กรุณาระบุชื่อบทบาทและชื่อหน่วยงานให้ครบถ้วน');
      return;
    }
    setSavingProfile(true);
    try {
      await onUpdateProfile(displayName.trim(), agencyName.trim());
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลหน่วยงานได้'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div
        className="bg-white border border-slate-200 rounded-xl shadow-lg w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-modal-title"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-sky-50/50 shrink-0">
          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <Building2 className="w-5 h-5 text-blue-700" aria-hidden="true" />
            ) : (
              <KeyRound className="w-5 h-5 text-blue-700" aria-hidden="true" />
            )}
            <h2 id="login-modal-title" className="text-base font-bold text-slate-900">
              {isAuthenticated ? 'ตั้งค่าข้อมูลหน่วยงานผู้ใช้งาน' : 'เข้าสู่ระบบหน่วยงานและผู้ดูแลระบบ'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {!isAuthenticated ? (
            <>
              {isInAppBrowser && (
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-3.5 space-y-2.5 text-xs text-amber-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-bold">ตรวจพบการเปิดผ่านเบราว์เซอร์ในแอป (เช่น LINE / Facebook)</p>
                      <p className="leading-relaxed text-amber-900">
                        ระบบความปลอดภัยของ Google ไม่อนุญาตให้ลงชื่อเข้าใช้ภายในหน้าต่างของแอปแชต กรุณากดจุดสามจุด (⋮) หรือปุ่มแชร์ แล้วเลือก{' '}
                        <strong>&ldquo;เปิดในเบราว์เซอร์เริ่มต้น (Safari / Chrome)&rdquo;</strong>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>คัดลอกลิงก์แล้ว — นำไปวางใน Safari / Chrome ได้เลย</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>คัดลอกลิงก์เพื่อเปิดใน Safari / Chrome</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="text-xs text-slate-600 leading-relaxed bg-sky-50 border border-sky-200 rounded-lg p-3.5 space-y-1.5">
                <p className="font-semibold text-blue-900">
                  ประชาชนทั่วไปสามารถค้นหา ดูตำแหน่ง และนำทางไปยังเครื่อง AED ได้ทันทีโดยไม่ต้อง Login
                </p>
                <p>
                  การเข้าสู่ระบบด้วยบัญชี Google ใช้เฉพาะสำหรับเจ้าหน้าที่หน่วยงานที่ได้รับอนุญาตและผู้ดูแลระบบ
                  เพื่อแก้ไขข้อมูล พิกัด สถานะเครื่อง ตรวจเช็ก และสำรอง/กู้คืนข้อมูล
                </p>
              </div>

              <button
                type="button"
                disabled={signingIn || redirecting}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 hover:border-blue-500 disabled:opacity-50 rounded-lg transition-colors min-h-[48px]"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>
                  {signingIn
                    ? 'กำลังตรวจสอบการเข้าสู่ระบบ...'
                    : redirecting
                      ? 'กำลังเปิดหน้าเข้าสู่ระบบ Google...'
                      : 'เข้าสู่ระบบด้วยบัญชี Google'}
                </span>
              </button>

              <button
                type="button"
                disabled={signingIn || redirecting}
                onClick={handleGoogleRedirectSignIn}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-blue-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 disabled:opacity-50 rounded-lg transition-colors min-h-[42px]"
              >
                <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {redirecting
                    ? 'กำลังเปลี่ยนหน้าไปยืนยันตัวตน...'
                    : isMobileOrApp
                      ? 'เข้าสู่ระบบแบบเปลี่ยนหน้า (แนะนำสำหรับมือถือ / แอป)'
                      : 'หากป๊อปอัปไม่ขึ้น: เข้าสู่ระบบแบบเปลี่ยนหน้า'}
                </span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-75" aria-hidden="true" />
              </button>

              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 font-medium leading-relaxed">
                  {errorMsg}
                </p>
              )}
            </>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div
                className={`p-3 border rounded-lg flex items-start gap-2.5 text-xs ${
                  currentUser.role === 'viewer'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-sky-50 border-sky-200 text-blue-900'
                }`}
              >
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    currentUser.role === 'viewer' ? 'text-amber-700' : 'text-blue-700'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p>
                    สิทธิ์ปัจจุบัน:{' '}
                    <strong>
                      {currentUser.role === 'admin'
                        ? 'ผู้ดูแลระบบระดับจังหวัด'
                        : currentUser.role === 'agency'
                          ? 'เจ้าหน้าที่หน่วยงานที่ได้รับอนุญาต'
                          : 'ผู้ใช้ทั่วไป (ดูข้อมูลสาธารณะอย่างเดียว)'}
                    </strong>
                  </p>
                  {currentUser.role === 'viewer' && (
                    <p className="text-[11px] leading-relaxed text-amber-900">
                      บัญชีผู้ใช้ทั่วไปไม่สามารถแก้ไขพิกัดหรือสถานะอุปกรณ์ได้ กรุณาระบุชื่อบทบาทและหน่วยงานด้านล่างเพื่อให้ผู้ดูแลระบบอนุมัติสิทธิ์เจ้าหน้าที่
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="profile-display" className="block text-xs font-medium text-slate-700 mb-1">
                  ชื่อตำแหน่ง / บทบาทที่แสดงในรายงาน (ห้ามระบุชื่อบุคคล)
                </label>
                <input
                  id="profile-display"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="เช่น เจ้าหน้าที่กลุ่มงานการแพทย์ฉุกเฉิน"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="profile-agency" className="block text-xs font-medium text-slate-700 mb-1">
                  ชื่อหน่วยงานต้นสังกัด
                </label>
                <input
                  id="profile-agency"
                  type="text"
                  required
                  value={agencyName}
                  onChange={(e) => setAgencyName(e.target.value)}
                  placeholder="เช่น สำนักงานสาธารณสุขจังหวัดชุมพร"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 font-medium">
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg"
                >
                  ปิด
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {savingProfile ? 'กำลังบันทึก...' : 'บันทึกข้อมูลหน่วยงาน'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
