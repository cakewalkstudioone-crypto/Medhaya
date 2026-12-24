import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { isAdminUid } from '../../config/appConfig';
import { useAuth } from '../../hooks/useAuth';

interface NavItem {
  to: string;
  label: string;
  renderIcon: (active: boolean) => React.ReactNode;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    to: '/',
    label: 'ホーム',
    renderIcon: (active) => (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
      >
        <path
          d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1v-9.5z"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    to: '/mistakes',
    label: '間違い履歴',
    renderIcon: (active) => (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={active ? '2.4' : '2'}
      >
        <path d="M5 4h14v16l-7-3.5L5 20V4z" strokeLinejoin="round" />
        <line x1="9" y1="9" x2="15" y2="9" strokeLinecap="round" />
        <line x1="9" y1="12.5" x2="13" y2="12.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    to: '/propose',
    label: '問題提案',
    renderIcon: (active) => (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={active ? '2.4' : '2'}
      >
        <circle cx="12" cy="12" r="9" />
        <line x1="12" y1="8" x2="12" y2="16" strokeLinecap="round" />
        <line x1="8" y1="12" x2="16" y2="12" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    to: '/profile',
    label: 'プロフィール',
    renderIcon: (active) => (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 20c1.4-3.6 4.4-5.5 7.5-5.5s6.1 1.9 7.5 5.5" strokeLinecap="round" />
      </svg>
    ),
  },
];

export const BottomNav: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const showAdminShortcut = isAdminUid(user?.uid);

  return (
    <nav
      aria-label="メインナビゲーション"
      className="sticky bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur"
    >
      {showAdminShortcut && (
        <div className="flex justify-end border-b border-slate-100 bg-slate-50 px-3 py-1">
          <Link
            to="/admin/proposals"
            className="text-[11px] font-bold text-brand-600 hover:underline"
          >
            管理者：提案確認 →
          </Link>
        </div>
      )}
      <ul className="grid grid-cols-4">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.to === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(item.to);
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                className={`quiz-tap flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-bold transition ${
                  isActive
                    ? 'text-brand-600'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {item.renderIcon(isActive)}
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
