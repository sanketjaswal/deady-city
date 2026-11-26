import { DEFAULTS, ZOMBIE_TYPES, ANIM_STATES, SOUND_KEYS, ZOMBIE_SOUNDS, deepMerge, migrateConfig, clone, getPath, setPath } from '../shared/defaults.js';
import { loadAsset } from '../game/zombieFactory.js';
import { ZombiePreview } from './preview.js';
import { LivePreview } from './livePreview.js';

const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(c));
  return el;
};

// ---------------------------------------------------------------- API
let token = localStorage.getItem('bc-admin-token') || '';
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (r.status === 401) {
    showLogin();
    throw new Error('Please log in again');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}
async function uploadFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  return api('/api/upload', { method: 'POST', body: fd });
}

function toast(msg, bad = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(toast.to);
  toast.to = setTimeout(() => (t.className = 'toast'), 2600);
}

// ---------------------------------------------------------------- state
let draft = clone(DEFAULTS);
let savedJSON = JSON.stringify(draft);
let page = 'start';
let zType = 'walker';
let preview = null;
const listeners = new Set();

function markDirty() {
  $('dirty').classList.toggle('hidden', JSON.stringify(draft) === savedJSON);
}
function change(path, value) {
  setPath(draft, path, value);
  markDirty();
  listeners.forEach((f) => f(path, value));
}

// ---------------------------------------------------------------- fields
// type: range | number | color | text | toggle | select | upload
function field(path, label, type = 'range', o = {}) {
  const v = getPath(draft, path);
  let input;
  if (type === 'range') {
    const num = h('input', { type: 'number', min: o.min, max: o.max, step: o.step ?? 1, value: v });
    const rng = h('input', { type: 'range', min: o.min, max: o.max, step: o.step ?? 1, value: v });
    rng.oninput = () => {
      num.value = rng.value;
      change(path, Number(rng.value));
    };
    num.onchange = () => {
      rng.value = num.value;
      change(path, Number(num.value));
    };
    input = h('div', { class: 'range' }, rng, num);
  } else if (type === 'number') {
    input = h('input', { type: 'number', min: o.min, max: o.max, step: o.step ?? 1, value: v, onchange: (e) => change(path, Number(e.target.value)) });
  } else if (type === 'color') {
    const code = h('code', {}, v);
    input = h('div', { class: 'colorrow' }, h('input', { type: 'color', value: v, oninput: (e) => { code.textContent = e.target.value; change(path, e.target.value); } }), code);
  } else if (type === 'text') {
    input = h('input', { type: 'text', value: v ?? '', oninput: (e) => change(path, e.target.value) });
  } else if (type === 'toggle') {
    const cb = h('input', { type: 'checkbox', onchange: (e) => change(path, e.target.checked) });
    cb.checked = !!v;
    input = h('label', { class: 'switch' }, cb, h('i'));
  } else if (type === 'select') {
    input = h('select', { onchange: (e) => change(path, o.number ? Number(e.target.value) : e.target.value) }, ...o.options.map(([val, lab]) => {
      const op = h('option', { value: val }, lab);
      if (String(val) === String(v)) op.selected = true;
      return op;
    }));
  } else if (type === 'upload') input = uploadInput(path, o);
  return h('div', { class: 'field' }, h('label', {}, label), input, o.help ? h('div', { class: 'help' }, o.help) : null);
}

function uploadInput(path, o) {
  const wrap = h('div', { class: 'upload' });
  const render = () => {
    const v = getPath(draft, path);
    wrap.innerHTML = '';
    const file = h('input', { type: 'file', accept: o.accept || '' });
    file.onchange = async () => {
      const f = file.files[0];
      if (!f) return;
      toast(`Uploading ${f.name}…`);
      try {
        const res = await uploadFile(f);
        change(path, res.url);
        toast('Uploaded. Remember to Save.');
        render();
        o.after?.(res);
      } catch (e) {
        toast(e.message, true);
      }
    };
    wrap.append(...[
      v ? h('span', { class: 'fname' }, v.split('/').pop().replace(/^[a-z0-9]+-/, '')) : h('span', { class: 'none' }, o.none || 'Nothing uploaded'),
      h('label', { class: 'btn small' }, v ? 'Replace' : 'Upload', file),
      v ? h('button', { class: 'btn small danger', onclick: () => { change(path, ''); render(); o.after?.(null); } }, 'Remove') : null,
      v && o.play ? h('button', { class: 'btn small', onclick: () => new Audio(v).play() }, '▶ Play') : null,
      v && o.image ? h('img', { src: v, style: 'height:46px;border-radius:6px;background:#000' }) : null,
    ].filter(Boolean));
  };
  render();
  return wrap;
}

