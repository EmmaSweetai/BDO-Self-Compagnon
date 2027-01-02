# BDO Self Compagnon

*(the **Sweetiina** skin brands the window **twitch.tv/sweetiina** — dark pink/purple — with a pulsing pink light glow, a bigger skin name and no recipes/BDO Codex sub-line in the header)*

Transparent, always-on-top crafting overlay for **Black Desert Online**:
search **6,896 real recipes** (BDOCodex, duplicates removed) and track your gathering materials.

## ⚡ Fast install (Windows x64 — one file, nothing else to install)

**▶ [Download `BDO-Self-Compagnon.exe`](https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases/latest/download/BDO-Self-Compagnon.exe)** — always the latest build (95 MB, single file, no setup wizard, no Node.js).

1. Click the link → the `.exe` downloads right away. (Versioned files are on the [**Releases page**](https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases).)
2. Double-click it. If Windows shows *"Windows protected your PC"* → **More info → Run anyway** (the exe isn't code-signed).
3. The overlay opens top-right (radial wheel, tray icon, `BDO Self Compagnon` in the tray menu). Nothing else to install — the whole app, the 7,978-recipe library and the grind catalog are inside that one file.
4. **Updates:** inside the overlay press **⚙ → ⟳ Update**. It reads the manifest from GitHub Releases, downloads the new `.exe`, checks its sha256, swaps itself after exit and relaunches on the new version. Or just use the download link above again — it always gives the newest build.

> Set BDO to **Windowed** or **Borderless Windowed** (Display settings in-game) — exclusive fullscreen blocks all overlays.

### Run from source instead

Double-click **`Start BDO Overlay.bat`** (or `npm start`) in this folder.

## Move it to another computer

- **Easiest:** download `BDO-Self-Compagnon.exe` on the other PC (link above) and double-click it.
  Same file, same data — tracker, favourites and settings live in `%APPDATA%\bdo-crafting-overlay`, shared by every copy.
- **Folder / portable:** copy this folder, or the `BDO-Self-Compagnon-<ver>.zip` asset from a release,
  and run `Start BDO Overlay.bat` (Windows x64; the Electron runtime is bundled in `node_modules\electron\dist`).
- **Carry your personal data:** on this PC **⚙ → ⬇ Export data** → `bdo-overlay-data.json`
  (📦 tracker, ★ favourites, ✎ material edits, craft ×N counts); on the other PC **⚙ → ⬆ Import data**.

Not in the data file (per-PC, cosmetic): window position/size, opacity and the pin state — those
live in `%APPDATA%\bdo-crafting-overlay\overlay-settings.json`. Copy that file to the same place on
the new PC if you want the window exactly where you left it.

Data refreshes itself only if you copy `data/recipes.json` (it's in the zip). After a game patch,
either run `python build_data.py --fetch` (needs Python + internet) or copy the fresh
`data/recipes.json` across.

## Live updates (⟳ Update from GitHub Releases)

Releases are published on GitHub — **https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases** —
and the overlay reads its manifest from the always-latest URL:

```
https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases/latest/download/update.json
```

1. **Build a release** (3 commands, in order):
   - `python make_release.py 2.2.1 "what changed"` → bumps `package.json`, writes
     `dist/release/BDO-Self-Compagnon-2.2.1.zip` (~0.6 MB: app files + data) and
     `dist/release/update.json` (version, zip name, **sha256**, notes).
   - `python build_exe.py` → builds `dist\BDO-Self-Compagnon-2.2.1.exe` and **stamps an `exe` block**
     (`name`, `sha256`, `size`) into `update.json` so packaged builds can self-update.
   - `python gh_release.py` → creates/updates the GitHub release `v2.2.1` (**latest**) with three assets:
     the zip, the exe and `update.json`. Needs `gh` (`gh auth login` once).
2. On any PC running the overlay: **⚙ → ⟳ Update**. It fetches the manifest and:
   - **folder / portable app** → downloads the zip, checks the **sha256**, a helper `.bat` waits for the
     app to exit, unzips over the folder and relaunches (new version);
   - **single-file exe** → downloads the new `.exe`, checks its **sha256**, a `.bat` waits for exit,
     drops the new exe beside the old one, starts it and deletes the old exe.
   - same version (or offline) → the button falls back to refreshing the recipe data from BDOCodex.

Manifest format:
`{ "version": "2.2.1", "zip": "…zip", "sha256": "…", "exe": { "name": "…exe", "sha256": "…", "size": 95000000 }, "notes": "…" }`
— `zip` / `exe.name` resolve relative to the manifest URL (`url` / `exe.url` with a full address also work).

`update-source.json` next to the app (or in `%APPDATA%\bdo-crafting-overlay\update-source.json`; env var
`BDO_UPDATE_MANIFEST` also works) points at the manifest — the repo ships it with the GitHub URL; a local
`update.json` next to the app still takes priority (offline / USB updates):

```json
{ "manifest": "https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases/latest/download/update.json" }
```

### Hosting a manifest yourself (LAN / localhost)

`Host Updates.bat` starts `python -m http.server 8766 --directory dist --bind 0.0.0.0`, serving `dist/`
— `http://<this-PC-LAN-IP>:8766/release/update.json` plus the exe and zip. Useful for testing before a
GitHub publish: point `update-source.json` at it and click **⚙ → ⟳ Update**.

**Test the update loop on this PC:** double-click **`Test Local Update.bat`** — it sets the version
marker just below what the host offers (`2.2.0 → 2.1.99`) and relaunches the overlay, so the footer
shows the older number. Then click **⚙ → ⟳ Update**: the overlay downloads the patch, verifies the
sha256, restarts itself and comes back on the offered version. Run it again whenever you want to
re-test (or after publishing a new release).

## 🔌 Twitch chat (Link Twitch)

The overlay can join your Twitch chat, answer viewer commands and take mod-only overlay commands.

1. Go to **https://dev.twitch.tv/console/apps** → **Register Your Application**.
   Name anything (`BDO Self Compagnon`), **OAuth Redirect URL** = `http://localhost:17563/twitch` (exactly),
   Category = anything, Client Type = **Public**. Save and copy the **Client ID** (no client secret is needed).
2. In the overlay: **⚙ → 🔌 Twitch** → paste the Client ID (the field is **masked** — press **Show** to reveal it, **Hide** to mask again) → press **🔗 Link Twitch**.
   Twitch's consent page opens in its **own login window (a new tab)** — log in with your Twitch
   account, approve the access: the window shows "✓ Twitch linked", closes itself, and the overlay
   status turns **🟢 yourlogin · #channel**. (Login uses OAuth Authorization Code + PKCE with a loopback
   listener on port 17563 — nothing else listens there. Closing the login window cancels the attempt;
   press Link Twitch again to retry.)
3. **channel** box = whose chat the overlay reads. Leave it blank for your own channel.

| Chat command | Who | What it does |
|---|---|---|
| `!price <item>` | everyone | live Central Market price + stock of an item (`!price steel`) |
| `!recipe <item>` | everyone | materials + station of a recipe (`!recipe steel`) |
| `!loot` | everyone | summary of the last ⛏ grind session (paused for now → answers "No grind session") |
| `!AppHi` | everyone | **the overlay emotes**: a big 👋 + `Hi <name>!` bursts over the app for ~3.4 s (throttled to one every 2.5 s) and the bot replies 👋 Hi <name>! |
| `!mod theme dark\|light\|sweetina` | mods / broadcaster | repaint the overlay |
| `!mod panel` · `!mod wheel` | mods / broadcaster | switch between the panel and the radial wheel |
| `!mod pin [on\|off]` | mods / broadcaster | always-on-top toggle |
| `!mod opacity 25-100` | mods / broadcaster | window opacity |
| `!mod lock` · `!mod unlock` | mods / broadcaster | click-through mode |
| `!mod help` | mods / broadcaster | the command list |

Token & client id are kept in `%APPDATA%\bdo-crafting-overlay\twitch.json`. **⛓ Unlink** forgets them;
chat also reconnects on its own at the next launch while a token is stored.

## Radial wheel (compact mode)

The overlay starts as a **202×202 px radial menu** instead of the full panel — a small ⚒ hub over
the game. **Click the hub** to open a ring of 4 segments; **drag the hub** to move it anywhere.
Only the circle is clickable (the square's transparent corners stay click-through to the game).

While the ring is open a **slow RGB ring** circles the wheel edge (rainbow conic band, `rgbSpin` 20 s + `rgbHue` 26 s, both infinite; hidden when the wheel is closed).

The hub wakes on **real cursor movement only**: the overlay turns interactive when the cursor *enters* the hub circle from outside within 300 ms of moving (`hoverStep`), so a hidden game cursor (camera / mouse-look) that sits still or is re-centred over the hub never triggers the wheel.

**Hidden-cursor guard (whole overlay, panel included):** while BDO turns the camera it hides the OS cursor
and parks it wherever it was — if that point sits over the crafting panel, the panel used to grab the mouse
and the camera stopped turning. `startCursorWatch()` runs a tiny PowerShell helper (`GetCursorInfo` →
`CURSOR_SHOWING`, polled every ~50 ms) and the hover poll gets `visible=false` while the cursor is hidden,
so `hoverStep` keeps the overlay click-through (and resets the hub latch). The gate only switches on once the
helper has actually seen the cursor shown on that machine (calibration — no Win32 desktop, RDP quirks → old
rule). The helper exits with the app and also when its parent dies (PID check every second).

| Segment | Action |
|---|---|
| 🔨 Craft | Opens the full panel on the recipe search |
| 💪 Buffs | Opens the **💪 Buffs checklist** page — every buff in the library (230: Elixir 59 · Draught 40 · Perfume 20 · Meal 30 · Food 68 · Misc 13), sorted by Central Market cost, tick what you keep up |
| 📖 Wiki | Opens the **📖 Wiki** hub — square subject tiles (✨ Lightstone Effects · ⚔️ PvE Infinite combos). The ⚡ amplified lightstone values are merged into each set on the Lightstone Effects detail page |
| ⚙ Config | Opens the panel on the **⚙ Config page** (its own full page — opacity, keybinds, update, data, Twitch). **✕ Back** or `Esc` closes it and goes straight back to the **radial menu** (wheel mode); Craft / Wiki / Buffs segments close it into their own page |
| 📌 Pin | Toggle always-on-top (lit when pinned) |

(Tracked is the 📦 icon inside the Recipes tab; Favorites is the ★ icon; hide is `Ctrl+Shift+H` or the tray menu.)

Recipe cards flag **replaceable materials** inside the item description: open a material's ⓘ and the popup ends with `🔁 Can be replaced by: …` (from the recipe's BDOCodex substitute list, attributed per material — e.g. **Corn Flour → Barley Flour, Potato Flour, Sweet Potato Flour, Wheat Flour**; Meat / Fish / Fruit / Vegetable / Grain / Seafood family swaps). No extra icon is added next to the material. Data: `data/matsubs.json` (built by `build_matsubs.py`, 235 items).

**Blood always shows its replacements.** The game's blood groups are symmetric, but BDOCodex only prints the substitutes on some recipe rows, so *Sheep Blood*, *Troll Blood*, *Lizard Blood*, *Rhino Blood* … had no list at all. `build_matsubs.py` now closes the blood ↔ blood relation into families and gives every member the full list — so every blood material gets an inline `or …` next to its name on the card (and the same list in its ⓘ description, plus the pantry's replacement counting):
Wolf · Flamingo · Rhino · Cheetah Dragon — Deer · Sheep · Pig · Waragon · Ox · Llama · Goat — Fox · Marmot · Monkey · Raccoon · Scorpion · Weasel — Bear · Dinosaur · Lion · Ogre · Troll · Yak — Bat · Cobra · Kuku Bird · Lizard · Worm. `Legendary Beast's Blood`, `Sinner's Blood`, `Wise Man's Blood`, `Clown's Blood`, `Tyrant's Blood` and `Thick Turo Blood` are not part of any group in game, so they stay without replacements. The script also drops self-references from the lists.

