// Every tunable value of the game. The admin panel edits a copy of this and the
// server stores it; the game merges the stored copy over these defaults, so a
// missing or older saved config never breaks anything.

export const ZOMBIE_TYPES = ['walker', 'runner', 'bloater', 'brute'];
export const ANIM_STATES = ['idle', 'walk', 'run', 'hit', 'attack', 'death', 'jump'];
export const SOUND_KEYS = [
  'shot', 'empty', 'reload', 'groan', 'zombieHit', 'zombieDie', 'hurt', 'heal',
  'coin', 'glass', 'waveStart', 'waveClear', 'music', 'ambience', 'zombieAttack', 'explode',
];
export const ZOMBIE_SOUNDS = ['groan', 'attack', 'hit', 'die']; // per zombie type, uploaded files

const anims = () => Object.fromEntries(ANIM_STATES.map((s) => [s, { file: '', clip: '', speed: 1 }]));

const zombie = (o) => ({
  model: '', // uploaded .glb / .gltf / .fbx url; empty = built-in zombie
  modelYaw: 0, // degrees, to turn a model that faces the wrong way
  modelScale: 1, // extra scale on top of the auto-fit to `height`
  inPlace: true, // strip forward root motion from clips (the game moves the zombie)
  autoMoves: true, // moves without a clip use the built-in zombie moves, copied onto the model's skeleton
  tint: '#ffffff',
  tintStrength: 0,
  glowColor: '#ff2a2a',
  glow: 0,
  pulseSpeed: 1.5,
  pulseAmount: 0.5,
  eyeColor: '#ff3b2f',
  eyeGlow: 1.6,
  haloColor: '#ff3040', // soft glow around the zombie + light it throws on the street
  halo: 0.6, // 0 = off
  haloSize: 1,
  anims: anims(),
  sounds: { groan: '', attack: '', hit: '', die: '' }, // own sound files (empty = built-in voice for this type)
  ...o,
});

