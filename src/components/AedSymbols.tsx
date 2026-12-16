import {
  Building2,
  GraduationCap,
  HeartHandshake,
  Hospital,
  Landmark,
  Plane,
  Store,
  Trees,
} from 'lucide-react';
import type { EmsUnitLevel, LocationCategory } from '../types/aed';

export function AedUnitEmblem({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 21C12 21 3.5 15.2 3.5 9.2C3.5 6.3 5.8 4 8.6 4C10.3 4 11.4 4.8 12 6C12.6 4.8 13.7 4 15.4 4C18.2 4 20.5 6.3 20.5 9.2C20.5 15.2 12 21 12 21Z"
        fill="#EF4444"
      />
      <path
        d="M13.1 7.2L9.8 12.2H12.2L11.2 16.5L14.8 11.3H12.3L13.1 7.2Z"
        fill="#FEF08A"
      />
    </svg>
  );
}

interface AedBrandLogoProps {
  className?: string;
}

/**
 * ไอคอนหลักประจำแอป Chumphon Emergency System : CES
 */
export function AedBrandLogo({ className = 'w-10 h-10' }: AedBrandLogoProps) {
  return (
    <img
      src="/ces-app-icon.png?v=ces3"
      alt="Chumphon Emergency System"
      className={`${className} rounded-lg object-contain`}
    />
  );
}

/**
 * ภาพสัญลักษณ์ศูนย์รับแจ้งเหตุและสั่งการการแพทย์ฉุกเฉิน 1669 จังหวัดชุมพร
 * ประกอบด้วยเสาสัญญาณสื่อสาร หูฟังศูนย์สั่งการ คลื่นหัวใจ และตราแพทย์ฉุกเฉิน 1669
 */
export function DispatchCenter1669Emblem({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 112 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="dispatchOuterGrad" x1="12" y1="8" x2="100" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="55%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <radialGradient id="dispatchCoreGlow" cx="50%" cy="42%" r="54%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dispatchShieldGrad" x1="28" y1="22" x2="84" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
        <linearGradient id="dispatchCrossGrad" x1="42" y1="30" x2="70" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#B91C1C" />
        </linearGradient>
      </defs>

      {/* Outer Command Center Crest */}
      <circle cx="56" cy="56" r="52" fill="url(#dispatchOuterGrad)" stroke="#BAE6FD" strokeWidth="2.5" />
      <circle cx="56" cy="56" r="46" fill="url(#dispatchCoreGlow)" stroke="#7DD3FC" strokeWidth="1" strokeOpacity="0.45" />

      {/* 24/7 Dispatch Signal Waves (Left & Right Upper Arcs) */}
      <path
        d="M20 42 C23 30 31 21 42 17"
        stroke="#38BDF8"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path
        d="M26 44 C28.5 34.5 34.5 27.5 43.5 24"
        stroke="#BAE6FD"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />
      <path
        d="M92 42 C89 30 81 21 70 17"
        stroke="#38BDF8"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path
        d="M86 44 C83.5 34.5 77.5 27.5 68.5 24"
        stroke="#BAE6FD"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />

      {/* Dispatcher Headset Arch & Earcups */}
      <path
        d="M27 52 C27 33 40 20 56 20 C72 20 85 33 85 52"
        stroke="#FFFFFF"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <rect x="21" y="47" width="8.5" height="16" rx="4" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.5" />
      <rect x="82.5" y="47" width="8.5" height="16" rx="4" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.5" />
      {/* Headset Mic Boom */}
      <path
        d="M26 62 C28 70 36 74 44 74"
        stroke="#E0F2FE"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="45" cy="74" r="2.2" fill="#FACC15" />

      {/* Central White Shield Emblem */}
      <path
        d="M56 29 L76 36 V54 C76 66.5 67 76 56 80 C45 76 36 66.5 36 54 V36 L56 29 Z"
        fill="url(#dispatchShieldGrad)"
        stroke="#0284C7"
        strokeWidth="1.8"
      />

      {/* Medical Emergency Cross + ECG Pulse */}
      <path
        d="M52.5 38.5 H59.5 V45.5 H66.5 V52.5 H59.5 V59.5 H52.5 V52.5 H45.5 V45.5 H52.5 V38.5 Z"
        fill="url(#dispatchCrossGrad)"
      />
      <path
        d="M40 49 H48 L50.5 44.5 L53 53.5 L55.5 42.5 L58 52 L60 49 H72"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Coastal Chumphon Wave Accent inside Shield Bottom */}
      <path
        d="M41 64 Q48.5 61 56 64 T71 64"
        stroke="#0284C7"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.7"
      />

      {/* Crisp 1669 Command Badge Ribbon at Bottom */}
      <rect x="28" y="79" width="56" height="19" rx="9.5" fill="#EF4444" stroke="#FFFFFF" strokeWidth="2" />
      <text
        x="56"
        y="92.2"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="12.5"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
        letterSpacing="0.8"
      >
        1669
      </text>
    </svg>
  );
}