In the panel, the **◉ Turn back to the radial menu** button sits in the **top-left corner of the
header** (34 px round, `Ctrl+Shift+O` toggles from in-game too, and the tray has *Back to radial
menu*). The panel is **anchored at that icon**: opening the panel from the wheel puts the ◉
exactly where the wheel hub was, and collapsing centres the 200 px wheel on the ◉. Wheel position
and panel size are saved separately in `overlay-settings.json` (`compactBounds` / `bounds`,
`mode: "compact" | "panel"`).

**Tray icon** (gold crossed-hammers in the notification area): left-click = bring to front,
double-click = open the crafting panel, right-click = menu (*Open panel / Back to radial menu ·
Bring to front · Always on top (pin) · Hide · **Quit***). Use it to recover the window if it is hidden
or behind something.

**Closing:** the header `✕` only **hides the overlay to the tray** — the app keeps running so the
tracker/timer/chat reader stay alive. To **quit for real**: `Esc` ×2 (while the overlay has focus),
or right-click the tray icon → *Quit*. Both go through the same hard quit — window destroyed, tray
icon removed, process exits (nothing left behind, no leftover wheel).

## Hotkeys (global, work while the game is focused)

| Keys | Action |
|---|---|
| `Ctrl+Shift+B` | Lock / unlock — **locked** = every click goes through to the game |
| `Ctrl+Shift+H` | Show / hide the overlay |
| `Ctrl+Shift+↑ / ↓` | Opacity up / down |
| `Ctrl+Shift+P` | Pin / unpin the window (always on top) |
| `Ctrl+Shift+O` | Open the crafting panel / collapse back to the radial wheel |
| `Ctrl+Shift+R` | Reload (after refreshing the recipe data) |
| `/` | Focus the search box (while the panel is unlocked) |
| `Esc` ×2 | Quit the app (overlay focused; same as tray → Quit) |