export const DEFAULTS = {
  general: {
    title1: 'DEAD',
    title2: 'CITY',
    tagline: 'The lights went out. They came out.',
    goText: 'GO HUNTING!',
  },
  player: {
    maxHealth: 100,
    moveSpeed: 4,
    backLimit: 14, // metres you can walk back from your furthest point
    kitHeal: 50, // % of max health a health kit restores
    criticalPct: 15, // below this (%) after a wave you slowly recover...
    recoverTo: 15, // ...up to this % (only when you carry no kit)
    recoverSeconds: 6,
    rewardEvery: 2, // reward choice after every N cleared waves
    headshotMul: 2,
    autoReload: true, // an empty gun reloads by itself (off = the player must tap Reload)
  },
  platform: {
    // FINAL runs (link with id=email|name|team) one player gets on one device.
    // Every final run's score is sent to the platform. 0 = no limit here (the platform decides).
    finalRuns: 1,
  },
  waves: {
    baseCount: 6,
    countPerWave: 3,
    maxAlive: 7,
    maxAliveCap: 14,
    spawnInterval: 2.4,
    spawnIntervalMin: 0.8,
    damageGrowth: 0.1, // +10% zombie damage per wave
    healthGrowth: 0.08,
    speedGrowth: 0.03,
    runnerFromWave: 2,
    bruteFromWave: 3,
    bloaterFromWave: 2, // keep it before brutes
    maxBloaters: 1, // at once (+1 every 4 waves after they start)
    windowChance: 0.3, // share of spawns that leap out of building windows
    breakSeconds: 10,
    spawnAhead: 34,
  },
  zombies: {
    walker: zombie({ label: 'Walker', health: 60, speed: 1.35, damage: 12, height: 1.8, score: 10 }),
    runner: zombie({ label: 'Runner', health: 40, speed: 3.8, damage: 8, height: 1.75, score: 15, eyeColor: '#ffb02e', haloColor: '#ff9a2e' }),
    // swells up next to you and bursts: hurts you and every zombie around it
    bloater: zombie({
      label: 'Bloater', health: 45, speed: 1.1, damage: 30, height: 1.85, score: 25,
      eyeColor: '#c8ff3a', glow: 0.35, glowColor: '#3f6a00', pulseSpeed: 1.1, pulseAmount: 0.6, haloColor: '#9dff2e', halo: 0.9, haloSize: 1.3,
      blastRadius: 3.5, // metres
      blastZombieDamage: 140, // to other zombies at the centre (less further out)
      fuse: 0.8, // seconds it swells before bursting (your warning)
    }),
    brute: zombie({ label: 'Brute', health: 240, speed: 0.95, damage: 26, height: 2.35, score: 40, eyeColor: '#ff2bd6', glow: 0.15, glowColor: '#5a0010', haloColor: '#ff2bd6', haloSize: 1.2 }),
  },
  weapons: {
    start: 'revolver',
    hand: { style: 'glove', skin: '#d9a88c', glove: '#4a4038', sleeve: '#3b4135' }, // 3D hand: 'glove' | 'skin'
    list: {
      revolver: { name: 'Night Warden .38', shape: 'revolver', damage: 34, fireDelay: 0.42, mag: 6, reload: 1.6, image: '', sound: '' },
      service: { name: 'Patrol 9mm', shape: 'pistol', damage: 22, fireDelay: 0.24, mag: 12, reload: 1.35, image: '', sound: '' },
      cannon: { name: 'Hand Cannon .50', shape: 'cannon', damage: 58, fireDelay: 0.7, mag: 7, reload: 2.0, image: '', sound: '' },
      hornet: { name: 'Hornet Auto', shape: 'auto', damage: 14, fireDelay: 0.11, mag: 18, reload: 1.55, image: '', sound: '' },
      pocket: { name: 'Pocket .45', shape: 'compact', damage: 28, fireDelay: 0.32, mag: 8, reload: 1.0, image: '', sound: '' },
    },
  },
  lighting: {
    exposure: 1,
    ambientColor: '#3a4a78',
    ambient: 0.55,
    moonColor: '#7f9cff',
    moon: 0.35,
    fogColor: '#05070e',
    fogDensity: 0.042,
    flashlight: true,
    flashlightColor: '#e6edff',
    flashlightIntensity: 26,
    flashlightAngle: 34,
    flashlightRange: 30,
    streetLightColor: '#ffb062',
    streetLightIntensity: 1,
    lampsOffPct: 35,
    lampsFlickerPct: 30,
    flickerSpeed: 1,
    realLampLights: 2, // real point lights that follow the nearest lit lamps
    zombieLights: 3, // real coloured lights for glowing windows, leaping and nearest zombies
    zombieLightStrength: 1,
    windowGlowColor: '#ff1a1a', // window a zombie is about to burst out of
    leapGlow: 2.5, // extra glow on a zombie while it leaps from a window
    windowColor: '#ffc56b',
    windowsLitPct: 12,
    signsFlicker: true,
    muzzleFlash: true,
    reflections: 1, // street reflected on the gun, hand and zombies (0 = off)
    wetRoad: 0.35, // wet sheen on the road
    gunFill: 0.7, // soft light that keeps the gun + hand readable in the dark
  },
  sound: {
    master: 0.8,
    sfx: 0.9,
    music: 0.45,
    ambience: 0.6,
    musicOn: true,
    ambienceOn: true,
    heartbeatBelow: 25, // % health
    files: Object.fromEntries(SOUND_KEYS.map((k) => [k, ''])),
  },
  world: {
    roadCurve: 1,
    halloween: true, // jack-o'-lanterns + autumn leaves
    grassDensity: 1,
    leafDensity: 1,
    propDensity: 1,
    viewChunks: 4,
  },
  performance: {
    maxPixelRatio: 1.5,
    antialias: false,
    autoQuality: true,
    reflections: true, // live reflections (off = captured once per street)
    smoothGun: true, // anti-aliased gun + hand (its own small MSAA pass)
  },
  animations: [], // library: [{ id, name, url, clips: [names] }]
};

export function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

// Deep merge: plain objects merge, everything else (arrays, values) is replaced.
// Fix values saved by older versions (the game used to be called "Deady City").
export function migrateConfig(cfg) {
  if (cfg?.general?.title1 === 'DEADY') cfg.general.title1 = 'DEAD';
  return cfg;
}

export function deepMerge(base, over) {
  if (!isObj(over)) return clone(base);
  const out = clone(base);
  for (const k of Object.keys(over)) {
    const v = over[k];
    if (isObj(v) && isObj(out[k])) out[k] = deepMerge(out[k], v);
    else if (v !== undefined) out[k] = clone(v);
  }
  return out;
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function getPath(o, path) {
  return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
}

export function setPath(o, path, v) {
  const ks = path.split('.');
  let cur = o;
  for (let i = 0; i < ks.length - 1; i++) {
    if (!isObj(cur[ks[i]])) cur[ks[i]] = {};
    cur = cur[ks[i]];
  }
  cur[ks[ks.length - 1]] = v;
}
