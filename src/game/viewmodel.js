import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flash } from './textures.js';

// First-person hand + pistol, drawn in its own tiny scene on top of the world.
//
// Looks: rounded parts (no hard box edges), PBR materials (steel, blued steel,
// polymer with checkering, lacquered wood, skin with a soft sheen), glowing
// night sights, and its own anti-aliasing (a small multisampled pass, so the
// edges are smooth even when the world is drawn without MSAA).
//
// Light: the hand and gun are lit by the same light as the world. Each frame
// the nearest street lamps, zombie / window glows and the muzzle flash are
// copied into this scene at their true place relative to the camera, the sky
// and moon light follow the view, and the reflection probe (probe.js) gives the
// metal real reflections of the street around you.
//
// If a weapon has an uploaded PNG cutout (admin), that image is shown instead.

// ------------------------------------------------------------------ textures
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const woodTex = () =>
  canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#5a2c18';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * w;
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? '30,12,6' : '140,76,40'},${0.15 + Math.random() * 0.3})`;
      g.lineWidth = 0.6 + Math.random() * 2.2;
      g.beginPath();
      g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.03 + i) * 5 + (Math.random() - 0.5) * 2, y);
      g.stroke();
    }
  });

// fine diamond checkering for the grip (used as a bump map)
const checkerTex = () =>
  canvasTex(
    64,
    64,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#202020';
      g.lineWidth = 1.4;
      for (let i = -h; i < w + h; i += 6) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + h, h);
        g.moveTo(i, h);
        g.lineTo(i + h, 0);
        g.stroke();
      }
    },
    false,
  );

// faint wrinkles / pores for the skin and weave for the sleeve
const noiseTex = (scale, lines) =>
  canvasTex(
    128,
    128,
    (g, w, h) => {
      const img = g.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 128 + (Math.random() - 0.5) * scale;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      if (lines) {
        g.strokeStyle = 'rgba(0,0,0,0.25)';
        for (let y = 0; y < h; y += 3) {
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(w, y);
          g.stroke();
        }
      }
    },
    false,
  );

// ------------------------------------------------------------------ geometry
const _mm = new THREE.Matrix4(), _ee = new THREE.Euler(), _qq = new THREE.Quaternion(), _yy = new THREE.Vector3(0, 1, 0);
const _va = new THREE.Vector3(), _vb = new THREE.Vector3();

function place(g, x, y, z, rx = 0, ry = 0, rz = 0) {
  return g.applyMatrix4(_mm.makeRotationFromEuler(_ee.set(rx, ry, rz)).setPosition(x, y, z));
}
function rbox(w, h, d, r, x, y, z, rx = 0, ry = 0, rz = 0) {
  const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  return place(new RoundedBoxGeometry(w, h, d, 3, rr), x, y, z, rx, ry, rz);
}
// cylinder along Z (barrels), optional chamfer via a lathe profile
function tube(r, len, x, y, z, seg = 24) {
  return place(new THREE.CylinderGeometry(r, r, len, seg), x, y, z, Math.PI / 2);
}
function drum(r, len, x, y, z, bevel = 0.006) {
  const h = len / 2;
  const pts = [[0, -h], [r - bevel, -h], [r, -h + bevel], [r, h - bevel], [r - bevel, h], [0, h]].map(([a, b]) => new THREE.Vector2(a, b));
  return place(new THREE.LatheGeometry(pts, 28), x, y, z, Math.PI / 2);
}
// capsule (finger bone) or tapered tube (wrist, sleeve) between two points
function limb(a, b, r1, r2 = r1, capsule = true) {
  _va.fromArray(a);
  _vb.fromArray(b);
  const len = _va.distanceTo(_vb);
  const g = capsule ? new THREE.CapsuleGeometry(r1, Math.max(0.001, len), 5, 14) : new THREE.CylinderGeometry(r2, r1, len, 20, 1, true);
  _qq.setFromUnitVectors(_yy, _vb.clone().sub(_va).normalize());
  return g.applyMatrix4(_mm.makeRotationFromQuaternion(_qq).setPosition(_va.add(_vb).multiplyScalar(0.5)));
}
function ring(r, tubeR, x, y, z, rx = 0, ry = 0, arc = Math.PI * 2) {
  return place(new THREE.TorusGeometry(r, tubeR, 10, 28, arc), x, y, z, rx, ry);
}

// trigger guard + trigger shared by every shape (under the frame, in front of the grip)
function guardParts(P, mat, y = -0.022, z = -0.03) {
  const g = new THREE.TorusGeometry(0.026, 0.0042, 8, 24, Math.PI);
  g.rotateZ(Math.PI).rotateY(Math.PI / 2).scale(1, 0.85, 1.05);
  P.push([g.translate(0, y, z), mat]);
  P.push([place(new THREE.TorusGeometry(0.018, 0.0034, 6, 14, Math.PI * 0.55), 0, y - 0.002, z + 0.016, 0, Math.PI / 2, Math.PI * 0.95), 'steel']);
}

function gunParts(shape) {
  // [geometry, material key]; barrel points to -Z, grip top near the origin
  const P = [];
  let muzzle = -0.3;
  const sights = (back, front, top) => {
    P.push([rbox(0.012, 0.012, 0.012, 0.003, 0, top + 0.004, front), 'blued']);
    // green night-sight dots
    P.push([place(new THREE.SphereGeometry(0.0024, 8, 6), 0, top + 0.009, front + 0.0065), 'glow']);
    if (back == null) return; // revolver: notch in the frame, no rear blade
    P.push([rbox(0.022, 0.012, 0.014, 0.003, 0, top + 0.004, back), 'blued']);
    P.push([place(new THREE.SphereGeometry(0.0022, 8, 6), -0.0068, top + 0.008, back + 0.0075), 'glow']);
    P.push([place(new THREE.SphereGeometry(0.0022, 8, 6), 0.0068, top + 0.008, back + 0.0075), 'glow']);
  };
  if (shape === 'revolver') {
    P.push([rbox(0.036, 0.13, 0.064, 0.016, 0, -0.088, 0.048, -0.32), 'wood']);
    P.push([rbox(0.038, 0.018, 0.068, 0.006, 0, -0.022, 0.03, -0.32), 'steel']); // grip frame strap
    P.push([rbox(0.036, 0.056, 0.12, 0.008, 0, 0.0, -0.008), 'steel']);
    P.push([drum(0.043, 0.07, 0, 0.004, -0.035), 'steel']);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      P.push([rbox(0.01, 0.01, 0.05, 0.004, Math.cos(a) * 0.04, 0.004 + Math.sin(a) * 0.04, -0.035, 0, 0, a), 'blued']); // flutes
    }
    P.push([tube(0.0165, 0.22, 0, 0.026, -0.18), 'steel']);
    P.push([rbox(0.02, 0.014, 0.21, 0.005, 0, 0.042, -0.175), 'blued']); // rib
    P.push([rbox(0.026, 0.024, 0.19, 0.008, 0, 0.004, -0.17), 'steel']); // ejector shroud
    P.push([tube(0.0075, 0.01, 0, 0.026, -0.2875, 14), 'bore']);
    P.push([rbox(0.012, 0.026, 0.03, 0.004, 0, 0.04, 0.058, 0.5), 'blued']); // hammer
    sights(null, -0.275, 0.044);
    guardParts(P, 'steel', -0.03, -0.025);
    muzzle = -0.3;
  } else if (shape === 'cannon') {
    P.push([rbox(0.044, 0.145, 0.072, 0.014, 0, -0.092, 0.05, -0.27), 'polymer']);
    P.push([rbox(0.05, 0.064, 0.32, 0.01, 0, 0.032, -0.09), 'steel']);
    for (let i = 0; i < 6; i++) P.push([rbox(0.052, 0.04, 0.004, 0.0015, 0, 0.034, 0.045 - i * 0.008), 'blued']); // serrations
    for (let i = 0; i < 3; i++) P.push([rbox(0.016, 0.006, 0.02, 0.003, 0, 0.0645, -0.18 - i * 0.03), 'bore']); // ports
    P.push([rbox(0.044, 0.04, 0.25, 0.008, 0, -0.016, -0.055), 'blued']);
    P.push([tube(0.012, 0.012, 0, 0.032, -0.2505, 16), 'bore']);
    P.push([rbox(0.03, 0.012, 0.16, 0.003, 0, -0.04, -0.12), 'blued']); // rail
    sights(0.05, -0.235, 0.064);
    guardParts(P, 'blued', -0.04, -0.03);
    muzzle = -0.26;
  } else {
    const long = shape === 'compact' ? 0.18 : 0.22;
    const front = 0.045 - long;
    P.push([rbox(0.034, 0.135, 0.064, 0.013, 0, -0.088, 0.045, -0.27), 'polymer']);
    P.push([rbox(0.036, 0.04, long, 0.007, 0, 0.032, 0.045 - long / 2), shape === 'auto' ? 'blued' : 'steel']); // slide
    for (let i = 0; i < 7; i++) P.push([rbox(0.0375, 0.03, 0.0035, 0.0012, 0, 0.034, 0.035 - i * 0.0065), 'blued']); // rear serrations
    P.push([rbox(0.014, 0.012, 0.045, 0.004, 0.0185, 0.038, -0.02), 'blued']); // ejection port
    P.push([rbox(0.032, 0.026, long - 0.03, 0.007, 0, 0.0, 0.035 - long / 2), 'polymer']); // frame
    P.push([tube(0.0068, 0.008, 0, 0.032, front - 0.0005, 14), 'bore']);
    P.push([rbox(0.012, 0.016, 0.026, 0.004, -0.019, 0.006, -0.01), 'blued']); // slide stop
    P.push([rbox(0.036, 0.012, 0.07, 0.004, 0, -0.152, 0.083, -0.27), 'blued']); // mag base
    sights(0.03, front + 0.008, 0.052);
    guardParts(P, 'polymer', -0.026, -0.032);
    if (shape === 'auto') {
      P.push([rbox(0.03, 0.12, 0.05, 0.008, 0, -0.205, 0.108, -0.27), 'blued']); // long mag
      P.push([rbox(0.04, 0.046, 0.05, 0.01, 0, 0.03, front - 0.02), 'blued']); // compensator
      muzzle = front - 0.05;
    } else muzzle = front - 0.01;
  }
  return { parts: P, muzzle };
}

// grip frame: hand parts are written relative to the grip, then placed on it
const GRIP = new THREE.Matrix4().makeRotationX(-0.27).setPosition(0, -0.085, 0.045);
const G = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(GRIP).toArray();

// ellipsoid in grip space (palm, knuckles), optional tilt
function blob(x, y, z, sx, sy, sz, rz = 0) {
  return new THREE.SphereGeometry(1, 20, 14).scale(sx, sy, sz).rotateZ(rz).translate(x, y, z).applyMatrix4(GRIP);
}

function handParts() {
  const skin = [], sleeve = [], cuff = [];
  // three fingers wrapped round the front of the grip: knuckle → tip (on the left side)
  [[0.026, 0.0098], [-0.001, 0.0093], [-0.028, 0.0082]].forEach(([y, r]) => {
    const p = [G(0.03, y, 0.002), G(0.027, y, -0.04), G(-0.011, y - 0.002, -0.044), G(-0.027, y - 0.004, -0.014)];
    skin.push(limb(p[0], p[1], r), limb(p[1], p[2], r * 0.95), limb(p[2], p[3], r * 0.88));
  });
  // index finger on the trigger
  const ix = [[0.03, -0.012, 0.0], [0.022, -0.02, -0.045], [0.005, -0.032, -0.051], [-0.003, -0.043, -0.035]];
  skin.push(limb(ix[0], ix[1], 0.0098), limb(ix[1], ix[2], 0.0092), limb(ix[2], ix[3], 0.0085));
  // palm + back of the hand on the right side, heel behind the back strap
  skin.push(blob(0.032, -0.004, 0.01, 0.021, 0.058, 0.046, 0.12)); // back of the hand
  skin.push(blob(0.014, -0.03, 0.04, 0.03, 0.042, 0.02)); // heel of the palm on the back strap
  skin.push(blob(0.012, 0.042, 0.03, 0.02, 0.013, 0.018)); // web of the thumb over the back strap
  // knuckles
  [[0.034, 0.026, 0.004], [0.033, -0.001, 0.004], [0.031, -0.028, 0.002]].forEach(([x, y, z]) => skin.push(blob(x, y, z, 0.011, 0.011, 0.011)));
  // thumb along the left of the frame
  const th = [[0.012, -0.004, 0.05], [-0.022, -0.002, 0.02], [-0.03, 0.001, -0.018], [-0.031, 0.003, -0.046]];
  skin.push(limb(th[0], th[1], 0.0135), limb(th[1], th[2], 0.0115), limb(th[2], th[3], 0.0104));
  // wrist + sleeve
  skin.push(limb([0.034, -0.11, 0.09], [0.064, -0.185, 0.24], 0.025, 0.029, false));
  skin.push(place(new THREE.SphereGeometry(1, 18, 14).scale(0.024, 0.026, 0.025), 0.033, -0.11, 0.088));
  sleeve.push(limb([0.058, -0.165, 0.215], [0.13, -0.38, 0.66], 0.043, 0.06, false));
  cuff.push(limb([0.054, -0.155, 0.2], [0.066, -0.19, 0.25], 0.045, 0.046, false));
  cuff.push(ring(0.045, 0.006, 0, 0, 0).applyMatrix4(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(0.012, -0.035, 0.05), _yy).setPosition(0.054, -0.155, 0.2)));
  return { skin, sleeve, cuff };
}

function mergeAll(list) {
  // RoundedBoxGeometry has no index, the rest do: merge them all without one
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(flat, false);
  list.forEach((g) => g.dispose());
  flat.forEach((g) => g.dispose());
  return out;
}

// composite of the multisampled gun pass onto the screen (tone mapped like the world)
const COMPOSITE = {
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tMap; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tMap, vUv);
      if (c.a < 0.003) discard;
      gl_FragColor = vec4(c.rgb / c.a, c.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const MIRROR = 4; // world point lights copied onto the hand + gun

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
    // sky + moon follow the world's settings and the view direction (see syncLights)
    this.hemi = new THREE.HemisphereLight(0x8090c0, 0x201810, 0.6);
    this.moon = new THREE.DirectionalLight(0x7f9cff, 0.3);
    // soft spill of your own flashlight bouncing back off the street
    this.key = new THREE.DirectionalLight(0xdde6ff, 0.8);
    this.key.position.set(-0.5, 0.9, 0.7);
    this.rim = new THREE.DirectionalLight(0x8fa6e8, 0.35);
    this.rim.position.set(0.9, 0.5, -0.8);
    this.scene.add(this.hemi, this.moon, this.key, this.rim);
    this.pts = [];
    for (let i = 0; i < MIRROR; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 1.6);
      this.scene.add(l);
      this.pts.push(l);
    }
    this.flashLight = new THREE.PointLight(0xffb050, 0, 2, 1);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.mats = {
      steel: new THREE.MeshPhysicalMaterial({ color: '#a7aeb8', metalness: 0.7, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.25 }),
      blued: new THREE.MeshStandardMaterial({ color: '#33373f', metalness: 0.65, roughness: 0.34 }),
      polymer: new THREE.MeshStandardMaterial({ color: '#2a2d32', metalness: 0.05, roughness: 0.62, bumpMap: checkerTex(), bumpScale: 0.6 }),
      wood: new THREE.MeshPhysicalMaterial({ map: woodTex(), roughness: 0.48, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
      bore: new THREE.MeshBasicMaterial({ color: '#050505' }),
      glow: new THREE.MeshBasicMaterial({ color: '#8cff6a', toneMapped: false }),
      skin: new THREE.MeshPhysicalMaterial({ color: '#dcae94', roughness: 0.52, roughnessMap: noiseTex(60), sheen: 0.25, sheenColor: new THREE.Color('#ffb8a0'), sheenRoughness: 0.5 }),
      sleeve: new THREE.MeshStandardMaterial({ color: '#3b4135', roughness: 0.92, bumpMap: noiseTex(120, true), bumpScale: 0.8 }),
      cuff: new THREE.MeshStandardMaterial({ color: '#191b19', roughness: 0.8 }),
    };
    this.mats.polymer.bumpMap.repeat.set(3, 3);
    this.mats.sleeve.bumpMap.repeat.set(4, 6);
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
    this.fill = 0.7;
  }

  buildHand() {
    const g = new THREE.Group();
    const { skin, sleeve, cuff } = handParts();
    g.add(new THREE.Mesh(mergeAll(skin), this.mats.skin), new THREE.Mesh(mergeAll(sleeve), this.mats.sleeve), new THREE.Mesh(mergeAll(cuff), this.mats.cuff));
    this.root.add(g);
    return g;
  }

  // hand look (admin → Pistols → Hand): tactical glove or bare skin, and colours
  setHand(h = {}) {
    const m = this.mats.skin, glove = h.style !== 'skin';
    m.color.set(glove ? h.glove || '#4a4038' : h.skin || '#d9a88c');
    m.roughness = glove ? 0.62 : 0.52;
    m.sheen = glove ? 0.35 : 0.25;
    m.sheenColor.set(glove ? '#9a9088' : '#ffb8a0');
    m.bumpMap = glove ? this.leather || (this.leather = noiseTex(110)) : null;
    m.bumpScale = 0.7;
    m.needsUpdate = true;
    this.mats.sleeve.color.set(h.sleeve || '#3b4135');
  }

  // reflections of the street (probe.js) on the metal, wood and skin
  setEnv(probe) {
    this.probe = probe;
    const k = { steel: 1.4, blued: 1.1, polymer: 0.6, wood: 0.8, skin: 0.35, sleeve: 0.3, cuff: 0.4 };
    for (const [name, m] of Object.entries(this.mats)) if (k[name]) {
      m.envMapIntensity = k[name];
      probe.bind(m, 'pbr');
    }
  }

  // MSAA pass for the gun (WebGL2 + float colour buffers), else drawn straight on top
  setSmooth(renderer, on) {
    const ok = on && renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    if (ok && !this.rt) {
      this.rt = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType });
      this.quad = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({ ...COMPOSITE, uniforms: { tMap: { value: this.rt.texture } }, transparent: true, depthTest: false, depthWrite: false }),
      );
      this.quad.frustumCulled = false;
      this.quadScene = new THREE.Scene();
      this.quadScene.add(this.quad);
      this.quadCam = new THREE.Camera();
    }
    this.smooth = !!ok;
  }

  render(r) {
    if (!this.smooth) {
      r.clearDepth();
      r.render(this.scene, this.camera);
      return;
    }
    const s = r.getDrawingBufferSize(_size);
    if (this.rt.width !== s.x || this.rt.height !== s.y) this.rt.setSize(s.x, s.y);
    r.getClearColor(_cc);
    const a = r.getClearAlpha();
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    r.setClearColor(_cc, a);
    r.render(this.quadScene, this.quadCam);
  }

  // copy the world's light onto the hand + gun (call after the camera moved)
  syncLights(game) {
    const cam = game.camera, Lc = game.cfg.lighting;
    cam.updateMatrixWorld();
    _inv.copy(cam.matrixWorld).invert();
    _rot.setFromMatrix4(_inv); // world → view rotation
    // sky + moon, turned with the view
    this.hemi.color.copy(game.hemi.color);
    this.hemi.groundColor.copy(game.hemi.groundColor).lerp(_c.set(Lc.streetLightColor), 0.25);
    this.hemi.intensity = game.hemi.intensity * 1.1 + 0.08;
    this.hemi.position.set(0, 1, 0).applyMatrix3(_rot);
    this.moon.color.copy(game.moon.color);
    this.moon.intensity = game.moon.intensity * 1.2;
    this.moon.position.copy(game.moon.position).normalize().applyMatrix3(_rot);
    const fl = game.flashlight.intensity > 0;
    this.key.color.set(Lc.flashlightColor);
    this.key.intensity = this.fill * (fl ? 1 : 0.35);
    this.rim.intensity = this.fill * 0.8;
    // nearest / brightest world point lights
    const cand = this._cand || (this._cand = []);
    cand.length = 0;
    const add = (l) => {
      if (!l || l.intensity <= 0) return;
      l.getWorldPosition(_w).applyMatrix4(_inv);
      const d = _w.distanceTo(_gunPos);
      if (l.distance && d > l.distance) return;
      const fall = l.distance ? Math.pow(1 - d / l.distance, 2) : 1;
      cand.push({ l, p: _w.clone(), score: (l.intensity * fall) / Math.max(1, d * d) });
    };
    for (const ll of game.world.lampLights) add(ll.light);
    for (const l of game.zombies.lights) add(l);
    add(game.muzzle);
    cand.sort((a, b) => b.score - a.score);
    this.pts.forEach((p, i) => {
      const c = cand[i];
      if (!c) {
        p.intensity = 0;
        return;
      }
      p.position.copy(c.p);
      p.color.copy(c.l.color);
      p.intensity = c.l.intensity;
      p.distance = c.l.distance;
      p.decay = c.l.decay;
    });
  }

  setWeapon(w) {
    if (this.gun) {
      this.gun.remove(this.flash, this.flashLight);
      this.root.remove(this.gun);
      this.gun.traverse((o) => o.geometry && o.geometry.dispose());
    }
    const { parts, muzzle } = gunParts(w.shape || 'pistol');
    const byMat = {};
    for (const [geo, m] of parts) (byMat[m] = byMat[m] || []).push(geo);
    this.gun = new THREE.Group();
    for (const [m, list] of Object.entries(byMat)) this.gun.add(new THREE.Mesh(mergeAll(list), this.mats[m]));
    this.gun.add(this.flash, this.flashLight);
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
    _gunPos.copy(this.base);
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
const _inv = new THREE.Matrix4(), _rot = new THREE.Matrix3(), _w = new THREE.Vector3(), _c = new THREE.Color(), _cc = new THREE.Color();
const _size = new THREE.Vector2(), _gunPos = new THREE.Vector3(0.2, -0.2, -0.62);