Every hotkey can be rebound in **⚙ Settings → ⌨ Keybinds**: click a combo, press the new keys (Esc cancels), reset restores the defaults. Saved in `overlay-settings.json` (`keys`).

## How it works

- **📌 Pin** (first header button, on by default): keeps the window **always on top** of the game.
  Click it to unpin (icon dims — the window then behaves like a normal window and can sit behind
  the game), click again to pin. Stored in `overlay-settings.json`; `Ctrl+Shift+P` toggles it from
  inside the game.
- **⚙ Config on the radial wheel** (there is no gear in the crafting header any more) opens a small popover with an **opacity slider** (25–100 %, saved
  to `overlay-settings.json`); `Ctrl+Shift+↑/↓` still work in game and keep the slider in sync.
- **📖 Wiki** (formerly Knowledge) — opens as a full-panel view from the radial wheel's **📖 Wiki** segment: a hub of
  **square subject tiles**.
  - **✨ Lightstone Effects** — **all 164 Lightstone combinations** (82 combat + 82 life skill: combat, utility, gathering, fishing, hunting, cooking, alchemy, processing, training, trading, farming, sailing, bartering) built from the
    official *Lightstone Combinations* wiki table (`wikiNo=246`) by `python build_lightstone_combos.py` (source snapshot
    `data/ls_wiki_raw.json`) — with a **search box** that filters and highlights
    by combination name, lightstone or effect (e.g. `the wild`, `Predation`, `+AP`) and a live `N / 20 combinations` count.
    **Click any combination** to open its page of lightstones — each stone with quantity, type and its own base → amplified
    stat (e.g. *The Wild* → 3× Lightstone of Fire: Predation — Monster AP +3 → +5 · Iridescent — wildcard 4th stone).
    Life-skill combos included too (e.g. **Yawning Hedgehog** → Flora: Plains + Forest + Wildlife + Iridescent ·
    **Blink of an Eye** → Flora: Trap + 2× Flora: Track + Iridescent); 3-stone combos leave the 4th slot free.
    **Sort ↕** (next to the count): Default order · Name A → Z · Name Z → A · Effect A → Z (remembered in `localStorage`).
  - **⚔️ PvE Infinite combos** — the 6 class rotation references (Seraph · Sacra, Maegu, Drakania, Agent, Wizard, Witch):
    each class card shows its **%/s range**, rotation count, subtitle and credit; clicking a class opens every rotation
    (name, avg %/s, total %, duration, the full key-combo line and the step table `key combo → skill → time · %/s`,
    long rotations folded behind `＋ N more steps`). Data lives in `data/pvecombos.json` — rebuilt from the reference
    pages in `C:/Users/peter/sites` with `python build_pvecombos.py` (reads their `DATA` blobs + index cards).
  Every wiki page (Lightstone Effects, PvE Infinite combos, both detail pages) shows a solid gold **`Back`** button (tooltip *Back to the wiki main menu*) **in the header, on top** (left of the page title) that returns to the wiki main menu (the subject tiles); **✕ close** returns to the recipes. The page title ellipsizes so the button never gets clipped.
  (The 🔮 Artifacts & Lightstones subject page was removed on request.)
