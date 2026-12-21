# Agent Guidelines

Dynamic Widget is a standalone Obsidian plugin. It was extracted from the
`joshmedeski/obsidian-dynamic` monorepo — there is no workspace, no `catalog:`
protocol, and no shared build package. Everything this repo needs is in this repo.

## Commands

| Script | What it does |
|---|---|
| `npm install` | Installs all deps. Use `npm ci` for reproducible installs (CI does). |
| `npm run dev` | Vite in watch mode. Writes `build/` with inline sourcemaps, no minification, no type-check. |
| `npm run check` | `tsc -noEmit -skipLibCheck` type-checks the TypeScript sources. No emit. |
| `npm run dev:web` | Same, for the WebXR galaxy page (`vite.web.config.ts` → `build/galaxy.js`). Run alongside `dev` when touching the galaxy. |
| `npm run dev:records` | Same, for the WebXR record room page (`WEB_ENTRY=records` → `build/records.js`). |
| `npm run dev:videos` | Same, for the WebXR video store page (`WEB_ENTRY=videos` → `build/videos.js`). |
| `npm run dev:library` | Same, for the WebXR library page (`WEB_ENTRY=library` → `build/library.js`). |
| `npm run dev:city` | Same, for the WebXR area city page (`WEB_ENTRY=city` → `build/city.js`). |
| `npm run dev:area-library` | Same, for the WebXR area library page (`WEB_ENTRY=area-library` → `build/area-library.js`). |
| `npm run build` | `npm run check`, then minified production bundles of the plugin, the galaxy, record room and video store pages. This is the gate before committing. |
| `npm test` | Runs `scripts/check-area-graph.ts`, `scripts/check-area-galaxy.ts`, `scripts/check-month-grid.ts`, `scripts/check-nutiliti-work.ts`, `scripts/check-record-room.ts`, `scripts/check-video-store.ts`, `scripts/check-library.ts`, `scripts/check-area-city.ts`, `scripts/check-area-library.ts` and `scripts/check-first-person.ts`, assert-based checks of the area graph, galaxy, record room and video store layouts, calendar month grid and first-person movement. |

- `node_modules/` is gitignored; `package-lock.json` **is** committed.
- `"private": true` — there is no `npm publish`. Obsidian's plugin loader is the only consumer.
- Run `npm run build` before committing (it includes `npm run check`). CI runs the same chain.
- `npm test` checks layout math only. Anything visual gets verified in the running Obsidian — see below.

## Verify visual changes yourself

Never say a visual change is done from reading code. You can see Obsidian; look at it before reporting back.

1. Reload: `obsidian plugin:reload id=obsidian-dynamic-widget` (the `dev` watcher must be running, or run `npm run build` first).
2. Open the affected view: `obsidian command id=obsidian-dynamic-widget:<command>` (`obsidian commands | grep dynamic-widget` lists them, e.g. `open-record-room-view`, `open-area-galaxy-view`).
3. Screenshot: `obsidian dev:screenshot path=/tmp/dw-verify/<name>.png`, then Read the image. For rooms and the galaxy, also read the generated start-pose shot in `build/.cache/shots/<view>.jpg` (refreshed on every reload, or run `regenerate-room-screenshots`).
4. Check `obsidian dev:errors` and `obsidian dev:console` for anything new.
5. If something is clipped, overlapping, off-colour, mis-positioned, or erroring, fix it and repeat. Only hand back once the screenshot matches what was asked for.
6. Report with the screenshot paths so I can open the same images, plus anything you couldn't verify from a screenshot (motion, VR, gamepad).

When I paste a screenshot with little or no text, reproduce it the same way before guessing at a fix.

## Layout

```
public/manifest.json   Plugin metadata. The source of truth for `version`.
public/styles.css      Plugin CSS. Copied verbatim into build/.
src/main.ts            Plugin entry point (default-exported Plugin subclass).
vite.config.ts         Self-contained build config. No shared package.
version-bump.mjs       Bumps public/manifest.json + versions.json together.
build/                 Symlink into the vault. Generated. Never commit, never edit.
```

Anything in `public/` is copied to `build/` on every build by
`vite-plugin-static-copy`. That is how `manifest.json` and `styles.css` reach the
vault — do not write them into `build/` by hand.

## The build symlink

`build/` is a **symlink to the plugin folder inside the vault**:

```
build -> /Users/joshmedeski/c/second-brain/.obsidian/plugins/obsidian-dynamic-widget
```

Vite writes directly into the vault, so a rebuild is immediately live in Obsidian.
Two consequences that matter:

- **`emptyOutDir` is `false` and must stay false.** That directory also holds
  Obsidian's own `data.json` (your plugin settings) and the `.hotreload` marker.
  Emptying it wipes real user data.
- **Never commit `build/`.** It is gitignored. The three shipped artifacts
  (`main.js`, `manifest.json`, `styles.css`) are attached to GitHub releases by CI.

If the symlink is missing (fresh clone), recreate it — see `CONTRIBUTING.md`.

## Rooms start at the door

Every room has a door in the wall at +z, and every room's start pose
(`EYE`/`store.eye`) stands just inside it. `startLook` aims it 45° from
straight in (−z) toward the side of the room away from the door, so you see
the far corner and both walls that meet there. The Obsidian view, the non-VR
page and the screenshots use that pose; the headset's `standAtEye` turns the
room by `startYaw` so your real forward lines up with it.

## First person

`src/first-person.ts` is the one place first-person movement lives, for the
four walkable rooms (record room, video store, library, area library); the
galaxy and city aren't first-person and don't use it.

- `walker` walks the camera (or, in the headset, `stepRoot` moves the room
  past you) inside `Bounds`, sliding along `solid` obstacles. Keys and a
  stick add together; a stick walks at its tilt up to `WALK_SPEED`.
- `gamepad()` reads one frame of input as a `Pad`, with a `DEADZONE` and
  edge-triggered buttons. Outside VR it reads `navigator.getGamepads()`
  (standard mapping); in the headset, the session's `xr-standard` inputs.
