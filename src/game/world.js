import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, hash } from './rng.js';
import { ROAD_HALF, WALK_HALF } from './road.js';
import * as T from './textures.js';

export const CHUNK_LEN = 40;
const L = CHUNK_LEN;
const SIDEWALK_Y = 0.15;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function M(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  return _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
}

// Collects geometries and merges them into one mesh (one draw call).
class Batch {
  constructor() {
    this.list = [];
  }
  add(geo, matrix, color) {
    if (matrix) geo.applyMatrix4(matrix);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    _c.set(color);
    for (let i = 0; i < n; i++) {
      col[i * 3] = _c.r;
      col[i * 3 + 1] = _c.g;
      col[i * 3 + 2] = _c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.list.push(geo);
    return geo;
  }
  build(road, material) {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list, false);
    this.list.forEach((x) => x.dispose());
    this.list = [];
    road.warp(g);
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

const SIGNS = ['PHARMACY', 'MOTEL', 'BAR', 'OPEN 24H', 'DINER', 'HOTEL', 'LIQUOR', 'PAWN SHOP', 'GROCERY', 'CLINIC', 'ARCADE', 'LAUNDRY'];
const SIGN_COLORS = ['#22e4ff', '#2b7bff', '#ff2a4a', '#ff9a2a', '#ff3bd4', '#22e4ff'];
const BUILDING_TINTS = ['#9a7466', '#8a8a8c', '#a89a80', '#6f7a8c', '#7e8a72', '#8c6a62', '#b0a48e'];
const CAR_COLORS = ['#5b1d1d', '#1f2c45', '#3a3d42', '#151515', '#4b4630', '#2c4038', '#6a6a6a'];

export class World {
  constructor(scene, road, cfg, seed) {
    this.scene = scene;
    this.road = road;
    this.cfg = cfg;
    this.seed = seed;
    this.chunks = new Map();
    this.group = new THREE.Group();
    scene.add(this.group);
    const L = cfg.lighting;
    const fac = T.facade(L.windowsLitPct);
    this.litPct = L.windowsLitPct;
    this.mats = {
      facade: new THREE.MeshLambertMaterial({ map: fac.map, emissiveMap: fac.emissiveMap, emissive: new THREE.Color(L.windowColor), emissiveIntensity: 1.4, vertexColors: true }),
      road: new THREE.MeshLambertMaterial({ map: T.asphalt() }),
      walk: new THREE.MeshLambertMaterial({ map: T.concrete(), vertexColors: true }),
      prop: new THREE.MeshLambertMaterial({ vertexColors: true }),
      bulb: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      pool: new THREE.MeshBasicMaterial({ map: T.radial(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      beam: new THREE.MeshBasicMaterial({ map: T.beam(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      grass: new THREE.MeshLambertMaterial({ map: T.grass(), alphaTest: 0.45, side: THREE.DoubleSide }),
      leaf: new THREE.MeshLambertMaterial({ map: T.leaf(), alphaTest: 0.5, side: THREE.DoubleSide }),
      bush: new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      pumpkin: new THREE.MeshLambertMaterial({ color: 0xff7a1a, emissive: 0x3a1500 }),
      face: new THREE.MeshBasicMaterial({ map: T.pumpkinFace(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      fire: new THREE.SpriteMaterial({ map: T.radial('rgba(255,170,60,1)', 'rgba(255,60,0,0)'), color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false }),
      winFlash: new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      winGlow: new THREE.SpriteMaterial({ map: T.radial(), color: 0xff2020, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
      ground: new THREE.MeshLambertMaterial({ color: 0x15161a }),
    };
    this.geo = {
      bulb: new THREE.SphereGeometry(0.22, 8, 6),
      pool: new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2),
      beam: new THREE.CylinderGeometry(0.25, 3.2, 6, 12, 1, true).translate(0, -3, 0),
      tuft: mergeGeometries([new THREE.PlaneGeometry(0.8, 0.55).translate(0, 0.27, 0), new THREE.PlaneGeometry(0.8, 0.55).translate(0, 0.27, 0).rotateY(Math.PI / 2)]),
      leaf: new THREE.PlaneGeometry(0.2, 0.2).rotateX(-Math.PI / 2),
      bush: new THREE.IcosahedronGeometry(0.7, 0),
      pumpkin: new THREE.SphereGeometry(0.32, 10, 7).scale(1, 0.75, 1).translate(0, 0.22, 0),
      face: new THREE.PlaneGeometry(0.42, 0.42).translate(0, 0.24, 0.33),
      sign: new THREE.PlaneGeometry(3.2, 0.8),
      win: new THREE.PlaneGeometry(1.7, 1.9),
    };

    // ground that follows the player (fills alleys)
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), this.mats.ground);
    this.ground.position.y = -0.03;
    scene.add(this.ground);

    // sky: moon + stars (fog-free, follow the camera)
    this.sky = new THREE.Group();
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.moon(), color: new THREE.Color(L.moonColor).lerp(new THREE.Color('#ffffff'), 0.6), fog: false, depthWrite: false }));
    moon.scale.set(70, 70, 1);
    moon.position.set(-40, 70, -180);
    this.sky.add(moon);
    const r = rng(seed ^ 77);
    const sp = new Float32Array(400 * 3);
    for (let i = 0; i < 400; i++) {
      const a = r() * Math.PI * 2, el = 0.15 + r() * 1.2, d = 190;
      sp.set([Math.cos(a) * Math.cos(el) * d, Math.sin(el) * d, Math.sin(a) * Math.cos(el) * d], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.sky.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8fa0d0, size: 1.3, sizeAttenuation: false, fog: false, depthWrite: false })));
    this.sky.children.forEach((c) => (c.renderOrder = -10));
    scene.add(this.sky);

    // real lights that hop to the closest lit lamps
    this.lampLights = [];
    for (let i = 0; i < Math.max(0, Math.min(4, L.realLampLights | 0)); i++) {
      const pl = new THREE.PointLight(L.streetLightColor, 0, 16, 1.6);
      scene.add(pl);
      this.lampLights.push({ light: pl, lamp: null });
    }
    this.lampPick = 0;

    // window flash pool (zombies leaping out of windows)
    this.flashes = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(this.geo.win, this.mats.winFlash.clone());
      m.visible = false;
      const glow = new THREE.Sprite(this.mats.winGlow.clone());
      glow.scale.set(5, 5, 1);
      glow.position.z = 0.6; // in front of the facade (local +Z faces the street)
      m.add(glow);
      scene.add(m);
      this.flashes.push({ mesh: m, glow, t: 0, dur: 0, k: 0, lightPos: new THREE.Vector3() });
    }
  }

  // --- chunk lifecycle -------------------------------------------------
  update(sP, time, dt, camPos) {
    const cur = Math.floor(sP / L);
    const want = new Set();
    for (let i = Math.max(0, cur - 1); i <= cur + this.cfg.world.viewChunks; i++) want.add(i);
    for (const [i, ch] of this.chunks) if (!want.has(i)) this.disposeChunk(i, ch);
    // build at most one missing chunk per frame (closest first) to avoid hitches
    for (const i of [...want].sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur))) {
      if (!this.chunks.has(i)) {
        this.chunks.set(i, this.buildChunk(i));
        break;
      }
    }
    this.ground.position.set(Math.round(camPos.x / 10) * 10, -0.03, Math.round(camPos.z / 10) * 10);
    this.sky.position.copy(camPos);
    this.animate(sP, time, dt);
  }

  ensureAround(sP) {
    for (let k = 0; k < 12; k++) this.update(sP, 0, 0, this.road.toWorld(sP, 0, 1.6));
  }

  disposeChunk(i, ch) {
    for (const o of ch.objects) {
      this.group.remove(o);
      if (o.geometry && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose();
      if (o.userData.ownMat) o.material.dispose();
      if (o.isInstancedMesh) o.dispose();
    }
    this.chunks.delete(i);
  }

  clear() {
    for (const [i, ch] of [...this.chunks]) this.disposeChunk(i, ch);
  }

  // --- generation --------------------------------------------------------
  buildChunk(i) {
    const C = this.cfg;
    const r = rng(hash(this.seed, i));
    const s0 = i * L, s1 = s0 + L;
    const road = this.road;
    const ch = { i, objects: [], lamps: [], signs: [], fires: [], faces: null, windows: [] };
    const add = (o) => {
      if (!o) return;
      this.group.add(o);
      ch.objects.push(o);
    };
    const B = new Batch(), W = new Batch(), P = new Batch();
    const zc = -(s0 + L / 2);
    const segs = L / 2;

    // road
    const rg = new THREE.PlaneGeometry(ROAD_HALF * 2, L, 1, segs).rotateX(-Math.PI / 2).translate(0, 0, zc);
    const uv = rg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (s0 + uv.getY(k) * L) / 16);
    road.warp(rg);
    const roadMesh = new THREE.Mesh(rg, this.mats.road);
    roadMesh.matrixAutoUpdate = false;
    add(roadMesh);

    // sidewalks + curbs, both sides
    for (const side of [-1, 1]) {
      const w = WALK_HALF - ROAD_HALF;
      const g = new THREE.BoxGeometry(w, SIDEWALK_Y, L, 1, 1, segs);
      g.translate(side * (ROAD_HALF + w / 2), SIDEWALK_Y / 2, zc);
      worldUV(g, 3, 3);
      W.add(g, null, '#9a9a9a');
      const curb = new THREE.BoxGeometry(0.25, SIDEWALK_Y + 0.02, L, 1, 1, segs).translate(side * (ROAD_HALF + 0.12), (SIDEWALK_Y + 0.02) / 2, zc);
      worldUV(curb, 3, 3);
      W.add(curb, null, '#c8c8c8');
    }

    // buildings, both sides
    const facadeSlots = [];
    for (const side of [-1, 1]) {
      let s = s0;
      while (s < s1 - 2) {
        let len = r.range(8, 16);
        if (s1 - s - len < 5) len = s1 - s;
        if (r.chance(0.14) && len > 6) {
          // alley gap with a dumpster
          const gap = Math.min(len, r.range(3.5, 5.5));
          if (r.chance(0.6)) this.dumpster(P, r, side * (WALK_HALF + 2.2), -(s + gap / 2));
          s += gap;
          continue;
        }
        const h = r.range(7, 21), depth = 14, setback = r.range(0, 0.7);
        const fx = WALK_HALF + setback;
        const g = new THREE.BoxGeometry(depth, h, len, 1, 1, Math.max(1, Math.ceil(len / 4)));
        g.translate(side * (fx + depth / 2), h / 2, -(s + len / 2));
        const uOff = r();
        facadeUV(g, uOff);
        B.add(g, null, r.pick(BUILDING_TINTS));
        // roof parapet
        const par = new THREE.BoxGeometry(0.4, 0.8, len, 1, 1, Math.max(1, Math.ceil(len / 4))).translate(side * (fx + 0.2), h + 0.4, -(s + len / 2));
        P.add(par, null, '#2c2a2a');
        facadeSlots.push({ side, sA: s, sB: s + len, fx, h, uOff });
        // shop sign
        if (r.chance(0.45) && len > 6) {
          const tex = T.sign(r.pick(SIGNS), r.pick(SIGN_COLORS));
          const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff });
          const m = new THREE.Mesh(this.geo.sign, mat);
          m.userData.ownMat = true;
          const ss = s + r.range(3, len - 3);
          road.toWorld(ss, side * (fx - 0.06), r.range(3.1, 3.6), m.position);
          m.rotation.y = (side > 0 ? -Math.PI / 2 : Math.PI / 2) - Math.atan(road.slope(ss));
          add(m);
          const mode = this.cfg.lighting.signsFlicker && r.chance(0.5) ? 2 : r.chance(0.2) ? 0 : 1;
          ch.signs.push({ mat, mode, phase: r() * 100 });
        }
        s += len;
      }
    }
    // window slots zombies can leap from (aligned with the painted windows)
    for (const f of facadeSlots) {
      if (f.h < 7) continue;
      const kA = Math.ceil((f.uOff * 24 - f.sB + 1.2) / 3 - 0.5);
      const kB = Math.floor((f.uOff * 24 - f.sA - 1.2) / 3 - 0.5);
      for (let k = kA; k <= kB; k++) {
        const s = f.uOff * 24 - (k + 0.5) * 3;
        const row = f.h > 10 && r.chance(0.4) ? 2 : 1;
        ch.windows.push({ s, side: f.side, fx: f.fx, y: (row + 0.51) * 3.2, sill: (row + 0.22) * 3.2 });
      }
    }

    // street lamps (alternate sides)
    const Lc = this.cfg.lighting;
    for (let k = 0; k < 2; k++) {
      const s = s0 + 8 + k * 20 + r.range(-1, 1);
      const side = (i + k) % 2 ? 1 : -1;
      const px = side * (ROAD_HALF + 0.55);
      P.add(new THREE.CylinderGeometry(0.08, 0.12, 6.4, 6), M(px, 3.2, -s), '#2a2d33');
      P.add(new THREE.BoxGeometry(1.9, 0.1, 0.12), M(px - side * 0.9, 6.35, -s), '#2a2d33');
      P.add(new THREE.BoxGeometry(0.6, 0.18, 0.35), M(px - side * 1.7, 6.25, -s), '#1a1c20');
      const roll = r() * 100;
      const mode = roll < Lc.lampsOffPct ? 0 : roll < Lc.lampsOffPct + Lc.lampsFlickerPct ? 2 : 1;
      ch.lamps.push({ s, x: px - side * 1.7, mode, phase: r() * 50, value: 1 });
    }
    // burning barrels
    if (r.chance(0.35)) {
      const side = r.chance(0.5) ? 1 : -1;
      const s = r.range(s0 + 3, s1 - 3), x = side * r.range(ROAD_HALF + 0.8, WALK_HALF - 0.8);
      P.add(new THREE.CylinderGeometry(0.33, 0.33, 0.9, 10), M(x, SIDEWALK_Y + 0.45, -s), '#4a3020');
      ch.fires.push({ s, x, y: SIDEWALK_Y + 1.1, phase: r() * 10 });
    }

    // parked / crashed cars
    const nCars = Math.round(r.range(0, 2.4) * this.cfg.world.propDensity);
    for (let k = 0; k < nCars; k++) {
      const side = r.chance(0.5) ? 1 : -1;
      const s = r.range(s0 + 3, s1 - 3);
      const crashed = r.chance(0.3);
      const x = side * (crashed ? ROAD_HALF + 0.6 : ROAD_HALF - 1.15);
      this.car(P, r, x, -s, (crashed ? r.range(-0.7, 0.7) : r.range(-0.08, 0.08)) + (r.chance(0.5) ? Math.PI : 0), crashed);
    }
    // debris, bags, barricades, tyres
    const nDeb = Math.round(r.range(4, 9) * this.cfg.world.propDensity);
    for (let k = 0; k < nDeb; k++) {
      const s = r.range(s0, s1), side = r.chance(0.5) ? 1 : -1;
      const onWalk = r.chance(0.6);
      const x = onWalk ? side * r.range(ROAD_HALF + 0.4, WALK_HALF - 0.3) : side * r.range(2.6, ROAD_HALF - 0.2);
      const y = onWalk ? SIDEWALK_Y : 0;
      const t = r();
      if (t < 0.35) P.add(new THREE.BoxGeometry(r.range(0.2, 0.6), r.range(0.1, 0.35), r.range(0.2, 0.6)), M(x, y + 0.1, -s, r() * 3, r() * 0.3, r() * 0.3), r.pick(['#5a5a58', '#4a4440', '#6a625a']));
      else if (t < 0.6) P.add(new THREE.SphereGeometry(r.range(0.3, 0.45), 7, 5), M(x, y + 0.22, -s, r() * 3, 0, 0, 1, 0.7, 1), '#111214');
      else if (t < 0.75) P.add(new THREE.TorusGeometry(0.3, 0.12, 5, 10), M(x, y + 0.12, -s, 0, Math.PI / 2), '#121212');
      else if (t < 0.88) this.barricade(P, x, y, -s, r() * 3);
      else P.add(new THREE.PlaneGeometry(r.range(0.3, 0.5), r.range(0.4, 0.6)).rotateX(-Math.PI / 2), M(x, y + 0.02, -s, r() * 3), '#b8b4a6');
    }
    // dead trees in planters
    if (r.chance(0.55)) {
      const side = r.chance(0.5) ? 1 : -1, s = r.range(s0 + 4, s1 - 4), x = side * (ROAD_HALF + 1.4);
      this.deadTree(P, r, x, -s);
    }

    // instanced greenery
    const grassN = Math.round(70 * this.cfg.world.grassDensity);
    if (grassN > 0) {
      const im = new THREE.InstancedMesh(this.geo.tuft, this.mats.grass, grassN);
      im.layers.set(2); // not in reflections (probe.js)
      for (let k = 0; k < grassN; k++) {
        const s = r.range(s0, s1), side = r.chance(0.5) ? 1 : -1, t = r();
        const x = t < 0.35 ? side * (ROAD_HALF - r.range(0, 0.25)) : t < 0.7 ? side * (WALK_HALF - r.range(0, 0.4)) : t < 0.85 ? side * (ROAD_HALF + 1.4 + r.range(-0.4, 0.4)) : r.range(-ROAD_HALF + 0.3, ROAD_HALF - 0.3);
        const y = Math.abs(x) > ROAD_HALF ? SIDEWALK_Y : 0;
        const sc = r.range(0.6, 1.5);
        road.toWorld(s, x, y, _v);
        im.setMatrixAt(k, M(_v.x, _v.y, _v.z, r() * 3, 0, 0, sc, sc * r.range(0.7, 1.3), sc));
        im.setColorAt(k, _c.setHSL(r.range(0.12, 0.3), r.range(0.3, 0.55), r.range(0.25, 0.42)));
      }
      add(im);
    }
    const nBush = Math.round(r.range(2, 6) * this.cfg.world.grassDensity);
    if (nBush > 0) {
      const im = new THREE.InstancedMesh(this.geo.bush, this.mats.bush, nBush);
      for (let k = 0; k < nBush; k++) {
        const s = r.range(s0, s1), side = r.chance(0.5) ? 1 : -1, x = side * (WALK_HALF - 0.4);
        road.toWorld(s, x, SIDEWALK_Y + 0.3, _v);
        const sc = r.range(0.5, 1.1);
        im.setMatrixAt(k, M(_v.x, _v.y, _v.z, r() * 3, 0, 0, sc, sc * 0.8, sc));
        im.setColorAt(k, _c.setHSL(r.range(0.2, 0.32), 0.35, r.range(0.12, 0.2)));
      }
      add(im);
    }
    if (this.cfg.world.halloween) {
      const leafN = Math.round(120 * this.cfg.world.leafDensity);
      if (leafN > 0) {
        const im = new THREE.InstancedMesh(this.geo.leaf, this.mats.leaf, leafN);
        im.layers.set(2);
        for (let k = 0; k < leafN; k++) {
          const s = r.range(s0, s1), side = r.chance(0.5) ? 1 : -1;
          const x = r.chance(0.6) ? side * (ROAD_HALF - Math.abs(r.range(-1.2, 1.2))) : r.range(-WALK_HALF, WALK_HALF);
          const y = (Math.abs(x) > ROAD_HALF ? SIDEWALK_Y : 0) + 0.015;
          road.toWorld(s, x, y, _v);
          const sc = r.range(0.7, 1.5);
          im.setMatrixAt(k, M(_v.x, _v.y, _v.z, r() * 6, r.range(-0.2, 0.2), 0, sc, 1, sc));
          im.setColorAt(k, _c.setHSL(r.range(0.0, 0.1), r.range(0.6, 0.9), r.range(0.22, 0.4)));
        }
        add(im);
      }
      const nP = r.int(0, 3);
      if (nP > 0) {
        const pm = new THREE.InstancedMesh(this.geo.pumpkin, this.mats.pumpkin, nP);
        const fm = new THREE.InstancedMesh(this.geo.face, this.mats.face, nP);
        for (let k = 0; k < nP; k++) {
          const s = r.range(s0 + 2, s1 - 2), side = r.chance(0.5) ? 1 : -1;
          const x = side * r.range(ROAD_HALF + 0.5, WALK_HALF - 0.4);
          road.toWorld(s, x, SIDEWALK_Y, _v);
          const sc = r.range(0.8, 1.4);
          const ry = side > 0 ? -Math.PI / 2 + r.range(-0.6, 0.2) : Math.PI / 2 + r.range(-0.2, 0.6);
          M(_v.x, _v.y, _v.z, ry, 0, 0, sc, sc, sc);
          pm.setMatrixAt(k, _m);
          fm.setMatrixAt(k, _m);
          fm.setColorAt(k, _c.setRGB(1, 1, 1));
        }
        add(pm);
        add(fm);
        ch.faces = { mesh: fm, n: nP, phase: r() * 10 };
      }
    }

    // merged static meshes
    add(B.build(road, this.mats.facade));
    add(W.build(road, this.mats.walk));
    add(P.build(road, this.mats.prop));

    // lamp bulbs / light pools / beams (instanced so each lamp can flicker on its own)
    const nl = ch.lamps.length + ch.fires.length;
    ch.bulbs = new THREE.InstancedMesh(this.geo.bulb, this.mats.bulb, ch.lamps.length);
    ch.pools = new THREE.InstancedMesh(this.geo.pool, this.mats.pool, nl);
    ch.beams = new THREE.InstancedMesh(this.geo.beam, this.mats.beam, ch.lamps.length);
    ch.lamps.forEach((l, k) => {
      road.toWorld(l.s, l.x, 6.12, _v);
      l.pos = _v.clone();
      ch.bulbs.setMatrixAt(k, M(_v.x, _v.y, _v.z));
      ch.beams.setMatrixAt(k, M(_v.x, _v.y, _v.z));
      ch.pools.setMatrixAt(k, M(_v.x, 0.03, _v.z));
    });
    ch.fires.forEach((f, k) => {
      road.toWorld(f.s, f.x, f.y, _v);
      const spr = new THREE.Sprite(this.mats.fire);
      spr.position.copy(_v);
      spr.scale.set(1.2, 1.6, 1);
      f.sprite = spr;
      add(spr);
      ch.pools.setMatrixAt(ch.lamps.length + k, M(_v.x, SIDEWALK_Y + 0.03, _v.z, 0, 0, 0, 0.6, 1, 0.6));
    });
    for (let k = 0; k < nl; k++) {
      ch.pools.setColorAt(k, _c.setRGB(0, 0, 0));
      if (k < ch.lamps.length) {
        ch.bulbs.setColorAt(k, _c);
        ch.beams.setColorAt(k, _c);
      }
    }
    add(ch.bulbs);
    add(ch.pools);
    add(ch.beams);
    ch.objects.forEach((o) => {
      if (o.isInstancedMesh) {
        o.computeBoundingSphere();
        o.frustumCulled = true;
      }
    });
    return ch;
  }