- **Version (footer) + ⟳ Update** (in ⚙ settings): the bottom-right of the footer always shows the
  running version (`v2.1.0`, read from `package.json`). **⟳ Update** installs a newer release when
  an `update.json` — `{ "version": "2.2.0", "zip": "BDO-Crafting-Overlay-portable.zip" }` — sits
  next to the app: a small helper `.bat` waits for the overlay to exit, unzips the release over the
  folder and relaunches it. If no newer release is offered, it refreshes `data/recipes.json` from
  BDOCodex (`python build_data.py --fetch`, needs Python) and reloads the UI.
- **Hover = clickable.** Mouse over the panel → it becomes interactive; mouse off the
  panel → clicks pass through to the game. Press `Ctrl+Shift+B` to lock it completely
  (click-through everywhere) if you want to click the game through the panel.
- **Search** matches recipe names *and* ingredient names
  (`beer`, `fire flake`, `iron ingot`, `steel` …). Ranked: exact name → prefix → contains → ingredient.
- **Section icons**: one row of ten small 28×25 buttons under the search box — `📜` All · `📦` Tracked ·
  `⭐` Favorites · `🎒` My materials · `🍲` Cooking · `🧪` Alchemy · `⚒️` Processing · `🏭` Manufacture ·
  `👑` Imperial · `🎉` Events. Each one carries its name (and what it holds) as a tooltip, the active one is
  filled with the accent colour, and the Tracked icon gets a small count bubble.
  **🎉 Events** is the sub-category for `[Event]` craftables (206 recipes) — they are removed from the
  type chips and live only there (still found by the search box and in **All**).
- **💪 Buff checklist** (wheel segment): an own page listing every buff the recipe library knows —
  **230 buffs** (Elixir 59 · Draught 40 · Perfume 20 · Meal 30 · Food 68 · Misc 13), each with the real
  effect lines and duration parsed from its BDOCodex item text (`build_buffs.py` → `data/buffs.json`).
  **Sorted by cost**: Central Market price (arsha.io `market:prices`, 3 requests of ≤ 80 ids, cached 12 h
  in `bdo.buffmk`) → cheapest first, `Cost ↑` flips to `Cost ↓`, `A → Z` sorts by name, unpriced buffs
  sink to the bottom. Kind chips (All / Elixir / Draught / Perfume / Meal / Food / Misc) + a search over
  names **and** effects (`Draught` + `harmony` → the Harmony Draughts). Click a row to tick ✔ what you keep
  up (stored in `bdo.buffs`, counted in the ⬇ Export bundle); the summary shows `✔ N checked · X silver`.
  The 🔨 on a row closes the page and opens that buff's recipe in the crafting tab. `Esc` / `✕ close` leave it;
  HUD wheel now carries 5 segments at 72° (Craft 270° · Buffs 342° · Wiki 54° · Config 126° · Pin 198°).
- **🧬 Stack profile** (inside the 💪 Buffs page): tick buffs and the page groups them into the game's
  own stack slots — **Food / Meal**, **Elixir / Draught**, **Perfume**, **EXP scroll**, **Whale tendon**,
  **Mercenary**, **Extra** (from the ※ notes in the item text: *only the last food / draught / perfume used
  applies*, draughts and elixirs share one slot, 530% ↔ 555% scrolls conflict, whale tendon elixirs stack
  with everything). One ticked buff per slot = `all stack ✔`; two in the same slot = `⚠ conflict` with a
  `keep` button per buff to settle it. The header adds up the whole stack's Central Market cost.
  **💾 Save profile** stores the ticked set under a name (`bdo.bprofiles`), the chips above the list reload
  or ✕ delete it; `⌫ clear` unticks everything.
- **Sort by stats**: `↕ sort by stat…` lists all **63** effect stats parsed into `data/buffs.json`
  (`st: [{s,v,u}]`) — All AP · Extra AP Against Monsters · Combat EXP · Critical Hit · All Damage
  Reduction · Max HP · Movement Speed … — highest value first, buffs without the stat sink to the bottom,
  every row shows its value as a green `+N` badge, and **`only ⚡`** hides the buffs that lack it.
  Starts with **Max HP, Movement Speed, Max Stamina, All AP** (most common first).
- **Exact-type filter row**: pick a section that holds several game types and a second row appears under
- **⚔ PvE loadout — choose 1 buff per slot**: a picker per stack slot (Food · Elixir · Perfume · Scroll ·
  Whale · Mercenary · Extra) whose options are sorted by the **PvE score**, best on top (`Simple Cron
  Meal · ⚔ 128.3`, `Frenzy Draught of Corruption · ⚔ 129.4`, `Perfume of Envy · ⚔ 77.5`,
  `Combat & Skill EXP 555% Scroll (180 min) · ⚔ 127.7`, `Sturdy Whale Tendon Potion · ⚔ 13.5`,
  `Mercenary's Experience · ⚔ 97.2`, `Breath of All Creations · ⚔ 84`); picking one replaces the buff of
  that slot, so the checklist always holds **one per slot**. `⚔ auto-pick best` ticks the top scorer in
  every slot in one click (7 slots, `all stack ✔`, total silver in the header).
