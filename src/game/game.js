import * as THREE from 'three';
import { Road, ROAD_HALF } from './road.js';
import { World } from './world.js';
import { Zombies } from './zombies.js';
import { Effects } from './effects.js';
import { ViewModel } from './viewmodel.js';
import { EnvProbe, NO_PROBE_LAYER } from './probe.js';
import { Sound } from './audio.js';
import { ICON } from './icons.js';
import { POWERUPS, newPerks, pickPowerup } from './powerups.js';
import { resolveUrl } from './zombieFactory.js';
import { ZOMBIE_TYPES } from '../shared/defaults.js';
import { readSession, submitScore, doneKey } from './platform.js';
import * as T from './textures.js';

const $ = (id) => document.getElementById(id);
const _v = new THREE.Vector3();
const _n = new THREE.Vector2();
const KIT = { id: 'kit', name: 'Health Kit', color: '#ff3d5a', icon: 'kit' };

export class Game {
  constructor(cfg, apiBase) {
    this.cfg = cfg;
    this.apiBase = apiBase;
    this.state = 'loading';
    this.paused = false;
    this.sP = 0;
    this.time = 0;
    this.timers = [];
    this.input = { jx: 0, jy: 0 }; // joystick (-1..1)
    this.keys = new Set();
    this.pX = 0; // player sideways position on the road
    this.velX = 0;
    this.playerPos = new THREE.Vector3();
    this.perks = newPerks();
    this.runs = Number(localStorage.getItem('bc-runs') || 0);
    // trial (free play, score never sent) or final (one run, score sent to the platform)
    this.session = readSession();
  }

