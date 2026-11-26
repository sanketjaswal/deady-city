import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ANIM_STATES } from '../shared/defaults.js';

// Builds zombie "templates" (one per type) and cheap instances of them.
// Built-in zombie = one SkinnedMesh with 13 bones and procedural clips (1-2 draw calls).
// Uploaded zombie = .glb/.gltf/.fbx model + clips picked in the admin panel.

const D = Math.PI / 180;
export const LOOPING = { idle: true, walk: true, run: true };

// ---------------------------------------------------------------- assets
const assetCache = new Map();
export function resolveUrl(url, apiBase = '') {
  if (!url) return url;
  if (url.startsWith('/uploads/')) return apiBase + url;
  return url;
}

export function loadAsset(url) {
  if (!assetCache.has(url)) {
    const p = (async () => {
      if (/\.fbx(\?|$)/i.test(url)) {
        const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
        const obj = await new FBXLoader().loadAsync(url);
        return { scene: obj, animations: obj.animations || [] };
      }
      const g = await new GLTFLoader().loadAsync(url);
      return { scene: g.scene, animations: g.animations || [] };
    })();
    assetCache.set(url, p);
    p.catch(() => assetCache.delete(url));
  }
  return assetCache.get(url);
}

// --------------------------------------------------------- built-in zombie
const BONES = [
  ['hips', -1, [0, 0.95, 0]],
  ['spine', 0, [0, 0.12, 0]],
  ['chest', 1, [0, 0.22, 0]],
  ['neck', 2, [0, 0.25, 0]],
  ['head', 3, [0, 0.08, 0]],
  ['armL', 2, [0.21, 0.17, 0]],
  ['foreL', 5, [0, -0.3, 0]],
  ['armR', 2, [-0.21, 0.17, 0]],
  ['foreR', 7, [0, -0.3, 0]],
  ['thighL', 0, [0.1, -0.05, 0]],
  ['shinL', 9, [0, -0.43, 0]],
  ['thighR', 0, [-0.1, -0.05, 0]],
  ['shinR', 11, [0, -0.43, 0]],
];

const LOOKS = {
  walker: { skin: '#7d8f6a', shirt: '#4a5560', pants: '#2c3340', torsoW: 1, armW: 1, hunch: 8 },
  runner: { skin: '#9aa08a', shirt: '#6a2a24', pants: '#3a3530', torsoW: 0.9, armW: 0.85, hunch: 14 },
  bloater: { skin: '#8d9a58', shirt: '#57553a', pants: '#3a3428', torsoW: 1.55, armW: 1.15, hunch: 5, belly: true },
  brute: { skin: '#6f7a5e', shirt: '#2b2b2b', pants: '#2a2420', torsoW: 1.45, armW: 1.5, hunch: 18 },
};

function boneWorldPositions() {
  const out = [];
  BONES.forEach(([, parent, p], i) => {
    const v = new THREE.Vector3(...p);
    if (parent >= 0) v.add(out[parent]);
    out[i] = v;
  });
  return out;
}

