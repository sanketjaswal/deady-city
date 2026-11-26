import * as THREE from 'three';
import { dot } from './textures.js';

// One pooled particle system (single draw call) for blood, glass and sparks.
const N = 360;

export class Effects {
  constructor(scene) {
    this.pos = new Float32Array(N * 3);
    this.col = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.grav = new Float32Array(N);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: dot(), vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.05 }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < N; i++) this.pos[i * 3 + 1] = -999;
  }

  burst(p, { n = 14, color = [0.45, 0.02, 0.02], speed = 2.5, up = 1.2, grav = 9, spread = 1, dir = null } = {}) {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % N;
      this.pos.set([p.x, p.y, p.z], i * 3);
      let vx = (Math.random() - 0.5) * 2 * speed * spread, vy = Math.random() * speed * up, vz = (Math.random() - 0.5) * 2 * speed * spread;
      if (dir) {
        vx += dir.x * speed;
        vy += dir.y * speed;
        vz += dir.z * speed;
      }
      this.vel.set([vx, vy, vz], i * 3);
      const v = 0.7 + Math.random() * 0.5;
      this.col.set([color[0] * v, color[1] * v, color[2] * v], i * 3);
      this.life[i] = 0.5 + Math.random() * 0.6;
      this.grav[i] = grav;
    }
  }

  blood(p, dir) {
    this.burst(p, { n: 16, dir, speed: 2.2 });
  }
  glass(p) {
    this.burst(p, { n: 26, color: [0.6, 0.8, 1], speed: 3, up: 0.6, grav: 9.8 });
  }
  sparks(p) {
    this.burst(p, { n: 6, color: [1, 0.75, 0.3], speed: 3.5, up: 1, grav: 12 });
  }
  heal(p) {
    this.burst(p, { n: 20, color: [0.2, 1, 0.5], speed: 1, up: 2, grav: -1 });
  }

  update(dt) {
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.pos[j + 1] = -999;
        continue;
      }
      this.vel[j + 1] -= this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.02) {
        this.pos[j + 1] = 0.02;
        this.vel[j] *= 0.3;
        this.vel[j + 2] *= 0.3;
        this.vel[j + 1] = 0;
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