- `headset()` owns everything a room's WebXR page shares: standing you at
  the door on session start (`startYaw`), the controller/hand rays, the
  pinch gestures (drag turns, two hands walk, a drag flips while browsing
  along `flip.axis`, `scroll` for the record room's note panel), and the
  sticks. A room page passes its callbacks and calls `update(dt)` each frame.

Bindings, the same in every room:

| Input | Walking | Browsing an item |
|---|---|---|
| Left stick | walk, head-relative | flick ← → (or ↑ ↓) steps (`FLICK`) |
| Right stick | smooth turn (`TURN_SPEED`) in the headset; look around (`LOOK_SPEED`, pitch to `MAX_PITCH`) on a flat screen | — |
| Trigger / pinch | select | select, again to open |
| A (right) / gamepad A | select along the right ray, or the screen centre | open |
| B / Y / gamepad B | — (area library: back to the overview) | put it back |
| Gamepad LB/RB, d-pad ← → | — | step |

In Obsidian a gamepad only drives the view that has focus.

## Close-up

When a record, case or book is browsed (pulled out, held or lifted), `closeUp`
in `src/record-room-scene.ts` lights it: its cover material's colour goes
black and the cover becomes its emissive map, so it shows at true colour
whatever the room's lighting. After `DETAIL_DELAY_MS` on the same item it
loads the original image (`loadCover(path, true)`: the vault file in
Obsidian, `<room>/cover?path=…&full=1` on the web) into a `DETAIL_PX` texture,
dropped again when you move on. In the video store the cover material is
shared, so the counter CRT showing the same title lights with it.

## Area suggestions

Notes with no `areas:` frontmatter render a **Suggested Areas** section in the
sidebar widget. Classification runs in-process:

```
src/classify/types.ts     Candidate, Subject, Choice, Decision, Strategy
src/classify/keyword.ts   KeywordStrategy — TF-IDF with a title-position boost
src/classify/engine.ts    decide() (threshold + top-k) and ancestors()
src/area-suggestion.ts    Obsidian adapter: metadataCache in, AreaSuggestion out
```

`src/classify/` imports **nothing** — no `obsidian`, no `node:`. Keep it that
way: that is what makes it runnable on mobile and testable outside Obsidian.
Everything Obsidian-shaped lives in `src/area-suggestion.ts`. The widget only
renders the result through `noteRow` in `src/note-row.ts` (cover art or icon
gutter + title + meta line), the one row renderer every note list uses. `updateContent` calls
`renderMedia` before `renderOpenTabs`, so cover art sits above the Tabs section
for every note type (Home excluded), and `renderAreaSuggestions` ahead of the
type switch — do not put `renderMedia` back inside the per-type renderers. Consequences:

- **No external dependency.** The classifier was ported from the `vault-areas`
  Python package in `~/c/decision-engine`; that repo is no longer required, or
  read, at runtime. The port is exact — verified against the Python engine over
  the 400-note gold set, identical ranking and rationale on every note, max
  score delta 2.2e-16.
- **Day and area notes are excluded.** `updateContent` skips the section when
  `determineActiveFileType` says `"day"` or `"area"` — a journal page never gets filed
  under an area, so a suggestion there is only noise.
- **The section is hidden whenever the note has a non-empty `areas:` prop**
  (`hasAreas`), cached result or not — applying an area from the list removes
  the section. `areas: []` counts as *no* areas, so the section still shows.
- The classifier runs **only when the button is clicked**, never on note open.
- **Clicking a row files the note under that area** via `processFrontMatter`;
  it does not navigate to the area note. Rows for areas already in the
  frontmatter are inert and carry a ✓.
- The score is colour-coded by confidence, and the bands are measured rather
  than chosen: `evals/calibrate.py` in the decision-engine repo buckets every
  prediction over the gold set by score and reports how often it was right.
  Under 0.75 was right 19% of the time, 0.75–1.50 37%, 1.50+ 53%, which is
  where `CONFIDENCE_MEDIUM` and `CONFIDENCE_HIGH` come from. The bands are
  still valid — the port reproduces the Python scores exactly — but they are
  only valid for `KeywordStrategy`. Re-measure before changing either number,
  or after changing the strategy.
- The cache is keyed by **path alone, not `path:mtime`**. Applying an area
  rewrites frontmatter and bumps mtime, which would otherwise discard the very
  list the user is working through.
- Results are cached per `path:mtime` for the life of the view, so switching
  notes and back doesn't re-run it; editing the note invalidates the entry.
- `AreaSuggestion` keeps its snake_case `existing_areas` field and `note` now
  holds a **vault-relative** path (the Python CLI emitted an absolute one).
- `loadAreas` reads `Areas/*.md` one level deep, via `metadataCache` rather
  than a hand-rolled YAML parser, so real frontmatter rules apply.

## Area graph

**Open Area Graph** nests every area inside its parent (first `areas:` entry,
any depth) and makes each level a Venn diagram. A parent is a dashed container;
it gets extra room equal in area to its own notes, so the space its children
leave empty stands for the notes filed directly under it. Leaf circles have
area proportional to note count. Siblings whose subtrees share at least
`MIN_SHARED_FOR_OVERLAP` notes overlap, the lens covering the same fraction of
the smaller circle as the shared notes are of its subtree, and the lens is
hoverable with the count. Colours come from each area's own or nearest
ancestor's `color`.

The layout in `src/area-graph.ts` (no `obsidian` import, checked by `npm test`)
runs bottom-up: lay out each parent's children with `d3-force`, wrap them in a
tight enclosing circle, repeat one level up. Two rules keep it honest, and both
cost overlap depth on purpose: a pair never overlaps deeper than its shared
notes earn, and two overlapping containers are pushed apart until nothing
*inside* them touches, so only parent outlines ever cross. Leaf circles overlap
only when they are siblings that share notes.

Labels are sized in screen pixels and hidden unless they fit inside their
circle; scroll zooms (around the cursor), drag pans, double-click resets, and
labels reappear as circles grow. Hovering a circle still highlights every area
it shares any note with, since cross-branch sharing between leaves only shows
as overlapping containers. Private notes, private areas, and every area under a
private ancestor are left out, whatever the private-mode toggle says. The
layout is computed once when the view opens; it does not follow edits.

## Area galaxy

**Open Area Galaxy** (`src/area-galaxy-view.ts`) draws every note, private
ones included, as a star in 3D with `three`. Positions come from `src/area-galaxy.ts` (no
`obsidian` import, checked by `npm test`), not a force simulation, and are
fully seeded, so the galaxy is the same every load. It is a flocculent spiral
disc, thicker in the bulge (`BULGE_THICKNESS`) and gently warped (`WARP`), not
flat:

- **The core is the North Star.** `Brain/North Star.md` sits at the origin,
  drawn large (`NORTH_STAR_SIZE`) inside a warm additive glow
  (`CORE_GLOW_CORES` × the brain core, in the scene), and the rest of `Brain/`
  is the flattened bulge around it.
- **One arm per live top-level area.** Arms go clockwise (seen from above)
  around the disc in frontmatter `priority` order (no priority last, by name, so synthetic Days comes last),
  each in a wedge sized by `√notes` (Days gets the average area arm's wedge), filling `ARM_FILL`
  of it with a seeded drift (`ARM_DRIFT`), and wound outward as a log spiral
  (`ARM_TWIST`). `Cluster.angle` is an area's lane angle at the inner edge.
- **Sub-areas are strands inside their parent's arm.** A parent's lane is
  split by `√notes` among its children (alternating either side, `LANE_FILL`
  leaving dark gaps) with the parent's own notes down the middle.
  A strand star's height scatter is capped at the strand's own width there
  (`STRAND_DEPTH`) and it gets matching in-and-out scatter, reflected back at
  the disc's inner and outer edges, so a narrow strand near the tall bulge is
  a blob, not a vertical column, and notes with equal rank spread out.
- **Distance from the core is gravity.** Within each arm, the most linked
  notes sink toward the North Star and barely linked ones trail out to the
  tip: notes are ranked by backlinks, then word count, then a path hash (so
  ties never stack), and a note's rank within its arm (`Star.rank`, 0 at the
  core end, 1 at the tip) maps to radius by area (`√`), so every arm runs the
  full length and the disc has an even density; the core stays clear out to
  `CORE_GAP` brain cores. People (`Relationships/`) are the most linked notes,
  so they don't use gravity, or they'd pile up around the North Star: within
  each arm they rank separately, by the vault's `met_on:` frontmatter date (`parseMet`
  takes `2015`, `2015-06` or `2015-06-12`; most recently met nearest the
  core, longest friendships at the tip) or, without one, at an even seeded
  spread. Each group (notes, met people, other people, days) spans the arm on
  its own, so they interleave. Creation dates aren't used at all: file `ctime`
  resets whenever a tool rewrites a note, so it can't be trusted. All of this
  is in-memory metadata, sorted once when the galaxy opens.
- **Days is an arm too**, but it isn't split angularly: its synthetic year and
  month areas (`yearOf`/`monthOf`, others `Undated`) share the Days lane. The
  Days arm ranks by the `YYYY-MM-DD` in each filename instead of gravity,
  newest by the core, undated at the tip, so each month is a knot at its own
  time along the arm. Year labels show once you click
  Days, month labels (`clusterLabel` turns `2025-03` into "March") once you
  click a year. A day in a month that didn't exist at load (`starFor`) joins
  its year.
- **Multi-area notes** sit in their first live area's strand. For every other
  area on a different branch (same-root areas skipped) the layout adds a
  `Bridge`: an arc around the disc at the note's distance, ending in that
  area's lane (`Bridge.area`). Bridges are drawn (`BRIDGE_OPACITY`) only while
  an area is focused, and only those touching its subtree, or while one
  collision is focused, and only that pair's, so the overview stays clean.
