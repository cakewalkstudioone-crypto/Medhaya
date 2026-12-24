import { APP_CONFIG } from '../config/appConfig';

export type SoundEffectType = 'buzz' | 'tap' | 'correct' | 'wrong' | 'tick' | 'matchFound';

type AudioContextConstructor = typeof AudioContext;

function getAudioContextClass(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function readInitialMuteState(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(APP_CONFIG.SOUND_MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuteState(muted: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(APP_CONFIG.SOUND_MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // ストレージ不可環境ではメモリ上のミュート状態だけ保持する
  }
}

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted: boolean = readInitialMuteState();
  private listeners: Set<(muted: boolean) => void> = new Set();

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx = getAudioContextClass();
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * iOS Safari対策：初回ユーザー操作時に AudioContext.resume() を実行する
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // 自動再生ポリシーによる拒否時は次の操作で再試行
      });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(nextMuted: boolean): void {
    if (this.muted === nextMuted) return;
    this.muted = nextMuted;
    writeMuteState(nextMuted);
    for (const listener of this.listeners) {
      listener(this.muted);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public subscribe(listener: (muted: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public play(effect: SoundEffectType): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    switch (effect) {
      case 'buzz':
        this.playBuzz(ctx, now);
        break;
      case 'tap':
        this.playTap(ctx, now);
        break;
      case 'correct':
        this.playCorrect(ctx, now);
        break;
      case 'wrong':
        this.playWrong(ctx, now);
        break;
      case 'tick':
        this.playTick(ctx, now);
        break;
      case 'matchFound':
        this.playMatchFound(ctx, now);
        break;
    }
  }

  private playTone(
    ctx: AudioContext,
    frequency: number,
    startTime: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType = 'sine',
    endFrequency?: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, startTime);
    if (endFrequency !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  /** 早押し「ピコン！」 */
  private playBuzz(ctx: AudioContext, now: number): void {
    this.playTone(ctx, 880, now, 0.09, 0.22, 'triangle', 1046.5);
    this.playTone(ctx, 1318.5, now + 0.055, 0.14, 0.2, 'sine');
  }

  /** パネル正解タップの軽いクリック音 */
  private playTap(ctx: AudioContext, now: number): void {
    this.playTone(ctx, 680, now, 0.045, 0.14, 'sine', 920);
  }

  /** 正解「ピンポン！」 */
  private playCorrect(ctx: AudioContext, now: number): void {
    this.playTone(ctx, 880, now, 0.22, 0.22, 'sine');
    this.playTone(ctx, 1760, now, 0.12, 0.06, 'sine');
    this.playTone(ctx, 698.46, now + 0.14, 0.36, 0.24, 'sine');
    this.playTone(ctx, 1396.91, now + 0.14, 0.18, 0.06, 'sine');
  }

  /** 不正解・時間切れ「ブブー」 */
  private playWrong(ctx: AudioContext, now: number): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.connect(ctx.destination);

    const emitPulse = (startOffset: number, dur: number): void => {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();
      oscA.type = 'sawtooth';
      oscB.type = 'square';
      oscA.frequency.setValueAtTime(160, now + startOffset);
      oscB.frequency.setValueAtTime(152, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(0.14, now + startOffset + 0.015);
      gain.gain.setValueAtTime(0.14, now + startOffset + dur - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(filter);
      oscA.start(now + startOffset);
      oscB.start(now + startOffset);
      oscA.stop(now + startOffset + dur + 0.02);
      oscB.stop(now + startOffset + dur + 0.02);
    };

    emitPulse(0, 0.16);
    emitPulse(0.2, 0.24);
  }

  /** 残り2秒未満の控えめなカウント音 */
  private playTick(ctx: AudioContext, now: number): void {
    this.playTone(ctx, 1020, now, 0.03, 0.06, 'sine');
  }

  /** マッチング成立時の短いファンファーレ */
  private playMatchFound(ctx: AudioContext, now: number): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const offset = idx * 0.085;
      const duration = idx === notes.length - 1 ? 0.36 : 0.14;
      this.playTone(ctx, freq, now + offset, duration, 0.18, 'triangle');
    });
  }
}

export const soundManager = new SoundManager();