/**
 * สัญลักษณ์เครื่อง AED แบบหัวใจพร้อมสายฟ้าและเส้นคลื่นหัวใจ (อยู่นิ่ง ไม่เคลื่อนไหว) สำหรับหน้าแดชบอร์ด
 */
export function AedHeroMascot({ className = 'w-24 h-24' }: { className?: string }) {
  return (
    <div className={`relative flex items-center justify-center shrink-0 ${className}`}>
      <svg
        viewBox="0 0 112 112"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-lg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="aedBadgeBg" x1="12" y1="10" x2="100" y2="102" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#E0F2FE" stopOpacity="0.95" />
          </linearGradient>

          <linearGradient id="aedShieldRing" x1="14" y1="12" x2="98" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#0284C7" />
            <stop offset="100%" stopColor="#1E3A8A" />
          </linearGradient>

          <linearGradient id="aedHeartSymbol" x1="28" y1="26" x2="84" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FB7185" />
            <stop offset="45%" stopColor="#EF4444" />
            <stop offset="100%" stopColor="#B91C1C" />
          </linearGradient>

          <linearGradient id="aedBoltGold" x1="50" y1="36" x2="64" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#FEF08A" />
            <stop offset="100%" stopColor="#FACC15" />
          </linearGradient>
        </defs>

        {/* Outer Soft White-Blue Shield Disc */}
        <circle
          cx="56"
          cy="56"
          r="50"
          fill="url(#aedBadgeBg)"
          stroke="url(#aedShieldRing)"
          strokeWidth="4"
        />
        <circle
          cx="56"
          cy="56"
          r="44"
          fill="none"
          stroke="#BAE6FD"
          strokeWidth="1.2"
        />

        {/* Subtle Heart Shadow for Depth */}
        <path
          d="M56 85.5 C56 85.5 26 67 26 46.8 C26 37.5 33.2 30.5 42 30.5 C48 30.5 53.2 33.8 56 38.6 C58.8 33.8 64 30.5 70 30.5 C78.8 30.5 86 37.5 86 46.8 C86 67 56 85.5 56 85.5 Z"
          fill="#991B1B"
          transform="translate(1.5, 2.5)"
          opacity="0.22"
        />

        {/* Main Vibrant Sculpted Heart */}
        <path
          d="M56 85.5 C56 85.5 26 67 26 46.8 C26 37.5 33.2 30.5 42 30.5 C48 30.5 53.2 33.8 56 38.6 C58.8 33.8 64 30.5 70 30.5 C78.8 30.5 86 37.5 86 46.8 C86 67 56 85.5 56 85.5 Z"
          fill="url(#aedHeartSymbol)"
          stroke="#FFFFFF"
          strokeWidth="2"
        />

        {/* Glossy Highlight on Upper-Left Heart Lobe */}
        <path
          d="M33.5 45 C33.5 39.2 37.5 35.5 42.5 35.5 C44.5 35.5 46.5 36.2 48 37.5"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity="0.65"
        />

        {/* Crisp Heartbeat Pulse Line on Sides */}
        <path
          d="M31 54 H42 L45 48 L48 59"
          stroke="#FFE4E6"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.9"
        />
        <path
          d="M64 50 L67 58 L70 54 H81"
          stroke="#FFE4E6"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.9"
        />

        {/* Iconic AED Electric Lightning Bolt inside Heart */}
        <path
          d="M59.2 38.5 L48.5 55.2 H55.6 L52.2 72.2 L64.2 53.8 H56.6 L59.2 38.5 Z"
          fill="url(#aedBoltGold)"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

interface CategoryIconProps {
  category: LocationCategory;
  size?: 'sm' | 'md';
  showAedMark?: boolean;
}

export function CategoryIcon({
  category,
  size = 'md',
  showAedMark = size === 'md',
}: CategoryIconProps) {
  const boxSize = size === 'sm' ? 'w-9 h-9 rounded-xl' : 'w-12 h-12 rounded-2xl';
  const iconSize = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';

  let gradientClass = 'from-sky-500 via-blue-600 to-indigo-600 ring-sky-100';
  let IconComponent = Building2;

  switch (category) {
    case 'โรงพยาบาล/สาธารณสุข':
      gradientClass = 'from-rose-500 via-red-500 to-rose-600 ring-rose-100';
      IconComponent = Hospital;
      break;
    case 'สถานที่ราชการ':
      gradientClass = 'from-blue-600 via-indigo-600 to-blue-700 ring-blue-100';
      IconComponent = Landmark;
      break;
    case 'สถานีขนส่ง/ท่าเรือ/สนามบิน':
      gradientClass = 'from-cyan-500 via-sky-500 to-blue-600 ring-sky-100';
      IconComponent = Plane;
      break;
    case 'สถานศึกษา':
      gradientClass = 'from-violet-500 via-purple-500 to-indigo-600 ring-violet-100';
      IconComponent = GraduationCap;
      break;
    case 'ตลาด/ศูนย์การค้า':
      gradientClass = 'from-amber-400 via-orange-500 to-rose-500 ring-amber-100';
      IconComponent = Store;
      break;
    case 'แหล่งท่องเที่ยว/อุทยาน':
      gradientClass = 'from-emerald-500 via-teal-500 to-cyan-600 ring-emerald-100';
      IconComponent = Trees;
      break;
    case 'มูลนิธิ/สมาคม':
      gradientClass = 'from-pink-500 via-rose-500 to-fuchsia-600 ring-pink-100';
      IconComponent = HeartHandshake;
      break;
    default:
      gradientClass = 'from-sky-500 via-blue-600 to-indigo-600 ring-sky-100';
      IconComponent = Building2;
      break;
  }

  return (
    <div className="relative shrink-0" title={category}>
      <div
        className={`${boxSize} bg-gradient-to-br ${gradientClass} text-white shadow-sm ring-4 flex items-center justify-center`}
      >
        <IconComponent className={iconSize} aria-hidden="true" />
      </div>
      {showAedMark && (
        <span
          className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white shadow-xs ring-1 ring-slate-200 flex items-center justify-center"
          aria-hidden="true"
        >
          <AedUnitEmblem className="w-3.5 h-3.5" />
        </span>
      )}
    </div>
  );
}

/**
 * ภาพเวกเตอร์สำรอง (Fallback) ทะเล ภูเขา รถพยาบาล เรือพยาบาล และอากาศยาน EMS จังหวัดชุมพร
 */
export function ChumphonEmsFallbackScene({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 640 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="emsSkyGrad" x1="0" y1="0" x2="640" y2="210" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F172A" stopOpacity="0" />
          <stop offset="45%" stopColor="#0284C7" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id="emsSeaGrad" x1="220" y1="190" x2="640" y2="360" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0369A1" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.85" />
        </linearGradient>
      </defs>

      <rect width="640" height="360" fill="url(#emsSkyGrad)" />

      {/* Coastal Mountains & Islands */}
      <path
        d="M240 198 L310 150 L365 178 L435 122 L515 162 L575 104 L640 142 V205 H240 Z"
        fill="#0F766E"
        fillOpacity="0.65"
      />
      <path
        d="M320 205 L385 165 L455 190 L535 138 L640 175 V208 H320 Z"
        fill="#047857"
        fillOpacity="0.8"
      />

      {/* Gulf of Thailand Sea */}
      <path d="M180 202 H640 V360 H180 Z" fill="url(#emsSeaGrad)" />
      <path
        d="M260 226 Q320 220 380 226 T500 226 M300 258 Q360 252 420 258"
        stroke="#BAE6FD"
        strokeWidth="2"
        strokeOpacity="0.55"
        strokeLinecap="round"
      />

      {/* Medical Helicopter */}
      <g transform="translate(425, 58)">
        <line x1="15" y1="6" x2="75" y2="6" stroke="#E0F2FE" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="45" y1="6" x2="45" y2="14" stroke="#E0F2FE" strokeWidth="2.5" />
        <path d="M24 22 C24 14 36 12 52 12 C64 12 70 18 70 24 C70 30 62 32 46 32 C32 32 24 28 24 22 Z" fill="#FFFFFF" />
        <path d="M68 20 L92 16 L96 10 L100 10 L96 22 L68 25 Z" fill="#38BDF8" />
        <path d="M32 32 L30 37 M58 32 L60 37 M24 37 H66" stroke="#E0F2FE" strokeWidth="2" strokeLinecap="round" />
        <path d="M44 18 V26 M40 22 H48" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />
      </g>

      {/* Medical Rescue Boat */}
      <g transform="translate(360, 224)">
        <path d="M0 18 H68 L80 8 H22 L12 12 Z" fill="#FFFFFF" />
        <path d="M4 18 H68 L62 24 H10 Z" fill="#1D4ED8" />
        <rect x="26" y="1" width="22" height="9" rx="2" fill="#E0F2FE" />
        <path d="M-24 24 Q-10 21 6 24" stroke="#E0F2FE" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      </g>

      {/* Coastal Road & Ambulance */}
      <path d="M430 360 C465 305 530 278 640 265 V360 Z" fill="#1E293B" fillOpacity="0.88" />
      <g transform="translate(505, 286)">
        <rect x="0" y="6" width="54" height="26" rx="5" fill="#FFFFFF" />
        <path d="M42 10 H52 L58 20 V32 H42 Z" fill="#F8FAFC" />
        <rect x="0" y="20" width="58" height="4" fill="#DC2626" />
        <rect x="18" y="2" width="12" height="4" rx="1.5" fill="#EF4444" />
        <path d="M18 10 V18 M14 14 H22" stroke="#1D4ED8" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="13" cy="33" r="5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.5" />
        <circle cx="46" cy="33" r="5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

export interface EmsLevelVisualMeta {
  level: EmsUnitLevel;
  labelTh: string;
  shortTag: string;
  bodyHex: string;
  strokeHex: string;
  sirenHex: string;
  badgeClass: string;
  solidClass: string;
  ringClass: string;
  textClass: string;
  surfaceTintClass: string;
}

export const EMS_LEVEL_VISUALS: Record<EmsUnitLevel, EmsLevelVisualMeta> = {
  ALS: {
    level: 'ALS',
    labelTh: 'ALS · ขั้นสูง (สีแดง)',
    shortTag: 'ALS · แดง',
    bodyHex: '#DC2626',
    strokeHex: '#991B1B',
    sirenHex: '#FEE2E2',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    solidClass: 'bg-red-600 text-white',
    ringClass: 'ring-red-200 border-red-600',
    textClass: 'text-red-700',
    surfaceTintClass: 'bg-red-50/70 border-red-200',
  },
  BLS: {
    level: 'BLS',
    labelTh: 'BLS · พื้นฐาน (สีเหลือง)',
    shortTag: 'BLS · เหลือง',
    bodyHex: '#EAB308',
    strokeHex: '#854D0E',
    sirenHex: '#FEF9C3',
    badgeClass: 'bg-yellow-50 text-yellow-900 border-yellow-300',
    solidClass: 'bg-yellow-400 text-slate-950',
    ringClass: 'ring-yellow-200 border-yellow-500',
    textClass: 'text-yellow-800',
    surfaceTintClass: 'bg-yellow-50/70 border-yellow-200',
  },
  FR: {
    level: 'FR',
    labelTh: 'FR · กู้ชีพ/มูลนิธิ (สีเขียว)',
    shortTag: 'FR · เขียว',
    bodyHex: '#16A34A',
    strokeHex: '#166534',
    sirenHex: '#DCFCE7',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    solidClass: 'bg-emerald-600 text-white',
    ringClass: 'ring-emerald-200 border-emerald-600',
    textClass: 'text-emerald-700',
    surfaceTintClass: 'bg-emerald-50/70 border-emerald-200',
  },
  BOAT: {
    level: 'BOAT',
    labelTh: 'เรือพยาบาล (สีฟ้า)',
    shortTag: 'เรือ · ฟ้า',
    bodyHex: '#0EA5E9',
    strokeHex: '#0369A1',
    sirenHex: '#E0F2FE',
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-200',
    solidClass: 'bg-sky-500 text-white',
    ringClass: 'ring-sky-200 border-sky-500',
    textClass: 'text-sky-700',
    surfaceTintClass: 'bg-sky-50/70 border-sky-200',
  },
};

export function getEmsLevelVisual(level: EmsUnitLevel): EmsLevelVisualMeta {
  return EMS_LEVEL_VISUALS[level] ?? EMS_LEVEL_VISUALS.BLS;
}

export const AED_PIN_PALETTE = {
  ready: {
    bg: '#7C3AED',
    border: '#5B21B6',
    heart: '#6D28D9',
    gradTop: '#A78BFA',
    gradMid: '#7C3AED',
    gradBottom: '#5B21B6',
  },
  warning: {
    bg: '#F97316',
    border: '#C2410C',
    heart: '#EA580C',
    gradTop: '#FDBA74',
    gradMid: '#F97316',
    gradBottom: '#C2410C',
  },
  out_of_service: {
    bg: '#64748B',
    border: '#334155',
    heart: '#475569',
    gradTop: '#94A3B8',
    gradMid: '#64748B',
    gradBottom: '#334155',
  },
} as const;

export function AedPinLegendIcon({
  status,
  className = 'w-4 h-4 shrink-0',
}: {
  status: 'ready' | 'warning' | 'out_of_service';
  className?: string;
}) {
  const palette = AED_PIN_PALETTE[status];
  return (
    <svg
      viewBox="0 0 24 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 26.5C12 26.5 3.5 17.4 3.5 10.6C3.5 5.9 7.3 2.1 12 2.1C16.7 2.1 20.5 5.9 20.5 10.6C20.5 17.4 12 26.5 12 26.5Z"
        fill={palette.bg}
        stroke="#FFFFFF"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="10.4" r="5.3" fill="#FFFFFF" />
      <path
        d="M12 13.7C12 13.7 8.8 11.6 8.8 9.6C8.8 8.6 9.6 7.8 10.5 7.8C11.1 7.8 11.7 8.2 12 8.7C12.3 8.2 12.9 7.8 13.5 7.8C14.4 7.8 15.2 8.6 15.2 9.6C15.2 11.6 12 13.7 12 13.7Z"
        fill={palette.heart}
      />
    </svg>
  );
}

/**
 * ไอคอนรถพยาบาลแบบเวกเตอร์สำหรับปักหมุดแผนที่ และตัวบอกระดับ ALS (แดง) / BLS (เหลือง) / FR (เขียว) / เรือพยาบาล (ฟ้า)
 */
export function AmbulancePinGraphic({
  level,
  rank,
  isSelected = false,
  size = 'md',
}: {
  level: EmsUnitLevel;
  rank?: number;
  isSelected?: boolean;
  size?: 'sm' | 'md';
}) {
  const vis = getEmsLevelVisual(level);
  const w = size === 'sm' ? 34 : 42;
  const h = size === 'sm' ? 26 : 32;

  if (level === 'BOAT') {
    return (
      <svg
        width={w}
        height={h}
        viewBox="0 0 44 34"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="drop-shadow-md"
        aria-hidden="true"
      >
        {/* Radar / Marine Siren Mast */}
        <rect
          x="16.5"
          y="3"
          width="7"
          height="3.2"
          rx="1.5"
          fill={vis.sirenHex}
          stroke={vis.strokeHex}
          strokeWidth="1.1"
        />
        {/* Upper Cabin / Wheelhouse */}
        <path
          d="M11 16.5L13.5 7.5C13.8 6.6 14.6 6 15.6 6H25.5C26.7 6 27.7 6.8 28.2 7.9L31.5 16.5H11Z"
          fill="#FFFFFF"
          stroke={isSelected ? '#1D4ED8' : vis.strokeHex}
          strokeWidth={isSelected ? '2' : '1.6'}
          strokeLinejoin="round"
        />
        {/* Cabin Windows */}
        <path
          d="M14.8 9H21.2V13.6H13.6L14.8 9Z"
          fill="#BAE6FD"
        />
        <path
          d="M23 9H26.4L28.3 13.6H23V9Z"
          fill="#7DD3FC"
        />
        {/* Rescue Boat Hull */}
        <path
          d="M3.5 16.5H36.8C38.6 16.5 40.3 17.3 41.2 18.8L37.5 24.5C36.7 25.7 35.4 26.4 33.9 26.4H9.2C7.4 26.4 5.7 25.4 4.8 23.8L3.5 16.5Z"
          fill={vis.bodyHex}
          stroke={isSelected ? '#1D4ED8' : '#FFFFFF'}
          strokeWidth={isSelected ? '2.4' : '2'}
          strokeLinejoin="round"
        />
        {/* White Medical Cross on Hull */}
        <path
          d="M17.2 18.4H19.8V20.6H22V23.2H19.8V25.4H17.2V23.2H15V20.6H17.2V18.4Z"
          fill="#FFFFFF"
        />
        {/* Water Wave Accent */}
        <path
          d="M5 29.5C8 27.9 11 27.9 14 29.5C17 31.1 20 31.1 23 29.5C26 27.9 29 27.9 32 29.5C34.8 31 37.5 31 40 29.5"
          stroke="#0284C7"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {typeof rank === 'number' && (
          <g transform="translate(31, 0)">
            <circle cx="6.5" cy="6.5" r="6.5" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.3" />
            <text
              x="6.5"
              y="9.4"
              textAnchor="middle"
              fontSize="8.2"
              fontWeight="800"
              fill="#FFFFFF"
              fontFamily="JetBrains Mono, monospace"
            >
              {rank}
            </text>
          </g>
        )}
      </svg>
    );
  }

  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 44 34"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="drop-shadow-md"
      aria-hidden="true"
    >
      {/* Siren Beacon */}
      <rect
        x="15"
        y="2.5"
        width="8"
        height="3.5"
        rx="1.6"
        fill={vis.sirenHex}
        stroke={vis.strokeHex}
        strokeWidth="1.2"
      />
      {/* Main Ambulance Body + Front Cab */}
      <path
        d="M4 9.5C4 7.567 5.567 6 7.5 6H27C28.2 6 29.2 6.6 29.8 7.5L34.5 13.5H37.5C39.157 13.5 40.5 14.843 40.5 16.5V24.5C40.5 25.605 39.605 26.5 38.5 26.5H6C4.895 26.5 4 25.605 4 24.5V9.5Z"
        fill={vis.bodyHex}
        stroke={isSelected ? '#1D4ED8' : '#FFFFFF'}
        strokeWidth={isSelected ? '2.4' : '2'}
        strokeLinejoin="round"
      />
      {/* Cab Windshield */}
      <path
        d="M27.5 8.5L32.2 14H27.5V8.5Z"
        fill="#FFFFFF"
        fillOpacity="0.92"
      />
      {/* Medical Cross */}
      <path
        d="M14.2 11.2H17.8V14.6H21.2V18.2H17.8V21.6H14.2V18.2H10.8V14.6H14.2V11.2Z"
        fill="#FFFFFF"
        stroke={level === 'BLS' ? vis.strokeHex : undefined}
        strokeWidth={level === 'BLS' ? '0.7' : undefined}
      />
      {/* Wheels */}
      <circle cx="12" cy="27.5" r="4.2" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.6" />
      <circle cx="12" cy="27.5" r="1.4" fill="#CBD5E1" />
      <circle cx="32.5" cy="27.5" r="4.2" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.6" />
      <circle cx="32.5" cy="27.5" r="1.4" fill="#CBD5E1" />
      {typeof rank === 'number' && (
        <g transform="translate(31, 0)">
          <circle cx="6.5" cy="6.5" r="6.5" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.3" />
          <text
            x="6.5"
            y="9.4"
            textAnchor="middle"
            fontSize="8.2"
            fontWeight="800"
            fill="#FFFFFF"
            fontFamily="JetBrains Mono, monospace"
          >
            {rank}
          </text>
        </g>
      )}
    </svg>
  );
}

export function EmsAedBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={
        compact
          ? 'inline-flex items-center px-1 py-[1px] rounded text-[8.5px] font-extrabold leading-tight shadow-xs border border-white bg-blue-700 text-white whitespace-nowrap'
          : 'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold leading-tight bg-blue-700 text-white whitespace-nowrap'
      }
      title="จุดจอดรถพยาบาลนี้มีเครื่อง AED ประจำจุด"
    >
      +AED
    </span>
  );
}

/**
 * ชิ้นส่วนเวกเตอร์รูปรถพยาบาล / เรือพยาบาล สำหรับใส่ภายใน <svg> แผนที่ 8 อำเภอ (ศูนย์กลางที่ 0, -8)
 */
export function AmbulanceMapSvgIcon({
  level,
  isSelected = false,
  rank,
  hasAed = false,
}: {
  level: EmsUnitLevel;
  isSelected?: boolean;
  rank?: number;
  hasAed?: boolean;
}) {
  const vis = getEmsLevelVisual(level);

  if (level === 'BOAT') {
    return (
      <g>
        {/* Water reflection */}
        <ellipse cx="0" cy="3.2" rx="12" ry="3.2" fill="#0284C7" fillOpacity="0.22" />
        {/* Beacon */}
        <rect
          x="-4"
          y="-20"
          width="5"
          height="2.4"
          rx="1"
          fill={vis.sirenHex}
          stroke={vis.strokeHex}
          strokeWidth="0.9"
        />
        {/* Cabin */}
        <path
          d="M -8.5,-10 L -6.5,-16.8 C -6.2,-17.5 -5.5,-17.8 -4.8,-17.8 H 3 C 3.9,-17.8 4.6,-17.3 5,-16.4 L 7.6,-10 Z"
          fill="#FFFFFF"
          stroke={isSelected ? '#1D4ED8' : vis.strokeHex}
          strokeWidth={isSelected ? '1.8' : '1.3'}
          strokeLinejoin="round"
        />
        <path d="M -5.4,-15.5 H 3.2 L 4.8,-11.5 H -6.4 Z" fill="#BAE6FD" />
        {/* Boat Hull */}
        <path
          d="M -14.5,-10 H 11.5 C 13,-10 14.3,-9.3 15,-8 L 12,-2.2 C 11.4,-1.1 10.3,-0.4 9,-0.4 H -9.5 C -11,-0.4 -12.3,-1.2 -13,-2.5 Z"
          fill={vis.bodyHex}
          stroke={isSelected ? '#1D4ED8' : '#FFFFFF'}
          strokeWidth={isSelected ? '2.2' : '1.6'}
          strokeLinejoin="round"
        />
        {/* White Medical Cross */}
        <path
          d="M -2.5,-8.5 H -0.5 V -6.5 H 1.5 V -4.5 H -0.5 V -2.5 H -2.5 V -4.5 H -4.5 V -6.5 H -2.5 Z"
          fill="#FFFFFF"
        />
        {/* Water Waves */}
        <path
          d="M -12,2.2 Q -8,0.6 -4,2.2 T 4,2.2 T 12,2.2"
          fill="none"
          stroke="#0284C7"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {hasAed && (
          <g transform="translate(0, 5)">
            <rect
              x="-11.5"
              y="0"
              width="23"
              height="8.5"
              rx="2.6"
              fill="#1D4ED8"
              stroke="#FFFFFF"
              strokeWidth="0.9"
            />
            <text
              x="0"
              y="6.1"
              textAnchor="middle"
              fontSize="5.6"
              fontWeight="800"
              fill="#FFFFFF"
              fontFamily="JetBrains Mono, monospace"
            >
              +AED
            </text>
          </g>
        )}
        {typeof rank === 'number' && (
          <g transform="translate(8.5, -19)">
            <circle cx="0" cy="0" r="5.4" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.2" />
            <text
              x="0"
              y="2.8"
              textAnchor="middle"
              fontSize="6.8"
              fontWeight="800"
              fill="#FFFFFF"
              fontFamily="JetBrains Mono, monospace"
            >
              {rank}
            </text>
          </g>
        )}
      </g>
    );
  }

  return (
    <g>
      {/* Ground ellipse */}
      <ellipse cx="0" cy="3" rx="11" ry="3.2" fill="#0F172A" fillOpacity="0.22" />
      {/* Siren Beacon */}
      <rect
        x="-5.5"
        y="-20"
        width="6"
        height="2.5"
        rx="1.1"
        fill={vis.sirenHex}
        stroke={vis.strokeHex}
        strokeWidth="0.9"
      />
      {/* Ambulance Van Body */}
      <path
        d="M -14,-15.5 C -14,-16.8 -12.8,-17.8 -11.5,-17.8 L 3.5,-17.8 C 4.5,-17.8 5.4,-17.2 6,-16.4 L 9.8,-11.5 L 12.2,-11.5 C 13.4,-11.5 14.2,-10.5 14.2,-9.3 L 14.2,-1.5 C 14.2,-0.5 13.4,0.2 12.4,0.2 L -12.2,0.2 C -13.2,0.2 -14,-0.5 -14,-1.5 Z"
        fill={vis.bodyHex}
        stroke={isSelected ? '#1D4ED8' : '#FFFFFF'}
        strokeWidth={isSelected ? '2.2' : '1.6'}
        strokeLinejoin="round"
      />
      {/* Cab Window */}
      <path d="M 4,-15.4 L 8,-10.8 L 4,-10.8 Z" fill="#FFFFFF" fillOpacity="0.92" />
      {/* White Cross */}
      <path
        d="M -6.4,-13.4 H -4.2 V -11 H -1.8 V -8.8 H -4.2 V -6.4 H -6.4 V -8.8 H -8.8 V -11 H -6.4 Z"
        fill="#FFFFFF"
        stroke={level === 'BLS' ? vis.strokeHex : undefined}
        strokeWidth={level === 'BLS' ? '0.45' : undefined}
      />
      {/* Wheels */}
      <circle cx="-7.5" cy="1" r="2.8" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.2" />
      <circle cx="8" cy="1" r="2.8" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.2" />
      {hasAed && (
        <g transform="translate(0, 5)">
          <rect
            x="-11.5"
            y="0"
            width="23"
            height="8.5"
            rx="2.6"
            fill="#1D4ED8"
            stroke="#FFFFFF"
            strokeWidth="0.9"
          />
          <text
            x="0"
            y="6.1"
            textAnchor="middle"
            fontSize="5.6"
            fontWeight="800"
            fill="#FFFFFF"
            fontFamily="JetBrains Mono, monospace"
          >
            +AED
          </text>
        </g>
      )}
      {typeof rank === 'number' && (
        <g transform="translate(8.5, -19)">
          <circle cx="0" cy="0" r="5.4" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.2" />
          <text
            x="0"
            y="2.8"
            textAnchor="middle"
            fontSize="6.8"
            fontWeight="800"
            fill="#FFFFFF"
            fontFamily="JetBrains Mono, monospace"
          >
            {rank}
          </text>
        </g>
      )}
    </g>
  );
}

