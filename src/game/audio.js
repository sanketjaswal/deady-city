// WebAudio sound: every effect is synthesised (no downloads); any key can be
// replaced by an uploaded file from the admin panel (config.sound.files).
export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem('bc-sound') !== 'off';
    this.buffers = {};
    this.cfg = null;
    this.musicNode = null;
    this.ambNode = null;
    this.lastGroan = 0;
  }

  // must be called from a user gesture (Play button)
  init(cfg, resolve) {
    this.cfg = cfg.sound;
    if (this.ctx) return this.ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.connect(c.destination);
    this.sfx = c.createGain();
    this.music = c.createGain();
    this.amb = c.createGain();
    for (const g of [this.sfx, this.music, this.amb]) g.connect(this.master);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    // some browsers (iOS, games inside another site's frame, background tabs) keep
    // or put the audio on hold: wake it up on every tap / key
    const wake = () => c.state !== 'running' && c.resume().catch(() => {});
    for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, wake, { passive: true });
    document.addEventListener('visibilitychange', () => !document.hidden && wake());
    // uploaded overrides
    for (const [k, url] of Object.entries(this.cfg.files || {})) {
      if (!url) continue;
      fetch(resolve(url))
        .then((r) => r.arrayBuffer())
        .then((b) => c.decodeAudioData(b))
        .then((buf) => {
          this.buffers[k] = buf;
          if (k === 'music' && this.musicNode) this.startMusic(true);
          if (k === 'ambience' && this.ambNode) this.startAmbience(true);
        })
        .catch((e) => console.warn('[sound] could not load', k, e));
    }
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = this.cfg;
    this.master.gain.value = this.enabled ? s.master : 0;
    this.sfx.gain.value = s.sfx;
    this.music.gain.value = s.musicOn ? s.music : 0;
    this.amb.gain.value = s.ambienceOn ? s.ambience : 0;
  }

  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem('bc-sound', this.enabled ? 'on' : 'off');
    this.applyVolumes();
    return this.enabled;
  }

  // ---- helpers
  t() {
    return this.ctx.currentTime;
  }
  env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  osc(type, f0, f1, dur, vol, out = this.sfx, t = this.t()) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    this.env(g, t, 0.005, vol, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  hiss(dur, vol, type, freq, q = 1, out = this.sfx, t = this.t(), attack = 0.003) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.env(g, t, attack, vol, dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random());
    s.stop(t + dur + attack + 0.05);
    return f;
  }
  buf(key, vol = 1, rate = 1, pan = 0) {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = this.buffers[key];
    s.playbackRate.value = rate;
    g.gain.value = vol;
    let node = s.connect(g);
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(this.sfx);
    s.start();
  }

  play(key, o = {}) {
    if (!this.ctx || !this.enabled) return;
    if (this.buffers[key]) return this.buf(key, o.vol ?? 1, o.rate ?? 1, o.pan ?? 0);
    const f = this[`_${key}`];
    if (f) f.call(this, o);
  }

  // ---- synthesised sounds
  _shot({ pitch = 1 } = {}) {
    const t = this.t();
    this.hiss(0.22, 0.9, 'lowpass', 2600 * pitch, 0.7, this.sfx, t);
    this.hiss(0.05, 0.6, 'highpass', 4000, 0.5, this.sfx, t);
    this.osc('sine', 150 * pitch, 40, 0.18, 0.9, this.sfx, t);
  }
  _empty() {
    this.osc('square', 2200, 1800, 0.025, 0.15);
  }
  _reload({ dur = 1.5 } = {}) {
    const t = this.t();
    this.osc('square', 1500, 1200, 0.03, 0.12, this.sfx, t + 0.05);
    this.hiss(0.08, 0.25, 'bandpass', 2500, 3, this.sfx, t + 0.25);
    this.hiss(0.08, 0.25, 'bandpass', 2800, 3, this.sfx, t + dur * 0.55);
    this.osc('square', 1700, 900, 0.04, 0.2, this.sfx, t + dur - 0.12);
  }
  _groan({ vol = 0.4, pan = 0, pitch = 1 } = {}) {
    const now = this.t();
    if (now - this.lastGroan < 0.35) return;
    this.lastGroan = now;
    const c = this.ctx, t = now, dur = 0.9 + Math.random() * 0.8;
    const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth';
    const base = (70 + Math.random() * 40) * pitch;
    o.frequency.setValueAtTime(base * 1.2, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.8, t + dur);
    lfo.frequency.value = 5 + Math.random() * 4;
    lg.gain.value = 8;
    lfo.connect(lg).connect(o.frequency);
    f.type = 'bandpass';
    f.frequency.value = 500 + Math.random() * 300;
    f.Q.value = 2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = o.connect(f).connect(g);
    if (c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      n = n.connect(p);
    }
    n.connect(this.sfx);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.1);
    lfo.stop(t + dur + 0.1);
  }
  _zombieHit() {
    const t = this.t();
    this.hiss(0.12, 0.5, 'bandpass', 700, 2, this.sfx, t);
    this.osc('sine', 120, 60, 0.1, 0.4, this.sfx, t);
  }
  _zombieDie({ pan = 0 } = {}) {
    this._groan({ vol: 0.5, pan, pitch: 0.7 });
    this.hiss(0.3, 0.3, 'lowpass', 400, 1, this.sfx, this.t() + 0.2);
  }
  _hurt() {
    const t = this.t();
    this.osc('sine', 90, 40, 0.3, 1, this.sfx, t);
    this.hiss(0.2, 0.5, 'lowpass', 900, 1, this.sfx, t);
    this.osc('triangle', 220, 110, 0.25, 0.3, this.sfx, t + 0.02);
  }
  _heal() {
    const t = this.t();
    [523, 659, 784, 1046].forEach((f, i) => this.osc('sine', f, f, 0.35, 0.3, this.sfx, t + i * 0.08));
  }
  _coin() {
    const t = this.t();
    [880, 1320, 1760, 2640].forEach((f, i) => this.osc('triangle', f, f, 0.4, 0.25, this.sfx, t + i * 0.07));
  }
  _glass() {
    const t = this.t();
    this.hiss(0.35, 0.6, 'highpass', 3500, 0.7, this.sfx, t);
    for (let i = 0; i < 5; i++) this.osc('sine', 3000 + Math.random() * 3000, 2500, 0.15, 0.08, this.sfx, t + Math.random() * 0.15);
  }
  _waveStart() {
    const t = this.t();
    this.osc('sawtooth', 55, 52, 1.4, 0.5, this.sfx, t);
    this.osc('sawtooth', 82, 78, 1.4, 0.3, this.sfx, t);
    this.osc('sine', 60, 30, 0.6, 0.9, this.sfx, t);
  }
  _waveClear() {
    const t = this.t();
    [392, 466, 587].forEach((f, i) => this.osc('triangle', f, f, 0.6, 0.25, this.sfx, t + i * 0.12));
  }
  _beep({ high = false } = {}) {
    this.osc('sine', high ? 990 : 660, high ? 990 : 660, high ? 0.5 : 0.15, 0.4);
  }
  _click() {
    this.osc('square', 1200, 900, 0.03, 0.08);
  }
  _heartbeat() {
    const t = this.t();
    this.osc('sine', 60, 40, 0.12, 0.8, this.sfx, t);
    this.osc('sine', 55, 38, 0.12, 0.6, this.sfx, t + 0.22);
  }

  // ---- loops
  startAmbience(restart = false) {
    if (!this.ctx) return;
    if (this.ambNode && !restart) return;
    this.stopLoop('ambNode');
    const c = this.ctx;
    if (this.buffers.ambience) {
      const s = c.createBufferSource();
      s.buffer = this.buffers.ambience;
      s.loop = true;
      s.connect(this.amb);
      s.start();
      this.ambNode = { stop: () => s.stop() };
      return;
    }
    // wind: noise through a slowly swept band-pass
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = 'bandpass';
    f.frequency.value = 420;
    f.Q.value = 0.8;
    lfo.frequency.value = 0.09;
    lg.gain.value = 220;
    lfo.connect(lg).connect(f.frequency);
    g.gain.value = 0.35;
    s.connect(f).connect(g).connect(this.amb);
    s.start();
    lfo.start();
    // distant howls / screams now and then
    const timer = setInterval(() => {
      if (!this.enabled || Math.random() < 0.4) return;
      const t = this.t(), o = c.createOscillator(), og = c.createGain(), v = c.createOscillator(), vg = c.createGain();
      o.type = 'sine';
      const f0 = 280 + Math.random() * 120;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.linearRampToValueAtTime(f0 * 1.6, t + 0.8);
      o.frequency.linearRampToValueAtTime(f0 * 0.9, t + 2.2);
      v.frequency.value = 6;
      vg.gain.value = 10;
      v.connect(vg).connect(o.frequency);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.05, t + 0.5);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      o.connect(og).connect(this.amb);
      o.start(t);
      v.start(t);
      o.stop(t + 2.5);
      v.stop(t + 2.5);
    }, 9000);
    this.ambNode = { stop: () => { s.stop(); lfo.stop(); clearInterval(timer); } };
  }

  startMusic(restart = false) {
    if (!this.ctx) return;
    if (this.musicNode && !restart) return;
    this.stopLoop('musicNode');
    const c = this.ctx;
    if (this.buffers.music) {
      const s = c.createBufferSource();
      s.buffer = this.buffers.music;
      s.loop = true;
      s.connect(this.music);
      s.start();
      this.musicNode = { stop: () => s.stop() };
      return;
    }
    // dark drone + creepy music-box notes
    const f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    f.type = 'lowpass';
    f.frequency.value = 380;
    lfo.frequency.value = 0.05;
    lg.gain.value = 160;
    lfo.connect(lg).connect(f.frequency);
    g.gain.value = 0.16;
    const oscs = [55, 55.4, 82.4].map((fr) => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = fr;
      o.connect(f);
      o.start();
      return o;
    });
    f.connect(g).connect(this.music);
    lfo.start();
    const notes = [587, 698, 880, 831, 587, 523, 698, 554];
    let i = 0;
    const timer = setInterval(() => {
      if (!this.enabled) return;
      const t = this.t();
      const n = notes[i++ % notes.length];
      this.osc('sine', n, n, 1.8, 0.07, this.music, t);
      this.osc('sine', n * 2, n * 2, 0.9, 0.025, this.music, t);
    }, 1400);
    this.musicNode = { stop: () => { oscs.forEach((o) => o.stop()); lfo.stop(); clearInterval(timer); } };
  }

  stopLoop(k) {
    if (this[k]) {
      try {
        this[k].stop();
      } catch {}
      this[k] = null;
    }
  }
}