- **Verifying the score**: click any gold `⚔ N` badge (or hover it) and the maths opens right under the
  loadout pickers — every parsed stat of that buff with its weight and points, negatives included:
  `Frenzy Draught of Corruption — ⚔ 129.4` → `Extra AP Against Monsters +35 × 3 = 105`,
  `Critical Hit Extra Damage +10% × 1.5 = 15`, `All Accuracy +12 × 0.6 = 7.2`, `Max Stamina +200 × 0.03 = 6`,
  `HP Recovery on Hits +9 × 0.3 = 2.7`, `Weight Limit +100LT × 0.01 = 1`, `All Damage Reduction -15 × 0.5 = -7.5`
  — and a grey *not counted for PvE* line for the rest (`Knowledge Gain Chance +10%` …). The rows add up
  **exactly** to the score for all 230 buffs (tested). Weights (`PVE_W`): Extra AP Against Monsters ×3,
  Critical Hit ×4, Attack/Casting Speed ×2, Monster Damage Reduction Rate ×2, All AP ×1.2, Back / Down /
  Air / Special Attack Extra Damage ×1–1.5, Critical Hit Extra Damage ×1.5, All Accuracy ×0.6,
  All Evasion ×0.4, Max HP ×0.05, Max Stamina ×0.03, HP Recovery ×0.004 per HP, HP Recovery on Hits ×0.3,
  HP Recovery on Critical Hits ×0.2, Fixed Damage on Crit/Back hits ×0.4, MP/WP/SP Recovery ×0.002,
  Weight Limit ×0.01, Combat EXP ×0.15 / Skill EXP ×0.08; region AP (Kamasylvia/Edania) ×1; PvP-only lines
  (Extra AP Against Adventurers/Humans) and life-skill lines score 0.
- **📋 Tracked side panel**: the header button `📋 N` (N = ticked buffs) slides a panel in from the right
  of the buff page — every ticked buff grouped by stack slot (Food / Meal · Elixir / Draught · Perfume ·
  EXP scroll · Whale tendon · Mercenary · Extra), each row with its duration and price, a `✕` at the end
  to untick it, a slot marked `⚠ … — only the last used applies` when two buffs fight for it, and the
  footer totals (`8 buffs · 7 slots · ⚠ 1 conflict` / `all stack ✔` + total silver). `⧉` copies the list
  (`— Elixir / Draught —` header + `Name (20 min)` lines). `⚔ auto-pick best` opens the panel with your
  loadout; Esc closes the panel first, a second Esc closes the page. Open state in `bdo.bside`.
- **Readable dropdowns**: the loadout pickers are one column now (full `Name · ⚔ score` option text, 10.4 px,
  ~330 px wide), the sort-by-stat picker is 10.6 px and fills its row, and every `<select>` sets
  `color-scheme: dark` (light skin → light) with explicit `option` colours — the Windows popup used to come
  up as a white list with pale text.
- **The game's own stack notes (`sn`)**: `build_buffs.py` also reads the `※ … stacks …` lines of each item
  text (58 buffs have one). A conflicted slot now shows the sentence that explains it, in the profile and
  in the side panel — the four EXP scrolls share one slot, and the text says why:
  `530% (180 min)` → `※ However, the effects of this item do not stack with Combat & Skill EXP 530% Scroll
  (60 min) and [Event] 530 Times Sweet Cake.`; `555%` → `※ … Combat & Skill EXP 555% Scrolls do not stack
  with Combat & Skill EXP 530% Scrolls.` (they *do* stack with Combat/Skill EXP from food, elixirs and
  other buffs, which is why they are their own slot). Row tooltips carry the note too.
- **Stats are read cleanly**: `build_buffs.py` parses **71** distinct stats out of the effect text, no
  buff is left without one, and the flat lines the `+N` pattern cannot read are covered too — `Recover N
  HP on Hits` → HP Recovery on Hits, `Recover N HP` → HP Recovery, `Deal N Fixed Damage on Critical Hits`
  → Fixed Damage on Critical Hits, `Recover N MP/WP/SP`, `Mount HP/Stamina`, `Target's HP -N when struck`
  — with units normalised to `%/LT/sec` (no junk like `%·`).
  the icons with the exact types and their recipe counts — **Processing → All 3 005 · Heating 2 169 ·
  Grinding 352 · Drying 247 · Shaking 130 · Chopping 54 · Guild Processing 42 · Filtering 11**;
  **Cooking → Cooking / Simple Cooking**; **Alchemy → Alchemy / Simple Alchemy**; **Imperial → Imperial
  Cuisine / Imperial Alchemy**. Click a type to filter to it (the meta line reads `Processing · Heating`),
  click **All** to widen back to the whole section; changing section resets the type. Single-type sections
  (Manufacture) and the views (Tracked · Favorites · My materials · Events) show no type row.
- **🎒 My materials → what can I craft?**: add the materials you own (name search with suggestions + how many),
  and the overlay scans every recipe:
  - **✅ You can craft now (N)** — each row shows the recipe, its short type badge and **×N crafts** you can run
    with what you hold (min over the materials, same-name mats summed up, replacement families from
    `data/matsubs.json` counted — owning Wheat Flour also covers Corn Flour).
  - **⚠ Missing only 1 material** — recipes where you already hold every other material *and* part of the
    short one; the row names what is missing (`Corn Flour ×3`). Recipes where you own none of a material — and
    `[Event]` craftables — are left out of this list.
  - Click a result → it opens that recipe in the normal **All** view.
  - The list is kept in `localStorage` (`bdo.pantry`) and travels with ⬇ Export / ⬆ Import data.
  - **📷 Scan storage**: instead of typing, OCR your in-game storage / inventory list — the modal grabs the
    BDO window, you drag a box around the item list and the scanner reads **item name + amount** out of the
    screenshot (Windows built-in OCR, `assets/ocr.ps1 -Boxes`). Names and quantities are paired by their
    **bounding boxes** (the amount column often lands in separate OCR lines), known items are matched against
    the recipe database (OCR typos tolerated, replacement families included), unknown lines are listed but
    never added. `✓ Save area` remembers the window + box (`bdo.pcap`) so the next **📷 Scan storage** opens,
    grabs and scans in one go; `＋ Add N to pantry` sets each quantity to the scanned amount and recomputes
    the craft list.
