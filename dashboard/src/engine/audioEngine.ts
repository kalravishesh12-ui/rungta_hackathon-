/**
 * BHARAT-SHIELD v5.0 — Zero-Asset Procedural Web Audio Tactical Soundscape
 * Synthesizes radar pings, track locks, HEL thermal whine, VLS boosters, and alerts.
 */
class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = true; // Starts muted until explicit operator toggle or unlock ([M])

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (!mute) this.ensureContext();
  }

  isMuted(): boolean {
    return this.muted;
  }

  playTone(freqHz: number, durationSec: number, type: OscillatorType = "sine", gainVal = 0.04): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqHz, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationSec);
    } catch {
      // Ignore autoplay restrictions cleanly
    }
  }

  playTrackConfirmed(): void {
    this.playTone(980, 0.07, "triangle", 0.035);
  }

  playVlsLaunch(): void {
    this.playTone(220, 0.28, "sawtooth", 0.06);
  }

  playCiwsBurst(): void {
    this.playTone(140, 0.14, "square", 0.045);
  }

  playBreachWarning(): void {
    this.playTone(620, 0.16, "sawtooth", 0.055);
  }
}

export const audioEngine = new TacticalAudioEngine();
