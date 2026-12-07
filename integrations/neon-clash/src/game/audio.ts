export type SfxId = "swing" | "hit" | "heavy" | "block" | "special" | "throw" | "ko" | "ui" | "win" | "lose" | "jump";

const MUTE_KEY = "neon-clash.muted";
const BASS = [55, 55, 65.41, 55, 82.41, 73.42, 65.41, 49];

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

/** Fully synthesized audio: no downloads, no autoplay errors, persistent mute. */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private nextBeat = 0;
  private beat = 0;
  private fightMusic = false;
  private disposed = false;
  muted = readMuted();

  private readonly unlock = () => {
    this.ensureCtx();
    this.detachUnlock();
  };

  constructor() {
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  private detachUnlock(): void {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
  }

  private ensureCtx(): AudioContext | null {
    if (this.disposed) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.42;
        this.master.connect(this.ctx.destination);
      } catch { return null; }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try { localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0"); } catch { /* session-only fallback */ }
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.42;
    return this.muted;
  }

  setFightMusic(active: boolean): void {
    this.fightMusic = active;
    if (this.ctx) this.nextBeat = this.ctx.currentTime + 0.04;
  }

  updateMusic(intensity: number): void {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (this.nextBeat < now - 0.5) this.nextBeat = now;
    while (this.nextBeat < now + 0.08) {
      const step = this.beat++ % 8;
      const duration = this.fightMusic ? 0.19 : 0.32;
      if (step % 2 === 0) this.tone(BASS[step], BASS[step] * 0.72, duration, this.fightMusic ? 0.055 : 0.025, "sawtooth", this.nextBeat);
      if (this.fightMusic && (step === 0 || step === 4)) this.tone(92, 42, 0.13, 0.12 + intensity * 0.03, "sine", this.nextBeat);
      if (this.fightMusic && intensity > 0.55 && step % 2 === 1) this.tone(440 + step * 35, 260, 0.045, 0.025, "square", this.nextBeat);
      this.nextBeat += this.fightMusic ? 0.21 : 0.38;
    }
  }

  private tone(f0: number, f1: number, duration: number, gain: number, type: OscillatorType, at?: number): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master || this.muted) return;
    const t = at ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + duration);
    env.gain.setValueAtTime(Math.max(0.001, gain), t);
    env.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  sfx(id: SfxId): void {
    if (this.muted || this.disposed) return;
    const specs: Record<SfxId, [number, number, number, number, OscillatorType]> = {
      swing: [280, 110, 0.07, 0.07, "triangle"],
      hit: [170, 55, 0.12, 0.26, "square"],
      heavy: [130, 34, 0.22, 0.34, "sawtooth"],
      block: [840, 240, 0.1, 0.13, "square"],
      special: [120, 980, 0.38, 0.22, "sawtooth"],
      throw: [100, 42, 0.25, 0.3, "triangle"],
      ko: [180, 28, 0.75, 0.32, "sawtooth"],
      ui: [480, 680, 0.07, 0.1, "sine"],
      win: [523, 1046, 0.55, 0.19, "triangle"],
      lose: [220, 55, 0.6, 0.2, "sawtooth"],
      jump: [180, 350, 0.1, 0.07, "sine"],
    };
    this.tone(...specs[id]);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachUnlock();
    this.master?.disconnect();
    this.master = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") void ctx.close();
  }
}
