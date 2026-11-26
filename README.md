# Dead City

A light 3D zombie wave-survival game for the browser (phones and desktop), with an admin panel.

You stand on a dark, slightly curving street at night. Drag the joystick (bottom left) to walk forward, step back or move sideways, and tap zombies to shoot them: the gun turns to point where you tap. Survive waves of walkers, runners and brutes, some of which leap out of building windows. Every 2 waves you pick a reward coin: a health kit or a power-up that lasts the whole run.

The title is set in the admin panel (Titles & text).

## Run it

Needs Node 20. This PC's shell has `NODE_ENV=production`, so install dev tools explicitly:

```bash
npm install --include=dev
npm run dev          # API on :4000 + game on http://localhost:5173  (admin: /admin.html)
```

Production:

```bash
npm run build        # builds dist/ (game + admin)
npm start            # serves game at /, admin at /admin, API at /api (PORT, default 4000)
```

## Environment variables (server)

Put them in a `.env` file in the project folder (copy `.env.example`), or set them on the host. Values set on the host win over `.env`.

| Name | What it does |
| --- | --- |
| `PORT` | HTTP port (default 4000) |
| `ADMIN_PASSWORD` | Admin login password (default `admin`, which prints a warning) |
| `ADMIN_SECRET` | Optional signing secret for admin sessions (defaults to one derived from the password) |
| `DATABASE_URL` | Postgres connection. **Set automatically by the Heroku Postgres add-on, which is the storage to use on Heroku** (its disk is wiped on restart). Settings and uploads are stored in the database |
| `MONGODB_URI` | If set (and no `DATABASE_URL`), settings and uploads are stored in MongoDB (GridFS) |
| `MONGODB_DB` | Database name (default `blackout_city`) |
| `DATA_DIR` | Folder for settings + uploads when MongoDB is not used (default `./data`) |
| `CORS_ORIGINS` | Comma list of sites allowed to call the API when the game is embedded elsewhere (empty = any) |
| `PUBLIC_URL` | Optional site address for link previews (e.g. `https://dead-city-….herokuapp.com`). Empty = the address the visitor used |

Frontend build: `VITE_API_URL` points a statically hosted build at another API. You can also add `?api=https://host` to the game URL.

## Hosting / embedding

- Heroku: `Procfile` + `heroku-postbuild` are included. Add the Heroku Postgres add-on (sets `DATABASE_URL`) and set `ADMIN_PASSWORD` + `ADMIN_SECRET`.
- Embedding in the event platform: put the game URL in an iframe. The game posts messages to the parent window:
  `{ source: 'blackout-city', type: 'start' }` and
  `{ source: 'blackout-city', type: 'gameover', wave, kills, headshots, distance, score }`.
- `?autostart=1` skips the home screen (the admin preview uses it).

## Logo, share preview and home-screen app

- Brand art lives in `scripts/brand/art.mjs` (blood moon, ruined skyline, zombie hand). `node scripts/brand/build.mjs` renders `public/`: `favicon.svg`, `logo.svg`, `icons/*.png` (192, 512, maskable, Apple 180, favicon 32) and `og-image.jpg` (1200 × 630 share image). It needs Chrome or Edge.
- `index.html` has Open Graph / Twitter tags. `__ORIGIN__` in them is replaced by the server with the real site address, because WhatsApp needs absolute image URLs. WhatsApp caches previews per link: a link already shared before this change can keep its old preview for a while; a fresh link (or `?v=2`) shows the new one.
- `public/manifest.webmanifest` makes "Add to home screen" install **Dead City** fullscreen, landscape, with the dark splash. iOS uses the apple-touch-icon and `apple-mobile-web-app-title`.
- The loading screen is the opening animation (moon rises, city appears, hand bursts up, title slams in). It stays at least 2.7 s, then fades into the home screen.

## Admin panel (/admin)

