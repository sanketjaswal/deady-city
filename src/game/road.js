import * as THREE from 'three';

// The road is a gentle S-curve. Everything in the game lives in "road space":
//   s = distance along the road (forward), x = sideways (+ = right), y = up.
// toWorld() turns road space into Three.js world space (forward = -Z).
export const ROAD_HALF = 4; // road is 8 m wide
export const WALK_HALF = 7.4; // sidewalk outer edge / building fronts

export class Road {
  constructor(seed, curve = 1) {
    const r = (n) => ((Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
    this.a1 = 7 * curve * (0.6 + r(1) * 0.5);
    this.a2 = 3 * curve * (0.5 + r(2) * 0.7);
    this.k1 = 0.011 + r(3) * 0.004;
    this.k2 = 0.029 + r(4) * 0.01;
    this.p1 = r(5) * 6.28;
    this.p2 = r(6) * 6.28;
  }
  // Offset starts at 0 so the first metres are straight.
  curveX(s) {
    const fade = Math.min(1, Math.max(0, s / 40));
    return fade * (this.a1 * (Math.sin(s * this.k1 + this.p1) - Math.sin(this.p1)) + this.a2 * (Math.sin(s * this.k2 + this.p2) - Math.sin(this.p2)));
  }
  slope(s) {
    return (this.curveX(s + 0.5) - this.curveX(s - 0.5));
  }
  toWorld(s, x, y, out = new THREE.Vector3()) {
    return out.set(x + this.curveX(s), y, -s);
  }
  // Bends a geometry built in straight world space (x, y, z = -s) onto the curve.
  warp(geo) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + this.curveX(-p.getZ(i)));
    p.needsUpdate = true;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
  }
}