- Archived areas (`Archives/*.md` with `type: area`) are dim, grey and still.
  An archived child of a live area keeps its strand; archived roots and their
  notes drift in the outer halo (`HALO_GAP`, never labelled). A note sits with
  its live areas if it has any. Every area-less note is scattered, grey and
  dim, in the same halo; the **Archived** button hides all of these. A note
  counts as area-less when none of its `areas:` names a known area.

The disc spins rigidly about its own axis (`SWIRL_SPEED`, the shader swirl);
differential rotation would wind the arms up within minutes. Nothing else
rotates: no camera auto-orbit on desktop, no room-axis spin in the headset.
The spin pauses while an area is focused or isolated, so it can't drift out
from under you, and resumes at Home; label anchors and focus flights use
`anchor()`, which applies the same swirl. Both shells open at an
isometric bearing (`ISO_AZIMUTH` in the scene). The Obsidian camera sits a
little higher (`HOME_ELEVATION`, 42°). `fitHome` (via `homePose` in the scene, shared with the screenshot) projects the disc's rim
(`FIT_RADIUS`) from there and iterates the distance and aim point until the
rim fills the pane edge to edge (`FIT_EDGE`) with its far edge just under the
button bar (`FIT_TOP_ROOM`); perspective makes the near half bigger, so the
aim sits toward the viewer and any spare height falls at the bottom. It
refits on resize; the
headset tips the disc toward you by `ISO_ELEVATION`. The spin's
clock starts at `noonSwirl()`, the rotation that puts priority 1's arm-tip
label at twelve o'clock (the far side from that bearing), so the arms read
clockwise like a clock face; entering VR resets it there too.

On top of the layout:

- **Label colours** are lifted to at least OKLCH lightness 0.78 (the Home
  area badges' dark-mode rule) in both themes, because the galaxy always
  draws on its dark sky: CSS relative colour on desktop (`--label-color`,
  also the focused pill), `readableOnSky`/`liftLightness` for the headset's
  canvas labels.
- **Staggered labels**: labels fade in one at a time (each over ~700 ms:
  the label CSS transition on desktop, `LABEL_FADE_SECONDS` in the headset),
  `LABEL_STAGGER_MS` apart: top-level ones in priority (arm) order once the grow-in ends, a
  parent's children in size order when you drill into it. Desktop labels hide
  with opacity, not `display`, so they can fade.
- **Labels at the tips**: a top-level area's label sits just past its arm's
  outer end (`Cluster.label`, `labelAnchor`), so the centre stays readable;
  sub-area labels stay on their strand. Flights still use `anchor()`.
- **Grow-in**: the intro no longer scales the galaxy; each star appears when
  the intro clock passes its `rank` (`INTRO_SECONDS`, `REVEAL_SPAN`), so the
  galaxy builds from its hubs outward. It plays when the Obsidian view opens and on
  entering VR (`replayIntro`); the web page itself loads with the galaxy
  already in place.
- **Recent edits glow**: a star modified in the last few days (`stat.mtime`,
  `RECENT_DAYS`) is bigger, brighter and twinkles faster, wherever it sits.
- **Per-star variety**: every note star gets a fixed, seeded shift of its
  area colour in sRGB HSL (`HUE_JITTER`, `SATURATION_JITTER`,
  `LIGHTNESS_JITTER`; three's default linear HSL makes shifts look uneven),
  its own base brightness (`BRIGHTNESS_JITTER`, from its phase, independent
  of twinkle) and drawn size (`SIZE_JITTER`; picking still uses the layout
  size), so an arm is many related greens rather than one. `LIGHTEN` (0.3)
  and the white-hot point centre (`HOT_CORE`) are kept low, because tiny
  points show mostly their centre and whitening it hides the colour.
- **Warm core, cool rim**: note colours are tinted toward `WARM` near the
  core end of an arm and `COOL` at the tip (`TINT`, by rank), over their area
  colour.
- **Dust lanes** (`Galaxy.dust`): dark, darkening noise quads from the clouds
  atlas laid along the gaps between arms (`DUST_PER_GAP`, `DUST_OPACITY`),
  hidden while isolating.
- **Find** (desktop): the search box in the button bar lists every note
  (native `datalist`); choosing one focuses its area, flies to the star and
  spotlights it with a pinned title. Esc in the box clears it. While the box
  has focus the view's single-key shortcuts are ignored.

In the headset, labels behind the galaxy's centre dim toward
`LABEL_FAR_OPACITY` rather than fading out, so the rim labels at the back stay
readable while near ones still stand out.

Star size comes from backlinks and word count (`file.stat.size / 6`, so no
file reads are needed), softened past `SIZE_KNEE` (`SIZE_SOFTEN`) so the most
linked notes level off; with their orbit room even the heaviest person stays
under half the North Star (checked by `npm test`). People (`Relationships/`, flagged `person` by
`area-galaxy-data.ts`) with at least `PERSON_MIN_BACKLINKS` backlinks get an
`aHalo` weight, log-scaled against the most-linked person: the sprite grows by
`HALO_ROOM` to fit a tilted, slowly turning orbit ring around an unchanged
core, and from `PERSON_SECOND_ORBIT` up a second crossing orbit, so the
heaviest people read as small atoms. An area's own note (its anchor star)
keeps its full area colour and gets `aArea` instead: a flat, untilted orbit
track (`AREA_ROOM`) with one moon per live child area (up to `MAX_MOONS`)
circling it, so a big area visibly breaks into sub-areas and a leaf area shows
the bare track. Swirl, twinkle and the intro run in the shader. `swirl()`
in the layout module mirrors the GLSL so that CPU picking matches what is drawn;
change both together. Once the camera is within `NORTH_VIEW_CORES` brain-core radii of
the North Star, the swirl stops (its clock pauses, so stars don't jump on
leaving). Only top-level labels show by default; clicking an area
label flies to it and reveals its children's labels (and keeps every ancestor's
children open, so you can drill down). Clicking the label of the
area you're already focused on isolates it (`isolate` in the scene, an
`aHidden` star attribute): every star, label and the North Star constellation
outside its subtree is hidden, the sky backdrop stays. Drilling further
inside keeps it; focusing anything outside clears it. Each frame,
`spreadLabels` nudges colliding labels into free rows above or below their
anchor (bigger, shallower areas keep their spot), preferring last frame's row so
labels don't jump as the camera orbits. While the galaxy is the most recent main tab the Dynamic Widget sidebar
renders nothing, and `main.ts` puts
`area-galaxy-active` on `body`, and `styles.css` uses it to drop the Dynamic
Wallpapers image and paint the window the galaxy's background colour. A faint seeded backdrop of `SKY_STARS` sits on a
sphere that follows the camera, so it never comes closer and can't be picked.
Behind it, `src/area-galaxy-nebula.ts` paints a nebula sky: domain-warped 3D
noise sampled by view direction, in a purple → navy → teal gradient, baked once
at load into a half-float cube map (`NEBULA_RESOLUTION`) and shown on a sphere
parented to the sky, so it costs one texture lookup per pixel afterwards.
`NEBULA_SEED` picks the sky, `NEBULA_STRENGTH` its brightness.
`src/area-galaxy-clouds.ts` adds gas around each live top-level area: up to
`MAX_CLOUDS_PER_AREA` camera-facing quads per area (`MAX_CLOUDS` overall),
placed on a seeded sample of that area's stars, tinted with the area colour,
sized from its lane width (`radius`), and textured from a noise atlas built once in JS. They
use the same `place()` swirl as the stars, fade out as you get close
(`CLOUD_NEAR_FADE`), and isolation shows only the isolated area's root.
`CLOUD_OPACITY` is the main knob. Under them a disc layer of `DISC_CLOUDS`
large, faint quads (`DISC_CLOUD_SIZE`, `DISC_OPACITY`) sits on a seeded
sample of all arm stars, tinted from `DISC_WARM` at an arm's core end to
`DISC_COOL` at its tip, so the galaxy reads as one glowing disc with arms in
it rather than separate bands; it hides while isolating. Each disc cloud
also takes `DISC_AREA_TINT` of its star's area colour, and `KNOT_SHARE` of
them are pink star-forming knots (`KNOT_COLOR`). Beneath everything, two flat
radial gradients lie in the disc plane (so they foreshorten with the tilt,
unlike billboards): a warm yellow bulge around the North Star (`BULGE_CORES`,
`BULGE_OPACITY`, under the brighter billboard `coreGlow`) and an underglow
across the whole disc, amber at the centre fading through blue to nothing at
the rim (`UNDERGLOW_SPAN`, `UNDERGLOW_OPACITY`). A field of `CORE_CLOUDS` warm, textured
quads fills the inner galaxy out to `CORE_CLOUD_REACH` brain cores,
overlapping the inner ends of the arms, so the bulge has texture rather than
only a gradient. Arms fill
`ARM_FILL` of their wedge, so the gaps (and the dust in them) stay narrow.
The layout is computed once, when the
view opens.