// page layout with the live game preview on the left
function withPreview(focus, content, note) {
  const live = new LivePreview(focus, () => draft, h);
  preview = live;
  listeners.add((path) => live.onChange(path));
  const left = h('div', { class: 'live-col' }, live.el, note ? h('p', { class: 'live-note' }, note) : null);
  return { live, el: h('div', { class: 'pgrid' }, left, h('div', { class: 'cards one' }, ...[].concat(content))) };
}

const card = (title, sub, ...fields) => h('div', { class: 'card' }, h('h3', {}, title), sub ? h('p', { class: 'sub' }, sub) : null, ...fields);

// ---------------------------------------------------------------- pages
const PAGES = [
  ['start', 'Start here', ''],
  ['zombies', 'Zombies', 'Zombies'],
  ['animations', 'Animation library', 'Zombies'],
  ['waves', 'Waves & difficulty', 'Gameplay'],
  ['player', 'Player & rewards', 'Gameplay'],
  ['weapons', 'Pistols', 'Gameplay'],
  ['lighting', 'Lighting', 'Look & sound'],
  ['sound', 'Sound', 'Look & sound'],
  ['world', 'World & performance', 'Look & sound'],
  ['general', 'Titles & text', 'Look & sound'],
];

function renderNav() {
  const nav = $('nav');
  nav.innerHTML = '';
  let grp = null;
  for (const [id, title, g] of PAGES) {
    if (g && g !== grp) nav.append(h('div', { class: 'grp' }, g));
    grp = g;
    nav.append(h('button', { class: id === page ? 'on' : '', onclick: () => go(id) }, title));
  }
}

function go(id) {
  page = id;
  listeners.clear();
  if (preview) {
    preview.dispose();
    preview = null;
  }
  renderNav();
  $('pageTitle').textContent = PAGES.find((p) => p[0] === id)[1];
  const el = $('page');
  el.innerHTML = '';
  el.append(...[].concat(RENDER[id]()));
  el.scrollTop = 0;
}

const TYPE_HELP = {
  walker: 'Normal-speed zombie. The main horde from wave 1.',
  runner: 'Fast and fragile. Joins from the wave set in Waves & difficulty.',
  bloater: 'Swollen and slow. When it reaches you it swells up and bursts, hurting you and every zombie around it. Shoot it early, or when it is in a crowd. Comes before the brutes.',
  brute: 'Slow, big and tough. Hits hardest.',
};
const STATE_HELP = { idle: 'Idle', walk: 'Walk', run: 'Run', hit: 'Bullet hit', attack: 'Attack', death: 'Death', jump: 'Window leap' };

