import * as THREE from 'three';
import { radial } from './textures.js';
import { buildTemplate, instantiate, updateTemplateLook, updateHalo } from './zombieFactory.js';
import { ZOMBIE_TYPES } from '../shared/defaults.js';
import { ROAD_HALF } from './road.js';

const LANE = ROAD_HALF - 0.45; // zombies use the whole road width
const rndLane = () => (Math.random() * 2 - 1) * LANE;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const barGeo = new THREE.PlaneGeometry(1, 0.09);
const fillGeo = new THREE.PlaneGeometry(1, 0.09).translate(0.5, 0, 0);
const barBg = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.65, depthTest: false, fog: false });
const barFill = new THREE.MeshBasicMaterial({ color: 0xff2238, depthTest: false, fog: false });

// Zombie life: leap (from a window) → walk/run at the player → attack once →
// "pass" (shoves past and walks off behind the player) | dead.
export class Zombies {
  constructor(game) {
    this.g = game;
    this.templates = {};
    this.pools = Object.fromEntries(ZOMBIE_TYPES.map((t) => [t, []]));
    this.list = [];
    this.hitboxes = [];
    // a few real coloured lights, handed each frame to: glowing windows, leaping
    // zombies, then the nearest zombies (fixed count = no shader recompiles)
    const n = Math.max(0, Math.min(4, game.cfg.lighting.zombieLights | 0));
    this.lights = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xff3040, 0, 8, 1.5);
      game.scene.add(l);
      this.lights.push(l);
    }
    this._cand = [];
    this.blasts = []; // bloater bursts lighting the street for a moment
    this.flashes = [];
  }

  async load(cfg, apiBase) {
    await Promise.all(ZOMBIE_TYPES.map(async (t) => {
      this.templates[t] = await buildTemplate(t, cfg.zombies[t], cfg.animations, apiBase);
    }));
    // warm the pools a little so the first wave does not stutter
    for (const t of ZOMBIE_TYPES) for (let i = 0; i < 2; i++) this.pools[t].push(this.make(t));
  }

  make(type) {
    const inst = instantiate(this.templates[type]);
    const bar = new THREE.Group();
    const bg = new THREE.Mesh(barGeo, barBg);
    const fill = new THREE.Mesh(fillGeo, barFill);
    fill.position.set(-0.5, 0, 0.001);
    bg.scale.x = 1.04;
    bar.add(bg, fill);
    bar.renderOrder = 999;
    bg.renderOrder = fill.renderOrder = 999;
    bar.visible = false;
    bar.scale.setScalar(type === 'brute' || type === 'bloater' ? 0.9 : 0.6);
    return { inst, bar, fill };
  }

  spawn(type, { s, x, wave, leapFrom = null, idle = false }) {
    const cfg = this.g.cfg.zombies[type];
    const pooled = this.pools[type].pop() || this.make(type);
    const z = {
      type, ...pooled, cfg,
      s, x, y: 0,
      maxHp: Math.round(cfg.health * wave.hp),
      speed: cfg.speed * wave.speed * (0.9 + Math.random() * 0.2),
      dmg: Math.round(cfg.damage * wave.dmg),
      state: 'walk', t: 0, attacked: false, barT: 0, slowT: 0, staggerT: 0, deadT: 0,
      targetX: this.freeLane(s),
      wanderT: 2 + Math.random() * 4,
      groanT: 1 + Math.random() * 5,
      side: Math.sign(x) || 1,
      idle,
    };
    z.hp = z.maxHp;
    z.kb = null;
    z.inst.reset();
    z.inst.root.visible = true;
    z.inst.root.scale.setScalar(1);
    z.inst.hitboxes.forEach((h) => (h.userData.zombie = z));
    this.g.scene.add(z.inst.root, z.bar);
    z.bar.visible = false;
    if (leapFrom) {
      z.state = 'leap';
      const land = Math.sign(leapFrom.x) * (0.6 + Math.random() * (LANE - 0.6));
      z.leap = { s0: leapFrom.s, x0: leapFrom.x, y0: leapFrom.y, s1: leapFrom.s - 2.5, x1: land, dur: 1.0 };
      z.targetX = land;
      z.s = leapFrom.s;
      z.x = leapFrom.x;
      z.y = leapFrom.y;
      z.inst.play('jump', { fade: 0 });
    } else if (idle) {
      z.state = 'idle';
      z.inst.play('idle', { fade: 0 });
      z.inst.mixer.update(Math.random() * 2);
    } else this.loco(z, 0);
    this.list.push(z);
    this.hitboxes.push(...z.inst.hitboxes);
    this.place(z, true);
    return z;
  }

  // a lane across the road that is not already crowded near this distance
  freeLane(s) {
    let best = rndLane(), bestScore = -1;
    for (let k = 0; k < 5; k++) {
      const x = rndLane();
      let score = 9;
      for (const o of this.list) if (o.state !== 'dead' && Math.abs(o.s - s) < 10) score = Math.min(score, Math.abs(o.targetX - x));
      if (score > bestScore) {
        bestScore = score;
        best = x;
      }
    }
    return best;
  }

  loco(z, fade = 0.2) {
    const fast = z.speed > 2.4;
    const base = z.cfg.speed || 1;
    z.inst.play(fast ? 'run' : 'walk', { fade, timeScale: Math.max(0.6, Math.min(1.8, z.speed / base)) });
  }

  place(z, face) {
    const road = this.g.road;
    road.toWorld(z.s, z.x, z.y, z.inst.root.position);
    if (face) {
      const p = this.g.playerPos;
      _a.subVectors(p, z.inst.root.position);
      z.inst.root.rotation.y = Math.atan2(_a.x, _a.z);
    }
  }

  update(dt, time) {
    const g = this.g, sP = g.sP;
    for (const t of ZOMBIE_TYPES) if (this.templates[t]) updateTemplateLook(this.templates[t], time);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i];
      z.t += dt;
      z.slowT -= dt;
      // thrown back by a bloater blast
      if (z.kb && z.kb.t > 0 && z.state !== 'dead' && z.state !== 'gone') {
        z.kb.t -= dt;
        const f = Math.max(0, z.kb.t / 0.35);
        z.s += z.kb.s * f * dt * 2;
        z.x = Math.max(-LANE, Math.min(LANE, z.x + z.kb.x * f * dt * 2));
      }
      const spd = z.speed * (z.slowT > 0 ? 1 - g.perks.slow : 1);
      const root = z.inst.root;
      switch (z.state) {
        case 'idle':
          this.place(z, true);
          break;
        case 'leap': {
          const L = z.leap, p = Math.min(1, z.t / L.dur);
          z.s = L.s0 + (L.s1 - L.s0) * p;
          z.x = L.x0 + (L.x1 - L.x0) * p;
          z.y = Math.max(0, L.y0 * (1 - p) + Math.sin(p * Math.PI) * 1.2);
          road(this, z);
          if (p >= 1) {
            z.state = 'walk';
            z.y = 0;
            z.t = 0;
            g.effects.burst(root.position, { n: 8, color: [0.25, 0.22, 0.2], speed: 1.5, up: 0.6 });
            this.loco(z, 0.15);
          }
          break;
        }
        case 'walk': {
          if (z.staggerT > 0) {
            z.staggerT -= dt;
            if (z.staggerT <= 0) this.loco(z);
            this.place(z, true);
            break;
          }
          const ds = z.s - sP, pX = g.pX || 0;
          // far away: drift along its own lane (and sometimes change lane);
          // close in: close on the player, from the side it is on
          z.wanderT -= dt;
          if (z.wanderT <= 0 && ds > 12) {
            z.wanderT = 3 + Math.random() * 4;
            z.targetX = Math.max(-LANE, Math.min(LANE, z.targetX + (Math.random() - 0.5) * 3));
          }
          const close = Math.max(0, Math.min(1, (10 - ds) / 7));
          const side = Math.sign(z.targetX - pX) * Math.min(0.9, Math.abs(z.targetX - pX) * 0.3);
          const tx = z.targetX + (pX + side - z.targetX) * close;
          // steer in road space: forward towards the player, sideways towards tx
          const fs = -ds;
          const fx = (tx - z.x) * (close > 0 ? 2.2 : 1.2);
          const len = Math.hypot(fs, fx) || 1;
          const sideCap = close > 0 ? 1 : 0.45; // walk mostly forward while far
          z.s += (fs / len) * spd * dt;
          z.x += Math.max(-sideCap, Math.min(sideCap, fx / len)) * spd * dt;
          z.x = Math.max(-LANE, Math.min(LANE, z.x));
          // bloater: stops close to you, swells and bursts
          if (z.type === 'bloater' && Math.abs(z.s - sP) < 2.4 && Math.abs(z.x - pX) < 2) {
            z.state = 'fuse';
            z.t = 0;
            z.inst.play('attack', { fade: 0.1, timeScale: 0.6 });
            g.sound.play('zombieAttack', { alt: ['z:bloater:attack'], type: 'bloater', pan: Math.max(-1, Math.min(1, (z.x - pX) / 4)) });
            this.place(z, true);
            break;
          }
          const range = z.type === 'brute' ? 1.9 : 1.5;
          if (z.type !== 'bloater' && Math.abs(z.s - sP) < range && Math.abs(z.x - pX) < 1.7) {
            z.state = 'attack';
            z.t = 0;
            z.atkDur = z.inst.play('attack', { fade: 0.1 }) || 0.6;
            z.hitAt = Math.min(0.42, z.atkDur * 0.6);
            g.sound.play('zombieAttack', { alt: [`z:${z.type}:attack`], type: z.type, pan: Math.max(-1, Math.min(1, (z.x - pX) / 4)) });
          }
          this.place(z, true);
          z.groanT -= dt;
          if (z.groanT <= 0) {
            z.groanT = 3 + Math.random() * 6;
            if (ds < 30) g.sound.play('groan', { alt: [`z:${z.type}:groan`], type: z.type, vol: 0.5 * (1 - ds / 32), pan: z.x / 6 });
          }
          break;
        }
        case 'attack': {
          if (!z.attacked && z.t >= z.hitAt) {
            z.attacked = true;
            if (Math.abs(z.s - sP) < 2.8 && Math.abs(z.x - (g.pX || 0)) < 2.3) g.playerHit(z);
          }
          z.s -= spd * 0.15 * dt;
          this.place(z, true);
          if (z.t >= z.atkDur) {
            z.state = 'pass';
            const px = g.pX || 0;
            z.passX = Math.max(-LANE, Math.min(LANE, px + (z.x >= px ? 1 : -1) * 1.6));
            this.loco(z);
          }
          break;
        }
        case 'fuse': {
          const fuse = Math.max(0.2, z.cfg.fuse ?? 0.8), p = Math.min(1, z.t / fuse);
          z.s -= spd * 0.12 * dt;
          this.place(z, true);
          root.scale.set(1 + 0.22 * p + 0.04 * Math.sin(z.t * 34), 1 + 0.1 * p, 1 + 0.22 * p + 0.04 * Math.cos(z.t * 34));
          if (p >= 1) {
            this.explode(z, false);
            continue;
          }
          break;
        }
        case 'gone':
          z.deadT += dt;
          if (z.deadT > 0.6) {
            this.remove(i);
            continue;
          }
          break;
        case 'pass': {
          // shove past the player and leave — no second hit
          z.x += (z.passX - z.x) * Math.min(1, dt * 3);
          z.s -= spd * 1.1 * dt;
          _b.copy(root.position);
          this.place(z, false);
          _a.subVectors(root.position, _b);
          if (_a.lengthSq() > 1e-6) root.rotation.y = Math.atan2(_a.x, _a.z);
          if (z.s < sP - 3.5) {
            this.resolve(z, 'passed');
            this.remove(i);
            continue;
          }
          break;
        }
        case 'dead':
          z.deadT += dt;
          if (z.deadT > 2.6) {
            z.y -= dt * 0.6;
            this.place(z, false);
          }
          if (z.deadT > 4) {
            this.remove(i);
            continue;
          }
          break;
      }
      // halo (brighter + window-red while leaping; fades out when dead)
      if (z.state === 'fuse') {
        const p = Math.min(1, z.t / Math.max(0.2, z.cfg.fuse ?? 0.8));
        updateHalo(z.inst, g.camera.position, { boost: 1.5 + 4 * p * (0.6 + 0.4 * Math.sin(z.t * 30)) });
      } else if (z.state === 'leap') {
        const p = Math.min(1, z.t / z.leap.dur);
        updateHalo(z.inst, g.camera.position, { boost: (g.cfg.lighting.leapGlow ?? 2.5) * (0.6 + 0.4 * Math.sin(p * Math.PI)), color: g.cfg.lighting.windowGlowColor });
      } else updateHalo(z.inst, g.camera.position, { fade: z.state === 'dead' ? Math.max(0, 1 - z.deadT * 1.2) : 1 });
      // the passing zombie that the player walked away from also counts
      if (z.state === 'walk' && z.s < sP - 4) {
        this.resolve(z, 'passed');
        this.remove(i);
        continue;
      }
      z.inst.update(dt);
      // health bar
      if (z.barT > 0 && z.state !== 'dead') {
        z.barT -= dt;
        z.bar.visible = true;
        z.bar.position.copy(root.position);
        z.bar.position.y += z.inst.tpl.height + 0.28;
        z.bar.quaternion.copy(g.camera.quaternion);
        z.fill.scale.x = Math.max(0.001, z.hp / z.maxHp);
      } else z.bar.visible = false;
    }
    this.separate(dt);
    this.updateBlasts(dt);
    this.updateLights();
  }

  // keep walkers from bunching into one blob
  separate(dt) {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.state !== 'walk' && a.state !== 'idle') continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.state !== 'walk' && b.state !== 'idle') continue;
        const ds = a.s - b.s, dx = a.x - b.x;
        if (Math.abs(ds) > 1.3 || Math.abs(dx) > 1.05) continue;
        const push = (1.05 - Math.abs(dx)) * dt * 2.2 * (dx >= 0 ? 1 : -1) || dt;
        a.x = Math.max(-LANE, Math.min(LANE, a.x + push));
        b.x = Math.max(-LANE, Math.min(LANE, b.x - push));
        // the one behind waits a moment
        if (ds > 0) a.s += dt * 0.5;
        else b.s += dt * 0.5;
      }
    }
  }

  // real coloured lights: glowing windows first, then leaping zombies, then the nearest ones
  updateLights() {
    if (!this.lights.length) return;
    const g = this.g, Lc = g.cfg.lighting, k = Lc.zombieLightStrength ?? 1;
    const cand = this._cand;
    cand.length = 0;
    // bloater bursts first: a big short flash
    for (const b of this.blasts) cand.push({ pri: -1, d: 0, pos: b.pos, color: b.color, i: 90 * b.k, dist: b.r * 3.5 });
    for (const w of g.world.glowingWindows()) cand.push({ pri: 0, d: 0, pos: w.lightPos, color: Lc.windowGlowColor, i: 30 * w.k, dist: 11 });
    for (const z of this.list) {
      if (z.state === 'dead' || z.idle && g.state !== 'menu' && g.state !== 'preview') continue;
      const d = Math.abs(z.s - g.sP);
      if (z.s < g.sP - 2 || d > 30) continue;
      const leap = z.state === 'leap', fuse = z.state === 'fuse';
      const halo = z.cfg.halo ?? 0.6;
      if (z.state === 'gone' || (!leap && !fuse && halo <= 0.01)) continue;
      if (fuse) cand.push({ pri: 1, d, z, color: z.cfg.haloColor, i: 10 + 25 * Math.min(1, z.t / (z.cfg.fuse ?? 0.8)), dist: 9 });
      else cand.push({ pri: leap ? 1 : 2, d, z, color: leap ? Lc.windowGlowColor : z.cfg.haloColor, i: leap ? 22 : 5 * halo * (z.inst.tpl.pulse ?? 1), dist: leap ? 10 : 6 });
    }
    cand.sort((a, b) => a.pri - b.pri || a.d - b.d);
    this.lights.forEach((l, n) => {
      const c = cand[n];
      if (!c) {
        l.intensity = 0;
        return;
      }
      if (c.z) l.position.copy(c.z.inst.root.position).setY(c.z.inst.root.position.y + c.z.inst.tpl.height * 0.6);
      else l.position.copy(c.pos);
      l.color.set(c.color || '#ff3040');
      l.intensity = c.i * k;
      l.distance = c.dist;
    });
  }

  // returns [{zombie, part, point, distance}] nearest first, one entry per zombie
  raycast(raycaster) {
    const hits = raycaster.intersectObjects(this.hitboxes, false);
    const seen = new Set(), out = [];
    for (const h of hits) {
      const z = h.object.userData.zombie;
      if (!z || seen.has(z) || z.state === 'dead') continue;
      seen.add(z);
      // prefer the head if both boxes of the same zombie were hit close together
      const head = hits.find((o) => o.object.userData.zombie === z && o.object.userData.part === 'head');
      out.push({ zombie: z, part: head ? 'head' : h.object.userData.part, point: (head || h).point, distance: h.distance });
    }
    return out;
  }

  damage(z, amount, point) {
    const g = this.g;
    if (z.state === 'dead') return false;
    z.hp -= amount;
    z.barT = 3;
    g.effects.blood(point, _a.subVectors(point, g.camera.position).normalize().multiplyScalar(0.6));
    if (g.perks.slow) z.slowT = 2;
    if (z.hp <= 0) {
      if (z.type === 'bloater') {
        // shot down: it still bursts (the kill counts for you)
        this.resolve(z, 'killed');
        this.explode(z, true);
        return true;
      }
      z.state = 'dead';
      z.deadT = 0;
      z.bar.visible = false;
      z.inst.play('death', { fade: 0.08 });
      this.hitboxes = this.hitboxes.filter((h) => h.userData.zombie !== z);
      g.sound.play('zombieDie', { alt: [`z:${z.type}:die`], type: z.type, pan: z.x / 6 });
      this.resolve(z, 'killed');
      return true;
    }
    g.sound.play('zombieHit', { alt: [`z:${z.type}:hit`], type: z.type, pan: z.x / 6 });
    if (z.state === 'walk') {
      const stag = (z.type === 'brute' ? 0.12 : z.type === 'bloater' ? 0.2 : 0.3) + g.perks.stagger;
      z.staggerT = stag;
      z.inst.play('hit', { fade: 0.05, restart: true });
    }
    return false;
  }

  // a bloater bursts: gore, a flash of light, a shake, and damage to you + nearby zombies
  explode(z, shot) {
    const g = this.g, c = z.cfg, R = c.blastRadius ?? 3.5;
    if (z.state === 'gone') return;
    z.state = 'gone';
    z.deadT = 0;
    z.bar.visible = false;
    this.hitboxes = this.hitboxes.filter((h) => h.userData.zombie !== z);
    const p = z.inst.root.position.clone();
    p.y += z.inst.tpl.height * 0.55;
    z.inst.root.visible = false;
    const fx = g.effects;
    fx.burst(p, { n: 70, color: [0.35, 0.5, 0.05], speed: 6, up: 1.1, spread: 1.3 });
    fx.burst(p, { n: 45, color: [0.5, 0.03, 0.02], speed: 5, up: 1.3, spread: 1.2 });
    this.blasts.push({ pos: p, color: c.haloColor || '#9dff2e', k: 1, r: R });
    this.flash(p, c.haloColor);
    // you: full damage at the centre, nothing past the radius
    const pX = g.pX || 0, d = Math.hypot(z.s - g.sP, z.x - pX);
    g.sound.play('explode', { alt: ['z:bloater:die'], vol: Math.max(0.35, 1 - d / 25) });
    g.hurtShake = Math.max(g.hurtShake || 0, Math.max(0, 0.55 * (1 - d / (R * 3))));
    if (!shot || d < R) {
      if (d < R && g.state === 'play') g.playerHit({ dmg: Math.round(z.dmg * Math.pow(1 - d / R, 0.6)) });
    }
    if (!shot) this.resolve(z, 'burst');
    // other zombies caught in it (chains into other bloaters)
    for (const o of [...this.list]) {
      if (o === z || o.state === 'dead' || o.state === 'gone' || o.idle !== z.idle) continue;
      const od = Math.hypot(o.s - z.s, o.x - z.x);
      if (od >= R) continue;
      const hit = o.inst.root.position.clone().setY(o.inst.root.position.y + 1.2);
      this.g.effects.burst(hit, { n: 10, color: [0.35, 0.5, 0.05], speed: 2, up: 0.8 }); // splashed with green gore
      const killed = this.damage(o, (c.blastZombieDamage ?? 140) * (1 - (od / R) * 0.6), hit);
      if (killed || o.state === 'gone') continue;
      // survivors are thrown back and stagger
      const k = (1 - od / R) * (o.type === 'brute' ? 4.5 : 9), n = od || 1;
      o.kb = { s: ((o.s - z.s) / n) * k, x: ((o.x - z.x) / n || Math.random() - 0.5) * k, t: 0.35 };
      if (o.state === 'walk') {
        o.staggerT = o.type === 'brute' ? 0.5 : 0.9;
        o.inst.play('hit', { fade: 0.05, restart: true });
      }
    }
  }

  // big green flash sprite at a burst (pooled)
  flash(p, color) {
    let f = this.flashes.find((s) => !s.visible);
    if (!f) {
      f = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      this.flashes.push(f);
      this.g.scene.add(f);
    }
    f.position.copy(p);
    f.material.color.set(color || '#9dff2e');
    f.userData.t = 0;
    f.visible = true;
  }

  updateBlasts(dt) {
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.k -= dt * 3.2;
      if (b.k <= 0) this.blasts.splice(i, 1);
    }
    for (const f of this.flashes) {
      if (!f.visible) continue;
      f.userData.t += dt;
      const t = f.userData.t;
      f.scale.setScalar(2 + t * 18);
      f.material.opacity = Math.max(0, 1 - t / 0.35);
      if (t > 0.35) f.visible = false;
    }
  }

  resolve(z, how) {
    if (z.resolved) return;
    z.resolved = true;
    if (!z.idle) this.g.onZombieResolved(z, how);
  }

  remove(i) {
    const z = this.list[i];
    this.list.splice(i, 1);
    this.hitboxes = this.hitboxes.filter((h) => h.userData.zombie !== z);
    this.g.scene.remove(z.inst.root, z.bar);
    z.inst.reset();
    this.pools[z.type].push({ inst: z.inst, bar: z.bar, fill: z.fill });
  }

  clear() {
    for (let i = this.list.length - 1; i >= 0; i--) this.remove(i);
    this.blasts.length = 0;
    for (const f of this.flashes) f.visible = false;
  }

  get active() {
    return this.list.filter((z) => !z.resolved && !z.idle).length;
  }

  near(point, radius) {
    return this.list.filter((z) => z.state !== 'dead' && z.inst.root.position.distanceTo(point) < radius);
  }
}

function road(self, z) {
  self.place(z, false);
  const L = z.leap;
  self.g.road.toWorld(L.s1, L.x1, 0, _b);
  _a.subVectors(_b, z.inst.root.position);
  z.inst.root.rotation.y = Math.atan2(_a.x, _a.z);
}