Navigation is shared through `src/galaxy-nav.ts` (pure, tested): every Focus,
Isolate, Step inside and Home is a `Stop` pushed onto a browser-like trail, and
Back/Forward walk it (a new visit drops the forward stops). `CONTROLS` is the
one vocabulary table: the Obsidian **?** panel shows its `desktop` column, the
web page's pre-VR card and the headset's help card show its `vision` column, so
add or rename a control there, never in a shell. Obsidian keys: Esc/⌫/[ back,
⇧⌫/] forward, H home, Space pause, ? help, plus the button bar top-right;
the North Star has no label: clicking the star itself steps inside (⌘-click
or middle-click opens the note). Pause stops the
swirl, twinkle keeps running. The focused label (and
any hovered label on desktop) is a solid pill in its area colour.

**Collisions** (✦ or C in the button bar, ✦ Collisions in the dock) shows
overlaps: a note whose `areas:` name live areas under two or more different
roots. An overlap is never an area; it's derived from the tags. The layout
groups them by root pair (`Galaxy.collisions`, busiest first, every pair of a
three-branch note) and gives each pair an arc from one root cluster to the
other, lifted over the disc by `COLLISION_LIFT` × its chord so arcs between
opposite arms clear the core (`collisionPoint`, tested). The mode is a nav
stop (`collisions`, and `collision` with a `pair` name for one pair). In the
scene, `uCollide` eases every other star and the clouds down to `COLLIDE_DIM`
while the overlap stars (`aCollide`: 1 for `type: project`, 0.5 otherwise;
`project` comes from the data module) grow and tint toward
`COLLISION_COLOR`. Each pair gets a flowing particle stream along its arc
(`STREAM_PER_NOTE` particles per note, brighter with a higher project share)
and a pink knot glow at its apex. Only pairs with at least `PROMINENT` of the
busiest pair's notes get a line and a label ("Tech × Medeski Solutions",
notes · projects), so the overview reads as a few bright bridges; the rest
are faint dust. Clicking a label focuses that pair: only its stars, stream
and per-note bridges stay lit, the swirl stops and the camera flies over the
chord. Clicking it again goes back to all collisions.

**Follow** (off by default; ◎ in the button bar, ○ Follow in the dock) tracks
the note open in Obsidian: `spotlight` in the scene
sets the `aSpot` star attribute while `uSpot` eases every other star to
`SPOT_DIM` and the followed one up by `SPOT_GROW`, clouds dimming with it. Its
title shows as the card (headset) or a pinned tooltip (desktop). The open note
is `openNotePath`: the most recent main-area leaf's file, ignoring the galaxy
tab itself. Following a note never moves the camera; a tab with no note
(Home, Calendar, …) or a file that can't be a star clears the spotlight and
goes Home. A note created after the galaxy opened is added on the spot:
`starFor` (returned by `layoutGalaxy`) places it against the existing layout,
and `addNote` writes it into one of `SPARE_STARS` slots reserved in the star
buffers, so nothing else moves; reload once those run out. The desktop view
listens to `active-leaf-change` and `file-open`; the headset polls the authed
`galaxy/active` route every `FOLLOW_POLL_MS`, which returns the path and, from
`galaxyNote`, the note's data, filled from the same events.

### Galaxy in WebXR

The galaxy is split so both surfaces share one structure and UX:

```
src/area-galaxy.ts          layout (pure, tested)
src/area-galaxy-data.ts     Obsidian → GalaxyData JSON (areas, notes, link pairs)
src/area-galaxy-scene.ts    three scene, shaders, colours, focus/drill-down, archived toggle, describe()
src/area-galaxy-view.ts     Obsidian shell: OrbitControls, DOM labels + spreadLabels, hover, Escape
src/galaxy-web.ts           WebXR shell: VRButton, panel labels faded by depth, pinch input
src/galaxy-server.ts        Local REST API routes
```

Change look or behaviour in the scene module and both shells follow; only
camera, input, and label rendering live in a shell. `galaxy-web.ts` is a
separate bundle — never import it from plugin code, it runs on import.

`galaxy-server.ts` registers routes through Local REST API's extension API:
`/obsidian-dynamic-widget/galaxy` (page) and `galaxy.js` are public, and
`galaxy/data` needs the API key. The page polls the public `galaxy/version` (the
`galaxy.js` mtime) and reloads when it changes, so `npm run dev:web` live-reloads
the headset; a reload ends the immersive session, so tap Enter VR again. The page takes the key once from
`#key=…` or a form and keeps it in `localStorage`. Pinching a star selects it,
pinching it again opens the note on the Mac (`POST /open/…`), pinching a label
drills in, pinching empty space only deselects, a one-hand pinch-drag rotates
(and pushing or pulling the pinch along your view, past `PUSH_DEADZONE_M`,
scales the galaxy about your head by `exp(push × PUSH_GAIN)`, so it moves
farther and bigger or closer and smaller at the same apparent size; the home
pose moves with it, so Home and later gestures keep the new distance)
(around the point in front of you, so a focused area stays put), and two hands
scale, rotate and move it: the galaxy follows the midpoint between your
hands, so lifting or lowering both raises or lowers it, and the home pose and
pivot move with it so Home keeps the new place. Every gesture pivots on `home.position`, the
focus point in front of you, so zooming and rotating never move what you're
looking at; only drilling in or going back changes what sits there.
Tapping the **North Star** itself (it has no label)
hides the North Star (`hideNorth` in the scene) and flies the galaxy so its
origin sits at your head, scaled so the Brain ring is `INSIDE_CORE_M` away and
the rest of the sky surrounds you. Gestures and the spin then pivot on your
head; the dock's Back or Home brings you out.
visionOS gives no gaze hover, so feedback starts at the pinch: whatever a
pinch's ray lands on (label or dock button) lights up as a pill, or grows,
until release, and dragging past `DRAG_THRESHOLD_M` cancels it. The focused
label stays lit. Labels, the note card, the dock and the help card are flat
panels, not billboards: each turns to face `eye`, the head position captured
with the home pose, and is sized and faded from there, so moving your head
never moves or turns them. A small dock of panel buttons (☰ · Back · Home · Forward ·
Pause/Play · Help) floats `DOCK_DISTANCE_M` ahead and `DOCK_DROP_M` below the head, placed
with the home pose when the session starts. ☰, always the leftmost, collapses
the dock to itself (and closes the help card).

WebXR needs HTTPS, so the headset reaches it through `tailscale serve`, with
only these two paths exposed on the tailnet:

```bash
tailscale serve --bg --set-path /obsidian-dynamic-widget http://127.0.0.1:27123/obsidian-dynamic-widget
tailscale serve --bg --set-path /open http://127.0.0.1:27123/open
```

Requires Local REST API's non-encrypted server (port 27123) to be enabled.

