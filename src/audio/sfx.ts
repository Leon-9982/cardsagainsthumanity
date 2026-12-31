import { loadSoundMuted, saveSoundMuted } from '../game/storage';

class SoundEffects {
  private ctx: AudioContext | null = null;
  private muted = loadSoundMuted();
  private unlocked = false;

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    saveSoundMuted(this.muted);
    return this.muted;
  }

  unlock(): void {
    if (this.unlocked && this.ctx?.state === 'running') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.unlocked = true;
    } catch {
      // Audio unavailable.
    }
  }

  private playTone(
    freq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.08,
    delaySec = 0,
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private playNoiseSnap(durationSec: number, filterFreq: number, gainPeak = 0.05): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    const sampleCount = Math.floor(this.ctx.sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(now);
  }

  playCardSelect(): void {
    this.playNoiseSnap(0.045, 2200, 0.05);
    this.playTone(520, 620, 0.05, 'sine', 0.04);
  }

  playCardSubmit(): void {
    this.playNoiseSnap(0.08, 1200, 0.08);
    this.playTone(260, 140, 0.11, 'triangle', 0.07);
  }

  playCardFlip(): void {
    this.playNoiseSnap(0.07, 2600, 0.07);
    this.playTone(360, 640, 0.08, 'triangle', 0.04);
  }

  playWinner(): void {
    this.playTone(523.25, 523.25, 0.16, 'triangle', 0.08, 0);
    this.playTone(659.25, 659.25, 0.16, 'triangle', 0.08, 0.09);
    this.playTone(783.99, 783.99, 0.28, 'triangle', 0.09, 0.18);
  }

  playCzarReady(): void {
    this.playTone(440, 440, 0.14, 'triangle', 0.06, 0);
    this.playTone(587.33, 587.33, 0.22, 'triangle', 0.07, 0.11);
  }

  playReaction(): void {
    this.playTone(660, 880, 0.06, 'sine', 0.03);
  }

  playTick(): void {
    this.playTone(900, 700, 0.035, 'square', 0.02);
  }
}

export const sfx = new SoundEffects();
