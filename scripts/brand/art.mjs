// Dead City brand art: blood moon, ruined skyline, a zombie hand rising in front.
// One source for the favicon, app icons, share image and the opening animation.
// Regenerate the files with:  node scripts/brand/build.mjs

// skyline (x, width, height) — left and right of the hand, on a 512 canvas
const LEFT = [[0, 46, 150], [40, 38, 205], [74, 52, 120], [122, 34, 172], [152, 44, 98], [190, 30, 132]];
const RIGHT = [[292, 34, 118], [322, 46, 168], [364, 30, 104], [390, 50, 214], [436, 36, 140], [468, 44, 186]];

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function windows(blocks, seed) {
  const r = rng(seed);
  let out = '';
  for (const [x, w, h] of blocks) {
    const top = 512 - h;
    for (let y = top + 14; y < 500; y += 17) {
      for (let wx = x + 7; wx < x + w - 8; wx += 12) {
        const v = r();
        if (v > 0.86) out += `<rect x="${wx}" y="${y}" width="5" height="7" fill="${v > 0.95 ? '#ff4a3a' : '#a8321c'}" opacity="${(0.45 + r() * 0.5).toFixed(2)}" class="win"/>`;
      }
    }
  }
  return out;
}

const city = (blocks) =>
  blocks.map(([x, w, h], i) => {
    const top = 512 - h;
    // broken roof lines + a few antennas
    const notch = i % 3 === 0 ? `M${x + w * 0.3} ${top} l6 -14 l5 14` : '';
    return `<path d="M${x} 512V${top + (i % 2 ? 6 : 0)}H${x + w * 0.55}l4 -${i % 2 ? 0 : 9}H${x + w}V512Z ${notch}"/>` +
      (i % 4 === 1 ? `<rect x="${x + w / 2 - 1.5}" y="${top - 26}" width="3" height="28"/>` : '');
  }).join('');

// the hand: a black silhouette made of round-capped strokes (palm, fingers, arm)
const HAND = `
  <path d="M226 512 L236 404 L290 404 L300 512Z"/>
  <path d="M206 512 L214 446 L204 430 L222 424 L218 408 L240 416 L252 402 L266 414 L282 400 L294 416 L312 410 L306 428 L320 438 L310 450 L318 512Z"/>
  <path d="M232 410 C212 372 210 336 222 312 L246 298 L290 298 C312 314 318 352 298 410Z"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M232 322 L214 286 L196 268 L188 246" stroke-width="19"/>
    <path d="M247 308 L238 258 L222 228 L216 204" stroke-width="21"/>
    <path d="M266 304 L268 246 L256 210 L258 184" stroke-width="22"/>
    <path d="M284 310 L298 262 L314 236 L312 212" stroke-width="21"/>
    <path d="M298 356 L328 338 L344 314 L360 304" stroke-width="20"/>
  </g>
  <g fill="#050204">
    <circle cx="214" cy="286" r="11.5"/><circle cx="238" cy="258" r="12.5"/><circle cx="268" cy="246" r="13"/><circle cx="298" cy="262" r="12.5"/><circle cx="328" cy="338" r="12"/>
    <path d="M180 250 L180 230 L196 242Z"/><path d="M207 208 L210 186 L225 204Z"/><path d="M248 188 L258 164 L268 186Z"/><path d="M302 214 L316 194 L322 214Z"/><path d="M356 296 L380 296 L364 314Z"/>
  </g>`;

const DEFS = (id) => `
  <defs>
    <radialGradient id="${id}bg" cx="50%" cy="40%" r="75%">
      <stop offset="0" stop-color="#2a0409"/><stop offset=".55" stop-color="#0d0205"/><stop offset="1" stop-color="#030204"/>
    </radialGradient>
    <radialGradient id="${id}moon" cx="42%" cy="38%" r="70%">
      <stop offset="0" stop-color="#ff6a4a"/><stop offset=".45" stop-color="#e0162e"/><stop offset="1" stop-color="#6a0012"/>
    </radialGradient>
    <radialGradient id="${id}halo" cx="50%" cy="50%" r="50%">
      <stop offset=".45" stop-color="#ff1e3c" stop-opacity=".55"/><stop offset="1" stop-color="#ff1e3c" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}fog" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a0610" stop-opacity="0"/><stop offset="1" stop-color="#3a0610" stop-opacity=".55"/>
    </linearGradient>
    <filter id="${id}rim" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#ff2a3a" flood-opacity=".9"/>
    </filter>
  </defs>`;

// The square scene on a 512 canvas. `cls` adds class names for the intro animation.
export function scene(id = 'a') {
  return `${DEFS(id)}
  <rect width="512" height="512" fill="url(#${id}bg)"/>
  <g class="moon">
    <circle cx="256" cy="214" r="200" fill="url(#${id}halo)"/>
    <circle cx="256" cy="214" r="128" fill="url(#${id}moon)"/>
    <g fill="#5a0010" opacity=".35"><circle cx="214" cy="180" r="18"/><circle cx="300" cy="240" r="24"/><circle cx="276" cy="160" r="10"/><circle cx="222" cy="262" r="12"/></g>
  </g>
  <g class="city" fill="#070307">${city(LEFT)}${city(RIGHT)}${windows([...LEFT, ...RIGHT], 7)}</g>
  <rect y="300" width="512" height="212" fill="url(#${id}fog)" class="fog"/>
  <g class="hand" fill="#050204" stroke="#050204" filter="url(#${id}rim)">${HAND}</g>`;
}

// Standalone square icon. pad = how much the scene is shrunk (maskable safe zone),
// radius = rounded corners (0 for iOS / maskable, which round it themselves).
export function iconSvg({ pad = 0, radius = 0 } = {}) {
  const s = 1 - pad * 2;
  const inner = `<g transform="translate(${256 * (1 - s)} ${256 * (1 - s)}) scale(${s})">${scene('i')}</g>`;
  const clip = radius ? `<clipPath id="r"><rect width="512" height="512" rx="${radius}"/></clipPath>` : '';
  // the background fills edge to edge even when the scene is padded
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${clip}<g ${radius ? 'clip-path="url(#r)"' : ''}><rect width="512" height="512" fill="#0d0205"/>${inner}</g></svg>`;
}

// 1200 × 630 share image (WhatsApp / Facebook / X link preview). Text is laid over it in HTML.
export function ogSvg() {
  const k = 1.2;
  const side = (x) => `<g transform="translate(${x} ${630 - 512 * 0.85}) scale(0.85)" fill="#0a0409">${city(LEFT)}${city(RIGHT)}${windows([...LEFT, ...RIGHT], x + 99)}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">${DEFS('o')}
  <radialGradient id="obg2" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="#2a0409"/><stop offset=".6" stop-color="#0d0205"/><stop offset="1" stop-color="#030204"/></radialGradient>
  <rect width="1200" height="630" fill="url(#obg2)"/>
  ${side(-150)}${side(800)}
  <g transform="translate(${600 - 256 * k} ${630 - 512 * k}) scale(${k})">${scene('o').replace(/<rect width="512" height="512"[^>]*\/>/, '')}</g>
  <rect y="430" width="1200" height="200" fill="url(#ofog)"/></svg>`;
}

// Tiny favicon: moon + hand only, readable at 16–32 px.
export function faviconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${DEFS('f')}
  <rect width="512" height="512" rx="110" fill="#0d0205"/>
  <circle cx="256" cy="226" r="168" fill="url(#fmoon)"/>
  <g fill="#050204" stroke="#050204" transform="translate(-26 18) scale(1.1)">${HAND}</g></svg>`;
}
