import React, { useEffect, useState } from 'react';

export interface PresetIconDefinition {
  id: string;
  label: string;
  bgClass: string;
  bgHex: string;
  renderGraphic: () => React.ReactNode;
}

export const PRESET_ICONS: readonly PresetIconDefinition[] = [
  {
    id: 'stethoscope',
    label: '聴診器',
    bgClass: 'bg-blue-500',
    bgHex: '#3b82f6',
    renderGraphic: () => (
      <g fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 11v11a8 8 0 0 0 16 0V11" />
        <line x1="12" y1="11" x2="17" y2="11" />
        <line x1="29" y1="11" x2="34" y2="11" />
        <path d="M23 30v4a6 6 0 0 0 12 0v-4" />
        <circle cx="35" cy="27" r="3.5" fill="#fbbf24" stroke="#ffffff" strokeWidth="2.2" />
      </g>
    ),
  },
  {
    id: 'pulse',
    label: 'パルス',
    bgClass: 'bg-rose-500',
    bgHex: '#f43f5e',
    renderGraphic: () => (
      <g>
        <path
          d="M24 37s-12-7.2-12-16.5C12 15.8 15.5 13 19.3 13c2.2 0 4.1 1.2 4.7 2.8.6-1.6 2.5-2.8 4.7-2.8 3.8 0 7.3 2.8 7.3 7.5C36 29.8 24 37 24 37z"
          fill="#ffffff"
          fillOpacity="0.22"
        />
        <polyline
          points="7,26 16,26 19.5,17 24,33 28.5,20 31.5,26 41,26"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    ),
  },
  {
    id: 'capsule',
    label: 'カプセル',
    bgClass: 'bg-amber-500',
    bgHex: '#f59e0b',
    renderGraphic: () => (
      <g transform="rotate(-38 24 24)">
        <rect x="12" y="17" width="24" height="14" rx="7" fill="#ffffff" />
        <path d="M24 17h5a7 7 0 0 1 0 14h-5V17z" fill="#fef3c7" />
        <line x1="24" y1="17" x2="24" y2="31" stroke="#f59e0b" strokeWidth="2.5" />
        <line x1="17" y1="21" x2="20.5" y2="21" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
      </g>
    ),
  },
  {
    id: 'dna',
    label: 'DNA',
    bgClass: 'bg-violet-500',
    bgHex: '#8b5cf6',
    renderGraphic: () => (
      <g fill="none" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round">
        <path d="M16 10c0 9 16 9 16 14s-16 5-16 14" />
        <path d="M32 10c0 9-16 9-16 14s16 5 16 14" />
        <line x1="18" y1="14" x2="30" y2="14" stroke="#fde68a" strokeWidth="2.2" />
        <line x1="20" y1="19" x2="28" y2="19" />
        <line x1="20" y1="29" x2="28" y2="29" />
        <line x1="18" y1="34" x2="30" y2="34" stroke="#fde68a" strokeWidth="2.2" />
      </g>
    ),
  },
  {
    id: 'microscope',
    label: '顕微鏡',
    bgClass: 'bg-teal-500',
    bgHex: '#14b8a6',
    renderGraphic: () => (
      <g fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <line x1="14" y1="37" x2="34" y2="37" />
        <path d="M26 37v-6a7 7 0 0 0 0-14" />
        <rect
          x="16"
          y="10"
          width="7"
          height="15"
          rx="2"
          transform="rotate(-28 19.5 17.5)"
          fill="#ffffff"
          stroke="none"
        />
        <line x1="15" y1="30" x2="26" y2="30" stroke="#fde68a" strokeWidth="2.8" />
      </g>
    ),
  },
  {
    id: 'brain',
    label: 'ひらめき',
    bgClass: 'bg-orange-500',
    bgHex: '#f97316',
    renderGraphic: () => (
      <g>
        <path
          d="M24 12a9.5 9.5 0 0 0-6.2 16.7c1.2 1.1 2 2.5 2.2 4.1h8c.2-1.6 1-3 2.2-4.1A9.5 9.5 0 0 0 24 12z"
          fill="#ffffff"
        />
        <rect x="20" y="34" width="8" height="3.2" rx="1.5" fill="#fef3c7" />
        <line x1="21.5" y1="39.2" x2="26.5" y2="39.2" stroke="#fef3c7" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="24" cy="21" r="3" fill="#f97316" />
      </g>
    ),
  },
  {
    id: 'flask',
    label: 'フラスコ',
    bgClass: 'bg-emerald-500',
    bgHex: '#10b981',
    renderGraphic: () => (
      <g>
        <path
          d="M20 11h8v7.5l7.5 14a3.5 3.5 0 0 1-3.1 5.1H15.6a3.5 3.5 0 0 1-3.1-5.1L20 18.5V11z"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <path d="M16.7 28h14.6l3.3 6.2a1.8 1.8 0 0 1-1.6 2.6H15a1.8 1.8 0 0 1-1.6-2.6L16.7 28z" fill="#ffffff" />
        <line x1="18" y1="11" x2="30" y2="11" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
        <circle cx="22" cy="24" r="1.8" fill="#fef08a" />
        <circle cx="26.5" cy="21.5" r="1.2" fill="#fef08a" />
      </g>
    ),
  },
  {
    id: 'book',
    label: '医学書',
    bgClass: 'bg-indigo-500',
    bgHex: '#6366f1',
    renderGraphic: () => (
      <g>
        <rect x="13" y="10" width="22" height="28" rx="3" fill="#ffffff" />
        <rect x="13" y="10" width="5" height="28" rx="2" fill="#c7d2fe" />
        <rect x="24" y="17" width="4" height="10" rx="1" fill="#6366f1" />
        <rect x="21" y="20" width="10" height="4" rx="1" fill="#6366f1" />
        <line x1="21" y1="32" x2="31" y2="32" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" />
      </g>
    ),
  },
  {
    id: 'cross',
    label: 'クロス',
    bgClass: 'bg-sky-500',
    bgHex: '#0ea5e9',
    renderGraphic: () => (
      <g>
        <rect x="19.5" y="10" width="9" height="28" rx="3" fill="#ffffff" />
        <rect x="10" y="19.5" width="28" height="9" rx="3" fill="#ffffff" />
        <circle cx="24" cy="24" r="3.5" fill="#fbbf24" />
      </g>
    ),
  },
  {
    id: 'shield',
    label: 'シールド',
    bgClass: 'bg-slate-600',
    bgHex: '#475569',
    renderGraphic: () => (
      <g>
        <path
          d="M24 9l12 4.5V23c0 8.1-5.1 13.7-12 16.5C17.1 36.7 12 31.1 12 23v-9.5L24 9z"
          fill="#ffffff"
        />
        <polyline
          points="18.5,24 22.5,28 30,20"
          fill="none"
          stroke="#2563eb"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    ),
  },
];