- **Short badges**: the recipe type and skill level badges are abbreviated so the title keeps the room —
  `Alchemy` → `Alch`, `Imperial Cuisine` → `Imp.Cuis`, `Heating` → `Heat`,
  `Manufacture` → `Manuf`, `Apprentice 1` → `Appr.1`, `Professional 10` → `Prof.10` (Guru stays `Guru 1`).
  **`Simple Alchemy` and `Simple Cooking` are kept spelled out.**
  Hovering a badge shows the full name (`Alchemy`, `Required level: Apprentice 1`). The data itself is untouched — filters and search still use the full type names.
- **⇢ Used in** (reverse lookup): every card has a small **arrow icon** next to the item name (count badge in its corner) that lists the recipes
  consuming that product (type badge · recipe · ×qty, click a row to search it). Every ingredient row
  gets the same small **arrow icon + count** (next to the gold `+N`) that opens the same list for that material.
- **ⓘ Description icon**: a small info icon sits next to every item name (card title or ingredient); clicking it shows a popup with
  its BDOCodex description (dotted underline = description available). Texts live in
  `data/descriptions.json` (5,200 items, built by `build_descriptions.py`).
- **Favorites**: the ☆ on each card toggles to ★ and is saved (`localStorage`); the
  **★ Favorites** icon shows only your starred items.
- **BDOCodex links**: `↗` beside a recipe name opens its recipe page; `↗` at the end of every
  ingredient row opens that item's page (drops / nodes / vendors — *where to find*). Opens in
  your default browser, never inside the overlay.
- **Recipe card**: output, type, skill level, EXP, materials with quantities, weight,
  and **alternatives** (`or: …` — click `+N more` to expand).