const geoCache = {};
function proceduralGeometry(type) {
  if (geoCache[type]) return geoCache[type];
  const look = LOOKS[type] || LOOKS.walker;
  const bw = boneWorldPositions();
  const body = [];
  const eyes = [];
  let seed = type.length * 97 + 13;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const col = new THREE.Color();
  const part = (bone, size, off, color, list = body, bloodChance = 0) => {
    const g = new THREE.BoxGeometry(...size);
    g.translate(bw[bone].x + off[0], bw[bone].y + off[1], bw[bone].z + off[2]);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let face = 0; face < 6; face++) {
      col.set(color);
      const v = 0.85 + rnd() * 0.3;
      col.multiplyScalar(v);
      if (rnd() < bloodChance) col.set('#4a0a0a').multiplyScalar(0.8 + rnd() * 0.5);
      for (let k = 0; k < 4; k++) {
        const i = face * 4 + k;
        c.set([col.r, col.g, col.b], i * 3);
      }
    }
    for (let i = 0; i < n; i++) {
      si[i * 4] = bone;
      sw[i * 4] = 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    list.push(g);
  };
  const tw = look.torsoW, aw = look.armW;
  part(0, [0.34 * tw, 0.2, 0.21], [0, 0, 0], look.pants);
  part(1, [0.33 * tw, 0.24, 0.2 * (tw > 1 ? 1.2 : 1)], [0, 0.1, 0], look.shirt, body, 0.35);
  part(2, [0.42 * tw, 0.3, 0.23 * (tw > 1 ? 1.25 : 1)], [0, 0.12, 0], look.shirt, body, 0.4);
  if (look.belly) {
    // swollen belly + boils
    part(1, [0.5, 0.42, 0.44], [0, 0.06, 0.1], look.skin, body, 0.25);
    part(2, [0.52, 0.3, 0.4], [0, 0.08, 0.06], look.skin, body, 0.3);
    part(1, [0.09, 0.09, 0.06], [0.12, 0.12, 0.33], '#c9e04a');
    part(1, [0.07, 0.07, 0.05], [-0.1, -0.02, 0.33], '#c9e04a');
    part(2, [0.08, 0.08, 0.05], [-0.16, 0.14, 0.27], '#c9e04a');
  }
  part(3, [0.1, 0.1, 0.1], [0, 0.03, 0], look.skin);
  part(4, [0.24, 0.27, 0.25], [0, 0.14, 0.01], look.skin, body, 0.2);
  part(4, [0.18, 0.06, 0.12], [0, 0.0, 0.08], '#3a1a1a'); // open jaw
  for (const [a, f, sx] of [[5, 6, 1], [7, 8, -1]]) {
    part(a, [0.11 * aw, 0.31, 0.11 * aw], [sx * 0.02 * (aw - 1), -0.15, 0], look.shirt, body, 0.3);
    part(f, [0.095 * aw, 0.27, 0.095 * aw], [0, -0.13, 0], look.skin, body, 0.25);
    part(f, [0.1 * aw, 0.1, 0.06 * aw], [0, -0.31, 0], look.skin);
  }
  for (const [t, s] of [[9, 10], [11, 12]]) {
    part(t, [0.15 * Math.min(tw, 1.25), 0.43, 0.16], [0, -0.21, 0], look.pants, body, 0.15);
    part(s, [0.13 * Math.min(tw, 1.25), 0.4, 0.14], [0, -0.2, 0], look.pants);
    part(s, [0.14, 0.08, 0.26], [0, -0.4, 0.05], '#1a1a1a');
  }
  part(4, [0.05, 0.035, 0.02], [0.06, 0.17, 0.13], '#ffffff', eyes);
  part(4, [0.05, 0.035, 0.02], [-0.06, 0.17, 0.13], '#ffffff', eyes);
  const bodyGeo = mergeGeometries(body);
  const eyeGeo = mergeGeometries(eyes);
  const geo = mergeGeometries([bodyGeo, eyeGeo], true);
  bodyGeo.dispose();
  eyeGeo.dispose();
  return (geoCache[type] = geo);
}

