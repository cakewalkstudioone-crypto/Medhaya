import { APP_CONFIG } from '../config/appConfig';

export type SoundEffectType = 'buzz' | 'tap' | 'correct' | 'wrong' | 'tick' | 'matchFound';

type AudioContextConstructor = typeof AudioContext;

// 文字パネル連続入力時の上昇スケール（C5 → G6）
const TAP_SCALE_FREQUENCIES = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  698.46, // F5
  783.99, // G5
  880.0,  // A5
  987.77, // B5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
  1396.91, // F6
  1567.98, // G6
] as const;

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
  private clickNoiseBuffer: AudioBuffer | null = null;
  private unlocked = false;
  private muted: boolean = readInitialMuteState();
  private listeners: Set<(muted: boolean) => void> = new Set();

  // 楽観的UIでの先行発火後、コールバック側の同一効果音を1回だけ抑制するための期限
  private suppressNextBuzzUntil = 0;
  private suppressNextTapUntil = 0;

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

  private getClickNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.clickNoiseBuffer && this.clickNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.clickNoiseBuffer;
    }
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * 0.012)); // 12msの極短クリック素材
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const decay = Math.pow(1 - i / sampleCount, 3.2);
      channel[i] = (Math.random() * 2 - 1) * decay;
    }
    this.clickNoiseBuffer = buffer;
    return buffer;
  }

  /**
   * iOS Safari対策：画面遷移ボタンや初回操作時に AudioContext.resume()＋極短無音再生で事前アンロックする
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // 自動再生ポリシーによる拒否時は次の操作で再試行
      });
    }

    if (!this.unlocked) {
      try {
        const silentBuffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silentBuffer;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {
        // 無視
      }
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

  /**
   * 楽観的UI用：早押しボタンに触れた瞬間に即座に鳴らし、直後のサーバー確定時 play('buzz') の二重再生を防ぐ
   */
  public playBuzzOptimistic(): void {
    this.suppressNextBuzzUntil = performance.now() + 900;
    this.playInternal('buzz');
  }

  /**
   * 楽観的UI用：文字パネル正解タップ時に文字数に応じた上昇音程で即座に鳴らす
   */
  public playTapOptimistic(stepIndex: number): void {
    this.suppressNextTapUntil = performance.now() + 500;
    this.playInternal('tap', stepIndex);
  }

  public play(effect: SoundEffectType, stepIndex?: number): void {
    const nowPerf = performance.now();
    if (effect === 'buzz' && nowPerf < this.suppressNextBuzzUntil) {
      this.suppressNextBuzzUntil = 0;
      return;
    }
    if (effect === 'tap' && nowPerf < this.suppressNextTapUntil) {
      this.suppressNextTapUntil = 0;
      return;
    }
    this.playInternal(effect, stepIndex);
  }

  private playInternal(effect: SoundEffectType, stepIndex = 0): void {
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
        this.playTap(ctx, now, stepIndex);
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
    attackSec = 0.005,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, startTime);
    if (endFrequency !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(attackSec, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  /** 最初の5msでスイッチの物理感を作る極短打鍵クリック */
  private playMechanicalClick(ctx: AudioContext, startTime: number, gainPeak = 0.24): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getClickNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800, startTime);
    filter.Q.setValueAtTime(1.4, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.012);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);

    // 芯のある硬質アタック
    this.playTone(ctx, 2600, startTime, 0.011, gainPeak * 0.65, 'triangle', 760, 0.0015);
  }

  /** 早押し：最初の5msの打鍵クリック ＋ 数ミリ秒ずらした2段階の明るいチャイム */
  private playBuzz(ctx: AudioContext, now: number): void {
    this.playMechanicalClick(ctx, now, 0.28);
    // 1段目チャイム（+3ms）
    this.playTone(ctx, 987.77, now + 0.003, 0.085, 0.21, 'triangle', 1174.66, 0.003);
    // 2段目チャイム（+40ms）＋きらめき倍音
    this.playTone(ctx, 1567.98, now + 0.04, 0.16, 0.2, 'sine', undefined, 0.004);
    this.playTone(ctx, 3135.96, now + 0.04, 0.09, 0.05, 'sine', undefined, 0.004);
  }

  /** パネル正解タップ：軽いクリック＋入力文字数に応じて音程上昇 */
  private playTap(ctx: AudioContext, now: number, stepIndex: number): void {
    const clampedIdx = Math.max(0, Math.min(TAP_SCALE_FREQUENCIES.length - 1, stepIndex));
    const baseFreq = TAP_SCALE_FREQUENCIES[clampedIdx];
    this.playMechanicalClick(ctx, now, 0.14);
    this.playTone(ctx, baseFreq, now + 0.002, 0.075, 0.16, 'triangle', baseFreq * 1.12, 0.002);
    this.playTone(ctx, baseFreq * 2, now + 0.002, 0.045, 0.045, 'sine', undefined, 0.002);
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