const RENDER = {
  start() {
    const status = h('p', { class: 'sub' }, 'Checking server…');
    api('/api/health')
      .then((r) => (status.textContent = r.store === 'postgres' ? 'Storage: Postgres database (settings and uploads survive restarts).' : r.store === 'mongo' ? 'Storage: MongoDB (settings and uploads survive restarts).' : 'Storage: local disk (data/ folder). On Heroku add the Heroku Postgres add-on, or uploads are lost on every restart.'))
      .catch(() => (status.textContent = 'Server not reachable.'));
    return [
      h('p', { class: 'intro' }, 'Change how the game looks, sounds and plays. Every change shows "Unsaved changes" until you press Save. Use ▶ Preview game to play with the saved settings right here.'),
      h('div', { class: 'cards' },
        card('Zombies', 'Upload a rigged 3D model (.glb / .gltf / .fbx) for each of the 4 zombie types, set tint, glow and pulse, and pick which animation plays for walk, run, hit, death and more.', h('button', { class: 'btn', onclick: () => go('zombies') }, 'Open Zombies')),
        card('Animations', 'Upload animation files separately (for example Mixamo .fbx "Zombie Walk" without skin). Their clips then appear in each zombie\'s animation lists.', h('button', { class: 'btn', onclick: () => go('animations') }, 'Open Animation library')),
        card('Lighting & sound', 'Fog, moonlight, flashlight, street lamps (how many are off / flickering), window lights, volumes and your own sound files.', h('div', { style: 'display:flex;gap:8px' }, h('button', { class: 'btn', onclick: () => go('lighting') }, 'Lighting'), h('button', { class: 'btn', onclick: () => go('sound') }, 'Sound'))),
        card('Status', '', status),
      ),
    ];
  },

  zombies() {
    const tabs = h('div', { class: 'tabs' }, ...ZOMBIE_TYPES.map((t) => h('button', { class: t === zType ? 'on' : '', onclick: () => { zType = t; go('zombies'); } }, draft.zombies[t].label || t)));
    const P = `zombies.${zType}`;
    const cfg = () => draft.zombies[zType];
    // preview
    const canvas = h('canvas');
    const note = h('div', { class: 'note' }, 'Drag to turn.');
    const states = h('div', { class: 'states' });
    const prevBox = h('div', { class: 'preview' }, canvas, states, note);
    preview = new ZombiePreview(canvas);
    preview.status = (t) => (note.textContent = t + ' · drag to turn');
    for (const st of ANIM_STATES) {
      const b = h('button', { class: st === preview.state ? 'on' : '', onclick: () => { preview.play(st); [...states.children].forEach((x) => x.classList.toggle('on', x === b)); } }, STATE_HELP[st]);
      states.append(b);
    }
    const reload = () => preview && preview.load(zType, cfg(), draft.animations);
    let to;
    listeners.add((path) => {
      // look changes update live; model / animation / size changes rebuild
      if (!path.startsWith(P)) return;
      const k = path.slice(P.length + 1);
      if (/^(model|modelScale|modelYaw|height|inPlace|autoMoves|anims)/.test(k)) {
        clearTimeout(to);
        to = setTimeout(reload, 350);
      }
    });
    setTimeout(reload, 30);

    // animation table
    const animCard = h('div', { class: 'card' });
    const renderAnims = async () => {
      animCard.innerHTML = '';
      animCard.append(h('h3', {}, 'Animations'), h('p', { class: 'sub' }, cfg().model ? 'Pick the clip for each move: from the model file, a file in the Animation library, or "Built-in moves" (the built-in zombie moves copied onto your skeleton). "Auto" guesses a clip by name (walk, run, hit, death…) and falls back to the built-in moves.' : 'The built-in zombie has its own moves. Upload a model to choose clips here.'));
      let modelClips = [];
      if (cfg().model) {
        try {
          modelClips = (await loadAsset(cfg().model)).animations.map((c) => c.name);
        } catch {
          animCard.append(h('p', { class: 'sub', style: 'color:#ff8494' }, 'The model file could not be read.'));
        }
      }
      animCard.append(h('div', { class: 'anim-row anim-head' }, h('span', {}, 'Move'), h('span', {}, 'Source'), h('span', {}, 'Clip'), h('span', {}, 'Speed')));
      for (const st of ANIM_STATES) {
        const a = cfg().anims[st];
        const clipsFor = () => (a.file === 'builtin' ? [] : a.file ? (draft.animations.find((l) => l.id === a.file)?.clips || []) : modelClips);
        const clipSel = h('select', { disabled: !cfg().model, onchange: (e) => change(`${P}.anims.${st}.clip`, e.target.value) });
        const fillClips = () => {
          clipSel.innerHTML = '';
          clipSel.disabled = !cfg().model || a.file === 'builtin';
          clipSel.append(h('option', { value: '' }, a.file === 'builtin' ? 'Zombie ' + st : a.file ? 'First clip' : 'Auto'));
          for (const c of clipsFor()) {
            const op = h('option', { value: c }, c);
            if (c === a.clip) op.selected = true;
            clipSel.append(op);
          }
        };
        const srcSel = h('select', { disabled: !cfg().model, onchange: (e) => { change(`${P}.anims.${st}.file`, e.target.value); change(`${P}.anims.${st}.clip`, ''); fillClips(); } },
          h('option', { value: '' }, 'Model file'),
          (() => { const op = h('option', { value: 'builtin' }, 'Built-in moves'); if (a.file === 'builtin') op.selected = true; return op; })(),
          ...draft.animations.map((l) => {
            const op = h('option', { value: l.id }, l.name);
            if (l.id === a.file) op.selected = true;
            return op;
          }));
        fillClips();
        const spd = h('input', { type: 'number', step: 0.05, min: 0.1, max: 4, value: a.speed ?? 1, onchange: (e) => change(`${P}.anims.${st}.speed`, Number(e.target.value)) });
        animCard.append(h('div', { class: 'anim-row' }, h('b', {}, STATE_HELP[st]), srcSel, clipSel, spd));
      }
    };
    renderAnims();

    const right = h('div', { class: 'cards' },
      card(cfg().label, TYPE_HELP[zType],
        field(`${P}.label`, 'Name', 'text'),
        field(`${P}.health`, 'Health', 'range', { min: 10, max: 1000, step: 5 }),
        field(`${P}.speed`, 'Speed (m/s)', 'range', { min: 0.3, max: 7, step: 0.05 }),
        field(`${P}.damage`, 'Damage per hit', 'range', { min: 1, max: 100 }),
        field(`${P}.score`, 'Points per kill', 'range', { min: 0, max: 200 })),
      zType === 'bloater' ? card('Blast', 'Damage per hit (above) is the blast damage to you at the centre; it gets smaller towards the edge. Shot down far away, it bursts without hurting you.',
        field(`${P}.blastRadius`, 'Blast radius (m)', 'range', { min: 1, max: 8, step: 0.1 }),
        field(`${P}.blastZombieDamage`, 'Damage to other zombies', 'range', { min: 0, max: 500, step: 5, help: 'At the centre, less towards the edge. Whether it bursts by itself or is shot, zombies in the blast take damage; survivors are thrown back and stagger. Zombies it kills count as your kills.' }),
        field(`${P}.fuse`, 'Swell time (s)', 'range', { min: 0.3, max: 3, step: 0.05, help: 'How long it swells before bursting: the player\'s warning to back off.' })) : '',
      card('3D model', 'Rigged model for this zombie. Leave empty to use the built-in zombie.',
        field(`${P}.model`, 'Model file', 'upload', { accept: '.glb,.gltf,.fbx', none: 'Built-in zombie', after: () => setTimeout(renderAnims, 50) }),
        field(`${P}.height`, 'Height (m)', 'range', { min: 1, max: 4, step: 0.05, help: 'Models are scaled to this height automatically.' }),
        field(`${P}.modelScale`, 'Extra scale', 'range', { min: 0.2, max: 3, step: 0.05 }),
        field(`${P}.modelYaw`, 'Turn model (°)', 'range', { min: -180, max: 180, step: 5, help: 'Use if the model walks sideways or backwards.' }),
        field(`${P}.inPlace`, 'Keep in place', 'toggle', { help: 'Removes forward motion baked into clips (the game moves the zombie).' }),
        field(`${P}.autoMoves`, 'Use built-in moves', 'toggle', { help: 'Any move without its own clip uses the built-in zombie moves (arms, legs, body), copied onto the skeleton of your model. Works with Mixamo-style and most humanoid rigs.' })),
      card('Look', 'Tint, glow and pulse. Changes show live in the preview.',
        field(`${P}.tint`, 'Tint colour', 'color'),
        field(`${P}.tintStrength`, 'Tint strength', 'range', { min: 0, max: 1, step: 0.01 }),
        field(`${P}.glowColor`, 'Glow colour', 'color'),
        field(`${P}.glow`, 'Glow strength', 'range', { min: 0, max: 3, step: 0.05 }),
        field(`${P}.pulseSpeed`, 'Pulse speed', 'range', { min: 0, max: 6, step: 0.05, help: 'Pulses per second.' }),
        field(`${P}.pulseAmount`, 'Pulse amount', 'range', { min: 0, max: 1, step: 0.05 }),
        field(`${P}.eyeColor`, 'Eye colour', 'color', { help: 'Built-in zombie only.' }),
        field(`${P}.eyeGlow`, 'Eye brightness', 'range', { min: 0, max: 4, step: 0.05 }),
        field(`${P}.haloColor`, 'Halo colour', 'color', { help: 'Soft glow around the zombie and the light it throws on the street.' }),
        field(`${P}.halo`, 'Halo strength', 'range', { min: 0, max: 3, step: 0.05, help: '0 = no halo. Pulses with the glow pulse.' }),
        field(`${P}.haloSize`, 'Halo size', 'range', { min: 0.4, max: 2.5, step: 0.05 })),
      animCard,
    );
    return [tabs, h('div', { class: 'zgrid' }, prevBox, right)];
  },

  animations() {
    const list = h('div', { class: 'lib' });
    const render = () => {
      list.innerHTML = '';
      if (!draft.animations.length) list.append(h('p', { class: 'empty' }, 'No animation files yet.'));
      draft.animations.forEach((l, i) =>
        list.append(h('div', { class: 'lib-item' },
          h('div', {}, h('b', {}, l.name), h('br'), h('small', {}, l.url.split('/').pop()), h('div', { class: 'chips' }, ...(l.clips.length ? l.clips.map((c) => h('span', {}, c)) : [h('span', {}, 'no clips found')]))),
          h('button', { class: 'btn small danger', onclick: () => {
            if (!confirm(`Remove "${l.name}" from the library?`)) return;
            const list2 = draft.animations.filter((_, k) => k !== i);
            change('animations', list2);
            // clear references
            for (const t of ZOMBIE_TYPES) for (const st of ANIM_STATES) if (draft.zombies[t].anims[st].file === l.id) { change(`zombies.${t}.anims.${st}.file`, ''); change(`zombies.${t}.anims.${st}.clip`, ''); }
            api(`/api/files/${l.url.split('/').pop()}`, { method: 'DELETE' }).catch(() => {});
            render();
          } }, 'Remove'))));
    };
    const input = h('input', { type: 'file', accept: '.glb,.gltf,.fbx', multiple: true, style: 'display:none' });
    input.onchange = async () => {
      for (const f of input.files) {
        toast(`Uploading ${f.name}…`);
        try {
          const res = await uploadFile(f);
          let clips = [];
          try {
            clips = (await loadAsset(res.url)).animations.map((c) => c.name);
          } catch (e) {
            toast(`Uploaded, but could not read clips from ${f.name}`, true);
          }
          const name = f.name.replace(/\.[^.]+$/, '');
          change('animations', [...draft.animations, { id: Math.random().toString(36).slice(2, 10), name, url: res.url, clips }]);
          render();
        } catch (e) {
          toast(e.message, true);
        }
      }
      toast('Uploaded. Remember to Save.');
      input.value = '';
    };
    render();
    return [
      h('p', { class: 'intro' }, 'Upload animation files (.glb / .fbx), for example Mixamo clips downloaded "without skin". Then open Zombies and choose a clip for each move. Bone names like "mixamorig:Hips" are matched automatically.'),
      h('div', { class: 'card' }, h('h3', {}, 'Library', h('label', { class: 'btn primary small' }, '+ Upload files', input)), list),
    ];
  },

  waves() {
    const W = 'waves';
    return h('div', { class: 'cards' },
      card('Wave size', 'Every wave brings more zombies.',
        field(`${W}.baseCount`, 'Zombies in wave 1', 'range', { min: 1, max: 40 }),
        field(`${W}.countPerWave`, 'Extra per wave', 'range', { min: 0, max: 15 }),
        field(`${W}.maxAlive`, 'On screen at once', 'range', { min: 1, max: 20, help: 'Grows by 1 every 2 waves.' }),
        field(`${W}.maxAliveCap`, 'On screen (max)', 'range', { min: 1, max: 30 }),
        field(`${W}.spawnInterval`, 'Seconds between', 'range', { min: 0.3, max: 6, step: 0.1 }),
        field(`${W}.spawnIntervalMin`, 'Fastest spawning', 'range', { min: 0.2, max: 4, step: 0.1 })),
      card('Getting harder', 'How much tougher each wave is.',
        field(`${W}.damageGrowth`, 'Damage +/wave', 'range', { min: 0, max: 0.5, step: 0.01, help: '0.1 = +10% per wave' }),
        field(`${W}.healthGrowth`, 'Health +/wave', 'range', { min: 0, max: 0.5, step: 0.01 }),
        field(`${W}.speedGrowth`, 'Speed +/wave', 'range', { min: 0, max: 0.2, step: 0.01 }),
        field(`${W}.runnerFromWave`, 'Runners from wave', 'range', { min: 1, max: 20 }),
        field(`${W}.bruteFromWave`, 'Brutes from wave', 'range', { min: 1, max: 20 }),
        field(`${W}.bloaterFromWave`, 'Bloaters from wave', 'range', { min: 1, max: 20, help: 'Keep it lower than Brutes so bloaters come first.' }),
        field(`${W}.maxBloaters`, 'Bloaters at once', 'range', { min: 1, max: 6, help: 'One more every 4 waves after they start.' })),
      card('Spawning', '',
        field(`${W}.windowChance`, 'Leap from windows', 'range', { min: 0, max: 1, step: 0.05, help: 'Share of zombies that jump out of building windows.' }),
        field(`${W}.spawnAhead`, 'Spawn distance (m)', 'range', { min: 15, max: 60 }),
        field(`${W}.breakSeconds`, 'Break between waves', 'range', { min: 2, max: 30 })),
    );
  },

  player() {
    const P = 'player';
    return h('div', { class: 'cards' },
      card('Player', '',
        field(`${P}.maxHealth`, 'Health', 'range', { min: 20, max: 400, step: 5 }),
        field(`${P}.moveSpeed`, 'Walk speed (m/s)', 'range', { min: 1, max: 10, step: 0.1 }),
        field(`${P}.backLimit`, 'Can step back (m)', 'range', { min: 0, max: 60, help: 'How far behind the furthest point reached.' }),
        field(`${P}.headshotMul`, 'Headshot ×', 'range', { min: 1, max: 5, step: 0.1 }),
        field(`${P}.autoReload`, 'Automatic reload', 'toggle', { help: 'On: an empty gun reloads by itself. Off: the gun just clicks when empty and the player must tap the Reload button (or press R).' })),
      card('Health kit & recovery', '',
        field(`${P}.kitHeal`, 'Kit heals (%)', 'range', { min: 5, max: 100 }),
        field(`${P}.rewardEvery`, 'Reward every N waves', 'range', { min: 1, max: 10 }),
        field(`${P}.criticalPct`, 'Critical below (%)', 'range', { min: 1, max: 50, help: 'After a wave, with no kit, standing still recovers health…' }),
        field(`${P}.recoverTo`, '…up to (%)', 'range', { min: 1, max: 60 }),
        field(`${P}.recoverSeconds`, 'Recovery time (s)', 'range', { min: 1, max: 30 })),
      card('Sitero platform', 'A link with id=email|name|team is a FINAL run: its score is sent to the platform leaderboard. Without it, it is a TRIAL run and nothing is saved.',
        field('platform.finalRuns', 'Final runs per player', 'range', { min: 0, max: 20, help: 'How many final runs one player can play from their link (counted on their device). Each run is scored and sent. A run cut short by a page refresh still counts, with the score it had. 0 = no limit: the platform decides.' })),
    );
  },

  weapons() {
    const ids = Object.keys(draft.weapons.list);
    const cards = [];
    const { live, el } = withPreview('weapons', cards, 'The preview fires at the zombies and reloads, so you can see the hand, gun, muzzle flash and aim. Click "Show" on a pistol, or change any of its settings, to see it.');
    const showBtns = {};
    const show = (id) => {
      live.setWeapon(id);
      for (const [k, b] of Object.entries(showBtns)) b.classList.toggle('on', k === id);
    };
    listeners.add((path, v) => {
      const m = path.match(/^weapons\.list\.([^.]+)\./);
      if (m) show(m[1]);
      else if (path === 'weapons.start') show(v);
    });
    cards.push(card('Starting pistol', 'Other pistols show up as the "New Sidearm" power-up.', field('weapons.start', 'Start with', 'select', { options: ids.map((id) => [id, draft.weapons.list[id].name]) })));
    cards.push(card('Hand', 'The 3D hand holding every pistol. It is lit by the street around you.',
      field('weapons.hand.style', 'Hand', 'select', { options: [['glove', 'Tactical glove'], ['skin', 'Bare hand']] }),
      field('weapons.hand.glove', 'Glove colour', 'color'),
      field('weapons.hand.skin', 'Skin colour', 'color'),
      field('weapons.hand.sleeve', 'Sleeve colour', 'color')));
    cards.push(...ids.map((id) => {
        const P = `weapons.list.${id}`;
        showBtns[id] = h('button', { class: 'btn small show-btn', onclick: () => show(id) }, '👁 Show');
        const c = card(draft.weapons.list[id].name, '',
          field(`${P}.name`, 'Name', 'text'),
          field(`${P}.shape`, '3D shape', 'select', { options: [['revolver', 'Revolver'], ['pistol', 'Pistol'], ['cannon', 'Hand cannon'], ['compact', 'Compact'], ['auto', 'Auto pistol']] }),
          field(`${P}.damage`, 'Damage', 'range', { min: 1, max: 200 }),
          field(`${P}.fireDelay`, 'Time between shots (s)', 'range', { min: 0.05, max: 2, step: 0.01 }),
          field(`${P}.mag`, 'Magazine', 'range', { min: 1, max: 30 }),
          field(`${P}.reload`, 'Reload (s)', 'range', { min: 0.3, max: 5, step: 0.05 }),
          field(`${P}.image`, 'Hand + gun image', 'upload', { accept: '.png,.webp', image: true, none: '3D hand + gun', help: 'Optional transparent PNG cut-out of a hand holding the gun (bottom-right of the screen). Replaces the 3D one.', after: () => live.send() }));
        c.querySelector('h3').append(showBtns[id]);
        return c;
      }));
    // fill the right column now that the cards exist
    el.lastChild.append(...cards);
    show(draft.weapons.start);
    return el;
  },

  lighting() {
    const L = 'lighting';
    return withPreview('lighting', [
      card('Night', '',
        field(`${L}.exposure`, 'Brightness', 'range', { min: 0.3, max: 3, step: 0.05 }),
        field(`${L}.ambientColor`, 'Ambient colour', 'color'),
        field(`${L}.ambient`, 'Ambient strength', 'range', { min: 0, max: 3, step: 0.05 }),
        field(`${L}.moonColor`, 'Moonlight colour', 'color'),
        field(`${L}.moon`, 'Moonlight', 'range', { min: 0, max: 3, step: 0.05 }),
        field(`${L}.fogColor`, 'Fog / sky colour', 'color'),
        field(`${L}.fogDensity`, 'Fog thickness', 'range', { min: 0, max: 0.15, step: 0.002 })),
      card('Flashlight', 'Light from the player that shows zombies in the dark.',
        field(`${L}.flashlight`, 'Flashlight on', 'toggle'),
        field(`${L}.flashlightColor`, 'Colour', 'color'),
        field(`${L}.flashlightIntensity`, 'Strength', 'range', { min: 0, max: 120, step: 1 }),
        field(`${L}.flashlightAngle`, 'Beam width (°)', 'range', { min: 10, max: 70 }),
        field(`${L}.flashlightRange`, 'Range (m)', 'range', { min: 5, max: 80 }),
        field(`${L}.muzzleFlash`, 'Muzzle flash light', 'toggle')),
      card('Reflections & bounce light', 'A small picture of the street around you is taken several times a second. Lamps, red windows, muzzle flashes and zombie glows show up on the gun metal, the hand and the zombies, and the road gets a wet sheen. The gun and hand are also lit by the real lights near you.',
        field(`${L}.reflections`, 'Reflection strength', 'range', { min: 0, max: 2.5, step: 0.05, help: '0 = off.' }),
        field(`${L}.wetRoad`, 'Wet road', 'range', { min: 0, max: 1.5, step: 0.05 }),
        field(`${L}.gunFill`, 'Gun & hand fill light', 'range', { min: 0, max: 2.5, step: 0.05, help: 'Keeps the gun readable on dark streets. The rest of its light comes from the street.' })),
      card('Street lamps & signs', '',
        field(`${L}.streetLightColor`, 'Lamp colour', 'color'),
        field(`${L}.streetLightIntensity`, 'Lamp strength', 'range', { min: 0, max: 3, step: 0.05 }),
        field(`${L}.lampsOffPct`, 'Lamps off (%)', 'range', { min: 0, max: 100 }),
        field(`${L}.lampsFlickerPct`, 'Lamps flickering (%)', 'range', { min: 0, max: 100 }),
        field(`${L}.flickerSpeed`, 'Flicker speed', 'range', { min: 0.1, max: 4, step: 0.05 }),
        field(`${L}.realLampLights`, 'Real lamp lights', 'range', { min: 0, max: 4, help: 'Lamps near you that really light zombies. Fewer = faster.' }),
        field(`${L}.signsFlicker`, 'Shop signs flicker', 'toggle')),
      card('Windows', '',
        field(`${L}.windowColor`, 'Window light colour', 'color'),
        field(`${L}.windowsLitPct`, 'Windows with power (%)', 'range', { min: 0, max: 100 })),
      card('Zombie lights', 'Coloured light from glowing windows, leaping zombies and zombie halos.',
        field(`${L}.windowGlowColor`, 'Window glow colour', 'color', { help: 'The window a zombie is about to burst out of glows this colour. It goes dark when the glass breaks.' }),
        field(`${L}.leapGlow`, 'Leap glow', 'range', { min: 0, max: 6, step: 0.1, help: 'Extra glow on a zombie from the jump until it lands.' }),
        field(`${L}.zombieLightStrength`, 'Light strength', 'range', { min: 0, max: 3, step: 0.05 }),
        field(`${L}.zombieLights`, 'Real zombie lights', 'range', { min: 0, max: 4, help: 'How many glowing windows / zombies really light the street at once. Fewer = faster. The halo itself always shows.' })),
    ], 'The preview walks down the street. Every few seconds a window glows and a zombie leaps out, so you can check the window and leap glow too.').el;
  },

  sound() {
    const S = 'sound';
    const ZLABELS = { groan: 'Groan (while walking)', attack: 'Attack (lunges at you)', hit: 'Bullet hit', die: 'Dies' };
    const LABELS = { zombieAttack: 'Zombie attack', shot: 'Gunshot (any pistol without its own)', empty: 'Empty click', reload: 'Reload', groan: 'Zombie groan', zombieHit: 'Bullet hits zombie', zombieDie: 'Zombie dies', hurt: 'Player hurt', heal: 'Heal', coin: 'Reward coin', glass: 'Window breaks', waveStart: 'Wave starts', waveClear: 'Wave cleared', explode: 'Bloater bursts', music: 'Music (loops)', ambience: 'Night ambience (loops)' };
    return h('div', { class: 'cards' },
      card('Volumes', '',
        field(`${S}.master`, 'Master', 'range', { min: 0, max: 1, step: 0.01 }),
        field(`${S}.sfx`, 'Effects', 'range', { min: 0, max: 1, step: 0.01 }),
        field(`${S}.music`, 'Music', 'range', { min: 0, max: 1, step: 0.01 }),
        field(`${S}.ambience`, 'Ambience', 'range', { min: 0, max: 1, step: 0.01 }),
        field(`${S}.musicOn`, 'Music on', 'toggle'),
        field(`${S}.ambienceOn`, 'Ambience on', 'toggle'),
        field(`${S}.heartbeatBelow`, 'Heartbeat below (%)', 'range', { min: 0, max: 60 })),
      card('Sound files', 'Every sound is generated by the game. Upload a file (.mp3 / .ogg / .wav) to replace one.',
        ...SOUND_KEYS.map((k) => field(`${S}.files.${k}`, LABELS[k] || k, 'upload', { accept: '.mp3,.ogg,.wav,.m4a', play: true, none: 'Built-in sound' }))),
      card('Gun sounds', 'Each pistol has its own built-in shot (revolver, 9mm, hand cannon, auto and compact all sound different). Upload a file to give a pistol your own shot. Without one, it uses the Gunshot file above, or its built-in sound.',
        ...Object.keys(draft.weapons.list).map((id) => field(`weapons.list.${id}.sound`, draft.weapons.list[id].name, 'upload', { accept: '.mp3,.ogg,.wav,.m4a', play: true, none: 'Built-in shot' }))),
      ...ZOMBIE_TYPES.map((t) => card(`${draft.zombies[t].label || t} sounds`, 'This zombie type has its own built-in voice. Upload files to replace it. Without one, the zombie uses the general file above (groan, bullet hit, dies, attack), or its built-in voice.',
        ...ZOMBIE_SOUNDS.map((slot) => field(`zombies.${t}.sounds.${slot}`, ZLABELS[slot], 'upload', { accept: '.mp3,.ogg,.wav,.m4a', play: true, none: 'Built-in voice' })))),
    );
  },

  world() {
    return withPreview('world', [
      card('Street', 'The street is rebuilt randomly every time the game loads.',
        field('world.roadCurve', 'Road curves', 'range', { min: 0, max: 2.5, step: 0.05 }),
        field('world.halloween', "Halloween (pumpkins, leaves)", 'toggle'),
        field('world.grassDensity', 'Grass & bushes', 'range', { min: 0, max: 3, step: 0.1 }),
        field('world.leafDensity', 'Fallen leaves', 'range', { min: 0, max: 3, step: 0.1 }),
        field('world.propDensity', 'Cars & debris', 'range', { min: 0, max: 3, step: 0.1 }),
        field('world.viewChunks', 'View distance', 'range', { min: 2, max: 8, help: 'In blocks of 40 m. Lower = faster.' })),
      card('Performance', 'Defaults are tuned for phones.',
        field('performance.maxPixelRatio', 'Max sharpness', 'range', { min: 0.5, max: 3, step: 0.25, help: '1.5 is sharp on phones and still fast.' }),
        field('performance.antialias', 'Smooth edges (MSAA)', 'toggle', { help: 'Nicer edges, slower on weak phones.' }),
        field('performance.reflections', 'Live reflections', 'toggle', { help: 'Off = the street is captured once and the reflections do not move. Saves one small render pass.' }),
        field('performance.smoothGun', 'Smooth gun edges', 'toggle', { help: 'Anti-aliases only the gun and hand. Not needed when MSAA is on.' }),
        field('performance.autoQuality', 'Auto lower quality', 'toggle', { help: 'If the game runs slowly it first freezes the reflections, then turns off smooth gun edges, then lowers sharpness.' })),
    ], 'The counter under the preview shows frames per second and draw calls on this computer. A phone is usually 2 to 4 times slower. Performance settings restart the preview.').el;
  },

  general() {
    return withPreview('home', [card('Title & texts', '',
      field('general.title1', 'Title (red)', 'text'),
      field('general.title2', 'Title (second word)', 'text'),
      field('general.tagline', 'Tagline', 'text'),
      field('general.goText', 'Countdown end', 'text'))]).el;
  },
};

