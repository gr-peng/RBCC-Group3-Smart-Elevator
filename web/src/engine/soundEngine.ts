/**
 * Authentic modern lift Web Audio API sound design.
 * - Zero car/engine "vroom" rumble — strictly crisp tubular elevator bells ("ding! ding! ding!"),
 *   whisper-quiet airy door glides, polite chime pips, and two quirky NPC-style elevator
 *   Muzak lounge loops that naturally rotate between runs.
 */

export type AmbientMode = 'silent' | 'waiting' | 'approaching' | 'riding' | 'cabin_idle';
type MusicTheme = 'skyline_bossa' | 'lobby_lounge' | 'quiet_chimes';

const STORAGE_KEY = 'sm.sound.muted';
const MASTER_GAIN = 0.85;

interface ActiveBed {
  stop: (fadeSec?: number) => void;
}

interface MuzakBar {
  bass: [number, number];
  chord: number[];
  melody: Array<[beatOffset: number, freq: number, dur: number]>;
}

// Theme A: "Skyline Bossa" (C major, cheerful retro lobby Muzak)
const THEME_SKYLINE_BOSSA: MuzakBar[] = [
  { bass: [130.81, 196.0], chord: [261.63, 329.63, 392.0, 493.88], melody: [[0.0, 659.25, 0.35], [0.42, 783.99, 0.25], [0.85, 659.25, 0.32], [1.28, 523.25, 0.28]] }, // Cmaj7
  { bass: [110.0, 164.81], chord: [220.0, 277.18, 329.63, 392.0], melody: [[0.0, 698.46, 0.34], [0.55, 659.25, 0.28], [1.0, 554.37, 0.38]] }, // A7
  { bass: [146.83, 220.0], chord: [293.66, 349.23, 440.0, 523.25], melody: [[0.0, 587.33, 0.32], [0.4, 659.25, 0.26], [0.82, 698.46, 0.36], [1.28, 587.33, 0.25]] }, // Dm7
  { bass: [98.0, 146.83], chord: [246.94, 293.66, 349.23, 440.0], melody: [[0.0, 783.99, 0.42], [0.65, 698.46, 0.26], [1.05, 659.25, 0.45]] }, // G9
  { bass: [164.81, 246.94], chord: [246.94, 329.63, 392.0, 493.88], melody: [[0.0, 783.99, 0.3], [0.42, 880.0, 0.25], [0.82, 783.99, 0.32], [1.22, 659.25, 0.3]] }, // Em7
  { bass: [110.0, 164.81], chord: [220.0, 277.18, 329.63, 392.0], melody: [[0.0, 698.46, 0.35], [0.48, 659.25, 0.26], [0.95, 587.33, 0.28], [1.32, 554.37, 0.25]] }, // A7
  { bass: [146.83, 220.0], chord: [293.66, 349.23, 440.0, 523.25], melody: [[0.0, 523.25, 0.3], [0.45, 587.33, 0.28], [0.9, 698.46, 0.35]] }, // Dm7
  { bass: [98.0, 146.83], chord: [246.94, 329.63, 349.23, 440.0], melody: [[0.0, 659.25, 0.32], [0.45, 587.33, 0.26], [0.88, 493.88, 0.35], [1.28, 523.25, 0.32]] }, // G13
];