// Procedural animation clips (Euler degrees per key; bones rest pose = identity).
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function rot(bone, times, eul) {
  const v = [];
  for (const [x, y, z] of eul) {
    _q.setFromEuler(_e.set(x * D, (y || 0) * D, (z || 0) * D));
    v.push(_q.x, _q.y, _q.z, _q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, v);
}
const pos = (bone, times, vecs) => new THREE.VectorKeyframeTrack(`${bone}.position`, times, vecs.flat());
const X = (arr) => arr.map((x) => [x, 0, 0]);

const clipCache = {};
function proceduralClips(type) {
  if (clipCache[type]) return clipCache[type];
  const h = (LOOKS[type] || LOOKS.walker).hunch;
  const hipY = 0.95;
  const c = {};
  // walk
  {
    const T = type === 'brute' || type === 'bloater' ? 1.5 : 1.15, t = [0, T / 4, T / 2, (3 * T) / 4, T];
    c.walk = new THREE.AnimationClip('walk', T, [
      pos('hips', t, [[0, hipY - 0.03, 0], [0, hipY, 0], [0, hipY - 0.03, 0], [0, hipY, 0], [0, hipY - 0.03, 0]]),
      rot('hips', t, [[0, 8, 0], [0, 0, 0], [0, -8, 0], [0, 0, 0], [0, 8, 0]]),
      rot('spine', t, X([h, h + 2, h, h + 2, h])),
      rot('chest', t, [[4, 0, -4], [4, 0, 0], [4, 0, 4], [4, 0, 0], [4, 0, -4]]),
      rot('head', t, [[12, 0, 14], [10, 6, 10], [12, 0, 16], [10, -6, 10], [12, 0, 14]]),
      rot('thighL', t, X([-24, 0, 22, 0, -24])),
      rot('thighR', t, X([22, 0, -24, 0, 22])),
      rot('shinL', t, X([6, 12, 42, 12, 6])),
      rot('shinR', t, X([42, 12, 6, 12, 42])),
      rot('armL', t, [[-78, 0, 8], [-70, 0, 10], [-84, 0, 8], [-70, 0, 6], [-78, 0, 8]]),
      rot('armR', t, [[-84, 0, -8], [-70, 0, -6], [-78, 0, -8], [-70, 0, -10], [-84, 0, -8]]),
      rot('foreL', t, X([-12, -6, -18, -6, -12])),
      rot('foreR', t, X([-18, -6, -12, -6, -18])),
    ]);
  }
  // run
  {
    const T = 0.62, t = [0, T / 4, T / 2, (3 * T) / 4, T];
    c.run = new THREE.AnimationClip('run', T, [
      pos('hips', t, [[0, hipY - 0.06, 0], [0, hipY + 0.02, 0], [0, hipY - 0.06, 0], [0, hipY + 0.02, 0], [0, hipY - 0.06, 0]]),
      rot('hips', t, [[0, 12, 0], [0, 0, 0], [0, -12, 0], [0, 0, 0], [0, 12, 0]]),
      rot('spine', t, X([h + 16, h + 20, h + 16, h + 20, h + 16])),
      rot('chest', t, [[8, -8, 0], [8, 0, 0], [8, 8, 0], [8, 0, 0], [8, -8, 0]]),
      rot('head', t, [[-8, 0, 10], [-12, 10, 0], [-8, 0, -10], [-12, -10, 0], [-8, 0, 10]]),
      rot('thighL', t, X([-50, -10, 38, -10, -50])),
      rot('thighR', t, X([38, -10, -50, -10, 38])),
      rot('shinL', t, X([20, 30, 85, 60, 20])),
      rot('shinR', t, X([85, 60, 20, 30, 85])),
      rot('armL', t, [[-110, 0, 20], [-60, 0, 30], [-20, 0, 15], [-60, 0, 30], [-110, 0, 20]]),
      rot('armR', t, [[-20, 0, -15], [-60, 0, -30], [-110, 0, -20], [-60, 0, -30], [-20, 0, -15]]),
      rot('foreL', t, X([-40, -60, -70, -60, -40])),
      rot('foreR', t, X([-70, -60, -40, -60, -70])),
    ]);
  }
  // idle
  {
    const t = [0, 1.2, 2.4];
    c.idle = new THREE.AnimationClip('idle', 2.4, [
      pos('hips', t, [[0, hipY, 0], [0, hipY - 0.02, 0], [0, hipY, 0]]),
      rot('spine', t, X([h, h + 4, h])),
      rot('chest', t, [[0, 0, -5], [0, 0, 5], [0, 0, -5]]),
      rot('head', t, [[15, 0, 20], [10, 15, 5], [15, 0, 20]]),
      rot('armL', t, [[-30, 0, 12], [-35, 0, 8], [-30, 0, 12]]),
      rot('armR', t, [[-35, 0, -8], [-30, 0, -12], [-35, 0, -8]]),
      rot('foreL', t, X([-20, -25, -20])),
      rot('foreR', t, X([-25, -20, -25])),
    ]);
  }
  // hit (flinch back)
  {
    const t = [0, 0.07, 0.2, 0.4];
    c.hit = new THREE.AnimationClip('hit', 0.4, [
      pos('hips', t, [[0, hipY, 0], [0, hipY, -0.08], [0, hipY, -0.04], [0, hipY, 0]]),
      rot('spine', t, X([h, -22, -8, h])),
      rot('chest', t, X([4, -12, -4, 4])),
      rot('head', t, [[12, 0, 0], [-35, 0, 15], [-10, 0, 8], [12, 0, 0]]),
      rot('armL', t, [[-75, 0, 8], [-25, 0, 40], [-55, 0, 20], [-75, 0, 8]]),
      rot('armR', t, [[-75, 0, -8], [-30, 0, -40], [-55, 0, -20], [-75, 0, -8]]),
    ]);
  }
  // attack (swipe down)
  {
    const t = [0, 0.25, 0.42, 0.7];
    c.attack = new THREE.AnimationClip('attack', 0.7, [
      pos('hips', t, [[0, hipY, 0], [0, hipY, -0.05], [0, hipY - 0.04, 0.15], [0, hipY, 0]]),
      rot('spine', t, X([h, -10, h + 28, h])),
      rot('head', t, X([12, -5, 25, 12])),
      rot('armL', t, [[-75, 0, 8], [-160, 0, 20], [-50, 0, -10], [-75, 0, 8]]),
      rot('armR', t, [[-75, 0, -8], [-160, 0, -20], [-50, 0, 10], [-75, 0, -8]]),
      rot('foreL', t, X([-12, -40, -5, -12])),
      rot('foreR', t, X([-12, -40, -5, -12])),
    ]);
  }
  // death (fall backwards and stay down)
  {
    const t = [0, 0.2, 0.55, 0.9, 1.25];
    c.death = new THREE.AnimationClip('death', 1.25, [
      pos('hips', t, [[0, hipY, 0], [0, hipY + 0.02, -0.05], [0, 0.6, -0.25], [0, 0.22, -0.45], [0, 0.2, -0.45]]),
      rot('hips', t, X([0, -8, -55, -88, -90])),
      rot('spine', t, X([h, -20, -10, 0, 0])),
      rot('head', t, [[12, 0, 0], [-35, 0, 10], [-25, 20, 0], [-10, 35, 0], [-10, 40, 0]]),
      rot('armL', t, [[-75, 0, 8], [-130, 0, 40], [-150, 0, 70], [-160, 0, 80], [-160, 0, 85]]),
      rot('armR', t, [[-75, 0, -8], [-120, 0, -40], [-140, 0, -60], [-150, 0, -75], [-150, 0, -80]]),
      rot('thighL', t, X([0, -15, -30, -10, -5])),
      rot('thighR', t, X([0, 10, -10, 5, 8])),
      rot('shinL', t, X([0, 40, 70, 20, 10])),
      rot('shinR', t, X([0, 20, 30, 15, 12])),
    ]);
  }
  // jump (leap out of a window: tuck then reach)
  {
    const t = [0, 0.15, 0.5, 0.8];
    c.jump = new THREE.AnimationClip('jump', 0.8, [
      pos('hips', t, [[0, hipY - 0.25, 0], [0, hipY - 0.1, 0], [0, hipY - 0.2, 0], [0, hipY - 0.3, 0]]),
      rot('spine', t, X([30, 10, 20, 30])),
      rot('thighL', t, X([-80, -40, -70, -60])),
      rot('thighR', t, X([-70, -20, -60, -50])),
      rot('shinL', t, X([110, 40, 90, 90])),
      rot('shinR', t, X([100, 30, 80, 85])),
      rot('armL', t, [[-30, 0, 30], [-160, 0, 20], [-120, 0, 30], [-60, 0, 30]]),
      rot('armR', t, [[-30, 0, -30], [-160, 0, -20], [-120, 0, -30], [-60, 0, -30]]),
      rot('head', t, X([-10, -20, 0, 10])),
    ]);
  }
  return (clipCache[type] = c);
}

// --------------------------------------------------------- clip retargeting
const norm = (n) => n.toLowerCase().replace(/^.*[:|]/, '').replace(/mixamorig\d*/g, '').replace(/[^a-z0-9]/g, '');

// Rebinds a clip from another file onto `root`'s bone names (Mixamo-style naming
// differences like "mixamorig:Hips" vs "mixamorigHips"), strips forward root
// motion when inPlace, and rescales hip height when the clip uses other units.
function adaptClip(clip, root, inPlace) {
  const byNorm = new Map();
  let hips = null;
  root.traverse((o) => {
    if (!o.name) return;
    const k = norm(o.name);
    if (!byNorm.has(k)) byNorm.set(k, o);
    if (!hips && (o.isBone || o.type === 'Bone') && /hips|pelvis/.test(k)) hips = o;
  });
  const tracks = [];
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    const target = byNorm.get(norm(node));
    if (!target) continue;
    const t = tr.clone();
    t.name = `${target.name}.${prop}`;
    if (prop === 'position') {
      if (target !== hips) continue; // only the hips may move
      const v = t.values;
      const restY = hips.position.y;
      const firstY = v[1];
      const sc = Math.abs(firstY) > 1e-4 && Math.abs(restY) > 1e-4 ? restY / firstY : 1;
      const x0 = v[0], z0 = v[2];
      for (let i = 0; i < v.length; i += 3) {
        if (inPlace) {
          v[i] = hips.position.x;
          v[i + 2] = hips.position.z + (v[i + 2] - z0) * (inPlace === 'keepZ' ? sc : 0);
        } else {
          v[i] = hips.position.x + (v[i] - x0) * sc;
          v[i + 2] = hips.position.z + (v[i + 2] - z0) * sc;
        }
        v[i + 1] *= sc;
      }
    }
    if (prop === 'scale') continue;
    tracks.push(t);
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// ------------------------------------------------- built-in moves → any rig
// Copies the built-in zombie clips onto an uploaded humanoid skeleton.
// Built-in bones rest with identity rotation, so each sampled world rotation IS
// the motion in body space. For a target bone we first turn it from its own rest
// direction (e.g. a T-pose arm pointing sideways) to the built-in rest direction
// (arm hanging down), then apply that body-space motion, then convert back to the
// bone's local space through its (animated) parents.
const OUR_DIR = { spine: [0, 1, 0], chest: [0, 1, 0], neck: [0, 1, 0], armL: [0, -1, 0], foreL: [0, -1, 0], armR: [0, -1, 0], foreR: [0, -1, 0], thighL: [0, -1, 0], shinL: [0, -1, 0], thighR: [0, -1, 0], shinR: [0, -1, 0] };

function sideOf(name) {
  const n = name.toLowerCase();
  if (/left/.test(n)) return 'L';
  if (/right/.test(n)) return 'R';
  if (/(^|[^a-z])l($|[^a-z])|_l$|\.l$/i.test(name) || /^l[A-Z_]|[a-z]L$/.test(name)) return 'L';
  if (/(^|[^a-z])r($|[^a-z])|_r$|\.r$/i.test(name) || /^r[A-Z_]|[a-z]R$/.test(name)) return 'R';
  return '';
}

function matchBones(scene) {
  const bones = [];
  scene.traverse((o) => {
    // FBXLoader stacks a copy of each bone per skinned mesh (body, hair, eyes...)
    // as a same-named child at the same spot: only the outermost copy is the real joint
    if ((o.isBone || o.type === 'Bone') && !(o.parent && o.parent.name === o.name)) {
      let d = 0;
      for (let p = o.parent; p; p = p.parent) d++;
      bones.push({ o, n: norm(o.name), side: sideOf((o.userData.srcName || o.name).replace(/^mixamorig\d*[:_]?/i, '')), d });
    }
  });
  if (!bones.length) return null;
  const pick = (test, side) => bones.filter((b) => test(b.n) && (!side || b.side === side)).sort((a, b) => a.d - b.d)[0]?.o || null;
  const notTwist = (n) => !/twist|roll|end|nub|top/.test(n);
  const m = {};
  m.hips = pick((n) => /hips|pelvis/.test(n) && notTwist(n));
  const spines = bones.filter((b) => /spine|chest|torso/.test(b.n) && notTwist(b.n)).sort((a, b) => a.d - b.d).map((b) => b.o);
  m.spine = spines[0] || null;
  m.chest = spines.length > 1 ? spines[spines.length - 1] : null;
  m.neck = pick((n) => /neck/.test(n) && notTwist(n));
  m.head = pick((n) => /head/.test(n) && notTwist(n));
  for (const [s, S] of [['L', 'L'], ['R', 'R']]) {
    m['arm' + s] = pick((n) => /arm/.test(n) && !/fore|lower|hand|shoulder|clavicle/.test(n) && notTwist(n), S);
    m['fore' + s] = pick((n) => (/forearm|lowerarm|elbow/.test(n)) && notTwist(n), S);
    m['thigh' + s] = pick((n) => /upleg|thigh|upperleg/.test(n) && notTwist(n), S);
    m['shin' + s] = pick((n) => /leg|calf|shin|knee/.test(n) && !/up|upper|thigh/.test(n) && notTwist(n), S);
  }
  // a rig without hips + both legs + both arms is not a humanoid we can drive
  if (!m.hips || !m.armL || !m.armR || !m.thighL || !m.thighR) return null;
  // end joints (not animated): only used to read which way the forearm / shin points at rest
  const ends = {};
  for (const s of ['L', 'R']) {
    ends['fore' + s] = pick((n) => /hand|wrist/.test(n) && !/thumb|index|middle|ring|pinky|finger/.test(n), s);
    ends['shin' + s] = pick((n) => /foot|ankle/.test(n), s);
  }
  return { map: m, ends };
}

// first bone below `o` that sits away from it (skips same-spot helper/copy bones)
function boneBelow(o, posOf) {
  const p0 = posOf(o);
  const queue = [...o.children];
  while (queue.length) {
    const c = queue.shift();
    if (!(c.isBone || c.type === 'Bone')) continue;
    if (posOf(c).distanceToSquared(p0) > 1e-8) return c;
    queue.push(...c.children);
  }
  return null;
}

function makeRetargeter(scene, box, yawDeg) {
  const found = matchBones(scene);
  if (!found) return null;
  const { map, ends } = found;
  scene.updateMatrixWorld(true);
  const sceneInv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const sceneQInv = new THREE.Quaternion().setFromRotationMatrix(scene.matrixWorld).invert();
  const restWorldQ = (o) => sceneQInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion()));
  const restWorldP = (o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(sceneInv);
  // the model faces +Z once the admin "turn model" is applied → F turns our body space into the model's
  const F = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yawDeg * D);
  const Finv = F.clone().invert();
  const target = new Map(); // ourBone → { bone, rest world quat R, correction C }
  for (const [ours, bone] of Object.entries(map)) {
    if (!bone) continue;
    const R = restWorldQ(bone);
    let C = new THREE.Quaternion();
    const nextName = { spine: 'chest', chest: 'neck', neck: 'head', armL: 'foreL', foreL: null, armR: 'foreR', foreR: null, thighL: 'shinL', shinL: null, thighR: 'shinR', shinR: null }[ours];
    let child = (nextName && map[nextName]) || ends[ours] || null;
    if (child && restWorldP(child).distanceToSquared(restWorldP(bone)) < 1e-8) child = null;
    if (!child && OUR_DIR[ours]) child = boneBelow(bone, restWorldP);
    if (child && OUR_DIR[ours]) {
      const dir = restWorldP(child).sub(restWorldP(bone));
      if (dir.lengthSq() > 1e-10) {
        const want = new THREE.Vector3(...OUR_DIR[ours]).applyQuaternion(F);
        C = new THREE.Quaternion().setFromUnitVectors(dir.normalize(), want);
      }
    }
    target.set(ours, { bone, R, C });
  }
  const hipsT = target.get('hips');
  const hipsRestP = restWorldP(hipsT.bone);
  const hipsScale = Math.max(0.01, hipsRestP.y - box.min.y) / 0.95;
  const hipsParentInv = new THREE.Matrix4();
  if (hipsT.bone.parent) hipsParentInv.copy(sceneInv).multiply(hipsT.bone.parent.matrixWorld).invert();
  const animatedNodes = new Set([...target.values()].map((t) => t.bone));

  // a throw-away built-in skeleton to sample the source clips
  const ours = BONES.map(([name]) => Object.assign(new THREE.Bone(), { name }));
  BONES.forEach(([, parent, p], i) => {
    ours[i].position.set(...p);
    if (parent >= 0) ours[parent].add(ours[i]);
  });
  const srcRoot = new THREE.Group();
  srcRoot.add(ours[0]);
  const byName = Object.fromEntries(ours.map((b) => [b.name, b]));

  const _w = new Map(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const animWorld = (o, D) => {
    if (_w.has(o)) return _w.get(o);
    let q;
    if (o === scene || !o.parent) q = new THREE.Quaternion();
    else {
      const ourName = [...target.entries()].find(([, t]) => t.bone === o)?.[0];
      if (ourName) q = D[ourName].clone().multiply(target.get(ourName).C).multiply(target.get(ourName).R);
      else q = animWorld(o.parent, D).clone().multiply(o.quaternion);
    }
    _w.set(o, q);
    return q;
  };

  return {
    matched: [...target.keys()],
    bake(src) {
      if (!src) return null;
      const mixer = new THREE.AnimationMixer(srcRoot);
      const act = mixer.clipAction(src);
      act.play();
      const fps = 30, n = Math.max(2, Math.ceil(src.duration * fps) + 1);
      const times = [], qv = new Map(), pv = [];
      for (const t of animatedNodes) qv.set(t, []);
      for (let i = 0; i < n; i++) {
        const time = Math.min(src.duration, i / fps);
        times.push(time);
        act.time = time;
        mixer.update(0);
        srcRoot.updateMatrixWorld(true);
        // body-space motion of every built-in bone, turned into the model's facing
        const Dm = {};
        for (const name of target.keys()) Dm[name] = F.clone().multiply(byName[name].getWorldQuaternion(qa)).multiply(Finv);
        _w.clear();
        for (const [, t] of target) {
          const W = animWorld(t.bone, Dm);
          const P = animWorld(t.bone.parent, Dm);
          const local = qb.copy(P).invert().multiply(W);
          qv.get(t.bone).push(local.x, local.y, local.z, local.w);
        }
        // hips height / sway, scaled to the model
        const hp = byName.hips.position.clone().sub(new THREE.Vector3(0, 0.95, 0)).multiplyScalar(hipsScale).applyQuaternion(F).add(hipsRestP);
        hp.applyMatrix4(hipsParentInv);
        pv.push(hp.x, hp.y, hp.z);
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(srcRoot);
      const tracks = [...qv].map(([bone, v]) => new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, v));
      tracks.push(new THREE.VectorKeyframeTrack(`${hipsT.bone.name}.position`, times, pv));
      return new THREE.AnimationClip(`builtin_${src.name}`, src.duration, tracks);
    },
  };
}

// ------------------------------------------------------------- templates
// cfg = config.zombies[type]; library = config.animations
export async function buildTemplate(type, cfg, library = [], apiBase = '') {
  const tpl = { type, cfg, height: cfg.height || 1.8, mats: [], eyeMats: [], clips: {} };
  const tint = new THREE.Color(cfg.tint || '#ffffff');
  const ts = Math.max(0, Math.min(1, cfg.tintStrength || 0));
  if (cfg.model) {
    try {
      const asset = await loadAsset(resolveUrl(cfg.model, apiBase));
      const scene = SkeletonUtils.clone(asset.scene);
      // per-type material copies (tint + glow live here, shared by every instance)
      const map = new Map();
      scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = false;
        const swap = (m) => {
          if (!map.has(m)) {
            const c = m.clone();
            if (c.color) {
              c.userData.baseColor = c.color.clone();
              c.color.lerp(tint, ts);
            }
            // unlit materials (MeshBasic) have no emissive slot: tint only
            if (c.emissive) c.userData.baseEmissive = c.emissive.clone();
            map.set(m, c);
            tpl.mats.push(c);
          }
          return map.get(m);
        };
        o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      });
      // names with ':' or '.' (e.g. FBX "mixamorig:Hips") can't be animated by name
      scene.traverse((o) => {
        o.userData.srcName = o.userData.srcName || o.name || '';
        o.name = THREE.PropertyBinding.sanitizeNodeName(o.name || '');
      });
      // auto-fit to the configured height, feet on the ground
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      const hgt = Math.max(0.01, box.max.y - box.min.y);
      // built-in moves copied onto this rig (used for any move without its own clip)
      const rig = cfg.autoMoves === false ? null : makeRetargeter(scene, box, cfg.modelYaw || 0);
      tpl.rigMatch = rig ? rig.matched : [];
      tpl.autoStates = [];
      const sc = (tpl.height / hgt) * (cfg.modelScale || 1);
      const wrap = new THREE.Group();
      wrap.add(scene);
      scene.scale.multiplyScalar(sc);
      scene.position.y = -box.min.y * sc;
      scene.rotation.y = (cfg.modelYaw || 0) * D;
      tpl.scene = wrap;
      tpl.kind = 'model';
      // clips: per state, from the model's own clips or a library file
      for (const st of ANIM_STATES) {
        const a = (cfg.anims && cfg.anims[st]) || {};
        let clip = null;
        if (a.file === 'builtin') {
          if (rig) {
            tpl.clips[st] = rig.bake(proceduralClips(type)[st]);
            tpl.autoStates.push(st);
          }
          continue;
        }
        if (a.file) {
          const lib = library.find((l) => l.id === a.file);
          if (lib) {
            try {
              const la = await loadAsset(resolveUrl(lib.url, apiBase));
              clip = la.animations.find((c) => c.name === a.clip) || la.animations[0];
            } catch (e) {
              console.warn('[zombie] animation file failed', lib.url, e);
            }
          }
        } else if (a.clip) clip = asset.animations.find((c) => c.name === a.clip);
        if (!clip && !a.file && !a.clip) clip = guessClip(asset.animations, st);
        if (clip) tpl.clips[st] = adaptClip(clip, scene, cfg.inPlace === false ? false : st === 'death' ? 'keepZ' : true);
        else if (rig) {
          tpl.clips[st] = rig.bake(proceduralClips(type)[st]);
          tpl.autoStates.push(st);
        }
      }
    } catch (e) {
      console.warn(`[zombie] model for ${type} failed, using the built-in zombie`, e);
      tpl.scene = null;
    }
  }
  if (!tpl.scene) {
    tpl.kind = 'builtin';
    tpl.geo = proceduralGeometry(type);
    const body = new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color('#ffffff').lerp(tint, ts) });
    body.userData.baseEmissive = new THREE.Color(0, 0, 0);
    body.userData.baseColor = new THREE.Color('#ffffff');
    const eye = new THREE.MeshBasicMaterial({ color: cfg.eyeColor || '#ff3b2f' });
    tpl.mats.push(body);
    tpl.eyeMats.push(eye);
    tpl.bodyMat = body;
    tpl.eyeMat = eye;
    tpl.clips = { ...proceduralClips(type) };
    tpl.builtinScale = tpl.height / 1.8;
  }
  // fallbacks so every state has something sensible
  const c = tpl.clips;
  c.walk = c.walk || c.run || c.idle;
  c.run = c.run || c.walk;
  c.idle = c.idle || c.walk;
  tpl.speedMul = Object.fromEntries(ANIM_STATES.map((s) => [s, (cfg.anims && cfg.anims[s] && cfg.anims[s].speed) || 1]));
  return tpl;
}

