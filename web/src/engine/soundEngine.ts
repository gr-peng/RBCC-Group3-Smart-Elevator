/**
 * Procedural Web Audio API elevator soundscape & foley engine.
 * Includes:
 * - Warm bossa-nova / electric-piano waiting music loop (`waiting` / `approaching`)
 * - Approaching shaft cable hum (`approaching`)
 * - Continuous traction motor + shaft air whoosh (`riding` / going down)
 * - Subtle cabin ventilation bed (`cabin_idle`)
 * - Tactile button clicks, metallic ding-dong arrival bell, pneumatic door open/close
 *   hydraulics, floor-pass blips, full-car Doppler pass-by whoosh, ring confirm chord,
 *   soft shift cue, and ground-floor debrief chord.
 */

export type AmbientMode = 'silent' | 'waiting' | 'approaching' | 'riding' | 'cabin_idle';

const STORAGE_KEY = 'sm.sound.muted';
const MASTER_GAIN = 0.85;

interface ActiveBed {
  stop: (fadeSec?: number, decelPitch?: boolean) => void;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private _muted = false;
  private listeners = new Set<(muted: boolean) => void>();

  private desiredAmbient: AmbientMode = 'silent';
  private activeAmbient: AmbientMode = 'silent';

  private loungeTimer: number | null = null;
  private loungeBar = 0;
  private motorBed: ActiveBed | null = null;
  private approachBed: ActiveBed | null = null;
  private ventBed: ActiveBed | null = null;