`/obsidian-dynamic-widget` itself is a public home page: one card per web view,
each a screenshot served at `<view>.jpg`. Every view's page has a ⌂ link back
to it in its title. Room screenshots are generated, never taken by hand:
`shootRooms` (`src/room-shots.ts`) builds each room from vault data, waits for
its covers (`settled()`), renders one 960×480 frame from the start pose
(`eye`/`look`, FOV 60) and writes `<pluginDir>/.cache/shots/<view>.jpg`. It
runs after the cover cache warms on every plugin load, so every dev rebuild
(hot reload) refreshes them, and on the **Regenerate room screenshots**
command. The galaxy is generated the same way, after the rooms
(`shootGalaxy`): it plays the intro off-screen, waits for it and the label
stagger, renders from `homePose` with a `"centred"` fit (no button bar to
leave room for), centres the frame on the top-level labels, and paints those
labels onto the image with `readableOnSky` colours. The `.jpg` route serves
the generated shot and falls back to the plugin folder's `<view>.jpg`. No
screenshot is committed to `public/`.

## Area city

**Open Area City** (`src/area-city-view.ts`) is the city lens of the four
lenses (galaxy, garden, library, city): the same `collectGalaxyData` as the
galaxy, drawn as a city of nested districts in `three`. Layout is in `src/area-city.ts`
(no `obsidian` import, checked by `npm test`):

- **City Hall is the North Star**, at the origin and taller than everything
  (`HALL_OVER`), on a civic square (`civic`) ringed by `Brain/` notes.
- **The city is a grid of rectangles, not a circle.** Each top-level area is
  a domain district, each sub-area a district inside it, any depth. A
  district's own notes are its downtown: blocks of up to `BLOCK_COLS` ×
  `BLOCK_ROWS` lots, streets between them. The road between siblings says
  how far apart they are: `BOULEVARD` between domains, `AVENUE` between a
  domain's areas, `STREET` below that.
- **Layout is bottom-up packing** (`pack`): each district packs its downtown
  first, then its sub-areas biggest first, each greedily placed where it
  grows the square around the first item least. So nothing overlaps and
  every lot fits by construction, and downtown sits in the middle. The top
  level packs the civic square first, then domains in `priority` order,
  synthetic Days (year → month, newest first), then **Historic District**
  (notes whose only areas are archived) and **Permit Office** (no known
  area), so priority 1 is next to City Hall.
- Within a block the most central lots go first: the area's own note, then
  notes by backlinks and words; people (`Relationships/`) come last, newest
  `met_on` first, so houses sit on the edges. Days run newest first.
- Building height is `buildingHeight` (the galaxy's `starSize` raised to
  `HEIGHT_POW`). Projects are construction sites (built to `SITE_BUILT`,
  steel scaffold above), people are houses with roofs, and a note under a
  second root is mixed-use: its top `MIXED_SHARE` is in that root's colour.
- Ground plates: domains tinted `DOMAIN_TINT`, sub-areas `AREA_TINT`, block
  pads `ZONE_TINT` over concrete, so groupings read from above.