  // ------------------------------------------------------------ setup
  async init(progress = () => {}) {
    const C = this.cfg, L = C.lighting;
    const canvas = $('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !!C.performance.antialias, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, C.performance.maxPixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.autoClear = false;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(L.fogColor, L.fogDensity);
    this.scene.background = new THREE.Color(L.fogColor);
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.08, 240);
    this.camera.layers.enable(NO_PROBE_LAYER); // grass + leaves: seen, but not reflected
    this.scene.add(this.camera);
    this.hemi = new THREE.HemisphereLight(L.ambientColor, 0x0a0a10, L.ambient);
    this.moon = new THREE.DirectionalLight(L.moonColor, L.moon);
    this.moon.position.set(-30, 60, -40);
    this.scene.add(this.hemi, this.moon);
    this.flashlight = new THREE.SpotLight(L.flashlightColor, 0, L.flashlightRange, (L.flashlightAngle * Math.PI) / 180, 0.5, 1.4);
    this.flashlight.position.set(0.3, -0.3, 0);
    const ft = new THREE.Object3D();
    ft.position.set(0.1, -1.2, -10);
    this.camera.add(this.flashlight, ft);
    this.flashlight.target = ft;
    this.muzzle = new THREE.PointLight(0xffb060, 0, 16, 1.5);
    this.muzzle.position.set(0.3, -0.2, -1);
    this.camera.add(this.muzzle);
    this.applyLighting();
    progress(0.15);

    this.newCity();
    this.effects = new Effects(this.scene);
    this.zombies = new Zombies(this);
    await this.zombies.load(C, this.apiBase);
    progress(0.75);
    this.view = new ViewModel();
    // reflections + bounce light from the street (probe.js) on the gun, hand, zombies and road
    this.probe = new EnvProbe(this.renderer, this.scene);
    this.probe.live = C.performance.reflections !== false;
    this.view.setEnv(this.probe);
    for (const t of Object.values(this.zombies.templates)) for (const m of t.mats) this.probe.bind(m);
    this.probe.bind(this.world.mats.road, 'road');
    this.probe.stale = true;
    this.view.setSmooth(this.renderer, !C.performance.antialias && C.performance.smoothGun !== false);
    this.applyLighting();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.set(1);
    this.sound = new Sound();
    this.makeDrop();
    this.bindUI();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.setWeapon(C.weapons.start);
    this.world.ensureAround(0);
    this.renderer.compile(this.scene, this.camera);
    progress(1);
    this.toMenu();
    this.applySession();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  newCity() {
    if (this.probe) this.probe.stale = true;
    this.seed = (Math.random() * 1e9) | 0;
    this.road = new Road(this.seed, this.cfg.world.roadCurve);
    if (!this.world) this.world = new World(this.scene, this.road, this.cfg, this.seed);
    else {
      this.world.clear();
      this.world.road = this.road;
      this.world.seed = this.seed;
    }
  }

  applyLighting() {
    const L = this.cfg.lighting;
    this.renderer.toneMappingExposure = L.exposure;
    this.scene.fog.color.set(L.fogColor);
    this.scene.fog.density = L.fogDensity;
    this.scene.background.set(L.fogColor);
    this.hemi.color.set(L.ambientColor);
    this.hemi.intensity = L.ambient;
    this.moon.color.set(L.moonColor);
    this.moon.intensity = L.moon;
    this.flashlight.color.set(L.flashlightColor);
    this.flashlight.angle = (L.flashlightAngle * Math.PI) / 180;
    this.flashlight.distance = L.flashlightRange;
    this.flashOn = !!L.flashlight;
    if (this.probe) this.probe.setStrength(L.reflections ?? 1, L.wetRoad ?? 0.35);
    if (this.view) this.view.fill = L.gunFill ?? 0.7;
  }

  makeDrop() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.32), new THREE.MeshBasicMaterial({ map: T.medkit() }));
    box.position.y = 0.4;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radial('rgba(255,60,80,1)', 'rgba(255,0,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1.8, 1.8, 1);
    glow.position.y = 0.4;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.5;
    hit.layers.set(1);
    g.add(box, glow, hit);
    g.visible = false;
    this.scene.add(g);
    this.drop = { group: g, box, hit, active: false, s: 0, x: 0 };
  }

  // ------------------------------------------------------------ UI wiring
  bindUI() {
    document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = ICON[el.dataset.icon] || ''));
    $('playBtn').innerHTML = ICON.play;
    this.refreshSoundIcons();
    const G = this.cfg.general;
    $('t1').textContent = G.title1;
    $('t2').textContent = G.title2;
    $('tagline').textContent = G.tagline;
    document.title = `${G.title1} ${G.title2}`.trim().toLowerCase().replace(/w/g, (m) => m.toUpperCase()) || 'Dead City';
    $('infoEvery').textContent = this.cfg.player.rewardEvery;
    $('infoReload').textContent = this.cfg.player.autoReload ? ' An empty gun reloads by itself.' : ' An empty gun does not reload by itself: tap Reload!';
    document.querySelectorAll('[data-act="info"]').forEach((b) => (b.innerHTML = ICON.info));

    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      this.sound.play('click');
      const a = b.dataset.act;
      if (a === 'info') {
        this.infoFromPause = this.openName === 'pause';
        this.openModal('info');
      } else if (a === 'closeInfo') {
        this.closeModal('info');
        // opened from the pause menu: go back to it
        if (this.infoFromPause) {
          this.infoFromPause = false;
          this.openModal('pause');
        }
      }
      else if (a === 'sound') this.toggleSound();
      else if (a === 'pause') this.openModal('pause');
      else if (a === 'resume') this.closeModal('pause');
      else if (a === 'restart') !this.locked() && this.restart();
      else if (a === 'home') !this.locked() && this.toMenu();
      else if (a === 'retrySubmit') this.sendScore();
      else if (a === 'nextRun') this.nextFinalRun();
      else if (a === 'board') this.openBoard();
      else if (a === 'closePerks') this.closeModal('perks');
    });
    $('playBtn').addEventListener('click', () => this.startRun());
    $('coinBtn').addEventListener('click', () => this.openPerks());
    $('kitBtn').addEventListener('click', () => this.useKit());
    $('reloadBtn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.reload();
    });
    this.bindJoystick();
    $('c').addEventListener('pointerdown', (e) => this.onTap(e));
    // desktop: the gun follows the mouse
    $('c').addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || this.state !== 'play' || this.paused) return;
      const r = $('c').getBoundingClientRect();
      this.view.aimAt(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1, 0.6);
    });
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play' && !this.paused) this.openModal('pause');
    });
    window.addEventListener('blur', () => this.stopMoving());
  }

  // left-hand joystick: up/down = walk forward/back, left/right = step sideways
  bindJoystick() {
    const base = $('joy'), knob = $('joyKnob');
    let id = null;
    const move = (e) => {
      const r = base.getBoundingClientRect();
      const R = r.width / 2;
      let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
      const d = Math.hypot(dx, dy), max = R * 0.62;
      if (d > max) {
        dx *= max / d;
        dy *= max / d;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const dead = 0.16;
      const ax = dx / max, ay = -dy / max;
      this.input.jx = Math.abs(ax) < dead ? 0 : ax;
      this.input.jy = Math.abs(ay) < dead ? 0 : ay;
    };
    base.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.state !== 'play' || this.paused) return;
      id = e.pointerId;
      base.setPointerCapture?.(id);
      base.classList.add('on');
      move(e);
    });
    base.addEventListener('pointermove', (e) => e.pointerId === id && move(e));
    const end = (e) => {
      if (e && id !== null && e.pointerId !== id) return;
      id = null;
      this.stopMoving();
    };
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
    base.addEventListener('lostpointercapture', end);
    base.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  stopMoving() {
    this.input.jx = this.input.jy = 0;
    this.keys.clear();
    const knob = $('joyKnob');
    if (knob) knob.style.transform = '';
    $('joy')?.classList.remove('on');
  }

  onKey(e, down) {
    const k = e.key.toLowerCase();
    const map = { w: 'f', arrowup: 'f', s: 'b', arrowdown: 'b', a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r' };
    if (map[k]) {
      if (down) this.keys.add(map[k]);
      else this.keys.delete(map[k]);
    }
    if (!down || this.state !== 'play') return;
    if (k === 'r') this.reload();
    else if (k === 'h' || k === 'e') this.useKit();
    else if (k === 'p' || k === 'escape') this.paused ? this.closeModal(this.openName) : this.openModal('pause');
  }

  toggleSound() {
    this.sound.toggle();
    this.refreshSoundIcons();
  }
  refreshSoundIcons() {
    const on = this.sound ? this.sound.enabled : localStorage.getItem('bc-sound') !== 'off';
    document.querySelectorAll('.sound-btn').forEach((b) => (b.innerHTML = on ? ICON.soundOn : ICON.soundOff));
  }

  show(id, on = true) {
    $(id).classList.toggle('hidden', !on);
  }

  openModal(name) {
    if (this.openName && this.openName !== name) this.show(this.openName, false);
    this.openName = name;
    this.show(name, true);
    this.wasPaused = this.paused;
    if (this.state === 'play' || this.state === 'countdown') this.setPaused(true);
  }
  closeModal(name) {
    this.show(name, false);
    this.openName = null;
    if (this.state === 'play' || this.state === 'countdown') this.setPaused(false);
  }
  setPaused(p) {
    this.paused = p;
    if (p) this.stopMoving();
  }

  banner(text, sub = '') {
    const b = $('banner');
    b.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  after(t, fn) {
    this.timers.push({ t, fn });
  }

  // ------------------------------------------------------------ flow
  toMenu() {
    this.state = 'menu';
    this.setPaused(false);
    ['hud', 'pause', 'over', 'reward', 'perks', 'info', 'countdown', 'effect'].forEach((s) => this.show(s, false));
    this.show('home', true);
    this.openName = null;
    this.timers = [];
    this.zombies.clear();
    this.hideDrop();
    this.sP = 0;
    this.vel = 0;
    this.pX = this.velX = 0;
    $('lowHp').classList.remove('on');
    this.road.toWorld(0, 0, 1.2, this.playerPos);
    const best = Number(localStorage.getItem('bc-best') || 0);
    $('bestLbl').textContent = best ? `BEST: WAVE ${localStorage.getItem('bc-bestWave') || 1} · ${best} PTS` : '';
    // a few zombies lurking under the lamps as the home backdrop
    const wave = { hp: 1, dmg: 1, speed: 1 };
    [['walker', 15, -1.2], ['brute', 19, 1.4], ['bloater', 21, -2], ['runner', 23, 0.2]].forEach(([t, s, x]) => this.zombies.spawn(t, { s, x, wave, idle: true }));
    this.lastMenuGroan = 0;
  }

  startRun() {
    if (this.session.final && !this.beginFinalRun()) return;
    this.sound.init(this.cfg, (u) => resolveUrl(u, this.apiBase));
    this.sound.startAmbience();
    if (this.cfg.sound.musicOn) this.sound.startMusic();
    this.sound.applyVolumes();
    this.refreshSoundIcons();
    this.runs++;
    localStorage.setItem('bc-runs', this.runs);
    this.zombies.clear();
    this.newCity();
    this.world.ensureAround(0);
    const P = this.cfg.player;
    Object.assign(this, {
      sP: 0, maxS: 0, vel: 0, pX: 0, velX: 0, maxHealth: P.maxHealth, health: P.maxHealth, hasKit: false,
      wave: 0, W: null, phase: 'wave', kills: 0, headshots: 0, score: 0, owned: {}, perks: newPerks(),
      runTime: 0, submitted: false,
      usedSecondWind: false, cooldown: 0, reloading: 0, timers: [], hurtShake: 0, moved: 0, firstHit: false, deadT: 0,
      seenTypes: new Set(['walker']),
    });
    this.hideDrop();
    this.setWeapon(this.cfg.weapons.start);
    this.ammo = this.stats().mag;
    ['home', 'over', 'pause', 'reward', 'perks', 'effect'].forEach((s) => this.show(s, false));
    this.show('hud', true);
    this.show('coinBtn', false);
    this.show('kitBtn', false);
    this.show('breakBox', false);
    this.updateHealthUI(true);
    this.buildAmmoUI();
    this.updateHUD();
    const tutorial = this.runs <= 3;
    this.show('hintMove', tutorial);
    this.show('hintReload', false);
    this.show('hintShoot', false);
    this.tutorial = tutorial;
    if (window.innerHeight > window.innerWidth && matchMedia('(pointer: coarse)').matches) {
      this.show('rotate', true);
      setTimeout(() => this.show('rotate', false), 4200);
    }
    // 3, 2, 1, GO HUNTING
    this.state = 'countdown';
    this.show('countdown', true);
    const steps = ['3', '2', '1', this.cfg.general.goText];
    steps.forEach((txt, i) =>
      this.after(i * 0.85, () => {
        const el = $('cdText');
        el.className = '';
        el.textContent = txt;
        void el.offsetWidth; // reflow so the animation plays again for every number
        el.className = i === 3 ? 'go pop' : 'pop';
        this.sound.play('beep', { high: i === 3 });
      }),
    );
    this.after(steps.length * 0.85 + 0.2, () => {
      this.show('countdown', false);
      this.state = 'play';
      this.startWave(1);
    });
    this.post('start', { mode: this.session.mode });
    this.saveFinalProgress();
    this.saveT = 0;
  }

  // final run: once it has started there is no restart and no way home
  locked() {
    return this.session.final && this.state !== 'menu';
  }

  // ---- trial / final runs ------------------------------------------------
  // Final runs on this device, kept in localStorage per player + game:
  //   { used: runs started, running: run in progress | null, pending: [scores not yet saved] }
  // (test links keep it in memory only, so they never lock anyone out)
  finalLimit() {
    return Math.max(0, Math.round(this.cfg.platform?.finalRuns ?? 1));
  }

  runsLeft() {
    const lim = this.finalLimit();
    return lim === 0 ? Infinity : Math.max(0, lim - this.runRec.used);
  }

  loadRunRec() {
    const S = this.session;
    let r = null;
    if (!S.test) {
      try {
        r = JSON.parse(localStorage.getItem(doneKey(S)) || 'null');
      } catch {}
    }
    // older format: one record { status: 'running' | 'done', score, ... }
    if (r && r.status) r = { used: 1, running: r.status === 'running' ? r : null, pending: [], last: r.status === 'done' ? r : null };
    return { used: 0, running: null, pending: [], last: null, ...(r || {}) };
  }

  saveRunRec() {
    if (this.session.test) return;
    try {
      localStorage.setItem(doneKey(this.session), JSON.stringify(this.runRec));
    } catch {}
  }

  // home screen label + page mode (hides restart / home buttons on a final run)
  applySession() {
    const S = this.session;
    document.body.classList.toggle('final-run', S.final);
    $('bestLbl').classList.toggle('hidden', S.final);
    $('boardBtn').classList.toggle('hidden', !S.board);
    $('overNote').textContent = S.final ? '' : 'TRIAL RUN · SCORE NOT SAVED';
    if (!S.final) {
      $('modeTag').innerHTML = 'TRIAL RUN · YOUR SCORE IS NOT SAVED';
      return;
    }
    // closing or refreshing during a final run: store the score reached so far
    window.addEventListener('pagehide', () => {
      if (this.state === 'play' || this.state === 'countdown') this.saveFinalProgress();
    });
    this.runRec = this.loadRunRec();
    const R = this.runRec;
    // a run cut short by a refresh / closed tab ends with the score it had
    let cut = null;
    if (R.running) {
      cut = R.running;
      R.pending.push(cut);
      R.running = null;
      this.saveRunRec();
    }
    this.updateModeTag();
    if (cut) this.showRunResult(cut, 'RUN ENDED WHEN THE PAGE WAS RELOADED');
    else if (R.pending.length) this.showRunResult(R.pending[R.pending.length - 1], 'NOT SAVED YET');
    else if (this.runsLeft() <= 0) this.showNoRunsLeft();
  }

  updateModeTag() {
    const S = this.session;
    if (!S.final) return;
    const lim = this.finalLimit(), left = this.runsLeft();
    const runs = lim === 0 ? '' : lim === 1 ? ' · ONE CHANCE' : ` · ${left} OF ${lim} RUNS LEFT`;
    $('modeTag').innerHTML = `<b>FINAL RUN</b> · ${esc(S.name.toUpperCase())}${runs}`;
  }

  // called by startRun: false = no final runs left
  beginFinalRun() {
    const R = this.runRec;
    if (this.runsLeft() <= 0) {
      this.showNoRunsLeft();
      return false;
    }
    R.used++;
    R.running = { n: R.used, score: 0, wave: 1, kills: 0, runTime: 0, at: Date.now() };
    this.saveRunRec();
    this.updateModeTag();
    return true;
  }

  // progress of the run being played (saved every second and when the page closes)
  saveFinalProgress() {
    const R = this.runRec;
    if (!this.session.final || !R?.running) return;
    Object.assign(R.running, { score: this.score + Math.floor(this.maxS || 0), wave: this.wave || 1, kills: this.kills || 0, runTime: Math.round((this.runTime || 0) * 10) / 10, at: Date.now() });
    this.saveRunRec();
  }

  // the player died: this run's score goes in the queue and is sent
  endFinalRun() {
    const R = this.runRec;
    this.saveFinalProgress();
    if (R.running) {
      R.pending.push(R.running);
      R.running = null;
      this.saveRunRec();
    }
    this.updateNextRun();
    this.sendScore();
  }

  // game-over screen of a final run when the page opens (cut-short or unsaved run)
  showRunResult(run, note) {
    this.state = 'done';
    this.show('home', false);
    Object.assign(this, { finalScore: run.score, wave: run.wave, kills: run.kills, runTime: run.runTime });
    $('overTitle').textContent = 'YOUR HUNT IS OVER';
    $('overStats').innerHTML = `
      <div><b>${run.wave}</b><span>WAVE</span></div>
      <div><b>${run.kills}</b><span>KILLS</span></div>
      <div class="best"><b>${run.score}</b><span>FINAL SCORE · ${esc(note)}</span></div>`;
    this.updateNextRun();
    this.show('over', true);
    this.sendScore();
  }

  showNoRunsLeft() {
    const last = this.runRec.last;
    this.state = 'done';
    this.show('home', false);
    $('overTitle').textContent = 'YOUR HUNT IS OVER';
    $('overStats').innerHTML = last
      ? `<div><b>${last.wave}</b><span>WAVE</span></div><div><b>${last.kills}</b><span>KILLS</span></div><div class="best"><b>${last.score}</b><span>YOUR LAST FINAL SCORE</span></div>`
      : '';
    this.submitStatus('ok', 'ALL FINAL RUNS PLAYED', this.finalLimit() === 1 ? 'You have played your final run.' : `You have played all ${this.finalLimit()} final runs.`);
    this.updateNextRun();
    this.show('over', true);
  }

  // "NEXT FINAL RUN" on the game-over screen while runs are left
  updateNextRun() {
    const left = this.session.final ? this.runsLeft() : 0;
    $('nextRunBtn').classList.toggle('hidden', left <= 0);
    $('nextRunText').textContent = left === Infinity ? 'NEXT FINAL RUN' : `NEXT FINAL RUN · ${left} LEFT`;
  }

  nextFinalRun() {
    if (!this.session.final || this.runsLeft() <= 0 || (this.state !== 'dead' && this.state !== 'done')) return;
    this.closeAll();
    this.zombies.clear();
    this.startRun();
  }

  submitStatus(kind, text, sub = '') {
    const box = $('submitBox');
    box.classList.remove('hidden', 'busy', 'ok', 'bad');
    box.classList.add(kind);
    $('submitText').innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    $('submitRetry').classList.toggle('hidden', kind !== 'bad');
  }

  // send every final score not saved yet, oldest first (TRY AGAIN calls this too)
  async sendScore() {
    const S = this.session, R = this.runRec;
    if (!S.final || !R || this.submitting || !R.pending.length) return;
    this.submitting = true;
    this.submitStatus('busy', 'SAVING YOUR SCORE');
    let res = null;
    while (R.pending.length) {
      const run = R.pending[0];
      res = await submitScore(S, run.score, run.runTime || 0);
      if (!res.ok) break;
      R.pending.shift();
      R.last = run;
      this.saveRunRec();
    }
    this.submitting = false;
    if (res.ok) {
      const left = this.runsLeft();
      const sub = [res.messages.join(' · '), left === 0 ? 'That was your last final run.' : ''].filter(Boolean).join(' ');
      this.submitStatus('ok', S.test ? 'TEST OK · NOTHING SAVED' : 'SCORE SAVED', sub);
    } else this.submitStatus('bad', 'COULD NOT SAVE YOUR SCORE', res.messages.join(' · '));
  }

  openBoard() {
    if (!this.session.board) return;
    try {
      // inside the platform's iframe: open the leaderboard in the whole tab
      window.top.location.href = this.session.board;
    } catch {
      location.href = this.session.board;
    }
  }

  restart() {
    this.closeAll();
    this.startRun();
  }
  closeAll() {
    ['pause', 'over', 'reward', 'perks', 'info', 'effect'].forEach((s) => this.show(s, false));
    this.openName = null;
    this.setPaused(false);
  }

  waveInfo(n) {
    const c = this.cfg.waves;
    const runner = n >= c.runnerFromWave ? Math.min(0.45, 0.2 + 0.05 * (n - c.runnerFromWave)) : 0;
    const brute = n >= c.bruteFromWave ? Math.min(0.3, 0.12 + 0.03 * (n - c.bruteFromWave)) : 0;
    const bloater = n >= c.bloaterFromWave ? Math.min(0.2, 0.1 + 0.02 * (n - c.bloaterFromWave)) : 0;
    return {
      n,
      count: Math.round(c.baseCount + (n - 1) * c.countPerWave),
      spawned: 0,
      resolved: 0,
      pending: 0,
      maxAlive: Math.min(c.maxAliveCap, c.maxAlive + Math.floor((n - 1) / 2)),
      interval: Math.max(c.spawnIntervalMin, c.spawnInterval - 0.13 * (n - 1)),
      dmg: 1 + c.damageGrowth * (n - 1),
      hp: 1 + c.healthGrowth * (n - 1),
      speed: Math.min(1.5, 1 + c.speedGrowth * (n - 1)),
      w: { walker: Math.max(0.25, 1 - runner - brute - bloater), runner, bloater, brute },
      maxBloaters: n >= c.bloaterFromWave ? (c.maxBloaters ?? 1) + Math.floor((n - c.bloaterFromWave) / 4) : 0,
      spawnT: 1.5,
      forced: ZOMBIE_TYPES.filter((t) => t !== 'walker' && !this.seenTypes.has(t) && ({ runner, bloater, brute }[t] || 0) > 0),
    };
  }

  startWave(n) {
    this.wave = n;
    this.W = this.waveInfo(n);
    this.phase = 'wave';
    this.show('breakBox', false);
    const fresh = this.W.forced;
    const sub = fresh.length ? `NEW THREAT: ${fresh.map((t) => this.cfg.zombies[t].label.toUpperCase() + 'S').join(' + ')}` : n === 1 ? 'SURVIVE THE NIGHT' : `${this.W.count} ZOMBIES INCOMING`;
    this.banner(`WAVE ${n}`, sub);
    this.sound.play('waveStart');
    if (n === 1 && this.tutorial) this.after(2.6, () => !this.firstHit && this.show('hintShoot', true));
    this.updateHUD();
  }

  pickType(W) {
    if (W.forced.length && W.spawned >= 2) {
      const t = W.forced.shift();
      this.seenTypes.add(t);
      return t;
    }
    const full = this.zombies.list.filter((z) => z.type === 'bloater' && z.state !== 'gone' && z.state !== 'dead').length >= W.maxBloaters;
    const w = { ...W.w, bloater: full ? 0 : W.w.bloater || 0 };
    let r = Math.random() * ZOMBIE_TYPES.reduce((a, t) => a + (w[t] || 0), 0);
    for (const t of ZOMBIE_TYPES) if ((r -= w[t] || 0) <= 0) {
      this.seenTypes.add(t);
      return t;
    }
    return 'walker';
  }

  spawnOne() {
    const W = this.W;
    const type = this.pickType(W);
    W.spawned++;
    const c = this.cfg.waves;
    const wins = Math.random() < c.windowChance ? this.world.windowsBetween(this.sP + 11, this.sP + 26) : [];
    if (wins.length) {
      const w = wins[(Math.random() * wins.length) | 0];
      const glow = this.world.flashWindow(w, 0.9);
      W.pending++;
      this.after(0.9, () => {
        W.pending--;
        this.world.breakWindow(glow); // glass breaks: the red light goes out
        if (this.state !== 'play' || this.W !== W) return;
        const p = this.road.toWorld(w.s, w.side * (w.fx - 0.3), w.y, new THREE.Vector3());
        this.effects.glass(p);
        const d = Math.abs(w.s - this.sP);
        this.sound.play('glass', { vol: Math.max(0.3, 1 - d / 30) });
        this.zombies.spawn(type, { s: w.s, x: w.side * (w.fx - 0.4), wave: W, leapFrom: { s: w.s, x: w.side * (w.fx - 0.4), y: w.sill } });
      });
    } else {
      const s = this.sP + c.spawnAhead + Math.random() * 8;
      const x = this.zombies.freeLane(s);
      this.zombies.spawn(type, { s, x, wave: W });
    }
  }

  onZombieResolved(z, how) {
    const W = this.W;
    if (W) W.resolved++;
    if (how === 'killed') {
      this.kills++;
      this.score += z.cfg.score || 10;
      if (this.perks.leech) this.heal(this.perks.leech, false);
      if (this.perks.kitDrop && !this.hasKit && !this.drop.active && Math.random() < this.perks.kitDrop) this.spawnDrop(z.s, z.x);
    }
    this.updateHUD();
  }

  waveCleared() {
    const n = this.wave;
    this.phase = 'cleared';
    this.score += 50;
    this.sound.play('waveClear');
    this.banner(`WAVE ${n} CLEARED`, n % this.cfg.player.rewardEvery === 0 ? 'REWARD UNLOCKED' : '');
    this.show('hintShoot', false);
    if (n % this.cfg.player.rewardEvery === 0) this.after(1.6, () => this.offerReward());
    else this.after(1.2, () => this.startBreak());
  }

  startBreak() {
    const P = this.cfg.player;
    this.phase = 'break';
    this.breakT = this.cfg.waves.breakSeconds;
    this.breakStartS = this.sP;
    const crit = (this.health / this.maxHealth) * 100 < P.criticalPct;
    this.recovering = crit && !this.hasKit;
    this.recoverFrom = this.health;
    this.recoverT = 0;
    this.show('breakBox', true);
  }

  updateBreak(dt) {
    const P = this.cfg.player;
    const box = $('breakBox');
    if (this.recovering) {
      const target = (this.maxHealth * P.recoverTo) / 100;
      if (Math.hypot(this.vel, this.velX) < 0.2) this.recoverT += dt;
      const p = Math.min(1, this.recoverT / P.recoverSeconds);
      this.health = Math.max(this.health, this.recoverFrom + (target - this.recoverFrom) * p);
      this.updateHealthUI();
      box.classList.add('recover');
      $('breakText').textContent = 'CATCHING YOUR BREATH…';
      $('breakSub').textContent = `Stand still to recover to ${P.recoverTo}% health`;
      $('breakFill').style.width = `${p * 100}%`;
      if (p >= 1) {
        this.recovering = false;
        this.sound.play('heal');
      }
      if (this.sP > this.breakStartS + 4) this.startWave(this.wave + 1);
      return;
    }
    box.classList.remove('recover');
    this.breakT -= dt;
    $('breakText').textContent = `WAVE ${this.wave + 1} IN ${Math.max(0, Math.ceil(this.breakT))}`;
    $('breakSub').textContent = 'Walk forward to start it now';
    $('breakFill').style.width = `${(1 - this.breakT / this.cfg.waves.breakSeconds) * 100}%`;
    if (this.breakT <= 0 || this.sP > this.breakStartS + 4) this.startWave(this.wave + 1);
  }

  // ------------------------------------------------------------ rewards
  offerReward() {
    if (this.state !== 'play') return;
    const p = pickPowerup(this.wave, this.owned, Object.keys(this.cfg.weapons.list).length);
    const list = $('choices');
    list.innerHTML = '';
    const coin = (color, icon) => `<div class="coin3d"><div style="--c:${color}"><span>${ICON[icon] || ''}</span></div></div>`;
    // health kit (always offered)
    const kit = document.createElement('button');
    kit.className = 'choice' + (this.hasKit ? ' off' : '');
    kit.style.setProperty('--c', KIT.color);
    kit.innerHTML = `${coin(KIT.color, 'kit')}<h3>HEALTH KIT</h3><p>Heals ${this.cfg.player.kitHeal}% of your health. Use it any time.</p>${this.hasKit ? '<span class="tag">YOU ALREADY CARRY ONE</span>' : '<span class="tag">TAP TO TAKE</span>'}`;
    kit.onclick = () => !this.hasKit && this.choose(KIT);
    list.appendChild(kit);
    // random power-up
    const pw = document.createElement('button');
    pw.className = 'choice';
    pw.style.setProperty('--c', p.color);
    let extra = '<span class="tag">LASTS THE WHOLE RUN</span>';
    let offer = p;
    if (p.special === 'weapon') {
      const ids = Object.keys(this.cfg.weapons.list).filter((id) => id !== this.weaponId);
      const id = ids[(Math.random() * ids.length) | 0];
      const nw = this.cfg.weapons.list[id];
      offer = { ...p, weaponId: id, name: nw.name.toUpperCase(), desc: 'A different pistol: compare before you choose.' };
      extra = this.compareTable(this.weapon, nw);
    }
    pw.innerHTML = `${coin(p.color, p.icon)}<h3>${offer.name.toUpperCase()}</h3><p>${offer.desc}</p>${extra}`;
    pw.onclick = () => this.choose(offer);
    list.appendChild(pw);
    $('rewardTitle').textContent = 'CHOOSE YOUR REWARD';
    this.sound.play('coin');
    this.openModal('reward');
  }

  compareTable(a, b) {
    const sa = this.stats(a), sb = this.stats(b);
    const row = (label, x, y, better, fmt) => {
      const cls = x === y ? '' : better(y, x) ? 'up' : 'down';
      return `<tr><td>${label}</td><td>${fmt(x)}</td><td class="${cls}">${fmt(y)}</td></tr>`;
    };
    const hi = (n, o) => n > o, lo = (n, o) => n < o;
    return `<table class="cmp"><tr><th></th><th>NOW</th><th>NEW</th></tr>
      ${row('Damage', Math.round(sa.damage), Math.round(sb.damage), hi, (v) => v)}
      ${row('Shots / sec', +(1 / sa.fireDelay).toFixed(1), +(1 / sb.fireDelay).toFixed(1), hi, (v) => v)}
      ${row('Magazine', sa.mag, sb.mag, hi, (v) => v)}
      ${row('Reload', +sa.reload.toFixed(2), +sb.reload.toFixed(2), lo, (v) => v + 's')}
    </table>`;
  }

  choose(p) {
    this.closeModal('reward');
    this.sound.play('coin');
    if (p.id === 'kit') {
      this.hasKit = true;
      this.showEffect(KIT.color, 'kit', 'HEALTH KIT', 'Tap the kit at the bottom of the screen to heal whenever you need it.', 'REWARD TAKEN');
    } else {
      this.owned[p.id] = (this.owned[p.id] || 0) + 1;
      if (p.special === 'weapon') {
        this.setWeapon(p.weaponId);
        this.reloading = 0;
        this.ammo = this.stats().mag;
        this.view.lowerTarget = 0;
      } else p.apply(this.perks, this);
      this.showEffect(p.color, p.icon, p.name, p.desc);
      this.show('coinBtn', true);
      $('coinCount').textContent = Object.values(this.owned).reduce((a, b) => a + b, 0);
    }
    this.buildAmmoUI();
    this.updateHealthUI(true);
    this.updateHUD();
    this.after(0.3, () => this.startBreak());
  }

  showEffect(color, icon, name, desc, head = 'POWER-UP IN EFFECT') {
    const e = $('effect');
    e.style.setProperty('--c', color);
    $('effectCoin').innerHTML = `<div class="coin3d" style="width:100%"><div style="--c:${color}"><span>${ICON[icon] || ''}</span></div></div>`;
    e.querySelector('.effect-head').textContent = head;
    $('effectName').textContent = name.toUpperCase();
    $('effectDesc').textContent = desc;
    e.classList.remove('hidden');
    e.style.animation = 'none';
    void e.offsetWidth;
    e.style.animation = '';
    clearTimeout(this.effectTO);
    this.effectTO = setTimeout(() => e.classList.add('hidden'), 2700);
  }

  openPerks() {
    const list = $('perkList');
    const ids = Object.keys(this.owned);
    list.innerHTML = ids.length
      ? ids
          .map((id) => {
            const p = POWERUPS.find((x) => x.id === id);
            const name = p.special === 'weapon' ? 'New Sidearm' : p.name;
            return `<div class="perk" style="--c:${p.color}"><div class="coin3d"><div style="--c:${p.color}"><span>${ICON[p.icon]}</span></div></div><div><b>${name.toUpperCase()}</b><p>${p.desc}</p></div><span class="n">×${this.owned[id]}</span></div>`;
          })
          .join('')
      : '<p class="empty">No power-ups yet.</p>';
    const s = this.stats();
    $('gunStats').innerHTML = `<b>${this.weapon.name}</b> · damage ${Math.round(s.damage)} · ${(1 / s.fireDelay).toFixed(1)} shots/s · ${s.mag} rounds · reload ${s.reload.toFixed(2)}s · max health ${this.maxHealth}`;
    this.openModal('perks');
  }

  // ------------------------------------------------------------ weapon
  setWeapon(id) {
    const list = this.cfg.weapons.list;
    this.weaponId = list[id] ? id : Object.keys(list)[0];
    this.weapon = list[this.weaponId];
    this.view.setWeapon({ ...this.weapon, imageUrl: this.weapon.image ? resolveUrl(this.weapon.image, this.apiBase) : '' });
    this.view.setHand(this.cfg.weapons.hand);
  }

  stats(w = this.weapon) {
    const p = this.perks;
    return { damage: w.damage * p.damageMul, fireDelay: w.fireDelay * p.fireMul, mag: Math.round(w.mag + p.magBonus), reload: w.reload * p.reloadMul };
  }

  reload() {
    if (this.state !== 'play' || this.paused || this.reloading > 0) return;
    const s = this.stats();
    if (this.ammo >= s.mag) return;
    this.reloading = s.reload;
    this.view.lowerTarget = 1;
    this.sound.play('reload', { dur: s.reload });
    $('reloadBtn').classList.add('busy');
    $('reloadBtn').classList.remove('need');
    this.show('hintReload', false);
  }

  onTap(e) {
    if (this.state !== 'play' || this.paused) return;
    const r = $('c').getBoundingClientRect();
    _n.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.view.aimAt(_n.x, _n.y);
    this.raycaster.setFromCamera(_n, this.camera);
    // tapping a dropped health kit picks it up
    if (this.drop.active && !this.hasKit && this.raycaster.intersectObject(this.drop.hit, false).length) {
      this.pickKit();
      return;
    }
    if (this.reloading > 0) return;
    if (this.ammo <= 0) {
      this.sound.play('empty');
      if (this.cfg.player.autoReload) this.reload();
      else this.show('hintReload', true);
      return;
    }
    if (this.cooldown > 0) return;
    const s = this.stats();
    this.ammo--;
    this.cooldown = s.fireDelay;
    this.view.fire();
    if (this.cfg.lighting.muzzleFlash) this.muzzleT = 0.06;
    this.sound.play('shot', { alt: [`gun:${this.weaponId}`], shape: this.weapon.shape });
    const hits = this.zombies.raycast(this.raycaster);
    const targets = hits.slice(0, 1 + (this.perks.pierce ? 1 : 0));
    let marker = 'miss';
    targets.forEach((h, i) => {
      const head = h.part === 'head';
      let dmg = s.damage * (head ? this.cfg.player.headshotMul + this.perks.headBonus : 1) * (i ? 0.6 : 1);
      const killed = this.zombies.damage(h.zombie, dmg, h.point);
      if (head) this.headshots++;
      if (i === 0) marker = head ? 'hit head' : 'hit';
      if (this.perks.splash) {
        for (const z of this.zombies.near(h.zombie.inst.root.position, 2.5)) if (z !== h.zombie) this.zombies.damage(z, s.damage * this.perks.splash, z.inst.root.position.clone().setY(1.2));
      }
      void killed;
    });
    if (targets.length) {
      this.firstHit = true;
      this.show('hintShoot', false);
    }
    this.marker(e.clientX - r.left, e.clientY - r.top, marker, marker.includes('head') ? 'HEADSHOT' : '');
    if (this.ammo === 0) {
      if (this.cfg.player.autoReload) this.after(0.25, () => this.reload());
      else this.show('hintReload', true);
    } else if (this.ammo <= 1 && this.tutorial) {
      this.show('hintReload', true);
    }
    this.updateAmmoUI();
  }

  marker(x, y, cls, text) {
    const m = document.createElement('div');
    m.className = 'mk ' + cls;
    m.style.left = x + 'px';
    m.style.top = y + 'px';
    $('markers').appendChild(m);
    setTimeout(() => m.remove(), 500);
    if (text) {
      const t = document.createElement('div');
      t.className = 'mk-text';
      t.textContent = text;
      t.style.left = x + 'px';
      t.style.top = y + 'px';
      $('markers').appendChild(t);
      setTimeout(() => t.remove(), 800);
    }
  }

  // ------------------------------------------------------------ health
  playerHit(z) {
    if (this.state !== 'play') return;
    this.health -= z.dmg;
    this.hurtShake = 0.35;
    this.sound.play('hurt');
    const h = $('hurt');
    h.classList.remove('hit');
    void h.offsetWidth;
    h.classList.add('hit');
    if (navigator.vibrate) try { navigator.vibrate(80); } catch {}
    if (this.health <= 0 && this.perks.secondWind && !this.usedSecondWind) {
      this.usedSecondWind = true;
      this.health = this.maxHealth * 0.25;
      this.banner('SECOND WIND!', 'NOT TODAY');
    }
    if (this.health <= 0) {
      this.health = 0;
      this.die();
    }
    this.updateHealthUI();
  }

  heal(amount, fx = true) {
    this.health = Math.min(this.maxHealth, this.health + amount);
    if (fx) {
      this.sound.play('heal');
      this.showTint('#3dff8b');
    }
    this.updateHealthUI();
  }

  useKit() {
    if (!this.hasKit || this.state !== 'play' || this.paused || this.health >= this.maxHealth) return;
    this.hasKit = false;
    this.heal((this.maxHealth * this.cfg.player.kitHeal) / 100);
    if (this.phase === 'break') this.recovering = false;
    this.updateHUD();
  }

  showTint(color) {
    const t = $('tint');
    t.style.background = `radial-gradient(ellipse at center, transparent 30%, ${color}88 100%)`;
    t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
  }

  spawnDrop(s, x) {
    const d = this.drop;
    d.active = true;
    d.s = s;
    d.x = Math.max(-3, Math.min(3, x));
    d.group.visible = true;
    this.road.toWorld(d.s, d.x, 0, d.group.position);
  }
  hideDrop() {
    this.drop.active = false;
    this.drop.group.visible = false;
  }
  pickKit() {
    this.hasKit = true;
    this.hideDrop();
    this.sound.play('coin');
    this.banner('HEALTH KIT', 'TAP IT TO HEAL');
    this.updateHUD();
  }

  die() {
    this.state = 'dead';
    this.deadT = 0;
    this.stopMoving();
    this.show('breakBox', false);
    const score = this.score + Math.floor(this.maxS);
    this.finalScore = score;
    const S = this.session;
    let label;
    if (S.final) label = 'YOUR FINAL SCORE';
    else {
      // trial: personal best stays on this device only
      const best = Number(localStorage.getItem('bc-best') || 0);
      const isBest = score > best;
      if (isBest) {
        localStorage.setItem('bc-best', score);
        localStorage.setItem('bc-bestWave', this.wave);
      }
      label = isBest ? 'NEW BEST SCORE!' : `SCORE · BEST ${Math.max(best, score)}`;
    }
    $('overTitle').textContent = 'THE CITY TOOK YOU';
    $('overStats').innerHTML = `
      <div><b>${this.wave}</b><span>WAVE</span></div>
      <div><b>${this.kills}</b><span>KILLS</span></div>
      <div><b>${this.headshots}</b><span>HEADSHOTS</span></div>
      <div><b>${Math.floor(this.maxS)} m</b><span>DISTANCE</span></div>
      <div class="best"><b>${score}</b><span>${label}</span></div>`;
    $('submitBox').classList.add('hidden');
    if (S.final) this.endFinalRun(); // trial scores are never sent anywhere
    this.after(1.8, () => {
      $('lowHp').classList.remove('on');
      this.show('hud', false);
      this.show('over', true);
    });
    this.post('gameover', { mode: S.mode, wave: this.wave, kills: this.kills, headshots: this.headshots, distance: Math.floor(this.maxS), score, timeTaken: Math.round((this.runTime || 0) * 10) / 10 });
  }

  // tell a hosting platform (iframe parent) what happened
  post(type, data) {
    try {
      if (window.parent !== window) window.parent.postMessage({ source: 'blackout-city', type, ...data }, '*');
    } catch {}
  }

  // ------------------------------------------------------------ HUD
  updateHealthUI(force) {
    const pct = Math.max(0, this.health / this.maxHealth);
    const key = Math.round(pct * 1000) + ':' + this.maxHealth;
    if (key === this._hpKey && !force) return;
    this._hpKey = key;
    $('hbar').style.setProperty('--hpScale', Math.min(1.8, this.maxHealth / 100));
    $('hfill').style.width = pct * 100 + '%';
    $('hghost').style.width = pct * 100 + '%';
    $('htext').textContent = `${Math.ceil(this.health)} / ${this.maxHealth}`;
    const crit = pct * 100 <= this.cfg.sound.heartbeatBelow;
    $('hbar').classList.toggle('crit', crit);
    $('lowHp').classList.toggle('on', crit && this.state === 'play');
    this.updateKitUI();
  }

  updateKitUI() {
    const k = $('kitBtn');
    k.classList.toggle('hidden', !this.hasKit);
    k.classList.toggle('urgent', this.hasKit && this.health / this.maxHealth < 0.35);
    k.classList.toggle('full', this.health >= this.maxHealth);
  }

  buildAmmoUI() {
    const mag = this.stats().mag;
    const el = $('ammo');
    el.style.setProperty('--rows', Math.min(mag, 6));
    el.innerHTML = '<i></i>'.repeat(mag);
    this.updateAmmoUI();
  }
  updateAmmoUI() {
    const bullets = $('ammo').children;
    for (let i = 0; i < bullets.length; i++) bullets[i].classList.toggle('spent', i >= this.ammo);
    $('reloadBtn').classList.toggle('need', this.ammo === 0 && !this.reloading);
  }

  updateHUD() {
    if (!this.W) return;
    $('waveLbl').textContent = `WAVE ${this.wave}`;
    const left = Math.max(0, this.W.count - this.W.resolved);
    $('leftLbl').textContent = this.phase === 'wave' ? `${left} LEFT` : `${Math.floor(this.maxS || 0)} m`;
    this.updateKitUI();
  }

  // ------------------------------------------------------------ loop
  tick() {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.frameStat(dt);
    if (!this.paused) {
      this.time += dt;
      this.update(dt);
    }
    this.render();
  }

  update(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) {
        this.timers.splice(i, 1);
        t.fn();
      }
    }
    if (this.state === 'play') this.updatePlay(dt);
    else if (this.state === 'preview') this.updatePreview(dt);
    this.updateCamera(dt);
    this.zombies.update(dt, this.time);
    this.world.update(this.sP, this.time, dt, this.camera.position);
    this.effects.update(dt);
    if (this.view) this.view.update(dt, Math.hypot(this.vel || 0, this.velX || 0) > 0.3, this.time);
    // muzzle flash light in the world
    this.muzzleT = (this.muzzleT || 0) - dt;
    this.muzzle.intensity = this.muzzleT > 0 ? 12 : 0;
    this.flashlight.intensity = this.flashOn && this.state !== 'menu' ? this.cfg.lighting.flashlightIntensity * (0.96 + 0.04 * Math.sin(this.time * 31)) : 0;
    if (this.state === 'menu') {
      this.lastMenuGroan -= dt;
      if (this.lastMenuGroan < 0) {
        this.lastMenuGroan = 5 + Math.random() * 6;
        this.sound.play('groan', { vol: 0.15, pan: Math.random() - 0.5 });
      }
    }
  }

  updatePlay(dt) {
    this.runTime += dt;
    this.saveT = (this.saveT || 0) - dt;
    if (this.saveT <= 0 && this.session.final) {
      this.saveT = 1;
      this.saveFinalProgress();
    }
    const P = this.cfg.player;
    // movement: joystick / keys. Forward-back along the road (with a limit on how
    // far back) and sideways across it.
    const K = this.keys;
    let jy = this.input.jy, jx = this.input.jx;
    if (K.size) {
      jy = (K.has('f') ? 1 : 0) - (K.has('b') ? 1 : 0);
      jx = (K.has('r') ? 1 : 0) - (K.has('l') ? 1 : 0);
    }
    const want = jy >= 0 ? jy * P.moveSpeed : jy * P.moveSpeed * 0.75;
    const wantX = jx * P.moveSpeed * 0.8;
    this.vel += (want - this.vel) * Math.min(1, dt * 8);
    this.velX += (wantX - this.velX) * Math.min(1, dt * 8);
    const minS = Math.max(0, this.maxS - P.backLimit);
    this.sP = Math.max(minS, this.sP + this.vel * dt);
    if (this.sP <= minS && this.vel < 0) this.vel = 0;
    const edge = ROAD_HALF - 0.6;
    this.pX = Math.max(-edge, Math.min(edge, this.pX + this.velX * dt));
    if (Math.abs(this.pX) >= edge) this.velX = 0;
    this.maxS = Math.max(this.maxS, this.sP);
    this.moved += Math.hypot(this.vel, this.velX) * dt;
    if (this.moved > 3) this.show('hintMove', false);
    this.road.toWorld(this.sP, this.pX, 1.2, this.playerPos);

    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        this.reloading = 0;
        this.ammo = this.stats().mag;
        this.view.lowerTarget = 0;
        $('reloadBtn').classList.remove('busy');
        this.updateAmmoUI();
      }
    }

    // waves
    if (this.phase === 'wave') {
      const W = this.W;
      W.spawnT -= dt;
      if (W.spawnT <= 0 && W.spawned < W.count && this.zombies.active + W.pending < W.maxAlive) {
        this.spawnOne();
        W.spawnT = W.interval * (0.7 + Math.random() * 0.6);
      }
      if (W.spawned >= W.count && W.pending === 0 && W.resolved >= W.count) this.waveCleared();
      this.updateHUD();
    } else if (this.phase === 'break') this.updateBreak(dt);

    // dropped kit
    const d = this.drop;
    if (d.active) {
      d.box.rotation.y += dt * 2;
      d.box.position.y = 0.45 + Math.sin(this.time * 3) * 0.08;
      if (!this.hasKit && Math.abs(d.s - this.sP) < 1.8 && Math.abs(d.x - this.pX) < 1.8) this.pickKit();
      else if (d.s < this.sP - 10) this.hideDrop();
    }
    // heartbeat when low
    if (this.health / this.maxHealth * 100 <= this.cfg.sound.heartbeatBelow) {
      this.beatT = (this.beatT || 0) - dt;
      if (this.beatT <= 0) {
        this.beatT = 1.0;
        this.sound.play('heartbeat');
      }
    }
  }

  updateCamera(dt) {
    const cam = this.camera;
    if (this.state === 'menu' || this.state === 'done') {
      this.road.toWorld(0, 0, 1.7, cam.position);
      this.road.toWorld(12, Math.sin(this.time * 0.15) * 2, 1.9 + Math.sin(this.time * 0.23) * 0.3, _v);
      cam.lookAt(_v);
      return;
    }
    this.bobT = (this.bobT || 0) + dt * Math.hypot(this.vel || 0, this.velX || 0) * 2.4;
    const bob = Math.sin(this.bobT) * 0.045;
    this.road.toWorld(this.sP, this.pX, 1.65 + bob, cam.position);
    this.road.toWorld(this.sP + 8, this.pX, 1.45, _v);
    cam.lookAt(_v);
    cam.rotateZ(-(this.velX || 0) * 0.006); // slight lean when stepping sideways
    if (this.hurtShake > 0) {
      this.hurtShake -= dt;
      const k = this.hurtShake * 0.12;
      cam.rotateZ((Math.random() - 0.5) * k);
      cam.rotateX((Math.random() - 0.5) * k);
    }
    if (this.state === 'dead') {
      this.deadT += dt;
      const p = Math.min(1, this.deadT / 1.2);
      cam.position.y = 1.65 - 1.3 * p * p;
      cam.rotateZ(p * 1.1);
      cam.rotateX(-p * 0.4);
      if (this.view) this.view.lowerTarget = 1;
    }
  }

  render() {
    const r = this.renderer;
    if (this.previewFocus) r.info.reset();
    // reflection probe: a full capture for a new street, then one face every other frame
    if (this.probe) {
      if (this.probe.stale) {
        this.probe.stale = false;
        this.probe.capture(this.camera.position);
      } else this.probe.update(this.camera.position);
    }
    r.clear();
    r.render(this.scene, this.camera);
    const gun = this.state !== 'menu' && this.state !== 'done' && !(this.state === 'preview' && this.previewFocus !== 'weapons');
    if (gun && this.view && this.view.root.visible) {
      this.view.syncLights(this);
      this.view.render(r);
    }
    if (this.previewFocus && this.previewFocus !== 'home') this.previewStats();
  }

  // ------------------------------------------------------------ admin live preview
  // The admin panel shows this page in an iframe (?preview=weapons|lighting|world|home)
  // and posts its unsaved settings; they are applied here without a reload.
  startPreview(focus) {
    this.previewFocus = focus;
    this.renderer.info.autoReset = false;
    this.zombies.clear();
    ['hud', 'pause', 'over', 'reward', 'perks', 'info', 'countdown', 'effect', 'loading'].forEach((s) => this.show(s, false));
    if (focus === 'home') {
      this.toMenu();
      return;
    }
    this.show('home', false);
    this.state = 'preview';
    Object.assign(this, { sP: 0, maxS: 0, vel: 0, pX: 0, velX: 0, timers: [], prevShotT: 1, prevShots: 0, prevLeapT: 3 });
    this.road.toWorld(0, 0, 1.2, this.playerPos);
    this.world.ensureAround(0);
    this.setWeapon(this.previewWeapon || this.cfg.weapons.start);
    this.reloading = 0;
    this.view.lowerTarget = 0;
    $('gunImg').style.visibility = focus === 'weapons' ? '' : 'hidden';
    const wave = { hp: 1, dmg: 1, speed: 1 };
    [['walker', 9, -2.2], ['brute', 13, 1.6], ['runner', 17, -0.4], ['bloater', 20, 2.4], ['walker', 22, 2.8], ['walker', 27, -2.9]].forEach(([t, s, x]) => this.zombies.spawn(t, { s, x, wave, idle: true }));
  }

  applyPreview(cfg, msg = {}) {
    const old = this.cfg;
    this.cfg = cfg;
    this.world.cfg = cfg;
    if (msg.weapon) this.previewWeapon = msg.weapon;
    this.applyLighting();
    this.world.setLighting();
    const G = cfg.general;
    $('t1').textContent = G.title1;
    $('t2').textContent = G.title2;
    $('tagline').textContent = G.tagline;
    // anything baked into the street when it is built → rebuild it (same random seed)
    const pick = (c) => JSON.stringify([c.world, c.lighting.lampsOffPct, c.lighting.lampsFlickerPct, c.lighting.signsFlicker, c.lighting.windowsLitPct, c.lighting.windowColor]);
    if (pick(old) !== pick(cfg)) {
      this.road = new Road(this.seed, cfg.world.roadCurve);
      this.world.road = this.road;
      this.world.clear();
      this.world.ensureAround(this.sP);
    }
    if (this.state === 'preview') {
      this.setWeapon(this.previewWeapon || cfg.weapons.start);
      this.reloading = 0;
      this.view.lowerTarget = 0;
    }
  }

  updatePreview(dt) {
    const f = this.previewFocus;
    // walk slowly down the street (not for the pistol view)
    if (f !== 'weapons') {
      this.vel = 1.6;
      this.sP += this.vel * dt;
      if (this.sP > 240) {
        this.sP = 0;
        this.world.ensureAround(0);
      }
    } else this.vel = 0;
    this.road.toWorld(this.sP, 0, 1.2, this.playerPos);
    // keep a few zombies standing ahead
    for (const z of this.zombies.list) {
      if (z.idle && z.state === 'idle' && z.s < this.sP + 6) {
        z.s += 24 + Math.random() * 6;
        z.x = (Math.random() * 2 - 1) * 3.3;
      }
    }
    // pistol: aim at a zombie, fire, reload every few shots
    if (f === 'weapons') {
      this.prevShotT -= dt;
      if (this.reloading > 0) {
        this.reloading -= dt;
        if (this.reloading <= 0) this.view.lowerTarget = 0;
      } else if (this.prevShotT <= 0) {
        const s = this.stats();
        const list = this.zombies.list.filter((z) => z.state === 'idle');
        const z = list[(Math.random() * list.length) | 0];
        if (z) {
          _v.copy(z.inst.root.position).setY(z.inst.tpl.height * (Math.random() < 0.4 ? 0.88 : 0.6)).project(this.camera);
          this.view.aimAt(_v.x, _v.y, 0.9);
        }
        this.after(0.12, () => {
          this.view.fire();
          if (this.cfg.lighting.muzzleFlash) this.muzzleT = 0.06;
        });
        this.prevShots++;
        this.prevShotT = Math.max(0.5, s.fireDelay) + 0.6;
        if (this.prevShots % Math.min(s.mag, 5) === 0) {
          this.after(0.5, () => {
            this.reloading = s.reload;
            this.view.lowerTarget = 1;
          });
          this.prevShotT += s.reload + 0.6;
        }
      }
    }
    // lighting / world: now and then a window glows red and a zombie leaps out
    if (f === 'lighting' || f === 'world') {
      this.prevLeapT -= dt;
      if (this.prevLeapT <= 0 && this.zombies.list.length < 9) {
        this.prevLeapT = 6;
        const wins = this.world.windowsBetween(this.sP + 10, this.sP + 20);
        if (wins.length) {
          const w = wins[(Math.random() * wins.length) | 0];
          const glow = this.world.flashWindow(w, 0.9);
          this.after(0.9, () => {
            this.world.breakWindow(glow);
            if (this.state !== 'preview') return;
            this.effects.glass(this.road.toWorld(w.s, w.side * (w.fx - 0.3), w.y, new THREE.Vector3()));
            const x = w.side * (w.fx - 0.4);
            this.zombies.spawn('walker', { s: w.s, x, wave: { hp: 1, dmg: 1, speed: 1 }, idle: true, leapFrom: { s: w.s, x, y: w.sill } });
          });
        }
      }
    }
  }

  previewStats() {
    this.statT = (this.statT || 0) + 1;
    this.statF = (this.statF || 0) + 1;
    const now = performance.now();
    if (!this.statAt) this.statAt = now;
    if (now - this.statAt < 500) return;
    const fps = Math.round((this.statF * 1000) / (now - this.statAt));
    this.statF = 0;
    this.statAt = now;
    let el = $('pvStats');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pvStats';
      el.className = 'pv-stats';
      $('app').appendChild(el);
    }
    const i = this.renderer.info.render;
    el.textContent = `${fps} fps · ${i.calls} draw calls · ${Math.round(i.triangles / 1000)}k triangles · sharpness ${this.pixelRatio.toFixed(2)}`;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 80 : 66;
    this.camera.updateProjectionMatrix();
    this.view.resize(w, h);
  }

  // drop resolution on slow devices (only ever lowers it)
  frameStat(dt) {
    if (!this.cfg.performance.autoQuality || this.state !== 'play' || this.paused) return;
    this.fs = this.fs || { t: 0, n: 0 };
    this.fs.t += dt;
    this.fs.n++;
    if (this.fs.t >= 3) {
      const fps = this.fs.n / this.fs.t;
      this.fs = { t: 0, n: 0 };
      // slow: first freeze the reflections, then plain gun edges, then lower sharpness
      if (fps < 40 && this.probe?.live) {
        this.probe.live = false;
        this.probe.stale = true;
      } else if (fps < 40 && this.view.smooth) this.view.smooth = false;
      else if (fps < 40 && this.pixelRatio > 0.75) {
        this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
        this.renderer.setPixelRatio(this.pixelRatio);
        this.resize();
      }
    }
  }
}

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