- **Craft × (batch size)**: every card has a `Craft ×` row — `−` / `+`, a number box, and 1/10/100
  presets. The whole recipe rescales to that many crafts: material quantities on the card, the
  **＋ Track materials ×N** button (what it adds to the tracker), the variant "other ways" recipes,
  and the craft tree. The craft count is remembered per recipe in `localStorage` (`bdo.craftn`) and
  the right-hand label shows what the batch yields (e.g. `10 crafts → 10 × 1~4 Tin Ingot`).
  **The "other ways" follow the card's ×N too** — expand `＋ N other ways to make this` at `Craft ×10` and
  each alternate recipe lists its ×10 ingredients (`100 [Event] Cacao Powder · 20 Mineral Water · 10 Sugar`,
  never one craft's list), and its **＋ Track this way ×10** button adds that batch.
- **📌 Track a single material (not the whole recipe)**: every material row — on cards, in the
  "other ways" blocks and inside the craft tree — ends with a small **📌 chip**. Click it and only that
  material goes to the tracker, as its own group with a `📌 material` badge and the amount the recipe needs
  there (`Coal ×5` on Steel; pressing 📌 again adds up to ×10 instead of duplicating the row). The group
  behaves like any other: tick it, edit the amount, delete it, and in **⛏ Base materials** mode a single
  tracked material expands on its own too (Melted Iron Shard ×5 → Iron Ore ×25). Stored in the normal
  `bdo.tracker` under `mat:<itemId>` / `mat:n:<name>` with `single: true`.
- **One card per item.** Recipes that produce the same product are merged into a single card
  (6,896 recipes → 2,180 items). Duplicate rows were removed (see *Duplicates* below); the primary way is shown; `＋ N other ways to make this ▾` expands
  the variant recipes inline (each with its own type/level/EXP, materials, `+` craft tree and
  `＋ Track this way` button). The list header reads `N items · M recipes`.
- **Crafting tree (`+` on craftable ingredients)**: any material that is itself the output of
  another recipe gets a `+` (with the number of ways) — click to expand "How to make X" inline,
  recursively up to 3 levels. Overflowing recipes collapse behind **Show all N recipes** (capped at 200).
  Items with no real recipe (dismantle/grinding rows, self-loop recipes like Memory Fragment)
  get no `+`. **When a craft ×N is set, the tree is need-aware**: the panel title reads
  `need N` and each sub-recipe shows `need N → ×M crafts` with its own materials scaled by M
  (`ceil(need / yield)` — range yields use their lowest value, so you're never short; a range yield now
  prints the honest span, e.g. `need 30 → ×8–30 crafts` for a `1~4` recipe).
  **Each expanded sub-recipe also lists the ⛏ base materials for ONE craft** — raw gatherables, fully
  expanded and summed (`⛏ Base for 1 craft: 4 Bear Blood · 4 Dwarf Mushroom · 3 Bottle of River Water ·
  1 Ash Sap` for Elixir of Fury — Purified Water already walked down to its Bottle of River Water). Long
  lists show the top 8 and `+N more`, the rest in the tooltip.
  **Gear dismantles are not a crafting route.** BDOCodex files "heat a sword → Trace of Nature /
  Melted Iron Shard / Pure Crystal" and "grind a boss weapon → Concentrated Boss's Aura" as normal
  recipes, which used to make base lists ask for a *Ain Longsword ×194* when tracking, say,
  `[Party] Harmony Draught - Edania`. `salvageOnly()` now flags an item whose every producer is such
  a dismantle (single ingredient ×1, Heating / Grinding / Simple Alchemy, ingredient is raw gear or
  itself only dismantled); those rows are skipped by the base expansion (Trace of Nature and friends
  stay **base materials**, 970 Trace for a ×1 Edania — nothing else changes: Steel is still
  25 Iron Ore + 5 Coal) and hidden from the `How to make` list, which then reads
  `0 recipes · 404 gear dismantles hidden` with a `⛏ Not craftable — this is a base material` note.
  Melted Iron Shard therefore shows its one real recipe (5 Iron Ore) instead of 346 dismantles.
- **✎ Edit materials**: every card and every variant recipe has an **✎ Edit** button. It opens an
  inline editor over the material list — change a material's name or quantity, `✕` a row,
  `＋ Add material` for a new one, then **✓ Save** (Enter saves, Esc cancels). Your version replaces
  the BDOCodex list for that recipe: it shows on the card/way, in the `+` craft tree, in search
  (edited material names are searchable), and in the tracker when you track it. Edited recipes
  carry a small `✎ EDITED` tag and offer **↺ Reset to default** in the editor. Saved in
  `localStorage` (`bdo.edits`).
- **📦 Tracked** (inside the **🔍 Recipes** tab — the `📦` Tracked icon next to *All*, with a count
  badge) lists every tracked item (recipe) as its own group with a type badge and its
  materials underneath: tick items off while gathering, **edit the amount** inline (press Enter;
  `0` removes the material), or delete a whole item group. Everything persists between sessions
  (localStorage). Typing in the search box (or pressing `/`) jumps back to the normal recipe results.
  **Tracker tools** (same view, both Direct and Base modes):
  - **filter box** — narrows the list to materials / items matching what you type (the summary line
    keeps counting everything);
  - **✓ hide** — hides the rows you already ticked, so only what is still missing stays on screen
    (remembered in `bdo.trkhide`); with everything ticked it says *✔ Everything ticked*;
  - **📋 copy** — puts what is still missing on the clipboard as a plain list (`Coal × 5` per line);
  - **per-group progress** — each item header has a caret to **collapse / expand** it (saved in
    `bdo.trkcoll`), a `done/total` count with a mini progress bar under the header, and a **✓** button
    that ticks — or unticks — every material of that item at once.
- **⛏ Base materials** (the **📦 Direct / ⛏ Base materials** switch at the top of the Tracked view):
  every tracked recipe is expanded all the way down to the **raw gatherable materials**, with the amounts
  scaled per craft — track *Steel* (5 Melted Iron Shard + 5 Coal) and the base tab lists **Iron Ore ×25** +
  **Coal ×5**, not the shard. Intermediate items are followed through their normal recipe (first recipe in
  data order, same one the card's "How to make" shows first; `[Event]` recipes and `X → X` conversions are
  skipped, max depth 8), same-name ingredients from different tracked recipes are summed, each base row has
  its own tick (saved in `tracker.base`, so it travels with ⬇ Export / ⬆ Import), and the progress bar /
  % follow the base list while it is open. The chosen tab is remembered (`bdo.trkmode`).

The panel has one tab for now: **🔍 Recipes** (section icons: ▦ All · 📦 Tracked · ★ Favorites · 🍳 Cooking · … · 🎉 Events).
The **⛏ Grind** tab (loot tracker) is hidden for now — see the Grind tracker section.
- Window position, size and opacity persist in
  `%APPDATA%\bdo-crafting-overlay\overlay-settings.json`.

### Duplicates removed
BDOCodex listed the same recipe several times — the real row (with its substitute list and `1~4` output
range) plus one copy per substitute material (Wheat Flour instead of Corn Flour, Mineral Water instead of
Purified Water, Rhino Hide instead of Ox Hide …), and some plain repeats. They showed up as extra
"other ways" on the same card. **`dedupe_recipes.py`** collapses them: it builds the substitution
families from the recipes' own `sub` lists, keys a recipe by name + `[(family, qty) …]`, keeps the
richest copy (most substitutes, widest output range, never a `Simple …` copy over the real one), merges
the dropped copies' substitute lists into it, and only merges copies whose result overlaps (`1` vs `1~4`
yes, `25` vs `165` no — those stay separate). **7,978 → 6,896 recipes** (306 groups, 1,082 rows removed:
Simple Alchemy 558 · Heating 224 · Grinding 117 · Cooking 77 · Guild Processing 41 · Drying 20 · Simple
Cooking 17 · Manufacture 15 · Alchemy 13). Examples: Oatmeal 2→1, Honeycomb Cookie 7→4, Beer 3→2,
[Guild] Parchment 5→2. `build_data.py` runs it automatically after scraping.

### 📈 Price modal, 🖼 item icons, item tooltips (arsha.io + api.blackdesertmarket.com)

- **📈 90-day price + order book**: click the 📈 on a recipe card (next to ↗) or the 📈 on a buff row. The
  modal shows the item icon, name, `Last / Sold at / Min / Max / Base / Stock`, an SVG line chart of the
  last **90 days** (`GetMarketPriceInfo` → `{history:{epochMs:price}}`, min/max + date labels), the
  **order book** (`GetBiddingInfoList` → `{orders:[{price,sellers,buyers}]}`) as seller (red) / buyer
  (green) bars with the head-count, and the description + weight + category + base price
  (`api.blackdesertmarket.com/item/{id}/0/tooltip`). Esc / ✕ / clicking the backdrop closes it. New IPC:
  `market:history` (6 h cache) and `market:orders` (10 min cache), both arsha.io with the same region as
  the prices (`settings.marketRegion`, default `na`).
