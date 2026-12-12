// Sons procéduraux (WebAudio) : vent selon la vitesse, crissement des carres, réceptions, grind.
export class Sfx {
  constructor() { this.ctx = null; this.vol = +(localStorage.getItem('cork_vol') ?? 0.6); }
  init() {
    if (this.ctx) return;
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const c = this.ctx;
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.master = c.createGain(); this.master.gain.value = this.vol; this.master.connect(c.destination);
    const mk = (type, freq, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return { f, g }; };
    this.wind = mk('lowpass', 600, 0.7); this.carve = mk('bandpass', 2400, 1.2); this.grind = mk('bandpass', 4200, 6);
  }
  setVolume(v) { this.vol = v; localStorage.setItem('cork_vol', v); if (this.master) this.master.gain.value = v; }
  update(speed, carve, grinding, air) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.wind.g.gain.setTargetAtTime(Math.min(0.5, speed / 60) * (air ? 1.3 : 1), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(300 + speed * 25, t, 0.1);
    this.carve.g.gain.setTargetAtTime(air || grinding ? 0 : Math.min(0.25, carve * speed / 60), t, 0.05);
    this.grind.g.gain.setTargetAtTime(grinding ? 0.12 : 0, t, 0.03);
  }
  thump(strength = 1) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(120, c.currentTime); o.frequency.exponentialRampToValueAtTime(40, c.currentTime + 0.2);
    g.gain.setValueAtTime(0.4 * strength, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.25);
    o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + 0.3);
  }
  ding(freq = 880) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle';
    o.frequency.value = freq; g.gain.setValueAtTime(0.15, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4);
    o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + 0.45);
  }
}
export const sfx = new Sfx();
