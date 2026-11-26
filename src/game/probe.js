import * as THREE from 'three';

// A cheap stand-in for ray-traced reflections / bounce light.
//
// A tiny cube map (64 px a side) is rendered around the player's head, one face
// every other frame, so the whole street is captured about 5 times a second for
// roughly the cost of one extra low-resolution pass. Two cube maps take turns
// (one is drawn into while the other is used), which avoids reading and writing
// the same texture.
//
// Materials bound to the probe pick up the street around them: street lamps,
// red window glows, muzzle flashes and zombie halos show up as reflections on
// the gun metal and the zombies' skin, and as soft coloured light (PBR
// materials) on the hand. The road gets a faint wet sheen.
//
// Grass and leaves (layer 2) are left out of the capture: they are many small
// instances and add nothing to a reflection.

export const NO_PROBE_LAYER = 2;

export class EnvProbe {
  constructor(renderer, scene, size = 64) {
    this.r = renderer;
    this.scene = scene;
    const ext = renderer.extensions;
    // half float keeps bright lamps bright in reflections (falls back to 8-bit)
    const type = renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')) ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const opts = { type, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rts = [new THREE.WebGLCubeRenderTarget(size, opts), new THREE.WebGLCubeRenderTarget(size, opts)];
    this.front = 0; // index of the cube the materials read
    this.cube = new THREE.CubeCamera(0.1, 45, this.rts[1]);
    this.cube.coordinateSystem = renderer.coordinateSystem;
    this.cube.updateCoordinateSystem();
    for (const c of this.cube.children) c.layers.set(0);
    this.face = 0;
    this.skip = 0;
    this.live = true; // false = refresh only when capture() is called
    this.bound = []; // { m, kind: 'pbr' | 'add', k }
    this.strength = 1;
    this.wet = 0.35;
  }

  get texture() {
    return this.rts[this.front].texture;
  }

  // kind 'pbr': MeshStandard/Physical (reflections + bounce light)
  // kind 'add': Lambert/Phong (an added reflection, `k` = how shiny)
  bind(m, kind = m.isMeshStandardMaterial ? 'pbr' : 'add', k = 0.14) {
    if (!m || !('envMap' in m) || this.bound.some((b) => b.m === m)) return;
    if (m.isMeshBasicMaterial) return;
    const b = { m, kind, k, base: m.isMeshStandardMaterial ? m.envMapIntensity ?? 1 : k };
    this.bound.push(b);
    this.applyOne(b);
  }

  unbindAll(filter) {
    this.bound = this.bound.filter((b) => {
      if (!filter(b.m)) return true;
      b.m.envMap = null;
      b.m.needsUpdate = true;
      return false;
    });
  }

  setStrength(strength, wet) {
    this.strength = Math.max(0, strength ?? 1);
    if (wet != null) this.wet = Math.max(0, wet);
    for (const b of this.bound) this.applyOne(b);
  }

  applyOne(b) {
    const m = b.m;
    const tex = this.texture;
    const on = this.strength > 0.001 && (b.kind !== 'road' || this.wet > 0.001);
    const want = on ? tex : null;
    if (m.envMap !== want) {
      if (!m.envMap !== !want) m.needsUpdate = true;
      m.envMap = want;
    }
    if (b.kind === 'pbr') m.envMapIntensity = b.base * this.strength;
    else {
      m.combine = THREE.AddOperation;
      m.reflectivity = (b.kind === 'road' ? this.wet * 0.5 : b.k) * this.strength;
    }
  }

  swap() {
    this.front = 1 - this.front;
    this.texture.needsPMREMUpdate = true;
    this.cube.renderTarget = this.rts[1 - this.front];
    for (const b of this.bound) if (b.m.envMap) b.m.envMap = this.texture;
  }

  renderFace(i) {
    const r = this.r, cam = this.cube.children[i];
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rts[1 - this.front], i);
    r.clear();
    r.render(this.scene, cam);
    r.setRenderTarget(prev);
  }

  // all six faces now (new street, run start, static mode)
  capture(pos) {
    this.cube.position.copy(pos);
    this.cube.updateMatrixWorld(true);
    for (let i = 0; i < 6; i++) this.renderFace(i);
    this.face = 0;
    this.swap();
  }

  // call once per frame before the main render
  update(pos) {
    if (!this.live || this.strength <= 0.001) return;
    if (this.skip++ % 2) return; // one face every other frame
    if (this.face === 0) {
      this.cube.position.copy(pos);
      this.cube.updateMatrixWorld(true);
    }
    this.renderFace(this.face);
    if (++this.face === 6) {
      this.face = 0;
      this.swap();
    }
  }
}
