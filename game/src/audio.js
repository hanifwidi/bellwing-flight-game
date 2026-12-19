// BELLWING sound: every note is synthesized, no audio files. The pilot plays
// the melody by ringing bells — left bell takes the pair's note, right bell
// answers a perfect fifth above, panned gently to the struck side.

const NOTE_HZ = {
  D3: 146.83, D4: 293.66, F4: 349.23, G4: 392.0, A4: 440.0,
  C5: 523.25, D5: 587.33,
};

export class BellAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineGain = null;
    this.windFilter = null;
  }

  /** Must be called from a user gesture (the launch click / key). */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return; // silent play is always allowed
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(this.ctx.destination);
    this.startEngine();
  }

  startEngine() {
    const ctx = this.ctx;
    // Low propeller buzz: two detuned saws through a lowpass, slow tremolo.
    const buzz = ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.value = 82;
    const buzz2 = ctx.createOscillator();
    buzz2.type = 'square';
    buzz2.frequency.value = 41;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    buzz.connect(lp);
    buzz2.connect(lp);
    lp.connect(this.engineGain);
    this.engineGain.connect(this.master);
    const trem = ctx.createOscillator();
    trem.frequency.value = 13;
    const tremGain = ctx.createGain();
    tremGain.gain.value = 0.012;
    trem.connect(tremGain);
    tremGain.connect(this.engineGain.gain);
    buzz.start();
    buzz2.start();
    trem.start();

    // Filtered wind: looped noise, brightens in a dive.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const wind = ctx.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.035;
    wind.connect(this.windFilter);
    this.windFilter.connect(windGain);
    windGain.connect(this.master);
    wind.start();
  }

  setFlying(flying, verticalSpeed) {
    if (!this.ctx || !this.engineGain) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 : 0.0, t, 0.25);
    if (this.windFilter) {
      const bright = 500 + Math.max(0, -verticalSpeed) * 90;
      this.windFilter.frequency.setTargetAtTime(bright, t, 0.2);
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }

  /** One struck bell: bright attack, 1.1 s decay, gentle stereo pan. */
  bell(noteName, side, fifthUp) {
    if (!this.ctx) return;
    const base = NOTE_HZ[noteName] || 440;
    const freq = fifthUp ? base * 1.5 : base;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.32, t + 0.012);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    let dest = this.master;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = side === 'left' ? -0.45 : 0.45;
      pan.connect(this.master);
      dest = pan;
    }
    out.connect(dest);
    // Bell partials: fundamental + hum + bright strike tone.
    for (const [mult, amp] of [[1, 1], [2.02, 0.45], [2.74, 0.28], [4.07, 0.12]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.value = amp;
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 1.15);
    }
  }

  /** Pure chord shimmer: a soft high octave sparkle over both bells. */
  shimmer(noteName) {
    if (!this.ctx) return;
    const base = (NOTE_HZ[noteName] || 440) * 3;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = base;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.85);
  }

  /** Missed cloth: a short flutter of filtered noise. */
  flutter() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = ctx.sampleRate * 0.18;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.value = 0.12;
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(t);
  }

  /** Two low knocks: clearance unsafe, 1.5 s before the crossing. */
  knock() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (const offset of [0, 0.22]) {
      const t = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(180, t);
      osc.frequency.exponentialRampToValueAtTime(90, t + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.14);
    }
  }

  /** Strike: engine cut to a short wooden thud. */
  thud() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.4, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  /** The great bell answers a successful flight: long D3. */
  greatBell() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
    out.connect(this.master);
    for (const [mult, amp] of [[1, 1], [2.0, 0.5], [2.74, 0.3], [3.76, 0.16]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = NOTE_HZ.D3 * mult;
      const g = ctx.createGain();
      g.gain.value = amp;
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 4.6);
    }
  }
}