export const DEFAULT_ICON_ID = PRESET_ICONS[0].id;
export const MAX_CUSTOM_ICON_DATA_URL_LENGTH = 32_000;

const SAFE_CUSTOM_ICON_REGEX = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isCustomAvatarUrl(iconId: string | null | undefined): iconId is string {
  if (typeof iconId !== 'string') return false;
  if (iconId.length === 0 || iconId.length > MAX_CUSTOM_ICON_DATA_URL_LENGTH) {
    return false;
  }
  return SAFE_CUSTOM_ICON_REGEX.test(iconId);
}

export function getPresetIcon(iconId: string | null | undefined): PresetIconDefinition {
  if (!iconId) return PRESET_ICONS[0];
  return PRESET_ICONS.find((item) => item.id === iconId) ?? PRESET_ICONS[0];
}

interface PresetAvatarProps {
  iconId: string | null | undefined;
  size?: number;
  className?: string;
  alt?: string;
}

export const PresetAvatar: React.FC<PresetAvatarProps> = ({
  iconId,
  size = 40,
  className = '',
  alt,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [iconId]);

  if (isCustomAvatarUrl(iconId) && !imgFailed) {
    return (
      <img
        src={iconId}
        width={size}
        height={size}
        alt={alt ?? 'カスタムアイコン'}
        onError={() => setImgFailed(true)}
        style={{ width: size, height: size }}
        className={`shrink-0 rounded-full bg-slate-800 object-cover ${className}`}
      />
    );
  }

  const icon = getPresetIcon(iconId);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label={alt ?? icon.label}
      className={`shrink-0 rounded-full ${icon.bgClass} ${className}`}
    >
      {icon.renderGraphic()}
    </svg>
  );
};
