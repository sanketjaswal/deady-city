import * as THREE from 'three';
import { buildTemplate, instantiate, updateTemplateLook, applyTint, updateHalo, LOOPING } from '../game/zombieFactory.js';

// Small 3D stage showing one zombie type with the current (unsaved) settings.
export class ZombiePreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05070e');
    this.scene.fog = new THREE.Fog('#05070e', 6, 14);
    this.cam = new THREE.PerspectiveCamera(38, 0.8, 0.05, 50);
    this.scene.add(new THREE.HemisphereLight('#3a4a78', '#0a0a10', 1.3));
    const spot = new THREE.SpotLight('#ffb062', 60, 14, 0.7, 0.5, 1.4);
    spot.position.set(1.5, 5, 2);
    this.scene.add(spot);
    const rim = new THREE.PointLight('#22e4ff', 6, 6, 1.5);
    rim.position.set(-1.5, 1.6, -1.5);
    this.scene.add(rim);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#1c1e24' }));
    this.scene.add(ground);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.yaw = 0.5;
    this.state = 'walk';
    this.clock = new THREE.Clock();
    this.version = 0;
    this._cam = new THREE.Vector3();
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      drag = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag == null) return;
      this.yaw += (e.clientX - drag) * 0.01;
      drag = e.clientX;
    });
    canvas.addEventListener('pointerup', () => (drag = null));
    this.alive = true;
    const loop = () => {
      if (!this.alive) return;
      requestAnimationFrame(loop);
      this.frame();
    };
    loop();
  }

  async load(type, cfg, library) {
    const v = ++this.version;
    this.status?.('Loading…');
    let tpl;
    try {
      tpl = await buildTemplate(type, cfg, library, '');
    } catch (e) {
      this.status?.('Could not load: ' + e.message);
      return;
    }
    if (v !== this.version || !this.alive) return;
    if (this.inst) this.root.remove(this.inst.root);
    this.tpl = tpl;
    this.inst = instantiate(tpl);
    this.inst.hitboxes.forEach((h) => (h.visible = false));
    this.root.add(this.inst.root);
    const H = tpl.height;
    this.cam.position.set(0, H * 0.62, H * 2.1 + 0.6);
    this.cam.lookAt(0, H * 0.5, 0);
    const auto = tpl.autoStates || [];
    const own = Object.keys(tpl.clips).filter((k) => tpl.clips[k] && !auto.includes(k));
    const rigNote = tpl.kind === 'model' && !tpl.rigMatch?.length && tpl.cfg.autoMoves !== false ? ' · skeleton not recognised, built-in moves unavailable' : '';
    this.status?.(tpl.kind === 'builtin' ? 'Built-in zombie (no model uploaded)' : `Model loaded · own clips: ${own.join(', ') || 'none'}${auto.length ? ` · built-in moves: ${auto.join(', ')}` : ''}${rigNote}`);
    this.play(this.state);
  }

  play(state) {
    this.state = state;
    if (!this.inst) return;
    this.inst.reset();
    this.inst.play(state, { fade: 0 });
    this.once = !LOOPING[state];
    this.onceT = 0;
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && (this.canvas.width !== Math.round(w * this.r.getPixelRatio()) || this.canvas.height !== Math.round(h * this.r.getPixelRatio()))) {
      this.r.setSize(w, h, false);
      this.cam.aspect = w / h;
      this.cam.updateProjectionMatrix();
    }
    if (this.inst) {
      this.inst.update(dt);
      updateTemplateLook(this.tpl, this.clock.elapsedTime);
      applyTint(this.tpl);
      // halo needs the camera position in the zombie's turned frame
      this.root.updateMatrixWorld();
      this.root.worldToLocal(this._cam.copy(this.cam.position));
      updateHalo(this.inst, this._cam);
      // replay one-shot moves after a pause
      if (this.once) {
        this.onceT += dt;
        if (this.onceT > 2.6) this.play(this.state);
      }
    }
    this.root.rotation.y = this.yaw;
    this.r.render(this.scene, this.cam);
  }

  dispose() {
    this.alive = false;
    this.r.dispose();
  }
}
