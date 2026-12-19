// Synthwave & Arcade Street Racing Procedural WebAudio Engine
// Auto-mutes on user mute, Poki ad breaks, and tab blur.

class RacingAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.userMuted = false;
    this.adMuted = false;
    this.tabHidden = false;
    this.beatTimer = null;
    this.step = 0;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.tabHidden = document.hidden;
        this._syncGain();
      });
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.isMuted() ? 0 : 0.65;
      this.master.connect(this.ctx.destination);
      this._startBeat();
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.isMuted()) {
      this.ctx.resume().catch(() => {});
    }
    this._syncGain();
  }

  isMuted() {
    return this.userMuted || this.adMuted || this.tabHidden;
  }

  setUserMuted(m) {
    this.userMuted = Boolean(m);
    this._syncGain();
  }

  setAdMuted(m) {
    this.adMuted = Boolean(m);
    this._syncGain();
  }

  _syncGain() {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.isMuted() ? 0 : 0.65, now, 0.015);
  }

  _tone(f1, f2, dur, type = 'sine', vol = 0.22, delay = 0) {
    if (!this.ctx || this.isMuted()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(22, f1), t0);
    if (f2 !== f1) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(22, f2), t0 + dur);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _startBeat() {
    if (this.beatTimer) return;
    const bassline = [110, 110, 130.81, 146.83, 164.81, 146.83, 130.81, 98.0];
    const arp = [440, 523.25, 659.25, 523.25];
    this.beatTimer = setInterval(() => {
      if (!this.ctx || this.isMuted() || this.ctx.state !== 'running') return;
      const b = bassline[this.step % bassline.length];
      this._tone(b, b * 0.98, 0.14, 'sawtooth', 0.036);
      if (this.step % 2 === 1) {
        const a = arp[(this.step >> 1) % arp.length];
        this._tone(a, a * 1.005, 0.1, 'triangle', 0.032);
      }
      this.step++;
    }, 210);
  }

  countdownBeep(go = false) {
    if (go) {
      this._tone(880, 1046.5, 0.28, 'triangle', 0.3);
      this._tone(440, 523.25, 0.28, 'sawtooth', 0.16);
    } else {
      this._tone(440, 440, 0.13, 'triangle', 0.24);
    }
  }

  nitroBoost() {
    this._tone(160, 640, 0.24, 'sawtooth', 0.24);
    this._tone(320, 920, 0.2, 'triangle', 0.18, 0.03);
  }

  rampJump() {
    this._tone(210, 740, 0.26, 'sine', 0.26);
    this._tone(350, 980, 0.22, 'triangle', 0.18, 0.04);
  }

  landThud() {
    this._tone(140, 48, 0.14, 'sine', 0.26);
  }

  bumperHit() {
    this._tone(220, 540, 0.13, 'sine', 0.26);
    this._tone(330, 190, 0.12, 'triangle', 0.18, 0.03);
  }

  oilSlip() {
    this._tone(520, 180, 0.22, 'sawtooth', 0.18);
    this._tone(240, 460, 0.16, 'sine', 0.16, 0.08);
  }

  checkpoint() {
    this._tone(587.33, 587.33, 0.08, 'triangle', 0.22);
    this._tone(880, 880, 0.16, 'sine', 0.24, 0.055);
  }

  coin() {
    this._tone(783.99, 1174.66, 0.12, 'sine', 0.2);
  }

  horn() {
    this._tone(392, 392, 0.1, 'sawtooth', 0.18);
    this._tone(493.88, 493.88, 0.14, 'sawtooth', 0.18, 0.07);
  }

  placeObject() {
    this._tone(420, 680, 0.07, 'triangle', 0.18);
  }

  deleteObject() {
    this._tone(340, 190, 0.08, 'sine', 0.16);
  }

  winFanfare() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((n, i) => {
      this._tone(n, n * 1.01, 0.2, 'triangle', 0.26, i * 0.075);
      this._tone(n * 0.5, n * 0.5, 0.2, 'sawtooth', 0.11, i * 0.075);
    });
  }

  uiClick() {
    this._tone(540, 720, 0.05, 'sine', 0.15);
  }
}

export const sound = new RacingAudio();