  car(P, r, x, z, ry, crashed) {
    const col = r.pick(CAR_COLORS);
    const parts = [];
    parts.push([new THREE.BoxGeometry(1.8, 0.6, 4.2), 0, 0.55, 0, col]);
    parts.push([new THREE.BoxGeometry(1.6, 0.55, 2.2), 0, 1.1, 0.2, col]);
    parts.push([new THREE.BoxGeometry(1.62, 0.42, 2.0), 0, 1.12, 0.2, '#0b0d12']);
    for (const [wx, wz] of [[0.85, 1.35], [-0.85, 1.35], [0.85, -1.35], [-0.85, -1.35]]) {
      parts.push([new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10).rotateZ(Math.PI / 2), wx, 0.34, wz, '#101010']);
    }
    const tilt = crashed ? r.range(-0.12, 0.12) : 0;
    const base = new THREE.Matrix4().compose(_v.set(x, crashed ? SIDEWALK_Y * 0.5 : 0, z), _q.setFromEuler(_e.set(0, ry, tilt)), _s.set(1, 1, 1));
    for (const [g, px, py, pz, c] of parts) {
      g.translate(px, py, pz);
      P.add(g, base, c);
    }
  }

  dumpster(P, r, x, z) {
    P.add(new THREE.BoxGeometry(1.6, 1.2, 2.2), M(x, 0.6, z, r.range(-0.3, 0.3)), '#1e3a2a');
  }

  barricade(P, x, y, z, ry) {
    const base = new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(1, 1, 1));
    P.add(new THREE.BoxGeometry(1.6, 0.25, 0.06).translate(0, 0.85, 0), base, '#d86a1a');
    P.add(new THREE.BoxGeometry(1.6, 0.25, 0.06).translate(0, 0.55, 0), base, '#e8e2d0');
    P.add(new THREE.BoxGeometry(0.08, 1.0, 0.08).translate(-0.7, 0.5, 0), base, '#333');
    P.add(new THREE.BoxGeometry(0.08, 1.0, 0.08).translate(0.7, 0.5, 0), base, '#333');
  }

  deadTree(P, r, x, z) {
    P.add(new THREE.BoxGeometry(1.4, 0.3, 1.4), M(x, SIDEWALK_Y + 0.15, z), '#3a3a3a');
    P.add(new THREE.CylinderGeometry(0.09, 0.16, 3.4, 6), M(x, SIDEWALK_Y + 1.9, z), '#2b211b');
    for (let k = 0; k < 4; k++) {
      const a = r() * Math.PI * 2, tilt = r.range(0.5, 1.0), h = r.range(2.2, 3.4);
      const g = new THREE.CylinderGeometry(0.03, 0.07, 1.6, 5).translate(0, 0.8, 0);
      P.add(g, M(x, SIDEWALK_Y + h, z, a, 0, tilt), '#2b211b');
    }
  }

  // --- per-frame effects ---------------------------------------------------
  flicker(mode, t, phase) {
    if (mode === 0) return 0;
    if (mode === 1) return 1;
    const sp = this.cfg.lighting.flickerSpeed;
    const tt = t * sp + phase;
    const n = Math.sin(tt * 13.1) * Math.sin(tt * 7.37 + 1.3) + 0.6 * Math.sin(tt * 1.13);
    return n > 0.25 ? 1 : n > -0.35 ? 0.35 : 0.04;
  }

  animate(sP, t, dt) {
    const lc = new THREE.Color(this.cfg.lighting.streetLightColor);
    const k = this.cfg.lighting.streetLightIntensity;
    for (const ch of this.chunks.values()) {
      ch.lamps.forEach((l, i) => {
        l.value = this.flicker(l.mode, t, l.phase);
        const v = l.value * k;
        ch.bulbs.setColorAt(i, _c.copy(lc).multiplyScalar(l.mode === 0 ? 0.06 : 0.2 + v * 1.4));
        ch.pools.setColorAt(i, _c.copy(lc).multiplyScalar(v * 0.55));
        ch.beams.setColorAt(i, _c.copy(lc).multiplyScalar(v * 0.07));
      });
      ch.fires.forEach((f, i) => {
        const v = 0.75 + 0.25 * Math.sin(t * 17 + f.phase) * Math.sin(t * 5.3 + f.phase);
        f.sprite.material.opacity = 1;
        f.sprite.scale.set(1.1 * v, 1.6 * v, 1);
        ch.pools.setColorAt(ch.lamps.length + i, _c.setRGB(0.9 * v, 0.35 * v, 0.08 * v));
      });
      if (ch.bulbs.instanceColor) ch.bulbs.instanceColor.needsUpdate = true;
      if (ch.pools.instanceColor) ch.pools.instanceColor.needsUpdate = true;
      if (ch.beams.instanceColor) ch.beams.instanceColor.needsUpdate = true;
      for (const s of ch.signs) {
        const v = s.mode === 0 ? 0.08 : s.mode === 1 ? 1 : this.flicker(2, t * 0.8, s.phase);
        s.mat.color.setScalar(0.12 + v * 0.88);
      }
      if (ch.faces) {
        for (let i = 0; i < ch.faces.n; i++) {
          const v = 0.7 + 0.3 * Math.sin(t * 9 + ch.faces.phase + i * 2.1);
          ch.faces.mesh.setColorAt(i, _c.setRGB(v, v * 0.85, v * 0.6));
        }
        ch.faces.mesh.instanceColor.needsUpdate = true;
      }
    }
    // real lamp lights: re-pick the closest lit lamps 3x a second
    this.lampPick -= dt;
    if (this.lampPick <= 0 && this.lampLights.length) {
      this.lampPick = 0.33;
      const cand = [];
      for (const ch of this.chunks.values()) for (const l of ch.lamps) if (l.mode && l.s > sP - 6 && l.s < sP + 45) cand.push(l);
      cand.sort((a, b) => Math.abs(a.s - sP - 6) - Math.abs(b.s - sP - 6));
      this.lampLights.forEach((ll, i) => {
        ll.lamp = cand[i] || null;
        if (ll.lamp) ll.light.position.copy(ll.lamp.pos).setY(5.6);
      });
    }
    for (const ll of this.lampLights) ll.light.intensity = ll.lamp ? ll.lamp.value * 40 * this.cfg.lighting.streetLightIntensity : 0;
    // red glow in the window a zombie is about to burst out of (off once the glass breaks)
    for (const f of this.flashes) {
      if (!f.mesh.visible) continue;
      f.t += dt;
      const ramp = Math.min(1, f.t / 0.3);
      f.k = ramp * (0.8 + 0.2 * Math.sin(f.t * 34) * Math.sin(f.t * 11));
      f.mesh.material.opacity = Math.min(1, f.k * 1.15);
      f.glow.material.opacity = f.k * 0.85;
      if (f.t > f.dur + 1.5) this.breakWindow(f); // safety: never stays lit
    }
  }

  windowsBetween(sA, sB) {
    const out = [];
    for (const ch of this.chunks.values()) for (const w of ch.windows) if (w.s > sA && w.s < sB) out.push(w);
    return out;
  }

  flashWindow(w, dur) {
    const f = this.flashes.find((x) => !x.mesh.visible) || this.flashes[0];
    this.road.toWorld(w.s, w.side * (w.fx - 0.05), w.y, f.mesh.position);
    this.road.toWorld(w.s, w.side * (w.fx - 1.1), w.y, f.lightPos);
    f.mesh.rotation.y = (w.side > 0 ? -Math.PI / 2 : Math.PI / 2) - Math.atan(this.road.slope(w.s));
    f.mesh.material.color.set(this.cfg.lighting.windowGlowColor || '#ff1a1a');
    f.glow.material.color.set(this.cfg.lighting.windowGlowColor || '#ff1a1a');
    f.mesh.material.opacity = 0;
    f.mesh.visible = true;
    f.t = 0;
    f.k = 0;
    f.dur = dur;
    return f;
  }

  breakWindow(f) {
    if (!f) return;
    f.mesh.visible = false;
    f.k = 0;
  }

  glowingWindows() {
    return this.flashes.filter((f) => f.mesh.visible && f.k > 0.02);
  }

  setLighting() {
    const L = this.cfg.lighting;
    this.mats.facade.emissive.set(L.windowColor);
    for (const ll of this.lampLights) ll.light.color.set(L.streetLightColor);
    // share of lit windows lives in the facade texture: redraw it when it changes
    if (this.litPct !== L.windowsLitPct) {
      const fac = T.facade(L.windowsLitPct), m = this.mats.facade;
      m.map?.dispose();
      m.emissiveMap?.dispose();
      m.map = fac.map;
      m.emissiveMap = fac.emissiveMap;
      m.needsUpdate = true;
      this.litPct = L.windowsLitPct;
    }
  }
}

// UVs in metres for concrete etc.
function worldUV(g, su, sv) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ny = Math.abs(n.getY(i));
    if (ny > 0.5) uv.setXY(i, p.getX(i) / su, p.getZ(i) / sv);
    else uv.setXY(i, (p.getZ(i) + p.getX(i)) / su, p.getY(i) / sv);
  }
}

// Facade UVs: windows line up with floors (v from the ground), u along the street.
function facadeUV(g, uOff) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    if (ny > 0.5) uv.setXY(i, 0.02, 0.02); // roof: plain wall colour
    else if (nx > 0.5) uv.setXY(i, p.getZ(i) / T.FACADE_W + uOff, p.getY(i) / T.FACADE_H);
    else uv.setXY(i, p.getX(i) / T.FACADE_W, p.getY(i) / T.FACADE_H);
  }
}