`src/area-city-scene.ts` holds the shared scene: instanced boxes, district
label pills (`textPanel`, sized by angle and turned to the camera each
`update`; domain labels at home, a domain's area labels once you focus it), `pick`, `highlight`, `showCaption`, `home`/`focus` poses. On
desktop: orbit, pan and zoom; hover shows the title; click opens the note
(⌘/middle in the background); clicking a district label flies to it; H or Esc
goes home. The headset page (`/obsidian-dynamic-widget/city`,
`src/city-web.ts`, `city/data` authed) puts the city on a `TABLE_M`
tabletop in front of you: pinch a building to caption it, pinch again to
open, one-hand drag turns the table, two hands scale and move it. The
screenshot is generated with the rooms (`shootRooms`).

## Area library

**Open Area Library** (`src/area-library-view.ts`) is the library lens: the
same `collectGalaxyData` as the galaxy and city, as a small radial library
(not the books room, which is **Library**). Layout is in `src/area-library.ts`
(no `obsidian` import, checked by `npm test`); it reads the area tree through
`areaTree` in `src/area-city.ts`, shared with the city, so both lenses agree
on roots, synthetic Days, archived and area-less notes and gravity order.

- **A hub with one arm per wing.** Top-level areas in `priority` order, then
  Days, **Archive** (archived areas) and **Unfiled** (no known area), are corridors (`CORRIDOR`, `ARM_W` with the cases) evenly spaced
  around a round hub; the first slot, at +z, is the entrance with the door
  (`ENTRY_L`). The hub grows to fit the openings (`HUB_MIN`, `PIER`). An
  arm is as long as its shelving (`ARM_MIN` at least), so from above the arm
  lengths show each area's size.
- **The hub holds a desk and a lectern.** The rest of `Brain/` stands in a
  tilted bamboo rack (`RACK_TILT`) on a small desk (`DESK_X`, as wide as the
  rack needs plus `DESK_PAD`); a pulled rack book straightens up. Beside it
  the North Star is a lectern (`LECTERN_X`) holding an open book: the start
  of the note (`collectAreaLibraryData` reads it as `northText`), markdown
  stripped (`plainText`) and set across two pages (`openPages`, `PAGE_FONT`);
  whatever doesn't fit is cut. Clicking the lectern opens the note.
- **Sections are second-level areas**, a wing's own notes first. Each is
  exactly as wide as its books (`ROWS` shelves, `BOOK_SLOT` per book plus a
  `DIVIDER`), so only its top shelf can be part-empty; sections go to
  whichever wall of the arm is shorter, so the first ones sit by the hub.
  **Third-level areas and below** run on inside their section, each starting
  with a tag that starts at its first book and stops short of the next tag
  on that shelf (`TAG_W` at most). Projects are shelved like any other note.
- **Height is gravity**: a section fills its bottom shelf first, then upward,
  in the city's order (backlinks, then words). Books are seeded sizes
  (`bookSize`), thicker with words. Each book's colour is its area colour
  with seeded hue, saturation and lightness shifts, and `CLOTH_SHARE` of
  them are plain cloth bindings (`CLOTH`). Spines carry the note's title,
  painted once into one atlas (`spineAtlas`, a `CELL_W` × `CELL_H` cell per
  book) that the spine face samples through a per-instance `aCell` offset,
  in one of four seeded styles (plain, gold bands, ink bands, title label).

The view opens on an **overview** (`overview`, roof off, `OVERVIEW_FIT`)
that orbits and zooms; wing names are sprites above the arms. WASD or the
arrows fly you down to the door (`eye`), where drag looks and WASD walks
(`walk.inside`: the hub and corridors, around the desk); H or Esc flies back
up. Clicking a book anywhere pulls it out with a caption and flies to it,
J/K/H/L, arrows or the wheel step along shelf order, Enter or a second click
opens it, ⌘-click opens in the background, Esc backs out. The headset page is
`/obsidian-dynamic-widget/area-library` (`src/area-library-web.ts`,
`area-library/data` authed), life-size from the door like the rooms; the
screenshot is generated from the overview (`shootRooms`).

Not built yet: patrons (relationships) in a card catalogue, cross-reference
threads for overlaps, the daybook desk.

## Record room

**Open Record Room** (`src/record-room-view.ts`) is a room in `three` only a
little wider than its cabinets (`ROOM_WIDTH`, `ROOM_DEPTH`, metres), laid out
as an upside-down U, wider than it is deep: four single-row cabinets
(`CABINETS`), two end to end on the wall facing you and one down each side, each `BINS_PER_CABINET` bins wide at sitting height
(`BIN_BASE`). You start in front of the back-wall door (`EYE`, `DOOR.x` at the walk
bounds' back edge), looking 45° toward the front-left corner and slightly down (`LOOK`); on desktop,
dragging spins you in place (OrbitControls around a target 1 cm ahead, no
zoom), and WASD or the arrow keys walk you around (`walker` in `src/first-person.ts`,
shared by the view and the non-XR web page; `WALK_SPEED`, kept inside
`WALK_BOUNDS`). The bins read as one sweep: A starts at the back left, runs toward the
front, across the front wall and back down the right side.

Two ledge shelves (`SHELF_TOPS`, `shelves`) run along each wall that has
cabinets, stopping one `DISPLAY_GAP` past the outermost records rather than
at the corners, each `SHELF_DEPTH` deep with a small front lip. Above each cabinet,
`DISPLAY_COLUMNS` (one per bin) records stand on each shelf leaning back
`SHELF_LEAN` (about 10°) against the wall, `DISPLAY_GAP` apart, with no stack
and no tab (`displaySlots`). They're curated from the bins beneath them
(`curate`): one record per artist, the artist's newest purchase; artists with
a purchase in the last `RECENT_DAYS` come first, newest first, then the
artists you own the most of; the picks are laid out alphabetically, column by
column, so each record stands over its letters. `wallLayout(binned)` never
leaves a bin empty: every record goes in the bins, split evenly so bins
differ by at most one. Under 20 records it drops cabinets (front left first,
then front right, then left, then right); above that the bins get deeper, the gap between
sleeves shrinking from `STACK_BACK` so any stack fits `BIN_DEPTH`. Walls and ceiling share one
`DRYWALL_PX` noise canvas, uploaded once, as a tone map and bump map tiled
every `DRYWALL_TILE_M` (`DRYWALL_BUMP` is the grain depth); the ceiling is a
painted off-white (`CEILING_COLOR`) lit from below by the hemisphere's ground
colour plus a faint `CEILING_GLOW`. Cabinets (toe-kick, carcass, overhanging top) are
light oak and the ledges walnut, both from one `oakGrain` canvas (walnut is a
`WALNUT_TINT` multiply); the floor is a black-and-white checker
(`checker`, `TILE_M`) with a grout-only bump map, and dark baseboards run
along every wall. `metricUVs` maps box UVs in metres so grain and tiles keep
their scale on every face, offset at random per box so panels don't repeat. The
two front corners hold decor from `src/record-room-decor.ts`: a seeded snake
plant in a terracotta pot on a splayed-leg stand (left, `STAND`) and a sunburst acoustic guitar on a wall
hanger (right, `GUITAR_Y`), plain geometry with canvas textures, no lights;
a seeded fiddle-leaf fig in a charcoal pot (`fig`) fills the back corner
diagonally opposite the snake plant. The
back wall has an oak console (`CONSOLE`, shifted left by `STEREO_X`) with a turntable whose label is the
newest purchase's cover, flanked on the console by a Himalayan salt lamp
(emissive, with an additive glow on the wall, no light), a coffee mug and a
small succulent, between two tower speakers; the wall above is left
empty on purpose, reserved for a screen. To its right is a panelled door
(`DOOR`) in an oak casing with a brass knob; it's decor, the walk bounds stop
short of it. Cabinets that sit end to end on one
wall are built as one run (`runs`): one carcass, top and lip, dividers every
`BIN_PITCH`, sconces spaced evenly along it. `SHELF_PAD` is folded into
`BIN_PITCH`, and display records use the same pitch, so bins and shelf
records stay evenly spaced across the joins (checked by `npm test`). Lighting is moody on purpose: a dim
hemisphere (`AMBIENT`) and two wall sconces per cabinet (`SCONCES_PER_CABINET`), a black backplate
with a copper L-arm holding a black cone shade `SCONCE_REACH` off the wall,
lit inside, and a single warm `SpotLight`
aimed down at its frames and bins (`SCONCE_INTENSITY`, `SCONCE_ANGLE`). Eight
spots at most, no shadows; sconces come and go with their cabinets.
Records are notes with `type: album` whose
`format:`/`formats:` includes Vinyl (any case, text, list or link; private
ones skipped), the sleeve is the `cover:` image (resolved by `findCover` in
`utils.ts`, which accepts quoted or unquoted wikilinks, embeds, `|size`
aliases, markdown images and plain paths; any cover that still fails is
logged, with its reason, to the console; covers load `COVER_CONCURRENCY`
at a time, because decoding hundreds of full-size scans at once runs the
decoder out of memory). Both shells read covers through `src/cover-cache.ts`,
modelled on Dynamic Wallpapers' thumbnail cache: `COVER_PX` JPEGs in
`<pluginDir>/.cache/covers/`, named by a hash of the cover's path plus its
mtime, so an edited cover gets a new file. `main.ts` warms it
`COVER_WARM_DELAY_MS` after layout-ready, one cover at a time, and deletes
files no vinyl album uses; anything missed is built on first request. The
headset's `records/cover` route serves the cached JPEG, not the original., read with `vault.readBinary`
so WebGL never sees a cross-origin `app://` URL, or a generated title/artist
sleeve without one. The bins are in shelf order (`shelfOrder`): A–Z by the first entry in
`artists:` as written (first name first, title when there's no artist,
leading digits and punctuation skipped, so there's no `#` bin; each artist's
records run by `released:` date, earliest first, undated last, then by title), then albums
whose `genres:` include Soundtrack, by title, then Christmas, by artist.
Christmas wins over Soundtrack (`sectionOf`, `SECTIONS`); other genres are
kept for later and don't affect order yet and filled in reading order,
each bin front to back. A divider tab stands just in front of the first
record of every letter and section (`dividers`), wherever that falls in a
bin: one letter, or the section name on a wider tab (`TAB_WORD_W`), its text
centred in the part that sticks up above the records (`TAB_PROTRUDE`). Tabs
step across `TAB_LANES` positions so neighbours don't hide each other. Slots, sorting and labels live in `src/record-room.ts` (no
`obsidian` import, checked by `npm test`). There's no button bar for now. Clicking a binned record
browses its bin (`browse`/`step`/`viewpoint`/`update` in the scene): the
records in front of it lean forward (`FLIP_LEAN`), it lifts out of the
stack (`LIFT`), drawn over everything (no depth test, `renderOrder` 1) and the camera flies to face it (`VIEW_DISTANCE`). In
Obsidian a scrollable side panel (`.record-room-info`) shows the title,
artist, `released:` date and the note's body rendered with
`MarkdownRenderer`; `setViewOffset` shifts the projection so the record
centres in the space left of it. The scene's own caption (title, then
artist · `released:` year, above the record) is off there
(`captions: false`) and stays in the headset and web page. K/J, ↑/↓, the wheel or a vertical
drag flip through the bin, and past either end into the neighbouring bin, so
one run covers every record; clicking the lifted record or Enter opens it,
Esc or clicking empty space flies back. Shelf records are duplicates of binned
ones: `pick` reports the binned copy's bin and depth, so clicking one browses
to it. ⌘-click opens any record in the background. In the headset (`records-web.ts`) there's no camera flight:
pinching a binned record opens its bin and the record floats to a fixed point
`HOLD_DISTANCE_M` toward the bin from your head, `HOLD_DROP_M` below it,
facing you (`hold` in the scene), so it really is in front of everything. While
a bin is open a one-hand pinch-drag flips instead of turning: one record per
`FLIP_M` of vertical hand travel, down goes deeper. Pinching another record in
any bin jumps to it, pinching the held one opens the note, pinching empty space
puts it back. Outside VR the page works like the Obsidian view, flight and
keys included.

The room is split like the galaxy, so both surfaces share one scene:

```
src/record-room.ts         layout, sorting, labels (pure, tested)
src/record-room-data.ts    Obsidian → RecordRoomData JSON (albums, cover paths)
src/record-room-scene.ts   three room, wall, covers, pick
src/record-room-view.ts    Obsidian shell: look-around controls, hover tooltip, click opens
src/records-web.ts         WebXR shell: VRButton, pinch to select/open, pinch-drag turns, two-hand drag walks
src/web-shell.ts           API key form, rebuild polling, text panels (shared with galaxy-web)
```

`createRecordRoom` takes a cover loader: the view reads the vault, the page
fetches the authed `records/cover?path=…` route, which only serves files some
album's `cover:` points at (a set cached from the last `records/data`, rebuilt
on a miss). `records/data` needs the API key; the page,
`records.js` and `records/version` are public, and the page reloads when
`records.js` changes, like the galaxy. Like `galaxy-web.ts`, `records-web.ts`
runs on import: never import it from plugin code.

