import React, { useEffect, useState } from 'react';
import { soundManager } from '../../lib/soundManager';
import { BottomNav } from './BottomNav';

interface AppFrameProps {
  children: React.ReactNode;
  header?: React.ReactNode;
  showBottomNav?: boolean;
  /** 対戦画面など、1画面（100dvh）に固定してスクロールなしで収めたいときに true */
  lockViewport?: boolean;
  bodyClassName?: string;
  frameClassName?: string;
}

export const MuteToggleButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [muted, setMuted] = useState<boolean>(() => soundManager.isMuted());

  useEffect(() => {
    return soundManager.subscribe(setMuted);
  }, []);

  const handleClick = () => {
    soundManager.unlock();
    soundManager.toggleMute();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={muted ? '効果音のミュートを解除' : '効果音をミュート'}
      title={muted ? 'ミュート解除' : 'ミュート'}
      className={`quiz-tap flex h-9 w-9 items-center justify-center rounded-full transition ${className}`}
    >
      {muted ? (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M11 5L6 9H3v6h3l5 4V5z" strokeLinejoin="round" />
          <line x1="22" y1="9" x2="16" y2="15" strokeLinecap="round" />
          <line x1="16" y1="9" x2="22" y2="15" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M11 5L6 9H3v6h3l5 4V5z" strokeLinejoin="round" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7" strokeLinecap="round" />
          <path d="M18.8 5.8a9 9 0 0 1 0 12.4" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
};

export const AppFrame: React.FC<AppFrameProps> = ({
  children,
  header,
  showBottomNav = false,
  lockViewport = false,
  bodyClassName = '',
  frameClassName = 'bg-slate-100',
}) => {
  return (
    <div
      className={`mx-auto flex w-full max-w-[480px] flex-col shadow-frame ${
        lockViewport ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } ${frameClassName}`}
      onPointerDown={() => soundManager.unlock()}
    >
      {header}
      <main
        className={`flex flex-1 flex-col ${
          lockViewport ? 'min-h-0 overflow-hidden' : ''
        } ${bodyClassName}`}
      >
        {children}
      </main>
      {showBottomNav && <BottomNav />}
    </div>
  );
};
