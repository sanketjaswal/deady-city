import * as THREE from 'three';
import { rng } from './rng.js';

// All textures are drawn on small canvases at start: nothing to download,
// and they stay tiny in GPU memory.

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function noise(g, w, h, r, amount, alpha = 0.08) {
  for (let i = 0; i < (w * h) / 6; i++) {
    const v = Math.floor(r() * amount);
    g.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

const cache = {};
const once = (k, f) => cache[k] || (cache[k] = f());

export function asphalt() {
  return once('asphalt', () => {
    const r = rng(11);
    const [c, g] = canvas(256, 512);
    g.fillStyle = '#25272b';
    g.fillRect(0, 0, 256, 512);
    noise(g, 256, 512, r, 255, 0.07);
    // patches + cracks
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(10,10,12,${0.2 + r() * 0.25})`;
      g.beginPath();
      g.ellipse(r() * 256, r() * 512, 10 + r() * 30, 8 + r() * 40, r() * 3, 0, 7);
      g.fill();
    }
    g.strokeStyle = 'rgba(5,5,6,0.8)';
    for (let i = 0; i < 10; i++) {
      g.lineWidth = 1 + r();
      g.beginPath();
      let x = r() * 256, y = r() * 512;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) g.lineTo((x += (r() - 0.5) * 40), (y += (r() - 0.3) * 30));
      g.stroke();
    }
    // edge lines + faded centre dashes (texture covers 16 m)
    g.fillStyle = 'rgba(200,200,190,0.35)';
    g.fillRect(8, 0, 5, 512);
    g.fillRect(243, 0, 5, 512);
    g.fillStyle = 'rgba(210,170,60,0.5)';
    g.fillRect(124, 40, 8, 150);
    g.fillRect(124, 296, 8, 150);
    return tex(c, { repeat: true });
  });
}

export function concrete() {
  return once('concrete', () => {
    const r = rng(12);
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#4a4a4c';
    g.fillRect(0, 0, 256, 256);
    noise(g, 256, 256, r, 255, 0.09);
    g.strokeStyle = 'rgba(20,20,22,0.7)';
    g.lineWidth = 3;
    for (let i = 0; i <= 2; i++) {
      g.beginPath(); g.moveTo(0, i * 128); g.lineTo(256, i * 128); g.stroke();
      g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 256); g.stroke();
    }
    for (let i = 0; i < 8; i++) {
      g.fillStyle = `rgba(15,15,15,${0.15 + r() * 0.2})`;
      g.fillRect(r() * 256, r() * 256, 10 + r() * 40, 10 + r() * 30);
    }
    return tex(c, { repeat: true });
  });
}

// Facade: 8 window columns x 12 floors (3 m x 3.2 m each), ground floor = shop shutters.
export const FACADE_W = 24;
export const FACADE_H = 38.4;
export function facade(litPct = 12) {
  return once('facade' + litPct, () => {
    const r = rng(13);
    const W = 512, H = 1024, cw = W / 8, ch = H / 12;
    const [c, g] = canvas(W, H);
    const [ce, ge] = canvas(W, H);
    g.fillStyle = '#5a4b44';
    g.fillRect(0, 0, W, H);
    noise(g, W, H, r, 255, 0.1);
    // brick rows
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < H; y += 6) g.fillRect(0, y, W, 1);
    ge.fillStyle = '#000';
    ge.fillRect(0, 0, W, H);
    for (let row = 0; row < 12; row++) {
      const y0 = H - (row + 1) * ch; // canvas y of this floor (row 0 = ground)
      // floor ledge
      g.fillStyle = 'rgba(30,25,22,0.8)';
      g.fillRect(0, y0 + ch - 5, W, 5);
      for (let col = 0; col < 8; col++) {
        const x0 = col * cw;
        if (row === 0) {
          // shop shutters
          g.fillStyle = '#3b3d41';
          g.fillRect(x0 + 4, y0 + ch * 0.25, cw - 8, ch * 0.75 - 5);
          g.fillStyle = 'rgba(0,0,0,0.35)';
          for (let k = 0; k < 10; k++) g.fillRect(x0 + 4, y0 + ch * 0.25 + k * 6, cw - 8, 2);
          if (r() < 0.25) {
            g.fillStyle = 'rgba(120,20,20,0.6)'; // graffiti scrawl
            g.fillRect(x0 + 10, y0 + ch * 0.5, cw * 0.6, 4);
          }
          continue;
        }
        const wx = x0 + cw * 0.22, wy = y0 + ch * 0.2, ww = cw * 0.56, wh = ch * 0.58;
        g.fillStyle = '#2a2622';
        g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
        const lit = r() * 100 < litPct;
        const broken = !lit && r() < 0.15;
        if (lit) {
          const gr = g.createLinearGradient(0, wy, 0, wy + wh);
          gr.addColorStop(0, '#ffd890');
          gr.addColorStop(1, '#c07a30');
          g.fillStyle = gr;
          g.fillRect(wx, wy, ww, wh);
          ge.fillStyle = `rgba(255,255,255,${0.55 + r() * 0.45})`;
          ge.fillRect(wx, wy, ww, wh);
          if (r() < 0.5) {
            // curtain / silhouette
            g.fillStyle = 'rgba(60,30,10,0.7)';
            g.fillRect(wx, wy, ww * 0.35, wh);
            ge.fillStyle = 'rgba(0,0,0,0.7)';
            ge.fillRect(wx, wy, ww * 0.35, wh);
          }
        } else {
          g.fillStyle = broken ? '#050505' : `rgb(${14 + r() * 10},${18 + r() * 10},${28 + r() * 14})`;
          g.fillRect(wx, wy, ww, wh);
          if (!broken) {
            g.fillStyle = 'rgba(120,140,190,0.12)';
            g.fillRect(wx, wy, ww * 0.4, wh * 0.3);
          }
        }
        g.fillStyle = '#2a2622';
        g.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      }
    }
    const map = tex(c, { repeat: true });
    const em = tex(ce, { repeat: true });
    return { map, emissiveMap: em };
  });
}

export function radial(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  return once('radial' + inner + outer, () => {
    const [c, g] = canvas(size, size);
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, inner);
    gr.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)'));
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    return tex(c);
  });
}

export function beam() {
  return once('beam', () => {
    const [c, g] = canvas(64, 128);
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 128);
    const t = tex(c);
    return t;
  });
}

export function grass() {
  return once('grass', () => {
    const r = rng(14);
    const [c, g] = canvas(128, 128);
    for (let i = 0; i < 26; i++) {
      const x = 10 + r() * 108, h = 50 + r() * 75, lean = (r() - 0.5) * 40;
      const v = 60 + r() * 60;
      g.strokeStyle = `rgb(${v * 0.55},${v},${v * 0.35})`;
      g.lineWidth = 2 + r() * 3;
      g.beginPath();
      g.moveTo(x, 128);
      g.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.6, x + lean, 128 - h);
      g.stroke();
    }
    return tex(c);
  });
}

export function leaf() {
  return once('leaf', () => {
    const [c, g] = canvas(32, 32);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(16, 2);
    g.quadraticCurveTo(30, 14, 16, 30);
    g.quadraticCurveTo(2, 14, 16, 2);
    g.fill();
    return tex(c);
  });
}

const signCache = {};
export function sign(text, color) {
  const k = text + color;
  if (signCache[k]) return signCache[k];
  const [c, g] = canvas(256, 64);
  g.fillStyle = 'rgba(8,8,12,0.92)';
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.shadowColor = color;
  g.shadowBlur = 12;
  g.strokeRect(5, 5, 246, 54);
  g.font = 'bold 36px Arial Narrow, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, 128, 34);
  g.shadowBlur = 0;
  g.fillStyle = '#fff';
  g.globalAlpha = 0.6;
  g.fillText(text, 128, 34);
  return (signCache[k] = tex(c));
}

export function pumpkinFace() {
  return once('pumpkin', () => {
    const [c, g] = canvas(64, 64);
    g.fillStyle = '#ffb030';
    g.shadowColor = '#ff7a00';
    g.shadowBlur = 8;
    g.beginPath(); g.moveTo(14, 26); g.lineTo(24, 14); g.lineTo(28, 28); g.fill();
    g.beginPath(); g.moveTo(50, 26); g.lineTo(40, 14); g.lineTo(36, 28); g.fill();
    g.beginPath();
    g.moveTo(10, 38);
    for (let i = 0; i <= 6; i++) g.lineTo(10 + i * 7.3, i % 2 ? 46 : 38);
    g.lineTo(54, 44);
    g.quadraticCurveTo(32, 62, 10, 44);
    g.fill();
    return tex(c);
  });
}

export function dot() {
  return once('dot', () => {
    const [c, g] = canvas(32, 32);
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.8)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    return tex(c);
  });
}

export function moon() {
  return once('moon', () => {
    const r = rng(15);
    const [c, g] = canvas(256, 256);
    const halo = g.createRadialGradient(128, 128, 30, 128, 128, 128);
    halo.addColorStop(0, 'rgba(200,215,255,0.5)');
    halo.addColorStop(1, 'rgba(120,140,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#e8ecf5';
    g.beginPath(); g.arc(128, 128, 40, 0, 7); g.fill();
    for (let i = 0; i < 9; i++) {
      g.fillStyle = `rgba(150,160,185,${0.3 + r() * 0.4})`;
      g.beginPath(); g.arc(100 + r() * 56, 100 + r() * 56, 3 + r() * 8, 0, 7); g.fill();
    }
    return tex(c);
  });
}

export function flash() {
  return once('flash', () => {
    const [c, g] = canvas(128, 128);
    g.translate(64, 64);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 60);
    gr.addColorStop(0, 'rgba(255,255,230,1)');
    gr.addColorStop(0.3, 'rgba(255,200,90,0.9)');
    gr.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = gr;
    for (let i = 0; i < 7; i++) {
      g.rotate((Math.PI * 2) / 7);
      g.beginPath();
      g.moveTo(-8, 0); g.lineTo(0, -62); g.lineTo(8, 0);
      g.fill();
    }
    g.beginPath(); g.arc(0, 0, 26, 0, 7); g.fill();
    return tex(c);
  });
}

export function medkit() {
  return once('medkit', () => {
    const [c, g] = canvas(64, 64);
    g.fillStyle = '#e8e8e8';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#d0142a';
    g.fillRect(26, 10, 12, 44);
    g.fillRect(10, 26, 44, 12);
    return tex(c);
  });
}