In the headset the room is life-size (`local-floor`): entering VR stands you
at `EYE`, the door behind you, facing the front wall. Pinching a record browses its bin (see below), and a
one-hand pinch-drag turns the room around your head, so you look around
without moving (`TURN_GAIN`), and a two-hand pinch-drag walks you around it
(`WALK_GAIN`). WASD or the arrow keys walk in the headset too (`stepRoot`
moves the room past you, within the same bounds). There's no dock for now. Outside VR the page orbits like the
Obsidian view and click works like a pinch. It's at
`/obsidian-dynamic-widget/records`, already covered by the galaxy's
`tailscale serve` path.

## Video store

**Open Video Store** (`src/video-store-view.ts`) is a 90s neighbourhood video
store in `three`, built from every non-private note with `type: movie` or
`type: tv show`. Face-out shelving bays (`BAY_COLS` × `ROWS` cases, `PER_BAY`)
line three walls in one sweep, like the record room: left wall front to back,
the back wall, then the right wall back to front. The sweep then runs through
the double-sided gondola rows down the middle, right to left, up each row's
east face (front to back) and back down its west face. The store's depth is
fixed (`BACK_AISLE` + `GONDOLA_BAYS` bays + `FRONT_ZONE`); `storeLayout` adds
rows (`AISLE` apart, widening the store) until every section has its bays, so
a small catalogue stays on the walls. Spare bays stay as empty shelving. The
rows are `walk.solid` obstacles, so `walker` slides along them rather than
through.

Sections (`sectionOf`) are the first `genres:` entry (a TMDB-only title uses
TMDB's genres, cached as names in each collection's list), else `Movies`, and every
`tv show` goes in `Television`. Genre sections come first in alphabetical
order, then `Movies`, then `Television`. Inside a section titles are A–Z, ignoring a
leading The/A/An and any leading digits or punctuation. Each section starts a
new bay, under a header sign that runs across its bays on one wall or row
face, so the gondola rows show their section titles too.

A collection (Studio Ghibli, Marvel, Pixar…) is one note with `type:
collection` and `tmdb: company/10342` (or `keyword/…`, `collection/…`,
`list/…` for a TMDB user list, `person/…` for the films someone directed, or
`top_rated`, the `TOP_RATED` best-rated features with at least `TOP_RATED_MIN_VOTES` votes, `top_rated/250` for another count). Its
titles come from TMDB (movies from `company/`/`keyword/` sources only at
`FEATURE_MINUTES` or longer, so no shorts; `tv: false` on the collection note drops series too), never from per-title notes: the user expects hundreds
or thousands of them and doesn't want a note for anything they haven't
written about. `src/collections.ts` (pure, checked by `npm test`) parses
sources and orders titles; `src/collections-data.ts` fetches with the TMDB key
from the plugin settings, caches each collection's list in
`<pluginDir>/.cache/tmdb/` and posters through `cover-cache`'s `remote` (the
`remote-` files survive `warm`). Seen state lives in one vault file,
`Media/watched.json` (`"movie/129": "seen" | "want" | "skip"`, keys sorted,
one per line), written through a serial queue so fast swiping can't drop
entries. A title missing from it, or with any other value (the retired
`unseen`), is unsorted.

**Sort Collection…** opens `src/collection-sort-view.ts`: one poster at a
time, `l`/→ seen, `k`/↑ want to see, `h`/← skip, `u` undo; it refetches the list on open
so new releases appear. **Sort All Collections** (`SORT_ALL` state) walks
every collection A–Z from the cached lists (`queue`), each title once, under
the collection that owns it. Collections don't get store sections: only
titles marked seen or want to see are shelved, under their genre like any
other title; skipped and unsorted titles stay off the shelves. Want-to-see cases are
shrink-wrapped (clearcoat), and the caption says Seen or Want to see. A movie note with
`tmdb: 129` takes the place of that TMDB title and joins its collection, as
does a note without `tmdb:` whose title and `released:` year match within a year (`matchNote`;
no `released:` matches on title alone); a
title in several collections shelves under the smallest (`owners`), so a
franchise (Toy Story) beats its studio (Pixar). A note named `X Collection`
(because `X.md` is already the movie) signs as `X` (`collectionName`). Opening a TMDB-only
title opens its themoviedb.org page. Store data is async
(`collections.videoStoreData()`), shared by the view, the headset route and
the screenshot.

There's no New Releases section: every title sits in its own section, and
none is on the shelves twice. `newReleases` only picks what the counter CRT
shows.

Cases are 2:3 VHS clamshells. The cover goes on the front face, and the shell
is blue for `Blu-ray` and black otherwise. Covers come from the same
`cover-cache` as the record room: the square cached JPEG is stretched back to
2:3, which is right for posters, and `main.ts` warms album and movie covers
together. Clicking a case pulls it off the shelf (`PULL`, upright), flies the
camera to it and shows a caption (`caption` from the record-room scene). ←/→,
H/L, J/K or the wheel step through the shelf order, Enter or a
second click opens the note, ⌘-click opens it in the background, and Esc or
empty space goes back. WASD walks, using the shared `walker` with the store's
own bounds.

Decor is built from plain geometry and canvas textures, with no extra lights
beyond a hemisphere and one overhead directional light:
- 90s confetti carpet (`carpet`)
- a 2×4 drop ceiling with fluorescent troffers, one of which flickers
- a blue band with a yellow pinstripe behind the section signs
- dark-blue back panels with yellow price channels on every ledge
- a night-blue shop window with a neon "Open" sign, and a glass door
- a maroon counter against the left wall with a CRT showing the newest
  release, candy boxes, and a "Be Kind, Rewind" sign

```
src/video-store.ts          sections, order, bays, slots, signs (pure, tested)
src/video-store-data.ts     Obsidian → VideoStoreData
src/video-store-scene.ts    three store, decor, cases, pick/browse
src/video-store-view.ts     Obsidian shell
src/videos-web.ts           WebXR shell
```

The headset page is `/obsidian-dynamic-widget/videos` (`npm run dev:videos`),
served like the record room: `videos/data` and `videos/cover` are authed, the
cover route only serves a `cover:` some video points at. Entering VR stands
you at the entrance (`store.eye`, in front of the glass door, looking toward the far corner), life-size.
Pinching a case pulls it off the
shelf with its caption (no hold-in-front, no flight); pinching it again opens
the note, pinching empty space puts it back. While a case is out, a one-hand
pinch-drag sideways steps along the shelf (`FLIP_M` per step); otherwise it
turns the store around your head, and two hands walk, as do WASD and the
arrow keys. Outside VR the page
works like the Obsidian view. Like `records-web.ts` it runs on import.

## Library

**Open Library** (`src/library-view.ts`) is a double-height modern library in
`three` (`ROOM_H`), built from every `type: book` note, private ones included. A walnut
bookcase stands against the right wall, `ROWS` shelves high (about 2.3 m) and
only as many bays long as the books need; the room's depth follows it
(`FRONT_ZONE`, `MIN_ROOM_D`). A glass curtain wall with steel mullions runs
down the left, with a seeded garden backdrop and foliage planes outside it.
A floating stone stair climbs along the glass to a mezzanine across the back
(`MEZZ`) with a glass rail and an LED strip under it. A
mustard sofa faces the bookcase across a round two-tier stone table on a blue
rug, beside an orange swivel lounge chair, on a polished marble floor, with
the record room's fig and snake plant in the corners. The one door, glass in a
steel frame (`DOOR`), is on the front wall toward the foot of the stair
(`ENTRY_X`), right behind where you start.

Light is one warm `DirectionalLight` sun with soft shadows (`SUN`) plus a
hemisphere; the mullions, mezzanine and outside foliage cast the dappled
shadows, so walls, ceiling, glass and floor are flagged `noShadow`. Both
shells turn on `renderer.shadowMap`.