// ---------------------------------------------------------------- boot
function showLogin() {
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
  $('pw').focus();
}

async function boot() {
  try {
    const saved = await api('/api/config');
    draft = migrateConfig(deepMerge(DEFAULTS, saved));
    savedJSON = JSON.stringify(draft);
  } catch (e) {
    toast('Could not load settings: ' + e.message, true);
  }
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  go(page);
  markDirty();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginErr').textContent = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('pw').value }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Login failed');
    token = d.token;
    localStorage.setItem('bc-admin-token', token);
    boot();
  } catch (err) {
    $('loginErr').textContent = err.message;
  }
});

$('logout').onclick = () => {
  token = '';
  localStorage.removeItem('bc-admin-token');
  showLogin();
};

$('saveBtn').onclick = async () => {
  const b = $('saveBtn');
  b.disabled = true;
  try {
    await api('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) });
    savedJSON = JSON.stringify(draft);
    markDirty();
    toast('Saved. The game uses these settings on its next load.');
    if (!$('previewDrawer').classList.contains('hidden')) loadPreview();
  } catch (e) {
    toast(e.message, true);
  } finally {
    b.disabled = false;
  }
};

const loadPreview = () => ($('previewFrame').src = `./?autostart=1&t=${Date.now()}`);
$('previewBtn').onclick = () => {
  $('previewDrawer').classList.remove('hidden');
  loadPreview();
};
$('previewReload').onclick = loadPreview;
$('previewClose').onclick = () => {
  $('previewDrawer').classList.add('hidden');
  $('previewFrame').src = 'about:blank';
};
window.addEventListener('beforeunload', (e) => {
  if (JSON.stringify(draft) !== savedJSON) {
    e.preventDefault();
    e.returnValue = '';
  }
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    $('saveBtn').click();
  }
});

if (token) boot();
else showLogin();