  private lastArrivalAt = 0;
  private lastDoorAt = 0;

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
      this.stopAllAmbient();
    } else {
      this.unlock();
      this.applyAmbient(this.desiredAmbient);
    }
    for (const cb of this.listeners) cb(this._muted);
  }

  public subscribe(cb: (muted: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Creates/resumes the AudioContext on a user gesture and starts any pending ambient bed. */
  public unlock(): void {
    if (this._muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (!this._muted && this.desiredAmbient !== this.activeAmbient) {
            this.applyAmbient(this.desiredAmbient);
          }
        })
        .catch(() => {});
    } else if (this.desiredAmbient !== this.activeAmbient) {
      this.applyAmbient(this.desiredAmbient);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._muted ? 0.0001 : MASTER_GAIN;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private out(): { ctx: AudioContext; dest: AudioNode } | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.master || ctx.state === 'suspended') return null;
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

  // ---------------------------------------------------------------------------
  // Ambient Soundscape State Machine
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
    if (!this.ctx || this.ctx.state === 'suspended') {
      // Wait for user gesture unlock(); keep desiredAmbient so unlock() starts it right away.
      return;
    }
    if (mode === this.activeAmbient) return;
    this.applyAmbient(mode);
  }

  private applyAmbient(mode: AmbientMode): void {
    if (mode === 'silent' || this._muted) {
      this.stopAllAmbient();
      return;
    }
    const prev = this.activeAmbient;
    this.activeAmbient = mode;

    // Waiting lounge music runs in both `waiting` and `approaching`
    if (mode === 'waiting' || mode === 'approaching') {
      this.startLoungeLoop();
    } else {
      this.stopLoungeLoop();
    }

    // Approaching shaft cable hum runs only in `approaching`
    if (mode === 'approaching') {
      this.startApproachHum();
    } else {
      this.stopApproachHum();
    }

    // Going-down traction motor + shaft air runs only in `riding`
    if (mode === 'riding') {
      this.startRidingMotor();
    } else if (prev === 'riding') {
      this.stopRidingMotor(true);
    } else {
      this.stopRidingMotor(false);
    }

    // Cabin ventilation hum runs in `cabin_idle`
    if (mode === 'cabin_idle') {
      this.startVentHum();
    } else {
      this.stopVentHum();
    }
  }

  private stopAllAmbient(): void {
    const wasRiding = this.activeAmbient === 'riding';
    this.activeAmbient = 'silent';
    this.stopLoungeLoop();
    this.stopApproachHum();
    this.stopRidingMotor(wasRiding);
    this.stopVentHum();
  }

  private startLoungeLoop(): void {
    if (this.loungeTimer !== null || typeof window === 'undefined') return;
    this.playLoungeBar();
    this.loungeTimer = window.setInterval(() => {
      if (this._muted || (this.activeAmbient !== 'waiting' && this.activeAmbient !== 'approaching')) {
        this.stopLoungeLoop();
        return;
      }
      this.playLoungeBar();
    }, 1600);
  }

  private stopLoungeLoop(): void {
    if (this.loungeTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.loungeTimer);
      this.loungeTimer = null;
    }
  }

  private playLoungeBar(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime + 0.02;

    // Warm 4-bar bossa-nova jazz progression: Cmaj7 -> Am7 -> Dm9 -> G13
    const chords: number[][] = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [293.66, 349.23, 440.0, 523.25], // Dm7 (warm voicings)
      [196.0, 246.94, 349.23, 440.0],  // G13-ish
    ];
    const bassNotes = [130.81, 110.0, 146.83, 98.0];
    const idx = this.loungeBar % chords.length;
    const chord = chords[idx];
    const bass = bassNotes[idx];
    this.loungeBar += 1;

    // Shared warm electric-piano lowpass bus
    const bus = ctx.createBiquadFilter();
    bus.type = 'lowpass';
    bus.frequency.setValueAtTime(1400, now);
    bus.Q.setValueAtTime(0.6, now);
    bus.connect(dest);

    // Soft electric-piano bass pulse (beats 1 and 2.5)
    [0, 0.8].forEach((offset, i) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? bass : bass * 1.5, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.042, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(t);
      osc.stop(t + 0.65);
    });

    // Gentle arpeggiated Rhodes-like chord notes (syncopated bossa feel)
    const offsets = [0, 0.24, 0.56, 1.02];
    chord.forEach((freq, n) => {
      const t = now + offsets[n];
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();
      oscA.type = 'sine';
      oscB.type = 'triangle';
      oscA.frequency.setValueAtTime(freq, t);
      oscB.frequency.setValueAtTime(freq * 2, t);
      const bGain = ctx.createGain();
      bGain.gain.value = 0.14;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.026, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.88);
      oscA.connect(gain);
      oscB.connect(bGain);
      bGain.connect(gain);
      gain.connect(bus);
      oscA.start(t);
      oscB.start(t);
      oscA.stop(t + 0.92);
      oscB.stop(t + 0.92);
    });

    // Tiny brushed shaker ticks for light lobby rhythm
    const shakerBuf = this.makeNoiseBuffer(ctx, 0.045, false);
    [0, 0.4, 0.8, 1.2].forEach((offset, beat) => {
      const t = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = shakerBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(5200, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(beat % 2 === 0 ? 0.007 : 0.0045, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      src.start(t);
      src.stop(t + 0.045);
    });
  }

  private startApproachHum(): void {
    if (this.approachBed) return;
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(55, now);
    osc.frequency.linearRampToValueAtTime(92, now + 2.4);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(190, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.042, now + 0.6);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(dest);
    osc.start(now);

    this.approachBed = {
      stop: (fadeSec = 0.25) => {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fadeSec / 4));
        osc.stop(t + fadeSec + 0.05);
      },
    };
  }

  private stopApproachHum(): void {
    if (!this.approachBed) return;
    this.approachBed.stop(0.25);
    this.approachBed = null;
  }

  private startRidingMotor(): void {
    if (this.motorBed) return;
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Traction motor oscillator pair
    const motorGain = ctx.createGain();
    motorGain.gain.setValueAtTime(0.0001, now);
    motorGain.gain.linearRampToValueAtTime(0.058, now + 0.35);

    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.setValueAtTime(240, now);
    motorFilter.Q.setValueAtTime(1.1, now);

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(68, now);
    oscMain.frequency.linearRampToValueAtTime(82, now + 0.45);
    oscMain.frequency.linearRampToValueAtTime(76, now + 1.2);

    const oscHarm = ctx.createOscillator();
    oscHarm.type = 'triangle';
    oscHarm.frequency.setValueAtTime(136, now);
    oscHarm.frequency.linearRampToValueAtTime(164, now + 0.45);
    oscHarm.frequency.linearRampToValueAtTime(152, now + 1.2);

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.24;

    oscMain.connect(motorFilter);
    oscHarm.connect(harmGain);
    harmGain.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(dest);

    // Shaft air whoosh noise with subtle breathing LFO
    const airBuf = this.makeNoiseBuffer(ctx, 2.0, true);
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = airBuf;
    airSrc.loop = true;

    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.setValueAtTime(280, now);
    airFilter.Q.setValueAtTime(0.9, now);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.6, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 38;
    lfo.connect(lfoGain);
    lfoGain.connect(airFilter.frequency);

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(0.052, now + 0.45);

    airSrc.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(dest);

    oscMain.start(now);
    oscHarm.start(now);
    airSrc.start(now);
    lfo.start(now);

    this.motorBed = {
      stop: (fadeSec = 0.35, decelPitch = true) => {
        const t = ctx.currentTime;
        if (decelPitch) {
          oscMain.frequency.cancelScheduledValues(t);
          oscMain.frequency.setValueAtTime(oscMain.frequency.value, t);
          oscMain.frequency.exponentialRampToValueAtTime(44, t + fadeSec);
          oscHarm.frequency.cancelScheduledValues(t);
          oscHarm.frequency.setValueAtTime(oscHarm.frequency.value, t);
          oscHarm.frequency.exponentialRampToValueAtTime(88, t + fadeSec);
        }
        motorGain.gain.cancelScheduledValues(t);
        motorGain.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fadeSec / 3.5));
        airGain.gain.cancelScheduledValues(t);
        airGain.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fadeSec / 3.5));
        const end = t + fadeSec + 0.1;
        oscMain.stop(end);
        oscHarm.stop(end);
        airSrc.stop(end);
        lfo.stop(end);
      },
    };
  }

  private stopRidingMotor(decelPitch = true): void {
    if (!this.motorBed) return;
    this.motorBed.stop(0.35, decelPitch);
    this.motorBed = null;
  }

  private startVentHum(): void {
    if (this.ventBed) return;
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, 2.0, true);
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(180, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.022, now + 0.35);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(dest);
    src.start(now);

    this.ventBed = {
      stop: (fadeSec = 0.25) => {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fadeSec / 4));
        src.stop(t + fadeSec + 0.05);
      },
    };
  }

  private stopVentHum(): void {
    if (!this.ventBed) return;
    this.ventBed.stop(0.25);
    this.ventBed = null;
  }

  // ---------------------------------------------------------------------------
  // One-Shot Elevator SFX (backward-compatible method signatures)
  // ---------------------------------------------------------------------------

  public playButtonClick(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Tactile plastic switch pop
    const noise = ctx.createBufferSource();
    noise.buffer = this.makeNoiseBuffer(ctx, 0.018, false);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2200, now);
    hp.Q.setValueAtTime(1.4, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.08, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(dest);
    noise.start(now);
    noise.stop(now + 0.02);

    // Crisp backlit button tone
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.045);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playArrivalChime(): void {
    const nowMs = Date.now();
    if (nowMs - this.lastArrivalAt < 400) return;
    this.lastArrivalAt = nowMs;

    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Iconic two-tone elevator ding-dong (G5 -> E5) with metallic bell overtone
    [783.99, 659.25].forEach((freq, idx) => {
      const start = now + idx * 0.24;
      const fund = ctx.createOscillator();
      const fundGain = ctx.createGain();
      fund.type = 'sine';
      fund.frequency.setValueAtTime(freq, start);
      fundGain.gain.setValueAtTime(0.0001, start);
      fundGain.gain.linearRampToValueAtTime(0.13, start + 0.012);
      fundGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      fund.connect(fundGain);
      fundGain.connect(dest);
      fund.start(start);
      fund.stop(start + 0.94);

      const bell = ctx.createOscillator();
      const bellGain = ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(freq * 2.76, start);
      bellGain.gain.setValueAtTime(0.0001, start);
      bellGain.gain.linearRampToValueAtTime(0.028, start + 0.008);
      bellGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      bell.connect(bellGain);
      bellGain.connect(dest);
      bell.start(start);
      bell.stop(start + 0.45);
    });
  }

  public playDoorSlide(opening = true): void {
    const nowMs = Date.now();
    if (nowMs - this.lastDoorAt < 350) return;
    this.lastDoorAt = nowMs;

    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    if (opening) {
      // Subtle mechanical latch click
      const latch = ctx.createOscillator();
      const lGain = ctx.createGain();
      latch.type = 'square';
      latch.frequency.setValueAtTime(190, now);
      latch.frequency.exponentialRampToValueAtTime(70, now + 0.035);
      lGain.gain.setValueAtTime(0.03, now);
      lGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      latch.connect(lGain);
      lGain.connect(dest);
      latch.start(now);
      latch.stop(now + 0.045);

      // Upward-sweeping pneumatic door slide
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(ctx, 0.62, true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(220, now);
      bp.frequency.exponentialRampToValueAtTime(480, now + 0.56);
      bp.Q.setValueAtTime(1.4, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + 0.64);

      // Soft door motor purr
      const motor = ctx.createOscillator();
      const mGain = ctx.createGain();
      motor.type = 'sine';
      motor.frequency.setValueAtTime(110, now);
      mGain.gain.setValueAtTime(0.0001, now);
      mGain.gain.linearRampToValueAtTime(0.025, now + 0.08);
      mGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.54);
      motor.connect(mGain);
      mGain.connect(dest);
      motor.start(now);
      motor.stop(now + 0.58);
    } else {
      // Quiet double door-closing warning pip
      [0, 0.14].forEach((offset) => {
        const t = now + offset;
        const pip = ctx.createOscillator();
        const pGain = ctx.createGain();
        pip.type = 'sine';
        pip.frequency.setValueAtTime(880, t);
        pGain.gain.setValueAtTime(0.0001, t);
        pGain.gain.linearRampToValueAtTime(0.032, t + 0.01);
        pGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
        pip.connect(pGain);
        pGain.connect(dest);
        pip.start(t);
        pip.stop(t + 0.1);
      });

      // Downward-sweeping hydraulic slide
      const slideStart = now + 0.08;
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(ctx, 0.65, true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(460, slideStart);
      bp.frequency.exponentialRampToValueAtTime(200, slideStart + 0.6);
      bp.Q.setValueAtTime(1.5, slideStart);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, slideStart);
      gain.gain.linearRampToValueAtTime(0.11, slideStart + 0.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, slideStart + 0.64);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      src.start(slideStart);
      src.stop(slideStart + 0.66);

      // Gentle magnetic seal thud at the end
      const sealT = slideStart + 0.56;
      const thud = ctx.createOscillator();
      const tGain = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(75, sealT);
      thud.frequency.exponentialRampToValueAtTime(42, sealT + 0.09);
      tGain.gain.setValueAtTime(0.075, sealT);
      tGain.gain.exponentialRampToValueAtTime(0.0001, sealT + 0.11);
      thud.connect(tGain);
      tGain.connect(dest);
      thud.start(sealT);
      thud.stop(sealT + 0.13);
    }
  }

  public playFloorPassTick(floor: number): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;
    const freq = 420 + Math.max(1, Math.min(12, floor)) * 24;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.048, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  public playPassByWhoosh(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Doppler shaft rush
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, 0.85, true);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(160, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.36);
    bp.frequency.exponentialRampToValueAtTime(140, now + 0.82);
    bp.Q.setValueAtTime(1.2, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.16, now + 0.34);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.84);
    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(dest);
    src.start(now);
    src.stop(now + 0.86);

    // Subtle low rumble Doppler sweep
    const rumble = ctx.createOscillator();
    const rGain = ctx.createGain();
    rumble.type = 'sine';
    rumble.frequency.setValueAtTime(90, now);
    rumble.frequency.linearRampToValueAtTime(125, now + 0.35);
    rumble.frequency.exponentialRampToValueAtTime(55, now + 0.82);
    rGain.gain.setValueAtTime(0.001, now);
    rGain.gain.linearRampToValueAtTime(0.06, now + 0.32);
    rGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);
    rumble.connect(rGain);
    rGain.connect(dest);
    rumble.start(now);
    rumble.stop(now + 0.85);
  }

  public playSpotConfirm(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Pleasant ascending 3-note chord arpeggio (C5 -> E5 -> G5)
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const start = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 0.35);
    });
  }

  public playSoftShiftCue(): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    // Gentle two-note marimba/wooden chime (D5 -> G5)
    [587.33, 783.99].forEach((freq, i) => {
      const start = now + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  public playDebriefChime(goodScore = true): void {
    const handle = this.out();
    if (!handle) return;
    const { ctx, dest } = handle;
    const now = ctx.currentTime;

    const notes = goodScore ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const start = now + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.05);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 1.1);
    });
  }
}

export const soundEngine = new SoundEngine();