Every book faces out, cover forward, leaning back `LEAN` (about 10°) against
the back panel like the record room's shelf displays. Books are split into
two sections, **Read** (notes in `Archives/`, where the add-book skill files
finished books) and **To Read** (everything else). Books in `Projects/Active/`
(currently reading) stay on their shelf and get a second copy lying flat,
cover up, on the coffee table (`TABLE`), loosely scattered across
`TABLE_SPOTS` (a fifth book stacks on the first, and so on); the copies come
last in browse order; pulling one lifts it upright off the table. With
nothing in `Active/` the table is bare: there are no decorative books. Each
section gets whole bays, `ceil(n / PER_BAY)` of them, under a brass plaque on
the crown, and its books are spread evenly over all its shelves
(`evenSplit`), so shelves differ by at most one book and never hold more than
`PER_SHELF`; on a shelf they're centred in equal lanes. Order is A–Z by the
first author's surname (`surname`, a trailing Jr./Sr./III dropped), then
`released:`, then title, a book with no author filed under its title, read
top shelf to bottom, bay by bay toward the door. There's no filler: an empty
shelf means there's room to grow. Sizes are seeded from the path
(`bookSize`, 2:3 like the cover texture).

A book's cover is its front face, the spine (title, author surname, painted on
a canvas) its left side; once the cover loads, the spine and back are
repainted in the cover's average colour. Clicking a book pulls it off the
shelf upright and flies to it with a caption; J/K/H/L, arrows or the wheel
step through shelf order, Enter or a second click opens it, ⌘-click opens in
the background, Esc backs out. WASD walks, around the stair, sofa, chair and
table (`walk.solid`).

```
src/library.ts          sections, order, sizes, slots (pure, tested)
src/library-data.ts     Obsidian → LibraryData
src/library-scene.ts    three room, decor, books, pick/browse
src/library-view.ts     Obsidian shell
src/library-web.ts      WebXR shell
```

The headset page is `/obsidian-dynamic-widget/library`, served like the video
store (`library/data`, `library/cover` authed). Like `videos-web.ts` it runs
on import.

The Views page (`/obsidian-dynamic-widget`, `homePage`) is titled
`HOME_TITLE`, "Josh's Second Brain". Every room gets a card there with a
generated screenshot (see `shootRooms`).

## Folder triage

`src/folder-triage-view.ts` walks one folder (recursively) a note at a time.
**Open Inbox Triage** starts on `Inbox/`; **Triage Folder…**, `F`, or clicking
the sidebar heading picks any other folder. The folder is view state
(`getState`/`setState`), so it survives a reload; the view type id is still
`inbox-triage-view` so existing panes keep working. The queue is ordered by the
area tree: a depth-first walk of `getAreaHierarchy` (top-level `priority`, then
children), each note ranked by its best area, oldest `ctime` breaking ties,
area-less notes last. Keys live in the `ROUTES` table — each is a folder plus
an optional `type` it overwrites. A note is "filed" once it is outside the
triaged folder; it stays in the queue struck through, so pressing the source
folder's key moves it back. `d` trashes through `fileManager.trashFile` after a
confirm modal. While the view is the most recent main leaf, the Dynamic Widget
renders the queue (`renderQueue`) instead of its normal content.

## Reminders

Apple Reminders come from the `rem` CLI (`rem list --incomplete -o json`),
called like `ical` in `src/calendar.ts`: lazily-loaded `child_process`,
macOS desktop only, cached `CACHE_TTL_MS`. Parsing, sorting and due labels
live in `src/reminder-list.ts` (no `obsidian` import, checked by `npm test`);
fetching, completing and rows in `src/reminders.ts`.

- **Home**: the side-column ⏰ Reminders widget lists every incomplete
  reminder, grouped by area. `rem` can't see Reminders' list groups (EventKit
  doesn't expose them), so an area note claims lists with a `reminders:`
  frontmatter list, like `calendars:` for events (`areasClaiming`). Unclaimed
  lists group under their own name, after the areas.
- **Sidebar, any non-day note**: reminders whose `obsidian://open?…&file=`
  URL resolves to the note.
- **Sidebar, day note**: reminders due that day; today's note adds overdue.
- The checkbox runs `rem complete <id>`; clicking the row opens the linked
  note, or the reminder in Reminders.app when it has none.

## Nutiliti

**Open Nutiliti** (`src/nutiliti-view.ts`) is a work dashboard laid out like
Home: `NutilitiView` extends `HomeView` and only swaps `widgets`. Projects
(`renderProjects`, Active projects under the Nutiliti area or a descendant)
and Relationships (Home's `renderPeople` shelf, the 8 most recently edited
Nutiliti people) come from the vault. Pull Requests (side column), Worktrees and Issues
(grouped by board status, in hud's order) come from `~/.cache/hud/nutiliti-work`,
the cached output of hud's `nutiliti-work` recipe (`~/c/dotfiles/.config/hud/pages/nutiliti.toml`).
That JSON already has its icons baked in, so `parseWork` in `src/nutiliti-work.ts`
(no `obsidian` import, checked by `npm test`) reads priority and effort back
from `priorityColor`/`effortColor`. The plugin never runs hud: the view
`fs.watch`es the cache directory and re-renders when hud rewrites the file.
Rows open the issue on GitHub; a PR row, or the PR chip, opens the PR. With
private mode on, titles are redacted because the Nutiliti area is `private`.

## Calendar month view

**Open Calendar** opens `src/calendar-month-view.ts`: a month grid of `ical`
events (same source as the widget's Events section, via `fetchEventsInRange`).
`‹`/`›` or the arrow keys change month, `Today`/`t` jumps back. The month is
view state, so it survives a reload. Clicking a day opens its note in a new tab,
creating an empty `Days/YYYY-MM-DD.md` if there isn't one. Events render through
`renderEventRows` in `src/calendar-events.ts`, shared with the sidebar; an event
with no note takes the areas of whichever note claims its calendar in a
`calendars:` frontmatter list. Grid and day-bucketing live in `src/month-grid.ts` (no `obsidian`
import, checked by `npm test`). Multi-day events appear on every day they cover.

## Releases

Tag-driven. The tag must match `public/manifest.json`'s `version`, no `v` prefix:

```bash
node version-bump.mjs 1.1.0        # updates public/manifest.json AND versions.json
npm run build
git commit -am "chore: bump version to 1.1.0"
git tag 1.1.0
git push origin main 1.1.0
```

`.github/workflows/release.yml` validates the tag against the manifest, rebuilds,
and publishes a GitHub release with `main.js`, `manifest.json`, `styles.css`, and
`versions.json` attached. Tags containing `-` publish as pre-releases.

## Conventions

- Plugin id is `obsidian-dynamic-widget` — it must match the vault folder name and the
  `id` field in `public/manifest.json`. Obsidian keys enable-state off the manifest
  id, so changing it resets the user's settings.
- Use `this.app` for Vault/Workspace access; register every listener and interval
  through `this.register*` so unload actually cleans up.
- **No top-level `node:` imports.** `manifest.json` sets `isDesktopOnly: false`,
  and `vite.config.ts` externalises every builtin — so a top-level
  `import ... from "node:*"` becomes a top-level `require` that throws on
  mobile before the plugin loads. Desktop-only code loads its module lazily,
  inside a `Platform.isDesktopApp` guard, the way `src/calendar.ts` reaches
  `node:child_process`. `require("obsidian")` is the only import that may sit
  at the top of the bundle; check with
  `grep -o 'require("[^"]*")' build/main.js`.
- **No coplanar surfaces in 3D views.** Two faces at the same (or nearly
  the same) height z-fight and jitter as the camera moves. Stacked flat
  layers (ground, plates, pads, rugs) each get their own material with
  `polygonOffset` growing per layer, plus `renderOrder`, as the area city's
  ground layers do; anything resting on a face is scaled past it or lifted
  clear. Check this for every new surface in every view.
- Imports may use the `@/` alias for `src/` (configured in both `vite.config.ts` and
  `tsconfig.json`).
