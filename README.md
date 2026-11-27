# Nebula

A 2016-style platform for blocky games: a website to find games, log in, shop and dress your avatar, and Nebula Player to play them, alone or online in Nebula Plaza.

- **engine/**: Nebula Player, the desktop app that runs games (Electron with a custom WebGL2 renderer). It only plays games: it has no library or login screen of its own.
- **engine/games/**: the game packages. The server publishes them, and the player downloads them when someone presses Play.
- **website/**: the platform site (Games, Catalog, Character, Create, Download, login). It's one self-contained `index.html`, built from `website/src/template.html`.
- **server/**: the platform server: accounts, Stardust, the shop, avatars, play tickets, rewards and leaderboards (Node 22, no dependencies, SQLite).
- **tools/**: generators and tests.

## Run Nebula Player

Needs Node.js 20 or newer. Run these from the project's top folder (the one with `engine`, `server` and `website` in it), or from `engine` itself.

```
npm install          # installs the app's packages into engine/
npm start            # opens Nebula Player
npm run dist:win     # builds the Windows installer into engine/dist/
npm run server       # runs the platform server on http://localhost:8080
```

The same commands, run from inside `engine`:

```
cd engine
npm install
npm start            # opens the game library
npm run dev          # same, with DevTools
npm run dist         # builds an installer and registers the nebula:// link type
```

Controls: WASD to move, Space to jump (hold for a higher jump), mouse to look (click to lock the pointer, or right-drag), Q/E or the arrow keys to turn, R to restart, M to mute, Esc to pause. Gamepads work too.

## Build the Windows .exe

On a Windows PC with Node.js 20 or newer:

```
cd engine
npm install
npm run dist:win
```

This writes two files to `engine/dist/`:

- `NebulaPlayer-Setup-0.1.0.exe`: an installer with Start menu and desktop shortcuts. It also registers `nebula://` links.
- `NebulaPlayer-Portable-0.1.0.exe`: a single exe that runs without installing. Website Play links only work with the installed version.

Without a Windows PC, push the repo to GitHub and run **Build Nebula Player** from the Actions tab, or push a tag such as `v0.1.0`. That builds the Windows, macOS and Linux versions and attaches them as downloadable artifacts. The builds are unsigned, so Windows SmartScreen will warn ("More info", then "Run anyway") until a code-signing certificate is added.

## Run the platform server

```
node server/server.js            # http://localhost:8080  (data in server/data)
PORT=9000 DATA_DIR=/srv/nebula node server/server.js
```

It serves the website, the game packages at `/games/<id>/`, and the API. Accounts are a username and password only, with no email. Passwords are hashed with scrypt, sessions use HttpOnly cookies, and logins are rate limited. If the page can't reach a server, as on a static host, the website switches to **demo mode**. Demo mode keeps accounts and purchases in the browser only.

## Host on Render

`render.yaml` sets up a Docker web service with a 1 GB persistent disk at `/var/data` for the database (persistent disks need a paid instance). In Render, choose New, then Blueprint, pick the repo, and set `PUBLIC_URL` to the site's address. Then add that address to `engine/platform.json` and rebuild Nebula Player. The app only accepts sign-ins and game downloads from hosts listed there.

## How playing online works

1. A logged-in player presses Play. The site asks the server for a one-time ticket and opens `nebula://play/<game>?t=<ticket>&h=<site>`.
2. Nebula Player checks that the host is trusted and exchanges the ticket for the player's name and avatar. If the game is missing or outdated, it downloads and validates the package.
3. At the finish, the app reports the time, wipeouts and coins with the same ticket. The server rejects impossible results: faster than the course allows, longer than the session, wrong coin counts, or a reused ticket. It also caps paid clears per game per day.

## Nebula Studio (website → Create)

A 3D game editor in the browser, running on the same engine as Nebula Player.

- **Start:** from a template (Baseplate, Obby Starter, Coin Hunt) or by importing a `game.json`.
- **Build:** insert any part type from the palette. Click to select, drag to move (Shift-drag moves up or down), and use the Scale tool or the Properties panel for size, colour, material, movement paths, tags, buttons, teleport targets and more. With nothing selected, the panel shows Game Settings: mode, goal, sky, physics.
- **Controls:** right-drag orbits, middle-drag pans, the wheel zooms and WASD/QE flies. Ctrl+Z / Ctrl+Y undo and redo, Ctrl+D duplicates, Delete removes, arrow keys and PageUp/PageDown nudge, 1/2/3 switch tools, F focuses.
- **Test:** ▶ Test plays the level in the browser with the real physics. Esc stops.
- **Drafts:** autosave in the browser. Export gives the JSON.
- **Publish:** the server validates the game, filters the title and description, takes a thumbnail from your view, and lists it on the site under "Made by Players". Nebula Player downloads it like any other game, and publishing again bumps the version.

Each account can publish up to 20 games. Community games have leaderboards but pay no Stardust, so a 2-second course can't be farmed.

## How the pieces fit (like the 2016 client)

- **Website:** find games, sign up or log in, buy items in the Catalog, edit your avatar, download the player.
- **Play:** the website makes a one-time ticket and opens `nebula://play/<game>?t=<ticket>&h=<site>`.
- **Nebula Player:** signs in with the ticket, gets your avatar, downloads or updates the game, shows the loading screen and runs it. **Leave Game** closes the app. Opened on its own, it only shows a "go to the website" screen.
- **Hangout games** (Nebula Plaza): after signing in, the player joins a live server over a WebSocket (`/ws`). It sends its position about 12 times a second and draws everyone else smoothly. Chat goes through the server's filter, which masks swearing, links, emails and phone numbers, and is rate limited. Emotes are `/e dance`, `/e wave`, `/e cheer` and `/e sit`, or the buttons. Servers hold 16 players each, and the website's **Servers** tab and player counts are live.

`engine/platform.json` points the player at https://nebula-occx.onrender.com. To test the player against a local server, run it with `NEBULA_HOSTS=http://localhost:8080`.

## Engine layout (engine/renderer/js)

| File | What it does |
| --- | --- |
| `physics.js` | Deterministic box-world physics. Pure logic, so it also runs in Node. Handles coyote time, jump buffering, variable jump height, double jump, moving platforms, conveyors, bounce pads, vanishing tiles, spinners, checkpoints and finish. Steps at a fixed 120 Hz. |
| `gfx.js` | WebGL2 renderer: sun shadow maps, sky with sun, clouds and stars, smooth plastic with procedural materials (studs, neon, grass, wood, slate, sand). There's an optional pixel style. |
| `app.js` | Launch flow, loading screen, sessions, camera, effects, menus, chat commands, name tags. |
| `net.js` | Realtime client for hangouts: interpolated remote players, chat, emotes. |
| `avatar.js`, `items.js` | The avatar model, animation and emotes, and the shop catalog (shared with the website and server). |
| `hud.js` | 2016-style HUD: menu, chat window, player list, bubbles, emote bar. |
| `audio.js` | Chiptune sound effects and a small looping tune for each game (WebAudio). |
| `input.js` | Keyboard, mouse-look and gamepad. |

## Games

Each game is a folder `engine/games/<id>/` holding `game.json` and `thumb.png`. The eight starter games are generated by `tools/build.js`, which is the easiest place to author new ones. The modes are race, collect, survive and hangout. The website's Create page lists the part types. The server validates every package at startup. Nebula Player downloads each game to `<userData>/games/` the first time it's played, and again when its `version` goes up.

## Tools

```
node tools/build.js            # game packages + quick reachability check
node tools/bot-test.js         # a bot attempts every jump in the linear courses with the real physics
node tools/feature-test.js     # buttons, doors, teleporters, boosts, updrafts, coins, collect/survive modes
python3 tools/build-site.py    # rebuilds website/index.html (screenshots + engine code inlined)
# with the server running (npm run server) and the renderer served on :8765 (cd engine && python3 -m http.server 8765):
node tools/api-test.mjs        # accounts, shop, avatar, tickets, anti-cheat, CSRF, rate limits
node tools/site-test.mjs       # two players sign up, meet in Nebula Plaza, chat, emote; a race clear pays out
node tools/studio-test.mjs     # build a level in Nebula Studio, test-play, publish, play it in the player, unpublish
node tools/shoot.mjs           # headless playtest + screenshots in shots/
```

## Not built yet

- Friends, private messages and parties
- A real chat-moderation service, plus reporting and muting (the built-in filter is only a starting point)
- Server-side movement checks for hangouts, and replay verification for leaderboard runs
- Signed installers and auto-update for Nebula Player
- Studio extras: rotation, multi-select, copying between games, scripting
