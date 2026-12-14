import { Injectable } from '@angular/core';

export type RideSoundType =
  | 'matchFound'
  | 'bookClick'
  | 'rideRequest'
  | 'rideConfirm'
  | 'driverArrived'
  | 'rideStart'
  | 'rideCancel'
  | 'sosAlarm';

@Injectable({ providedIn: 'root' })
export class SoundService {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private beep(
    freq: number,
    durationSec: number,
    delaySec = 0,
    type: OscillatorType = 'sine',
    gainVal = 0.24
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private speak(phrase: string): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(phrase);
      utter.rate = 1.02;
      utter.pitch = 1.05;
      utter.volume = 1;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech restriction if browser blocks autoplay
    }
  }

  play(type: RideSoundType): void {
    switch (type) {
      case 'matchFound':
        this.beep(587.33, 0.16, 0, 'sine', 0.22);
        this.beep(880, 0.24, 0.14, 'sine', 0.26);
        break;

      case 'bookClick':
        this.beep(523.25, 0.12, 0, 'triangle', 0.22);
        this.beep(659.25, 0.16, 0.1, 'triangle', 0.24);
        break;

      case 'rideRequest':
        this.beep(784, 0.16, 0, 'sine', 0.28);
        this.beep(987.77, 0.16, 0.18, 'sine', 0.28);
        this.beep(1174.66, 0.24, 0.36, 'sine', 0.3);
        setTimeout(() => this.speak('Ride request'), 240);
        break;

      case 'rideConfirm':
        this.beep(523.25, 0.14, 0, 'sine', 0.24);
        this.beep(659.25, 0.14, 0.13, 'sine', 0.24);
        this.beep(1046.5, 0.26, 0.26, 'sine', 0.28);
        setTimeout(() => this.speak('Ride confirm'), 220);
        break;

      case 'driverArrived':
        this.beep(880, 0.18, 0, 'sine', 0.26);
        this.beep(880, 0.22, 0.22, 'sine', 0.26);
        setTimeout(() => this.speak('Driver arrived'), 220);
        break;

      case 'rideStart':
        this.beep(440, 0.14, 0, 'triangle', 0.24);
        this.beep(659.25, 0.14, 0.14, 'triangle', 0.24);
        this.beep(880, 0.24, 0.28, 'triangle', 0.28);
        setTimeout(() => this.speak('Ride start'), 220);
        break;

      case 'rideCancel':
        this.beep(493.88, 0.2, 0, 'sawtooth', 0.18);
        this.beep(369.99, 0.3, 0.2, 'sawtooth', 0.18);
        setTimeout(() => this.speak('Ride cancel'), 220);
        break;

      case 'sosAlarm':
        for (let i = 0; i < 4; i++) {
          const offset = i * 0.45;
          this.beep(960, 0.2, offset, 'sawtooth', 0.36);
          this.beep(720, 0.2, offset + 0.21, 'sawtooth', 0.36);
        }
        setTimeout(() => this.speak('Emergency SOS Alert'), 400);
        break;
    }
  }
}