import React, { useState } from 'react';
import {
  Ambulance,
  BellRing,
  Building2,
  Download,
  FileSpreadsheet,
  HeartPulse,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MonitorDown,
  Plus,
  QrCode,
  Radio,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { DISTRICT_MAP } from '../data/chumphonDistricts';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppTab, AuthUser } from '../types/aed';
import { AedBrandLogo } from './AedSymbols';
import { DesktopInstallModal, MobileInstallModal } from './PWAInstallButton';

interface LayoutProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  currentUser: AuthUser;
  onOpenLogin: () => void;
  onLogout: () => void;
  onQuickAddDevice: () => void;
  onQuickAddEmsStation?: () => void;
  onEmergencyFindNearest?: () => void;
  onOpenQrModal?: () => void;
  pendingAedCount?: number;
  unreadAdminAlerts?: number;
  children: React.ReactNode;
}

type NavColorTone = 'red' | 'blue' | 'emerald' | 'indigo' | 'rose' | 'amber';

interface NavItem {
  id: AppTab;
  label: string;
  mobileLabel: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: NavColorTone;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const TONE_CLASSES: Record<
  NavColorTone,
  {
    activeCard: string;
    activeIcon: string;
    inactiveCard: string;
    inactiveIcon: string;
    accentBar: string;
    mobileActive: string;
    mobileInactive: string;
  }
> = {
  red: {
    activeCard: 'bg-gradient-to-r from-red-50 to-rose-50/80 text-red-700 border-red-200',
    activeIcon: 'bg-red-600 text-white shadow-xs',
    inactiveCard: 'text-red-600 border-transparent hover:bg-red-50/70 hover:text-red-700',
    inactiveIcon: 'bg-red-100 text-red-600 group-hover:bg-red-200/80',
    accentBar: 'bg-red-600',
    mobileActive: 'bg-red-600 text-white',
    mobileInactive: 'bg-red-50 text-red-600 hover:bg-red-100',
  },
  blue: {
    activeCard: 'bg-gradient-to-r from-blue-50 to-sky-50/70 text-blue-950 border-blue-200',
    activeIcon: 'bg-blue-700 text-white shadow-xs',
    inactiveCard: 'text-slate-700 border-transparent hover:bg-blue-50/50 hover:text-blue-950',
    inactiveIcon: 'bg-blue-100/80 text-blue-700 group-hover:bg-blue-200/80',
    accentBar: 'bg-blue-600',
    mobileActive: 'bg-blue-700 text-white',
    mobileInactive: 'bg-blue-50 text-blue-900 hover:bg-blue-100',
  },
  emerald: {
    activeCard: 'bg-gradient-to-r from-emerald-50 to-teal-50/70 text-emerald-950 border-emerald-200',
    activeIcon: 'bg-emerald-600 text-white shadow-xs',
    inactiveCard: 'text-slate-700 border-transparent hover:bg-emerald-50/50 hover:text-emerald-950',
    inactiveIcon: 'bg-emerald-100/80 text-emerald-700 group-hover:bg-emerald-200/80',
    accentBar: 'bg-emerald-600',
    mobileActive: 'bg-emerald-600 text-white',
    mobileInactive: 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
  },
  indigo: {
    activeCard: 'bg-gradient-to-r from-indigo-50 to-violet-50/70 text-indigo-950 border-indigo-200',
    activeIcon: 'bg-indigo-600 text-white shadow-xs',
    inactiveCard: 'text-slate-700 border-transparent hover:bg-indigo-50/50 hover:text-indigo-950',
    inactiveIcon: 'bg-indigo-100/80 text-indigo-700 group-hover:bg-indigo-200/80',
    accentBar: 'bg-indigo-600',
    mobileActive: 'bg-indigo-600 text-white',
    mobileInactive: 'bg-indigo-50 text-indigo-900 hover:bg-indigo-100',
  },
  rose: {
    activeCard: 'bg-gradient-to-r from-rose-50 to-pink-50/70 text-rose-950 border-rose-200',
    activeIcon: 'bg-rose-600 text-white shadow-xs',
    inactiveCard: 'text-slate-700 border-transparent hover:bg-rose-50/50 hover:text-rose-950',
    inactiveIcon: 'bg-rose-100/80 text-rose-700 group-hover:bg-rose-200/80',
    accentBar: 'bg-rose-600',
    mobileActive: 'bg-rose-600 text-white',
    mobileInactive: 'bg-rose-50 text-rose-900 hover:bg-rose-100',
  },
  amber: {
    activeCard: 'bg-gradient-to-r from-amber-50 to-orange-50/70 text-amber-950 border-amber-200',
    activeIcon: 'bg-amber-600 text-white shadow-xs',
    inactiveCard: 'text-slate-700 border-transparent hover:bg-amber-50/50 hover:text-amber-950',
    inactiveIcon: 'bg-amber-100/80 text-amber-700 group-hover:bg-amber-200/80',
    accentBar: 'bg-amber-600',
    mobileActive: 'bg-amber-600 text-white',
    mobileInactive: 'bg-amber-50 text-amber-900 hover:bg-amber-100',
  },
};

const PUBLIC_NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'EMERGENCY',
    mobileLabel: 'EMERGENCY',
    description: 'ค้นหา AED ด้วย GPS · 1669 · ใกล้สุด 1–3',
    icon: HeartPulse,
    tone: 'red',
  },
  {
    id: 'smart_aed_ambulance',
    label: 'SMART AED & AMBULANCE',
    mobileLabel: 'AED & AMBULANCE',
    description: 'ความพร้อม AED · รถพยาบาล 1669 · 70 ตำบล',
    icon: MapPin,
    tone: 'blue',
  },
];

