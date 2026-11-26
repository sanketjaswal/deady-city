// WebAudio sound: every effect is synthesised (no downloads); any key can be
// replaced by an uploaded file from the admin panel (config.sound.files).
// built-in gunshot per pistol shape
const SHOTS = {
  revolver: { body: 0.26, bodyVol: 0.95, bodyFreq: 2300, crack: 0.05, crackVol: 0.6, crackFreq: 3800, thump: 140, thumpDur: 0.2, thumpVol: 0.9, tail: 0.35 },
  pistol: { body: 0.14, bodyVol: 0.75, bodyFreq: 3400, crack: 0.04, crackVol: 0.75, crackFreq: 5000, thump: 190, thumpDur: 0.12, thumpVol: 0.6, tail: 0.2 },
  cannon: { body: 0.42, bodyVol: 1, bodyFreq: 1500, crack: 0.07, crackVol: 0.55, crackFreq: 3000, thump: 95, thumpDur: 0.38, thumpVol: 1, tail: 0.6 },
  auto: { body: 0.08, bodyVol: 0.6, bodyFreq: 4200, crack: 0.03, crackVol: 0.6, crackFreq: 6000, thump: 230, thumpDur: 0.07, thumpVol: 0.45 },
  compact: { body: 0.12, bodyVol: 0.8, bodyFreq: 2900, crack: 0.035, crackVol: 0.7, crackFreq: 4500, thump: 170, thumpDur: 0.1, thumpVol: 0.7, ring: 2400 },
};
// built-in voice per zombie type
const VOICES = {
  walker: { pitch: 1, vol: 1, dur: 0.9, wobble: 5, formant: 500, rasp: 0 },
  runner: { pitch: 1.45, vol: 0.9, dur: 0.55, wobble: 11, formant: 750, rasp: 0.25 },
  bloater: { pitch: 0.75, vol: 1.1, dur: 1.1, wobble: 7, formant: 420, rasp: 0.4 },
  brute: { pitch: 0.55, vol: 1.25, dur: 1.3, wobble: 3, formant: 320, rasp: 0.1 },
};