- **🖼 Item icons**: recipe cards (24 px), every material row (15 px) and every buff row (18 px) get the
  real item icon — `<img class="iico" data-ico="<itemId>">` filled by `item:icons` (main fetches
  `api.blackdesertmarket.com/item/{id}/icon`, caches the PNG in `userData/icons/<id>.png`, 6 parallel
  requests per batch). Lazy: a MutationObserver finds new icons and an IntersectionObserver only asks for
  the ones that scroll into view (24 per call), so a 230-row buff list never fires 230 requests at once.
- **Item tooltip on hover**: hover any icon → the `#tip` card with the item's name, category, weight,
  description and base price (`item:tooltip`, cached per item in memory). The ⓘ button still shows the
  local BDOCodex text.

## Data

`data/recipes.json` — 6,896 recipes scraped live from BDOCodex (7,978 before the duplicate clean-up):

| Type | Count |
|---|---|
| Heating | 2,398 |
| Simple Alchemy | 1,937 |
| Manufacture | 857 |
| Imperial Cuisine | 812 |
| Grinding | 472 |
| Cooking | 321 |
| Imperial Alchemy | 290 |
| Drying | 267 |
| Alchemy | 209 |
| Shaking | 137 |
| Simple Cooking | 130 |
| Guild Processing | 83 |
| Chopping | 54 |
| Filtering | 11 |

**Refresh after a game patch:**

```
python build_data.py --fetch     # re-scrapes bdocodex into data/recipes.json
```

then press `Ctrl+Shift+R` in the overlay.

## Files

| File | Role |
|---|---|
| `main.js` | Electron main: transparent always-on-top window, hover click-through, hotkeys, settings |
| `preload.js` | Safe bridge (`window.overlay`) |
| `index.html` | The whole UI (search, filters, recipe cards, material editor, tracker) |
| `data/recipes.json` | Recipe database (3.1 MB, duplicates removed) |
| `data/dupes_removed.json` | Report of the 1,082 duplicate rows removed (name, type, id) |
| `data/descriptions.json` | Item descriptions for the ⓘ popup (item id → text) |
| `data/grinditems.json` | Grind-drop catalog with market prices: item id → `[name, grade, buy, sell]` (8,379 items) |
| `build_data.py` | Rebuilds the DB from bdocodex (raw cache in `data/raw/`; handles the site's JS-cookie bot check) |
| `build_descriptions.py` | Fetches item descriptions from BDOCodex item pages (resumable, ~5,200 items) |
| `build_prices.py` | Fetches Buy/Sell market prices from BDOCodex item pages into `data/grinditems.json` (resumable) |
| `make_release.py` | Builds a patch release: app zip + `update.json` (sha256) in `dist/release/` |
| `test_overlay.js` | Self-test: 113 checks — run `electron test_overlay.js` |
| `dist/BDO-Self-Compagnon-portable.zip` | Ready-to-copy bundle for another PC (143 MB) |
| `dist/BDO-Self-Compagnon-<version>.exe` | Single-file portable app — double-click to run (95 MB) |
| `dist/release/` | Current release zip + manifest for online updates |
| `update-source.json` *(optional)* | `{ "manifest": "https://…/update.json" }` — online update source |
| `update.json` *(optional)* | `{ "version": "...", "zip": "..." }` — tells **⟳ Update** a newer release is here |


## ⛏ Grind tracker (paused for now)

> **Hidden for now** — the ⛏ Grind tab and the radial wheel's Loot slot are removed from the UI. The code,
> `data/grinditems.json` and this guide stay in place so it can be switched back on later.

Garmoth-style grind session tracker (when enabled).
- **▶ Start / Pause** runs a timer; silver totals and **silver / h** update live.
- **Add a drop** — type in the search box; suggestions show the market price (from `data/grinditems.json`, built by `build_prices.py`); click to add.
- Each row: **★** marks the trash-loot item (drives **trash / h**), **− / qty / +** adjust the count, clicking the **value** edits that item's price, **✕** removes it.
- **💾 Save session** pushes a summary (spot, time, silver, silver/h) to the history list; **↺ New session** resets.
- Session autosaves in `localStorage` (`bdo.grind`), history in `bdo.grind.hist`.

### 📷 Chat capture (read loot straight from the game chat)

Press the **📷** button in the Grind header to open the capture modal:
1. Pick the game window in the dropdown (the BDO window is pre-selected when found; `Tout l'écran` = the whole screen works too).
2. **📸 Grab** — takes a screenshot of that window; drag a box around the chat box (a bottom-left default box is pre-placed).
3. **🔍 Test OCR** — shows what Windows' built-in OCR read and which drops it recognises, without adding anything.
4. **✓ Save area** — stores the window + region (fractions, so it survives resolution changes) in `bdo.grind` → `cap`.
5. **▶ Read chat** — polls every 2.5 s, OCRs only the saved box, and adds only the **new** lines appended at the bottom of the chat.

How lines are matched: a line must contain a loot verb (`obtain`, `got`, `acquired`, `received`, `loot`, `obtenu`, `reçu`, `acquis`, `gagné`, …) **and** an item name from `data/grinditems.json`. Names are compared with spaces/punctuation stripped, so OCR quirks like `Caph ras Stone` still match; a trailing `x3` / `3x` sets the quantity. Once a drop is added its price is pulled from the live Central Market.

Technical: `desktopCapturer` (Electron) grabs the window, `nativeImage` crops + upscales the box, Windows OCR (`Windows.Media.Ocr` via `assets/ocr.ps1`, copied to `%APPDATA%/bdo-crafting-overlay/ocr.ps1` because powershell can't read inside `app.asar`) returns the text lines. No extra install, no cloud OCR. The live toggle state is remembered (`bdo.grind` → `capOn`).