const REGISTRY_NAV_ITEM: NavItem = {
  id: 'registry',
  label: 'คลังข้อมูลและรายงาน Excel',
  mobileLabel: 'รายงาน Excel',
  description: 'สรุปข้อมูล ตรวจเช็ก และส่งออกไฟล์',
  icon: FileSpreadsheet,
  tone: 'indigo',
};

const DISPATCHER_NAV_ITEM: NavItem = {
  id: 'dispatcher',
  label: 'ศูนย์สั่งการ 1669',
  mobileLabel: '1669 สั่งการ',
  description: 'ค้นหา AED + รถพยาบาลใกล้จุดเหตุ',
  icon: Radio,
  tone: 'rose',
};

const ADMIN_NAV_ITEM: NavItem = {
  id: 'admin',
  label: 'ผู้ดูแลระบบและอนุมัติสิทธิ์',
  mobileLabel: 'ผู้ดูแลระบบ',
  description: 'อนุมัติ AED & EMS · แจ้งเตือน · Audit',
  icon: Users,
  tone: 'amber',
};

const PAGE_TITLES: Record<AppTab, string> = {
  dashboard: 'EMERGENCY · ศูนย์ค้นหา AED ฉุกเฉินและโทรแจ้งเหตุ 1669 จังหวัดชุมพร',
  smart_aed_ambulance: 'SMART AED & AMBULANCE · ข้อมูลความพร้อมเครื่อง AED หน่วยรถพยาบาล 1669 และ 70 ตำบล',
  registry: 'คลังข้อมูลและรายงาน Excel จังหวัดชุมพร',
  dispatcher: 'ศูนย์สั่งการ 1669 — ค้นหา AED และจุดจอดรถพยาบาลใกล้จุดเกิดเหตุ',
  admin: 'จัดการผู้ใช้งาน อนุมัติเครื่อง AED จุดจอดรถพยาบาล และบันทึกตรวจสอบ',
};