function guessClip(list, state) {
  const words = { idle: ['idle', 'stand'], walk: ['walk'], run: ['run', 'sprint'], hit: ['hit', 'react', 'hurt'], attack: ['attack', 'bite', 'punch', 'swipe'], death: ['death', 'die', 'dying'], jump: ['jump', 'leap', 'fall'] }[state];
  return list.find((c) => words.some((w) => c.name.toLowerCase().includes(w))) || null;
}

// Tint / glow / pulse (call each frame per template; cheap: shared materials).
export function updateTemplateLook(tpl, time) {
  const cfg = tpl.cfg;
  const pulse = 1 - (cfg.pulseAmount ?? 0.5) * (0.5 + 0.5 * Math.sin(time * (cfg.pulseSpeed || 0) * Math.PI * 2));
  tpl.pulse = pulse;
  const glow = (cfg.glow || 0) * pulse;
  const gc = tpl._gc || (tpl._gc = new THREE.Color());
  gc.set(cfg.glowColor || '#ff0000').multiplyScalar(glow);
  for (const m of tpl.mats) if (m.emissive && m.userData.baseEmissive) m.emissive.copy(m.userData.baseEmissive).add(gc);
  for (const m of tpl.eyeMats) m.color.set(cfg.eyeColor || '#ff3b2f').multiplyScalar(Math.max(0.2, (cfg.eyeGlow ?? 1.6) * (0.55 + 0.45 * pulse)));
}