- **Zombies**: for each of the 3 types, upload a rigged model (.glb / .gltf / .fbx; it's auto-scaled to the set height). Set the tint, glow, pulse speed and eye colour, plus health, speed, damage and points. Pick which clip plays for idle, walk, run, bullet hit, attack, death and window leap. There's a live 3D preview.
- **Built-in moves on your model**: upload a rigged humanoid with no animations, and every move without a clip (walk, run, hit, attack, death, window leap, idle) uses the built-in zombie moves, copied onto its skeleton. Bones are matched by name (Mixamo, Blender, Unreal and most other naming), and T-pose rigs work. You can also pick **Built-in moves** for any single move in the clip list, or switch the feature off with **Use built-in moves**.
- **Live preview**: Pistols, Lighting, World & performance and Titles & text show the real game next to the settings. Every change shows straight away, before you save. The Pistols preview fires and reloads (use **Show** on a pistol), the Lighting and World previews walk down the street with a window glow and zombie leap every few seconds, and the counter shows fps and draw calls. Performance settings restart the preview.
- **Zombie halo and lights**: each zombie type has a halo (colour, strength, size) in Zombies → Look. Lighting → Zombie lights sets the red window glow before a zombie bursts out, the extra glow while it leaps, and how many real coloured lights light the street.
- **Animation library**: upload animation-only files (e.g. Mixamo "without skin"). Mixamo bone names are matched automatically, and forward root motion is removed ("Keep in place").
- **Waves & difficulty**, **Player & rewards**, **Pistols** (stats, 3D shape, optional PNG cut-out of a hand + gun).
- **Lighting**: fog, moon, flashlight, street lamps (% off / flickering), window lights, signs.
- **Sound**: volumes; every sound is generated in the browser, and any of them can be replaced with an uploaded file. Each pistol has its own built-in shot by shape and its own upload slot (weapons.list.<id>.sound). Walker, runner and brute each have their own voice (groan, attack, bullet hit, dies) with upload slots (zombies.<type>.sounds). Order: own file, then the general file, then built-in.
- **Player & rewards → Automatic reload** (player.autoReload): off = an empty gun only clicks and the player must tap Reload.
- **World & performance**: road curves, grass, leaves, props, view distance, max pixel ratio, auto quality.

With no models uploaded, the game uses its built-in zombies (one skinned mesh each, with their own animations), so it works with no assets at all.

## Performance notes

- Each 40 m block of street is merged into about 12 draw calls. Measured in play: about 80–90 draw calls and about 15k triangles.
- Lamps, signs, grass, leaves and pumpkins are instanced. Only 1–2 real lamp lights follow the player, and there are no real-time shadows.
- Textures are drawn on small canvases at start, so there's nothing to download besides your own uploads.
- Resolution is capped (`maxPixelRatio` 1.5) and lowers itself if the frame rate drops.
- About 190 KB gzipped of JavaScript in total. The FBX loader only loads if an .fbx is used.

## Code map

```
index.html / admin.html      pages
src/shared/defaults.js       every setting + defaults (game, admin and server share it)
src/game/main.js             loads settings, starts the game
src/game/game.js             flow, waves, shooting, HUD, rewards, health
src/game/world.js            random street chunks (buildings, lamps, signs, props, greenery)
src/game/road.js             the curving road + road-space ↔ world mapping
src/game/zombies.js          spawning, window leaps, approach → one hit → walk past, health bars
src/game/zombieFactory.js    built-in rigged zombie + uploaded model / clip loading (also used by admin)
src/game/viewmodel.js        first-person hand + pistol (or uploaded PNG)
src/game/audio.js            synthesised sounds + uploaded overrides
src/game/powerups.js         power-up list and tiers
src/admin/                   admin panel + zombie preview
server/                      Express API: config, login, uploads (disk or MongoDB)
```

## Sitero 26 platform: trial and final runs

The game reads its link when it loads (`src/game/platform.js`):

| Param | Meaning |
|---|---|
| `id` | `email|name|team`. With a valid email and a name the run is **FINAL**; without it (or with no `id`) it is a **TRIAL**. |
| `game` | Game name on the platform leaderboard (default `Dead City`). Must match a game set up on the platform. |
| `admin` | base64 of the score API URL (`.../submitscore`). |
| `platform` | base64 of the leaderboard page URL (shown as **See leaderboard**). |
| `test=1` | Developer check: the platform validates the score but saves nothing. |

- **Trial**: play as often as you like; the score is never sent anywhere. Restart / Hunt again / Home are available.
- **Final**: no Restart, Hunt again or Home inside a run (pause menu or game over). When a run ends its score is POSTed as `{ id, gname, score, timeTaken }` (time in seconds of real play); if that fails, **Try again** resends it, and unsent scores are resent the next time the link opens.
- **Final runs per player** (admin → Player & rewards → Sitero platform, default 1): how many final runs one link gets on a device. After each run, **Next final run · N left** starts the next one; when none are left the link only shows "All final runs played". A run cut short by a refresh or closed tab still counts, with the score it had (sent when the link opens again). 0 = no limit in the game: the platform decides.

Example final link:
`https://<app>.herokuapp.com/?id=player%40mail.com%7CPlayer%20Name%7CTeam%20A&game=Dead%20City&admin=<base64 api url>&platform=<base64 leaderboard url>`

## Ship your admin setup with the code (seed)

Settings and uploads made in the admin on your computer live in `data/`, which is not in git. To ship them with every deploy:

```
npm run seed        # copies your local admin settings (from MongoDB / Postgres / data/, as in .env) + the files they use into seed/
git add seed && git commit -m "Update game setup" && git push
```

On start the server loads `seed/config.json` into its storage whenever it changed since the last deploy (the live settings are replaced by it), and serves `seed/uploads/` files. Changes made later in the live admin stay until the next seed change.

## Copy your local setup to the live game

Settings and uploads made in the admin on your computer are stored in `data/` and never reach the live game by themselves (the live game has its own database). To copy them:

```
npm run push-live -- https://your-app.herokuapp.com
```

It asks for the live admin password, uploads every file your settings use (files already uploaded by an earlier run are reused) and then saves your settings on the live game, replacing the live ones.