export function Layout({
  activeTab,
  onSelectTab,
  currentUser,
  onOpenLogin,
  onLogout,
  onQuickAddDevice,
  onQuickAddEmsStation,
  onOpenQrModal,
  pendingAedCount = 0,
  unreadAdminAlerts = 0,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopInstallOpen, setDesktopInstallOpen] = useState(false);
  const [mobileInstallOpen, setMobileInstallOpen] = useState(false);
  const { isInstallable, isMobile, install } = usePWAInstall();

  const handleNavClick = (tab: AppTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  const handleSidebarDesktopInstall = () => {
    setMobileMenuOpen(false);
    setDesktopInstallOpen(true);
  };

  const handleSidebarMobileInstall = async () => {
    setMobileMenuOpen(false);
    if (isMobile && isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setMobileInstallOpen(true);
  };

  const canModify = currentUser.role === 'admin' || currentUser.role === 'agency';
  const canUseDispatcher =
    Boolean(currentUser.dispatcherEnabled) &&
    (currentUser.role === 'admin' || Boolean(currentUser.isDispatcher));

  const commandItems: NavItem[] = [
    ...(canUseDispatcher ? [DISPATCHER_NAV_ITEM] : []),
    ...(currentUser.role === 'admin' ? [ADMIN_NAV_ITEM] : []),
  ];

  const navGroups: NavGroup[] = [
    {
      heading: 'บริการฉุกเฉินหลัก',
      items: PUBLIC_NAV_ITEMS,
    },
    ...(currentUser.role === 'admin'
      ? [
          {
            heading: 'ข้อมูลและรายงาน',
            items: [REGISTRY_NAV_ITEM],
          },
        ]
      : []),
    ...(commandItems.length > 0
      ? [
          {
            heading: 'ศูนย์สั่งการ 1669 และระบบ',
            items: commandItems,
          },
        ]
      : []),
  ];

  const flatNavItems = navGroups.flatMap((group) => group.items);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#EFF6FF] via-[#F9FBFF] to-[#ECFEFF] border-r border-sky-200/90">
      {/* Rich Provincial Command Brand Header */}
      <div className="bg-gradient-to-br from-[#0F2C7A] via-[#1D4ED8] to-[#0891B2] text-white px-4 py-4 flex items-center justify-between gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-lg min-w-0"
        >
          <div className="p-1 rounded-xl bg-white/15 border border-white/30 shadow-xs shrink-0">
            <AedBrandLogo className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-extrabold tracking-tight text-white truncate">
              CHUMPHON EMS · CES
            </p>
            <p className="text-[11px] font-medium text-cyan-100 truncate">
              ระบบการแพทย์ฉุกเฉิน 1669
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-2 -mr-1 text-sky-100 hover:text-white rounded-lg"
          aria-label="ปิดเมนู"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="h-1.5 w-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-fuchsia-500" />

      {/* Grouped Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto" aria-label="เมนูหลัก">
        {navGroups.map((group) => (
          <div key={group.heading} className="space-y-1.5">
            <p className="px-2.5 pb-0.5 text-[11px] font-bold tracking-wide text-slate-500">
              {group.heading}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const palette = TONE_CLASSES[item.tone];

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`group relative w-full flex items-center gap-3 px-3 py-2.5 text-left rounded-xl border transition-all min-h-[46px] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isActive ? palette.activeCard : palette.inactiveCard
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full ${palette.accentBar}`}
                    />
                  )}
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isActive ? palette.activeIcon : palette.inactiveIcon
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`text-[13px] truncate ${
                          item.id === 'dashboard'
                            ? 'font-extrabold tracking-wide text-red-600'
                            : 'font-bold'
                        }`}
                      >
                        {item.label}
                      </p>
                      {item.id === 'admin' && pendingAedCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[11px] font-bold bg-rose-600 text-white rounded tabular-nums shrink-0">
                          {pendingAedCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">{item.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        ))}

        {/* Separate Download & Install Rows for Computer and Phone */}
        <div className="space-y-1.5 pt-2 border-t border-sky-200/80">
          <p className="px-2.5 pb-0.5 text-[11px] font-bold tracking-wide text-slate-500">
            ดาวน์โหลดและติดตั้งแอป
          </p>

          {/* Row 1: Computer */}
          <button
            type="button"
            onClick={handleSidebarDesktopInstall}
            className="group w-full flex items-center gap-3 px-3 py-2.5 text-left rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50/90 to-white hover:from-sky-100 hover:to-blue-50/70 hover:border-blue-300 transition-all min-h-[46px] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            title="ดาวน์โหลดไฟล์ติดตั้งหรือทางลัดบนคอมพิวเตอร์ (Windows / Mac)"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:bg-blue-800 transition-colors">
              <MonitorDown className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold text-blue-950 truncate">
                ติดตั้งลงคอมพิวเตอร์
              </p>
              <p className="text-[11px] text-slate-600 truncate">
                Windows · Mac · ไฟล์ติดตั้ง
              </p>
            </div>
            <Download className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
          </button>

          {/* Row 2: Mobile Phone */}
          <button
            type="button"
            onClick={() => void handleSidebarMobileInstall()}
            className="group w-full flex items-center gap-3 px-3 py-2.5 text-left rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 to-white hover:from-emerald-100 hover:to-teal-50/70 hover:border-emerald-300 transition-all min-h-[46px] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            title="ติดตั้งแอป Chumphon Emergency System ลงบนโทรศัพท์มือถือ (iOS / Android)"
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:bg-emerald-700 transition-colors">
              <Smartphone className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold text-emerald-950 truncate">
                ติดตั้งลงโทรศัพท์
              </p>
              <p className="text-[11px] text-slate-600 truncate">
                iOS · Android · ใช้งานใน 1 แตะ
              </p>
            </div>
            <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
          </button>

          {/* Row 3: Direct Main-Page QR Code */}
          {onOpenQrModal && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenQrModal();
              }}
              className="group w-full flex items-center gap-3 px-3 py-2.5 text-left rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 to-white hover:from-indigo-100 hover:to-sky-50/70 hover:border-indigo-300 transition-all min-h-[46px] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              title="เปิดคิวอาร์โค้ดสแกนเข้าหน้าหลักค้นหา AED ทันที"
            >
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:bg-indigo-700 transition-colors">
                <QrCode className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-indigo-950 truncate">
                  QR Code เข้าหน้าหลัก AED
                </p>
                <p className="text-[11px] text-slate-600 truncate">
                  สแกนค้นหา AED &amp; บันทึกภาพ QR
                </p>
              </div>
              <QrCode className="w-3.5 h-3.5 text-indigo-700 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </nav>

      {/* Active Role & Auth Footer */}
      <div className="p-3.5 border-t border-slate-200 bg-gradient-to-b from-slate-50 to-sky-50/70">
        <div className="mb-3 flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            {currentUser.role === 'admin' ? (
              <ShieldCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
            ) : (
              <Building2 className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-blue-800">
              {currentUser.role === 'admin'
                ? 'ผู้ดูแลระบบจังหวัด'
                : currentUser.role === 'agency'
                  ? 'เจ้าหน้าที่หน่วยงาน'
                  : currentUser.role === 'viewer'
                    ? 'ผู้ใช้รออนุมัติสิทธิ์'
                    : 'ผู้ใช้งานทั่วไป'}
            </p>
            <p className="text-xs font-bold text-slate-900 truncate">
              {currentUser.role === 'guest'
                ? 'ค้นหา AED สาธารณะได้ทันที'
                : currentUser.displayName}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {currentUser.role === 'guest'
                ? 'ไม่ต้องเข้าสู่ระบบเพื่อค้นหา'
                : currentUser.role === 'viewer'
                  ? 'สิทธิ์ดูข้อมูลเท่านั้น'
                  : currentUser.agencyName}
            </p>
            {currentUser.role === 'agency' && currentUser.districtScope !== 'all' && (
              <p className="text-[11px] font-semibold text-blue-700 mt-0.5 truncate">
                พื้นที่: {DISTRICT_MAP[currentUser.districtScope]?.nameTh}
              </p>
            )}
          </div>
        </div>

        {currentUser.role === 'guest' ? (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenLogin();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors min-h-[38px] whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>เข้าสู่ระบบเจ้าหน้าที่ / 1669</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenLogin();
              }}
              className="flex-1 inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-sky-50 rounded-lg transition-colors min-h-[38px] whitespace-nowrap"
            >
              ข้อมูลหน่วยงาน
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors min-h-[38px] whitespace-nowrap"
              title="ออกจากระบบ"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ออก</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-gradient-to-br from-[#EEF5FF] via-[#F6FAFF] to-[#ECFEFF] text-slate-900 overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[256px] xl:w-[264px] shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{SidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Slim Sticky Top Bar */}
        <header className="sticky top-0 z-30 bg-gradient-to-r from-white/95 via-[#F4F9FF]/95 to-[#ECFEFF]/95 backdrop-blur-md border-b border-sky-200/90 pt-[env(safe-area-inset-top)] shadow-[0_1px_12px_-4px_rgba(14,116,144,0.12)]">
          <div className="max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 min-h-14 sm:min-h-15 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-blue-700 hover:text-blue-900 hover:bg-sky-100/70 rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="เปิดเมนูนำทาง"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <p className="text-[11px] font-bold bg-gradient-to-r from-blue-700 to-cyan-600 bg-clip-text text-transparent lg:hidden truncate">
                  CHUMPHON EMS · CES
                </p>
                <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                  {PAGE_TITLES[activeTab]}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto">
              {currentUser.role === 'admin' && (pendingAedCount > 0 || unreadAdminAlerts > 0) && (
                <button
                  type="button"
                  onClick={() => handleNavClick('admin')}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-bold text-amber-950 bg-gradient-to-r from-amber-100 to-orange-100 border border-amber-300 hover:from-amber-200 hover:to-orange-200 rounded-lg transition-colors min-h-[36px] sm:min-h-[38px] whitespace-nowrap shrink-0"
                  title="เปิดดูรายการแจ้งเตือนและคำขอรออนุมัติ"
                >
                  <BellRing className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">แจ้งเตือนแอดมิน</span>
                  <span className="px-1.5 py-0.5 text-[11px] font-bold bg-rose-600 text-white rounded tabular-nums">
                    {Math.max(pendingAedCount, unreadAdminAlerts)}
                  </span>
                </button>
              )}
              {onQuickAddEmsStation && activeTab === 'dashboard' && (
                <button
                  type="button"
                  onClick={onQuickAddEmsStation}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 rounded-lg shadow-xs transition-all min-h-[36px] sm:min-h-[38px] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                >
                  <Ambulance className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
                  <span>เพิ่มจุดจอดรถพยาบาล</span>
                </button>
              )}
              {activeTab === 'dashboard' && (
                <button
                  type="button"
                  onClick={onQuickAddDevice}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-blue-700 to-cyan-600 hover:from-blue-800 hover:to-cyan-700 rounded-lg shadow-xs transition-all min-h-[36px] sm:min-h-[38px] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
                  <span>เพิ่มเครื่อง AED</span>
                </button>
              )}
              {!canModify &&
                (currentUser.role === 'guest' ? (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-blue-900 bg-gradient-to-r from-sky-50 to-indigo-50 border border-sky-300 hover:from-sky-100 hover:to-indigo-100 rounded-lg transition-colors min-h-[36px] sm:min-h-[38px] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-700 shrink-0" aria-hidden="true" />
                    <span>เข้าสู่ระบบเจ้าหน้าที่</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors min-h-[36px] sm:min-h-[38px] whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
                    <span>รออนุมัติสิทธิ์</span>
                  </button>
                ))}
            </div>
          </div>
        </header>

        {/* Non-sticky Mobile/Tablet Quick Switch Tabs */}
        <nav
          className="lg:hidden bg-gradient-to-r from-[#F4F9FF] via-white to-[#F0FDFA] border-b border-sky-200/80 px-3 py-2 overflow-x-auto"
          aria-label="แถบสลับหน้า"
        >
          <div className="flex items-center gap-1.5 min-w-max">
            {flatNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const palette = TONE_CLASSES[item.tone];

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    isActive ? palette.mobileActive : palette.mobileInactive
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.mobileLabel}</span>
                  {item.id === 'admin' && pendingAedCount > 0 && (
                    <span className="px-1.5 py-0.2 text-[10px] font-bold bg-rose-600 text-white rounded tabular-nums">
                      {pendingAedCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Main Workspace Viewport */}
        <main className="flex-1 flex flex-col px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-[max(1rem,env(safe-area-inset-bottom))] max-w-[1440px] w-full mx-auto">
          <div className="flex-1">{children}</div>

          <footer className="mt-10 pt-4 pb-1 border-t border-sky-200/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-slate-600">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-blue-900">
              <AedBrandLogo className="w-4 h-4 shrink-0" />
              <span>Chumphon Emergency System : CES · SMART AED &amp; AMBULANCE</span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-600 text-center sm:text-right leading-relaxed">
              ศูนย์รับแจ้งเหตุและสั่งการการแพทย์ฉุกเฉิน 1669 องค์การบริหารส่วนจังหวัดชุมพร
            </p>
          </footer>
        </main>
      </div>

      <DesktopInstallModal
        open={desktopInstallOpen}
        onClose={() => setDesktopInstallOpen(false)}
        onOpenQrModal={onOpenQrModal}
      />

      <MobileInstallModal
        open={mobileInstallOpen}
        onClose={() => setMobileInstallOpen(false)}
        onOpenQrModal={onOpenQrModal}
      />
    </div>
  );
}