export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem('bc-sound') !== 'off';
    this.buffers = {};
    this.cfg = null;
    this.musicNode = null;
    this.ambNode = null;
    this.lastGroan = -Infinity;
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
    // uploaded overrides: general files, one shot per pistol, and per zombie type
    const files = { ...(this.cfg.files || {}) };
    for (const [id, w] of Object.entries(cfg.weapons?.list || {})) if (w.sound) files[`gun:${id}`] = w.sound;
    for (const [t, z] of Object.entries(cfg.zombies || {})) for (const [slot, url] of Object.entries(z.sounds || {})) if (url) files[`z:${t}:${slot}`] = url;
    for (const [k, url] of Object.entries(files)) {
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

  // o.alt: more specific uploaded files to try first (e.g. 'gun:revolver', 'z:brute:die')
  play(key, o = {}) {
    if (!this.ctx || !this.enabled) return;
    for (const k of [...(o.alt || []), key]) if (this.buffers[k]) return this.buf(k, o.vol ?? 1, o.rate ?? 1, o.pan ?? 0);
    const f = this[`_${key}`];
    if (f) f.call(this, o);
  }

  // ---- synthesised sounds
  // every pistol shape has its own built-in shot
  _shot({ shape = 'revolver' } = {}) {
    const t = this.t();
    const P = SHOTS[shape] || SHOTS.revolver;
    this.hiss(P.body, P.bodyVol, 'lowpass', P.bodyFreq, 0.7, this.sfx, t);
    this.hiss(P.crack, P.crackVol, 'highpass', P.crackFreq, 0.5, this.sfx, t);
    this.osc('sine', P.thump, 38, P.thumpDur, P.thumpVol, this.sfx, t);
    if (P.ring) this.osc('triangle', P.ring, P.ring * 0.92, 0.12, 0.06, this.sfx, t + 0.01);
    if (P.tail) this.hiss(P.tail, 0.18, 'lowpass', 700, 0.6, this.sfx, t + 0.06, 0.02); // echo down the street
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
  _groan({ vol = 0.4, pan = 0, pitch, type = 'walker', dur: d0 } = {}) {
    const now = this.t();
    if (now - this.lastGroan < 0.35) return;
    this.lastGroan = now;
    const V = VOICES[type] || VOICES.walker;
    pitch = pitch ?? V.pitch;
    vol *= V.vol;
    const c = this.ctx, t = now, dur = d0 ?? V.dur + Math.random() * V.dur * 0.8;
    const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth';
    const base = (70 + Math.random() * 40) * pitch;
    o.frequency.setValueAtTime(base * 1.2, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.8, t + dur);
    lfo.frequency.value = V.wobble + Math.random() * 4;
    lg.gain.value = 8 * pitch;
    lfo.connect(lg).connect(o.frequency);
    f.type = 'bandpass';
    f.frequency.value = (V.formant + Math.random() * 300) * Math.sqrt(pitch);
    f.Q.value = 2;
    if (V.rasp) this.hiss(dur * 0.8, vol * V.rasp, 'bandpass', 1800 * pitch, 1.5, this.sfx, t, 0.08);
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
  _zombieHit({ type = 'walker' } = {}) {
    const t = this.t(), V = VOICES[type] || VOICES.walker;
    this.hiss(0.12, 0.5, 'bandpass', 700 * V.pitch, 2, this.sfx, t);
    this.osc('sine', 120 * V.pitch, 60 * V.pitch, 0.1 + Math.max(0, 1 - V.pitch) * 0.15, 0.45, this.sfx, t);
    if (type === 'runner') this.osc('sawtooth', 620, 420, 0.12, 0.08, this.sfx, t + 0.02); // yelp
  }
  _zombieDie({ pan = 0, type = 'walker' } = {}) {
    const V = VOICES[type] || VOICES.walker;
    this.lastGroan = -Infinity;
    this._groan({ vol: 0.55, pan, type, pitch: V.pitch * 0.7, dur: V.dur * 1.3 });
    this.hiss(0.3, 0.3, 'lowpass', 400, 1, this.sfx, this.t() + 0.2);
    if (type === 'brute') this.osc('sine', 70, 30, 0.4, 0.9, this.sfx, this.t() + 0.55); // body hits the ground
  }
  // lunge at the player
  _zombieAttack({ pan = 0, type = 'walker' } = {}) {
    const V = VOICES[type] || VOICES.walker;
    this.lastGroan = -Infinity;
    this._groan({ vol: 0.75, pan, type, pitch: V.pitch * 1.25, dur: V.dur * 0.55 });
    this.hiss(0.18, 0.35 * V.vol, 'bandpass', 1200 * V.pitch, 1.2, this.sfx, this.t(), 0.02);
    if (type === 'brute') this.osc('sine', 90, 45, 0.25, 0.8, this.sfx, this.t() + 0.12);
    if (type === 'bloater') {
      // swelling: a rising wet hiss + whine until it bursts
      const t = this.t();
      this.hiss(0.85, 0.35, 'bandpass', 900, 0.8, this.sfx, t, 0.6);
      this.osc('sine', 180, 900, 0.8, 0.18, this.sfx, t);
    }
  }
  // the bloater bursts
  _explode({ vol = 1 } = {}) {
    const t = this.t();
    this.osc('sine', 95, 24, 0.9, 1.2 * vol, this.sfx, t);
    this.hiss(1.1, 0.9 * vol, 'lowpass', 900, 0.7, this.sfx, t);
    this.hiss(0.25, 0.6 * vol, 'bandpass', 2200, 1.2, this.sfx, t + 0.02);
    for (let i = 0; i < 4; i++) this.hiss(0.12, 0.25 * vol, 'bandpass', 600 + Math.random() * 900, 2, this.sfx, t + 0.25 + i * 0.11 + Math.random() * 0.05); // gore landing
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
