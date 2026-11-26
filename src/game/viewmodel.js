import * as THREE from 'three';
import { flash } from './textures.js';

// First-person hand + pistol, drawn in its own tiny scene on top of the world.
// Each weapon "shape" is built from a few boxes/cylinders (merged per material).
// If a weapon has an uploaded PNG cutout (admin), that image is shown instead.

const STEEL = () => new THREE.MeshPhongMaterial({ color: 0x9a9ea6, specular: 0xffffff, shininess: 70 });
const DARK = () => new THREE.MeshPhongMaterial({ color: 0x24262b, specular: 0x666666, shininess: 40 });
const WOOD = () => new THREE.MeshPhongMaterial({ color: 0x5a3220, specular: 0x222222, shininess: 20 });
const SKIN = () => new THREE.MeshLambertMaterial({ color: 0xc99a7c });
const SLEEVE = () => new THREE.MeshLambertMaterial({ color: 0x1d2330 });

function box(w, h, d, x, y, z, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
}
function cyl(r, len, x, y, z, seg = 10) {
  return new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
}

function gunParts(shape) {
  // returns [{geo, mat}], muzzle z, and grip info. Barrel points to -Z.
  const P = [];
  let muzzle = -0.3;
  if (shape === 'revolver') {
    P.push([box(0.05, 0.135, 0.085, 0, -0.085, 0.045, -0.3), 'wood']);
    P.push([box(0.045, 0.06, 0.13, 0, 0.0, -0.01), 'steel']);
    P.push([cyl(0.046, 0.072, 0, 0.004, -0.035, 12), 'steel']);
    P.push([cyl(0.017, 0.22, 0, 0.025, -0.18), 'steel']);
    P.push([box(0.022, 0.018, 0.22, 0, 0.044, -0.17), 'dark']);
    P.push([box(0.018, 0.03, 0.03, 0, 0.045, 0.055), 'dark']);
    P.push([box(0.012, 0.035, 0.04, 0, -0.045, 0.0), 'dark']);
    muzzle = -0.3;
  } else if (shape === 'cannon') {
    P.push([box(0.058, 0.15, 0.09, 0, -0.09, 0.05, -0.25), 'dark']);
    P.push([box(0.064, 0.07, 0.32, 0, 0.03, -0.09), 'steel']);
    P.push([box(0.054, 0.04, 0.24, 0, -0.02, -0.05), 'dark']);
    P.push([box(0.03, 0.015, 0.05, 0, 0.072, 0.03), 'dark']);
    muzzle = -0.26;
  } else {
    const long = shape === 'compact' ? 0.18 : 0.23;
    P.push([box(0.05, 0.14, 0.08, 0, -0.085, 0.04, -0.25), 'dark']);
    P.push([box(0.052, 0.05, long, 0, 0.03, 0.04 - long / 2), shape === 'auto' ? 'dark' : 'steel']);
    P.push([box(0.048, 0.03, long - 0.03, 0, -0.008, 0.04 - long / 2), 'dark']);
    P.push([box(0.012, 0.03, 0.04, 0, -0.04, -0.01), 'dark']);
    if (shape === 'auto') P.push([box(0.04, 0.12, 0.06, 0, -0.21, 0.06, -0.25), 'dark']);
    muzzle = 0.04 - long - 0.01;
  }
  return { parts: P, muzzle };
}

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0x8090c0, 0x201810, 1.1));
    const key = new THREE.DirectionalLight(0xdde6ff, 1.6);
    key.position.set(-1, 2, 1);
    this.scene.add(key);
    this.flashLight = new THREE.PointLight(0xffb050, 0, 2, 1);
    this.scene.add(this.flashLight);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.mats = { steel: STEEL(), dark: DARK(), wood: WOOD(), skin: SKIN(), sleeve: SLEEVE() };
    this.hand = this.buildHand();
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flash(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.scale.set(0.22, 0.22, 1);
    this.flash.visible = false;
    this.gun = null;
    this.recoil = 0;
    this.lower = 0; // 0 = up, 1 = fully down (reload)
    this.lowerTarget = 0;
    this.aim = new THREE.Vector2();
    this.aimTarget = new THREE.Vector2();
    this.aimW = 0; // 0 = resting pose, 1 = barrel points at the aim point
    this.aimHold = 0;
    this.muzzleZ = -0.3;
    // short tracer from the muzzle towards the aim point
    this.tracer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0035, 0.0035, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5),
      new THREE.MeshBasicMaterial({ color: 0xffd89a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.tracer.visible = false;
    this.scene.add(this.tracer);
    this.tracerT = 0;
    this.bob = 0;
    this.flashT = 0;
    this.img = null;
  }

  buildHand() {
    const g = new THREE.Group();
    const skin = [], sleeve = [];
    // palm wrapped round the grip
    skin.push(box(0.075, 0.1, 0.1, 0.012, -0.095, 0.05, -0.3));
    for (let i = 0; i < 4; i++) skin.push(box(0.07, 0.024, 0.03, -0.004, -0.06 - i * 0.027, -0.0 - i * 0.006, -0.3));
    skin.push(box(0.022, 0.024, 0.075, -0.035, -0.04, 0.0, -0.1)); // thumb
    skin.push(box(0.065, 0.075, 0.12, 0.02, -0.14, 0.15, -0.5)); // wrist
    sleeve.push(box(0.1, 0.1, 0.42, 0.04, -0.22, 0.38, -0.55));
    const merge = (list, mat) => {
      const m = new THREE.Mesh(mergeAll(list), mat);
      g.add(m);
    };
    merge(skin, this.mats.skin);
    merge(sleeve, this.mats.sleeve);
    this.root.add(g);
    return g;
  }

  setWeapon(w) {
    if (this.gun) {
      this.root.remove(this.gun);
      this.gun.traverse((o) => o.geometry && o.geometry.dispose());
    }
    const { parts, muzzle } = gunParts(w.shape || 'pistol');
    const byMat = {};
    for (const [geo, m] of parts) (byMat[m] = byMat[m] || []).push(geo);
    this.gun = new THREE.Group();
    for (const [m, list] of Object.entries(byMat)) this.gun.add(new THREE.Mesh(mergeAll(list), this.mats[m]));
    this.gun.add(this.flash);
    this.flash.position.set(0, 0.03, muzzle - 0.06);
    this.muzzleZ = muzzle;
    this.root.add(this.gun);
    this.flashLight.position.set(0, 0.03, muzzle);
    this.useImage(w.imageUrl || '');
  }

  useImage(url) {
    const el = document.getElementById('gunImg');
    if (!el) return;
    this.img = url ? el : null;
    el.style.display = url ? 'block' : 'none';
    if (url) el.src = url;
    this.root.visible = !url;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // keep the gun right of centre, a bit lower on portrait screens
    const a = Math.min(w / h, 2);
    this.base = new THREE.Vector3(0.1 + 0.07 * a - (a < 1 ? 0.03 : 0), -0.17 - (a < 1 ? 0.1 : 0), -0.62);
  }

  fire() {
    this.recoil = 1;
    this.tracerT = 0.07;
    this.flashT = 0.06;
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.visible = true;
    this.flashLight.intensity = 3;
  }

  // ndc = tap / pointer position (-1..1). The gun turns so the barrel points at it,
  // holds that aim for `hold` seconds, then eases back to the resting pose.
  aimAt(ndcX, ndcY, hold = 1.1) {
    this.aimTarget.set(Math.max(-1, Math.min(1, ndcX)), Math.max(-1, Math.min(1, ndcY)));
    if (this.aimW < 0.05) this.aim.copy(this.aimTarget);
    this.aimHold = hold;
  }

  update(dt, moving, time) {
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.lower += (this.lowerTarget - this.lower) * Math.min(1, dt * 9);
    this.aim.lerp(this.aimTarget, Math.min(1, dt * 18));
    this.aimHold -= dt;
    this.aimW += ((this.aimHold > 0 ? 1 : 0) - this.aimW) * Math.min(1, dt * (this.aimHold > 0 ? 16 : 3));
    this.bob += dt * (moving ? 9 : 2);
    const amp = moving ? 0.012 : 0.004;
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      }
    }
    const b = this.base || new THREE.Vector3(0.22, -0.17, -0.62);
    const r = this.recoil, w = this.aimW;
    // the hand slides a little towards the aim side
    this.root.position.set(b.x + Math.sin(this.bob) * amp + this.aim.x * 0.05 * w, b.y + Math.abs(Math.cos(this.bob)) * amp - this.lower * 0.45 + this.aim.y * 0.03 * w, b.z + r * 0.06);
    // resting pose, and the pose whose barrel (-Z) points through the aim point on screen
    _qRest.setFromEuler(_e.set(0.04, 0.13, -0.06));
    _p.set(this.aim.x, this.aim.y, 0.5).unproject(this.camera).normalize().multiplyScalar(8);
    _m.lookAt(this.root.position, _p, _up);
    _qAim.setFromRotationMatrix(_m).multiply(_qRoll);
    this.root.quaternion.copy(_qRest).slerp(_qAim, w);
    // recoil kick + lowering for reload, on top
    this.root.quaternion.multiply(_qExtra.setFromEuler(_e.set(r * 0.35 - this.lower * 0.9, 0, this.lower * 0.5)));
    // tracer from the muzzle towards the aim point
    if (this.tracerT > 0) {
      this.tracerT -= dt;
      this.root.updateMatrixWorld(true);
      this.tracer.position.set(0, 0.03, this.muzzleZ).applyMatrix4(this.root.matrixWorld);
      const len = this.tracer.position.distanceTo(_p);
      this.tracer.lookAt(_p);
      this.tracer.rotateY(Math.PI); // lookAt points +Z; the tracer is built along -Z
      this.tracer.scale.set(1, 1, len);
      this.tracer.material.opacity = Math.max(0, this.tracerT / 0.07) * 0.8;
      this.tracer.visible = this.root.visible && this.tracerT > 0;
    } else this.tracer.visible = false;
    if (this.img) {
      const ty = this.lower * 110 + r * -4 - this.aim.y * 6 * w;
      const rot = -r * 8 + this.lower * 25 - this.aim.x * 22 * w;
      this.img.style.transform = `translate(${this.aim.x * 12 * w}%, ${ty}%) rotate(${rot}deg)`;
    }
    void time;
  }
}

const _qRest = new THREE.Quaternion(), _qAim = new THREE.Quaternion(), _qExtra = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.06);
const _e = new THREE.Euler(), _p = new THREE.Vector3(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);

function mergeAll(list) {
  // small local merge (avoid importing utils for a few boxes)
  let total = 0, idx = 0;
  for (const g of list) {
    total += g.attributes.position.count;
    idx += g.index.count;
  }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), index = new Uint32Array(idx);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    const ia = g.index.array;
    for (let i = 0; i < ia.length; i++) index[io + i] = ia[i] + vo;
    vo += g.attributes.position.count;
    io += ia.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}