// Theme B: "Lobby Lounge" (F major, quirky NPC waiting-room tune)
const THEME_LOBBY_LOUNGE: MuzakBar[] = [
  { bass: [174.61, 130.81], chord: [261.63, 329.63, 349.23, 440.0], melody: [[0.0, 698.46, 0.28], [0.38, 880.0, 0.28], [0.82, 783.99, 0.26], [1.22, 659.25, 0.28]] }, // Fmaj7
  { bass: [146.83, 220.0], chord: [261.63, 293.66, 349.23, 440.0], melody: [[0.0, 698.46, 0.36], [0.55, 587.33, 0.28], [1.0, 659.25, 0.35]] }, // Dm7
  { bass: [196.0, 146.83], chord: [233.08, 293.66, 349.23, 392.0], melody: [[0.0, 783.99, 0.26], [0.4, 880.0, 0.22], [0.78, 932.33, 0.32], [1.24, 783.99, 0.28]] }, // Gm7
  { bass: [130.81, 196.0], chord: [233.08, 261.63, 329.63, 392.0], melody: [[0.0, 659.25, 0.35], [0.48, 783.99, 0.26], [0.98, 698.46, 0.42]] }, // C7
  { bass: [110.0, 164.81], chord: [261.63, 329.63, 392.0, 440.0], melody: [[0.0, 880.0, 0.3], [0.46, 783.99, 0.26], [0.92, 659.25, 0.32], [1.28, 783.99, 0.26]] }, // Am7
  { bass: [146.83, 185.0], chord: [261.63, 293.66, 369.99, 440.0], melody: [[0.0, 739.99, 0.32], [0.48, 659.25, 0.26], [0.95, 587.33, 0.42]] }, // D7
  { bass: [196.0, 146.83], chord: [233.08, 293.66, 349.23, 392.0], melody: [[0.0, 587.33, 0.26], [0.42, 698.46, 0.26], [0.88, 783.99, 0.32], [1.26, 880.0, 0.26]] }, // Gm7
  { bass: [130.81, 196.0], chord: [233.08, 293.66, 329.63, 392.0], melody: [[0.0, 783.99, 0.34], [0.48, 659.25, 0.26], [0.92, 587.33, 0.3], [1.28, 698.46, 0.32]] }, // C9
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private previewPending = false;
  private mediaOutput?: HTMLAudioElement;
  private playbackSession?: { type: string };
  private previousCategory = 'auto';
  private _muted = false;
  private listeners = new Set<(muted: boolean) => void>();

  private desiredAmbient: AmbientMode = 'silent';
  private activeAmbient: AmbientMode = 'silent';

  private theme: MusicTheme = 'skyline_bossa';
  private cycleCount = 0;
  private loungeTimer: number | null = null;
  private loungeBar = 0;
  private loungeBusGain: GainNode | null = null;
  private cabinAirBed: ActiveBed | null = null;

  private lastArrivalAt = 0;
  private lastDoorAt = 0;
  private lastDingAt = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this._muted = window.localStorage.getItem(STORAGE_KEY) === '1';
      } catch {
        this._muted = false;
      }
    }
  }

  public get muted(): boolean {
    return this._muted;
  }

  public set muted(val: boolean) {
    if (this._muted === val) return;
    this._muted = val;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, val ? '1' : '0');
      } catch {
        // ignore storage errors in private browsing
      }
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(val ? 0.0001 : MASTER_GAIN, now, 0.015);
    }
    if (val) {
      this.previewPending = false;
      this.stopAllAmbient();
      this.releasePlayback();
    } else {
      this.unlock();
    }
    for (const cb of this.listeners) cb(this._muted);
  }

  public subscribe(cb: (muted: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Rotate NPC elevator music naturally on each new ride cycle (always starts with music). */
  public onNewCycle(): void {
    this.cycleCount += 1;
    this.loungeBar = 0;
    const slot = this.cycleCount % 5;
    if (slot === 0 || slot === 2) {
      this.theme = 'skyline_bossa';
    } else if (slot === 1 || slot === 3) {
      this.theme = 'lobby_lounge';
    } else {
      // ~20% of rides are calm chime-only rides so music feels like it "sometimes plays"
      this.theme = 'quiet_chimes';
    }
    if (this.theme === 'quiet_chimes') {
      this.stopLoungeLoop();
    } else if (this.activeAmbient !== 'silent') {
      this.startLoungeLoop();
      this.updateLoungeGain(this.activeAmbient);
    }
  }

  get supported() {
    return typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  /** Keep the chime pending if iOS waits for the motion prompt to close. */
  public testSound() {
    this.previewPending = true;
    this.muted = false;
    this.unlock();
  }

  private onRunning = () => {
    if (!this.running || this._muted) return;
    if (this.desiredAmbient !== this.activeAmbient) this.applyAmbient(this.desiredAmbient);
    if (this.previewPending) {
      this.previewPending = false;
      this.playArrivalChime();
    }
  };

  // Request media playback before creating the graph. On older iOS the
  // same synthesized mix can play through a media element instead.
  private preparePlayback() {
    if (this.playbackSession || this.mediaOutput) return;
    const session = (navigator as Navigator & { audioSession?: {type: string} }).audioSession;
    if (!session) return;
    try {
      this.previousCategory = session.type;
      session.type = 'playback';
      this.playbackSession = session;
    } catch { /* Try inline playback on the next gesture. */ }
  }

  private playInline(ctx: AudioContext) {
    if (this.playbackSession || !this.master || !ctx.createMediaStreamDestination ||
        !(/iPhone|iPad|iPod/.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))) return;
    try {
      if (!this.mediaOutput) {
        const node = ctx.createMediaStreamDestination();
        const audio = new Audio();
        audio.setAttribute('playsinline', '');
        audio.srcObject = node.stream;
        const master = this.master;
        let routed = false;
        // Leave the direct output intact until the browser actually plays.
        audio.onplaying = () => {
          if (!routed && !audio.paused) {
            master.disconnect(ctx.destination);
            routed = true;
          }
        };
        audio.onpause = audio.onerror = () => {
          if (routed) master.connect(ctx.destination);
          routed = false;
        };
        master.connect(node);
        this.mediaOutput = audio;
      }
      if (this.mediaOutput.paused) void this.mediaOutput.play().catch(() => {});
    } catch { /* Standard Web Audio is still connected. */ }
  }

  public releasePlayback() {
    this.previewPending = false;
    this.mediaOutput?.pause();
    if (this.playbackSession) {
      try { this.playbackSession.type = this.previousCategory; } catch { /* unsupported */ }
      this.playbackSession = undefined;
    }
  }

  /** Must run synchronously within the tap, before fullscreen or permission prompts. */
  public unlock(): void {
    if (this._muted || typeof window === 'undefined') return;
    this.preparePlayback();
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playInline(ctx);
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      void ctx.resume().then(this.onRunning).catch(() => {});
    } else this.onRunning();
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try { this.ctx = new AudioCtx(); } catch { return null; }
      this.ctx.onstatechange = this.onRunning;
      this.master = this.ctx.createGain();
      this.master.gain.value = this._muted ? 0.0001 : MASTER_GAIN;
      this.master.connect(this.ctx.destination);

      this.loungeBusGain = this.ctx.createGain();
      this.loungeBusGain.gain.value = 0.72;
      this.loungeBusGain.connect(this.master);
    }
    return this.ctx;
  }

  private out(): { ctx: AudioContext; dest: AudioNode } | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.master || ctx.state !== 'running') return null;
    return { ctx, dest: this.master };
  }

  private makeNoiseBuffer(ctx: AudioContext, durationSec: number, pink = false): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    if (!pink) {
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      return buffer;
    }
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.12;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  /** Clean, glassy tubular elevator chime ("DING!"). */
  private playBellNote(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    freq: number,
    volume: number,
    decaySec = 0.55,
  ): void {
    // Pure fundamental chime
    const fund = ctx.createOscillator();
    const fundGain = ctx.createGain();
    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq, start);
    fundGain.gain.setValueAtTime(0.0001, start);
    fundGain.gain.linearRampToValueAtTime(volume, start + 0.008);
    fundGain.gain.exponentialRampToValueAtTime(0.0001, start + decaySec);
    fund.connect(fundGain);
    fundGain.connect(dest);
    fund.start(start);
    fund.stop(start + decaySec + 0.04);

    // Gentle octave shimmer (gives the airy metallic lift-bell clarity)
    const oct = ctx.createOscillator();
    const octGain = ctx.createGain();
    oct.type = 'sine';
    oct.frequency.setValueAtTime(freq * 2, start);
    octGain.gain.setValueAtTime(0.0001, start);
    octGain.gain.linearRampToValueAtTime(volume * 0.24, start + 0.006);
    octGain.gain.exponentialRampToValueAtTime(0.0001, start + decaySec * 0.52);
    oct.connect(octGain);
    octGain.connect(dest);
    oct.start(start);
    oct.stop(start + decaySec * 0.56);

    // Crisp bell strike transient
    const strike = ctx.createOscillator();
    const strikeGain = ctx.createGain();
    strike.type = 'triangle';
    strike.frequency.setValueAtTime(freq * 3, start);
    strikeGain.gain.setValueAtTime(0.0001, start);
    strikeGain.gain.linearRampToValueAtTime(volume * 0.14, start + 0.003);
    strikeGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);
    strike.connect(strikeGain);
    strikeGain.connect(dest);
    strike.start(start);
    strike.stop(start + 0.13);
  }

  // ---------------------------------------------------------------------------
  // Ambient Soundscape State Machine (NPC Muzak + Quiet Cabin Breeze)
  // ---------------------------------------------------------------------------

  public setAmbient(mode: AmbientMode): void {
    this.desiredAmbient = mode;
    if (this._muted || typeof window === 'undefined') {
      this.stopAllAmbient();
      return;
    }
    if (mode === 'silent') {
      this.stopAllAmbient();
      return;
    }
    if (!this.ctx || this.ctx.state !== 'running') {
      return;
    }
    if (mode === this.activeAmbient) return;
    this.applyAmbient(mode);
  }

  private updateLoungeGain(mode: AmbientMode): void {
    if (!this.ctx || !this.loungeBusGain) return;
    const now = this.ctx.currentTime;
    // Soft in lobby, playful & clear inside the lift while riding, gently ducked when doors open
    const target =
      mode === 'riding'
        ? 0.95
        : mode === 'approaching'
          ? 0.78
          : mode === 'waiting'
            ? 0.7
            : mode === 'cabin_idle'
              ? 0.42
              : 0.0001;
    this.loungeBusGain.gain.cancelScheduledValues(now);
    this.loungeBusGain.gain.setTargetAtTime(target, now, 0.18);
  }

  private applyAmbient(mode: AmbientMode): void {
    if (mode === 'silent' || this._muted) {
      this.stopAllAmbient();
      return;
    }
    this.activeAmbient = mode;

    // NPC elevator Muzak plays across lobby, approaching, riding, and softly when doors open
    if (this.theme !== 'quiet_chimes') {
      this.startLoungeLoop();
      this.updateLoungeGain(mode);
    } else {
      this.stopLoungeLoop();
    }

    // Whisper-quiet airy cabin breeze inside the lift (no engine/vroom oscillators!)
    if (mode === 'riding' || mode === 'cabin_idle') {
      this.startCabinAir(mode === 'riding');
    } else {
      this.stopCabinAir();
    }
  }

  private stopAllAmbient(): void {
    this.activeAmbient = 'silent';
    this.stopLoungeLoop();
    this.stopCabinAir();
  }

  private startLoungeLoop(): void {
    if (this.loungeTimer !== null || typeof window === 'undefined') return;
    this.playLoungeBar();
    this.loungeTimer = window.setInterval(() => {
      if (this._muted || this.activeAmbient === 'silent' || this.theme === 'quiet_chimes') {
        this.stopLoungeLoop();
        return;
      }
      this.playLoungeBar();
    }, 1680);
  }

  private stopLoungeLoop(): void {
    if (this.loungeTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.loungeTimer);
      this.loungeTimer = null;
    }
  }

  private playLoungeBar(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.loungeBusGain || ctx.state !== 'running') return;
    const now = ctx.currentTime + 0.02;
    const dest = this.loungeBusGain;

    const bars = this.theme === 'lobby_lounge' ? THEME_LOBBY_LOUNGE : THEME_SKYLINE_BOSSA;
    const bar = bars[this.loungeBar % bars.length];
    this.loungeBar += 1;

    // Shared warm vintage Muzak lowpass filter
    const chordBus = ctx.createBiquadFilter();
    chordBus.type = 'lowpass';
    chordBus.frequency.setValueAtTime(1650, now);
    chordBus.Q.setValueAtTime(0.55, now);
    chordBus.connect(dest);

    // 1. Soft walking pizzicato bass
    [0, 0.84].forEach((offset, i) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(bar.bass[i], t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.048, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.56);
      osc.connect(gain);
      gain.connect(chordBus);
      osc.start(t);
      osc.stop(t + 0.6);
    });

    // 2. Warm Rhodes chord stabs (classic bossa comping rhythm)
    [0.0, 0.63].forEach((offset, stabIdx) => {
      const t = now + offset;
      const dur = stabIdx === 0 ? 0.55 : 0.72;
      bar.chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.011, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gain);
        gain.connect(chordBus);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      });
    });

    // 3. Quirky NPC vibraphone / celesta melody on top
    bar.melody.forEach(([offset, freq, dur]) => {
      const t = now + offset;
      const vibe = ctx.createOscillator();
      const vibeGain = ctx.createGain();
      vibe.type = 'sine';
      vibe.frequency.setValueAtTime(freq, t);
      vibeGain.gain.setValueAtTime(0.0001, t);
      vibeGain.gain.linearRampToValueAtTime(0.03, t + 0.012);
      vibeGain.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.28);
      vibe.connect(vibeGain);
      vibeGain.connect(dest);
      vibe.start(t);
      vibe.stop(t + dur + 0.32);

      // Gentle bell sparkle overtone for vibraphone character
      const over = ctx.createOscillator();
      const overGain = ctx.createGain();
      over.type = 'sine';
      over.frequency.setValueAtTime(freq * 2, t);
      overGain.gain.setValueAtTime(0.0001, t);
      overGain.gain.linearRampToValueAtTime(0.006, t + 0.008);
      overGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      over.connect(overGain);
      overGain.connect(dest);
      over.start(t);
      over.stop(t + 0.2);
    });

    // 4. Tiny light bossa rim-click + brushed shaker
    const shakerBuf = this.makeNoiseBuffer(ctx, 0.035, false);
    [0, 0.42, 0.84, 1.26].forEach((offset, beat) => {
      const t = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = shakerBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(5800, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(beat % 2 === 0 ? 0.0065 : 0.004, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      src.start(t);
      src.stop(t + 0.04);
    });
  }

  /** Ultra-gentle high-filtered air bed (pure ventilation/shaft air, zero low-frequency engine). */
  private startCabinAir(isRiding: boolean): void {
    if (this.cabinAirBed) return;
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, 2.0, true);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isRiding ? 680 : 520, now);
    filter.Q.setValueAtTime(0.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(isRiding ? 0.018 : 0.009, now + 0.4);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now);

    this.cabinAirBed = {
      stop: (fadeSec = 0.25) => {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fadeSec / 4));
        src.stop(t + fadeSec + 0.06);
      },
    };
  }

  private stopCabinAir(): void {
    if (!this.cabinAirBed) return;
    this.cabinAirBed.stop(0.25);
    this.cabinAirBed = null;
  }

  // ---------------------------------------------------------------------------
  // Iconic Lift Bells & Foley SFX
  // ---------------------------------------------------------------------------

  public playButtonClick(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Crisp backlit lift button "pip-click" (zero rumble)
    this.playBellNote(ctx, dest, now, 1174.66, 0.055, 0.075);

    const noise = ctx.createBufferSource();
    noise.buffer = this.makeNoiseBuffer(ctx, 0.012, false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200, now);
    bp.Q.setValueAtTime(1.6, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.045, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(dest);
    noise.start(now);
    noise.stop(now + 0.015);
  }

  /** Classic bright elevator "ding-ding!" arrival bell (mid-ride stops). */
  public playArrivalChime(): void {
    const nowMs = Date.now();
    if (nowMs - this.lastArrivalAt < 400) return;
    this.lastArrivalAt = nowMs;

    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Clear, resonant two-tone lift bell (B5 -> G5)
    this.playBellNote(ctx, dest, now, 987.77, 0.14, 0.72);
    this.playBellNote(ctx, dest, now + 0.22, 783.99, 0.13, 0.85);
  }

  /** Crisp triple lift chime ("ding! ding! ding!") when the lift arrives at your lobby floor. */
  public playLiftDingDing(): void {
    const nowMs = Date.now();
    if (nowMs - this.lastDingAt < 500) return;
    this.lastDingAt = nowMs;

    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Bright unmistakable triple-ding: E6 -> B5 -> E6
    this.playBellNote(ctx, dest, now, 1318.51, 0.12, 0.45);
    this.playBellNote(ctx, dest, now + 0.19, 987.77, 0.115, 0.48);
    this.playBellNote(ctx, dest, now + 0.38, 1318.51, 0.135, 0.78);
  }

  /** Floor-passing lift indicator bell ("ding!" on each floor going down). */
  public playFloorPassTick(floor: number): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;
    const clamped = Math.max(1, Math.min(12, floor));
    // Gentle glassy chime around A5 -> C6 stepping downward with floor
    const freq = 880 + clamped * 18;
    this.playBellNote(ctx, dest, now, freq, 0.085, 0.38);
  }

  /** Whisper-quiet airy lift door glide (zero motor drone). */
  public playDoorSlide(opening = true): void {
    const nowMs = Date.now();
    if (nowMs - this.lastDoorAt < 350) return;
    this.lastDoorAt = nowMs;

    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    if (opening) {
      // Crisp mechanical track click
      const click = ctx.createOscillator();
      const cGain = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(1400, now);
      click.frequency.exponentialRampToValueAtTime(600, now + 0.018);
      cGain.gain.setValueAtTime(0.035, now);
      cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
      click.connect(cGain);
      cGain.connect(dest);
      click.start(now);
      click.stop(now + 0.025);

      // Gentle airy door opening whisper (500 -> 750 Hz)
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(ctx, 0.45, true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(500, now);
      bp.frequency.exponentialRampToValueAtTime(750, now + 0.42);
      bp.Q.setValueAtTime(1.5, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + 0.46);
    } else {
      // Polite lift door-closing double chime (E6 -> C6)
      this.playBellNote(ctx, dest, now, 1318.51, 0.055, 0.16);
      this.playBellNote(ctx, dest, now + 0.13, 1046.5, 0.055, 0.18);

      // Gentle airy door closing glide (680 -> 420 Hz)
      const slideStart = now + 0.08;
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(ctx, 0.45, true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(680, slideStart);
      bp.frequency.exponentialRampToValueAtTime(420, slideStart + 0.42);
      bp.Q.setValueAtTime(1.5, slideStart);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, slideStart);
      gain.gain.linearRampToValueAtTime(0.052, slideStart + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, slideStart + 0.44);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      src.start(slideStart);
      src.stop(slideStart + 0.46);

      // Tiny soft latch click when doors meet
      const latchT = slideStart + 0.4;
      const latch = ctx.createOscillator();
      const lGain = ctx.createGain();
      latch.type = 'triangle';
      latch.frequency.setValueAtTime(920, latchT);
      latch.frequency.exponentialRampToValueAtTime(420, latchT + 0.02);
      lGain.gain.setValueAtTime(0.028, latchT);
      lGain.gain.exponentialRampToValueAtTime(0.0001, latchT + 0.025);
      latch.connect(lGain);
      lGain.connect(dest);
      latch.start(latchT);
      latch.stop(latchT + 0.03);
    }
  }

  /** Muffled passing-lift shaft chime + subtle airy draft (zero car engine rumble!). */
  public playPassByWhoosh(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Quiet low-passed distant "ding-dong" of another lift gliding past
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.setValueAtTime(950, now);
    muffle.connect(dest);
    this.playBellNote(ctx, muffle, now + 0.08, 783.99, 0.045, 0.36);
    this.playBellNote(ctx, muffle, now + 0.24, 659.25, 0.04, 0.4);

    // Subtle high airy shaft draft (600 -> 950 -> 500 Hz)
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, 0.55, true);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(600, now);
    bp.frequency.exponentialRampToValueAtTime(950, now + 0.26);
    bp.frequency.exponentialRampToValueAtTime(500, now + 0.52);
    bp.Q.setValueAtTime(1.1, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.045, now + 0.24);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.54);
    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(dest);
    src.start(now);
    src.stop(now + 0.56);
  }

  public playSpotConfirm(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Ascending 3-note bell chime (C6 -> E6 -> G6)
    [1046.5, 1318.51, 1567.98].forEach((freq, i) => {
      this.playBellNote(ctx, dest, now + i * 0.06, freq, 0.068, 0.32);
    });
  }

  public playSoftShiftCue(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Gentle two-note lift bell cue (D6 -> A5)
    this.playBellNote(ctx, dest, now, 1174.66, 0.055, 0.24);
    this.playBellNote(ctx, dest, now + 0.1, 880.0, 0.052, 0.28);
  }

  public playDebriefChime(goodScore = true): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Bright resolving arrival chord (ground floor lobby!)
    const notes = goodScore
      ? [783.99, 987.77, 1174.66, 1567.98]
      : [659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playBellNote(ctx, dest, now + i * 0.09, freq, 0.085, 0.95);
    });
  }
}

export const soundEngine = new SoundEngine();
