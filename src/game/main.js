import { DEFAULTS, deepMerge, migrateConfig } from '../shared/defaults.js';
import { Game } from './game.js';

// API base: ?api=https://host (for embedding the static build elsewhere), else
// VITE_API_URL at build time, else the same origin.
const params = new URLSearchParams(location.search);
const apiBase = (params.get('api') || import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function loadConfig() {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(`${apiBase}/api/config`, { signal: ctl.signal, cache: 'no-cache' });
    clearTimeout(to);
    if (r.ok) return migrateConfig(deepMerge(DEFAULTS, await r.json()));
  } catch (e) {
    console.info('[config] using defaults (no server config):', e.message || e);
  }
  return deepMerge(DEFAULTS, {});
}

const fill = document.getElementById('loadFill');

// The loading screen is the opening animation. Let it finish (about 2.7 s from
// page start) before fading into the home screen, even when loading is quick.
const INTRO_MS = 2700;
function endIntro() {
  const el = document.getElementById('loading');
  const wait = Math.max(0, INTRO_MS - performance.now());
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.classList.add('hidden'), 750);
  }, wait);
}
const progress = (p) => (fill.style.width = `${Math.round(p * 100)}%`);

// Admin live preview: ?preview=weapons|lighting|world|home. Settings come from the
// admin page (unsaved draft) by postMessage instead of the server.
const previewFocus = params.get('preview');
function waitForAdmin() {
  return new Promise((resolve) => {
    const on = (e) => {
      if (e.source !== window.parent || e.data?.type !== 'bc-config') return;
      window.removeEventListener('message', on);
      resolve(e.data);
    };
    window.addEventListener('message', on);
    window.parent.postMessage({ type: 'bc-ready' }, '*');
    setTimeout(() => resolve(null), 5000);
  });
}

(async () => {
  progress(0.05);
  let first = null;
  if (previewFocus) {
    document.body.classList.add('preview-mode');
    first = await waitForAdmin();
  }
  const cfg = first ? deepMerge(DEFAULTS, first.cfg) : await loadConfig();
  const game = new Game(cfg, apiBase);
  if (first?.weapon) game.previewWeapon = first.weapon;
  window.__game = game; // handy for debugging
  try {
    await game.init(progress);
  } catch (e) {
    console.error(e);
    document.querySelector('.load-title').textContent = 'COULD NOT START — ' + (e.message || 'WebGL unavailable');
    return;
  }
  if (previewFocus) {
    document.getElementById('loading').classList.add('hidden');
    game.startPreview(previewFocus);
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent || e.data?.type !== 'bc-config') return;
      game.applyPreview(deepMerge(DEFAULTS, e.data.cfg), e.data);
    });
    return;
  }
  endIntro();
  if (params.get('autostart') === '1') game.startRun();
})();