// Re-applies tint from the config (admin live preview).
const _tint = new THREE.Color();
export function applyTint(tpl) {
  const cfg = tpl.cfg;
  _tint.set(cfg.tint || '#ffffff');
  const ts = Math.max(0, Math.min(1, cfg.tintStrength || 0));
  for (const m of tpl.mats) if (m.color && m.userData.baseColor) m.color.copy(m.userData.baseColor).lerp(_tint, ts);
}

// --------------------------------------------------------------- instance
const hitGeo = new THREE.BoxGeometry(1, 1, 1);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

export function instantiate(tpl) {
  const root = new THREE.Group();
  let model, headBone = null;
  if (tpl.kind === 'builtin') {
    const bones = BONES.map(([name]) => {
      const b = new THREE.Bone();
      b.name = name;
      return b;
    });
    BONES.forEach(([, parent, p], i) => {
      bones[i].position.set(...p);
      if (parent >= 0) bones[parent].add(bones[i]);
    });
    const mesh = new THREE.SkinnedMesh(tpl.geo, [tpl.bodyMat, tpl.eyeMat]);
    mesh.add(bones[0]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
    mesh.frustumCulled = true;
    model = new THREE.Group();
    model.add(mesh);
    model.scale.setScalar(tpl.builtinScale);
    headBone = bones[4];
  } else {
    model = SkeletonUtils.clone(tpl.scene);
    model.traverse((o) => {
      if (o.isSkinnedMesh) o.frustumCulled = false;
      if (!headBone && (o.isBone || o.type === 'Bone') && /head/i.test(o.name) && !/top|end/i.test(o.name)) headBone = o;
    });
  }
  root.add(model);
  const H = tpl.height;
  const wide = tpl.type === 'brute' ? 1.35 : tpl.type === 'bloater' ? 1.3 : 1;
  // invisible hit boxes on layer 1 (raycast only)
  const body = new THREE.Mesh(hitGeo, hitMat);
  body.scale.set(0.62 * wide, H * 0.8, 0.55 * wide);
  body.position.y = H * 0.4;
  const head = new THREE.Mesh(hitGeo, hitMat);
  head.scale.set(0.34, H * 0.17, 0.34);
  head.position.y = H * 0.9;
  body.layers.set(1);
  head.layers.set(1);
  body.userData.part = 'body';
  head.userData.part = 'head';
  root.add(body, head);

  // halo: soft glow behind the body + a light pool on the ground (cheap fake light)
  const haloTex = radialTex();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const ground = new THREE.Mesh(haloGround, new THREE.MeshBasicMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  sprite.renderOrder = ground.renderOrder = 2;
  root.add(sprite, ground);

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const [st, clip] of Object.entries(tpl.clips)) {
    if (!clip) continue;
    const a = mixer.clipAction(clip);
    if (!LOOPING[st]) {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions[st] = a;
  }
  const inst = {
    tpl, root, model, mixer, actions, hitboxes: [body, head], headBone, current: null, fallT: -1, halo: { sprite, ground },
    play(state, { fade = 0.18, timeScale = 1, restart = false } = {}) {
      const a = actions[state];
      if (!a) {
        if (state === 'death') this.fallT = 0; // no death clip: tip the whole model over
        return 0;
      }
      this.state = state;
      a.timeScale = timeScale * (tpl.speedMul[state] || 1);
      if (this.current === a && !restart) return a.getClip().duration;
      a.reset();
      a.enabled = true;
      a.setEffectiveWeight(1);
      a.play();
      if (this.current && this.current !== a) a.crossFadeFrom(this.current, fade, false);
      this.current = a;
      return a.getClip().duration / Math.max(0.01, Math.abs(a.timeScale));
    },
    setSpeed(ts) {
      if (this.current) this.current.timeScale = ts * (tpl.speedMul[this.state] || 1);
    },
    update(dt) {
      mixer.update(dt);
      if (this.fallT >= 0 && this.fallT < 1) {
        this.fallT = Math.min(1, this.fallT + dt * 1.6);
        model.rotation.x = -Math.PI / 2 * (this.fallT * this.fallT);
      }
      // head hit box follows the head bone when there is one
      if (headBone) {
        headBone.getWorldPosition(_hp);
        root.worldToLocal(_hp);
        head.position.copy(_hp);
        head.position.y += H * 0.03;
      }
    },
    reset() {
      mixer.stopAllAction();
      this.current = null;
      this.fallT = -1;
      model.rotation.x = 0;
      head.position.set(0, H * 0.9, 0);
    },
  };
  return inst;
}
const _hp = new THREE.Vector3();

// --------------------------------------------------------------- halo
let _radial = null;
function radialTex() {
  if (_radial) return _radial;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  _radial = new THREE.CanvasTexture(c);
  _radial.colorSpace = THREE.SRGBColorSpace;
  return _radial;
}
const haloGround = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const _hc = new THREE.Color();

// Call each frame per zombie. boost = extra glow (window leap), fade = 0..1 (dying).
export function updateHalo(inst, camPos, { boost = 0, fade = 1, color = null } = {}) {
  const cfg = inst.tpl.cfg, H = inst.tpl.height, root = inst.root;
  const { sprite, ground } = inst.halo;
  const k = ((cfg.halo ?? 0.6) * (inst.tpl.pulse ?? 1) + boost) * fade;
  const on = k > 0.01;
  sprite.visible = ground.visible = on;
  if (!on) return;
  const size = (cfg.haloSize ?? 1) * (1 + boost * 0.25);
  _hc.set(color || cfg.haloColor || '#ff3040');
  sprite.material.color.copy(_hc).multiplyScalar(Math.min(1.6, k * 0.55));
  ground.material.color.copy(_hc).multiplyScalar(Math.min(1.6, k * 0.7));
  sprite.scale.set(H * 1.25 * size, H * 1.45 * size, 1);
  // push the glow just behind the body (away from the camera) so it rims the silhouette
  let dx = root.position.x - camPos.x, dz = root.position.z - camPos.z;
  const d = Math.hypot(dx, dz) || 1;
  dx = (dx / d) * 0.45 * size;
  dz = (dz / d) * 0.45 * size;
  const ry = -root.rotation.y, c = Math.cos(ry), s = Math.sin(ry);
  sprite.position.set(dx * c + dz * s, H * 0.55, -dx * s + dz * c);
  const gs = H * 1.7 * size * (1 + Math.min(1.5, root.position.y * 0.25));
  ground.scale.set(gs, 1, gs);
  ground.position.set(0, 0.035 - root.position.y, 0);
}
