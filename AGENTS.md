# Agent Guidelines

Dynamic Widget is a standalone Obsidian plugin. It was extracted from the
`joshmedeski/obsidian-dynamic` monorepo — there is no workspace, no `catalog:`
protocol, and no shared build package. Everything this repo needs is in this repo.

The 3D views (galaxy, city, area library, record room, video store, library),
TMDB collections and the Area Graph moved to `~/c/ob/3d-playground`
(`obsidian-3d-playground`) in December 2026. The Nutiliti work dashboard moved to
`~/c/ob/nutiliti` (`obsidian-nutiliti`) the same month.

## Commands

| Script | What it does |
|---|---|
| `npm install` | Installs all deps. Use `npm ci` for reproducible installs (CI does). |
| `npm run dev` | Vite in watch mode. Writes `build/` with inline sourcemaps, no minification, no type-check. |
| `npm run check` | `tsc -noEmit -skipLibCheck` type-checks the TypeScript sources. No emit. |
| `npm run build` | `npm run check`, then a minified production bundle. This is the gate before committing. |
| `npm test` | Runs `scripts/check-month-grid.ts`, `scripts/check-reminder-list.ts`, `scripts/check-inherit.ts` and `scripts/check-vault-breakdown.ts`, assert-based checks of the calendar month grid, reminder parsing, icon inheritance and vault folder counts. |

- `node_modules/` is gitignored; `package-lock.json` **is** committed.
- `"private": true` — there is no `npm publish`. Obsidian's plugin loader is the only consumer.
- Run `npm run build` before committing (it includes `npm run check`). CI runs the same chain.
- `npm test` checks layout math only. Anything visual gets verified in the running Obsidian — see below.

## Verify visual changes yourself

Never say a visual change is done from reading code. You can see Obsidian; look at it before reporting back.

1. Reload: `obsidian plugin:reload id=obsidian-dynamic-widget` (the `dev` watcher must be running, or run `npm run build` first).
2. Open the affected view: `obsidian command id=obsidian-dynamic-widget:<command>` (`obsidian commands | grep dynamic-widget` lists them, e.g. `open-home-view`, `open-calendar-month-view`).
3. Screenshot: `obsidian dev:screenshot path=/tmp/dw-verify/<name>.png`, then Read the image.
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

## Icons

`noteBullet` and `areaIcon` in `src/utils.ts` use the note's own `icon`, else the
nearest one up its `areas:` tree (`src/inherit.ts`: depth-first, listed order,
cycle-safe). Notes with none fall back to their folder's icon. Relationship
cover cards show only the note's own `icon`.

## Folder triage

`src/folder-triage-view.ts` walks one folder (recursively) a note at a time.
**Open Inbox Triage** starts on `Inbox/`; **Triage Folder…**, `F`, or clicking
the sidebar heading picks any other folder. The folder is view state
(`getState`/`setState`), so it survives a reload; the view type id is still
`inbox-triage-view` so existing panes keep working. The queue is ordered by the
area tree: a depth-first walk of `getAreaHierarchy` (top-level `priority`, then
children), each note ranked by its best area, oldest `ctime` breaking ties,
area-less notes last. Keys live in the `ROUTES` table — each is a
folder, and filing only moves the note, never touching its frontmatter. A note is "filed" once it is outside the
triaged folder; it stays in the queue struck through, so pressing the source
folder's key moves it back. `d` trashes through `fileManager.trashFile` after a
confirm modal. While the view is the most recent main leaf, the Dynamic Widget
renders the queue (`renderQueue`) instead of its normal content.

## Reminders

Apple Reminders come from the `rem` CLI (`rem list --incomplete -o json`).
Both `rem` and `ical` run through `runCli` in `src/cli.ts`: lazily-loaded
`child_process`, macOS desktop only, binary looked up in `~/go/bin`,
`/opt/homebrew/bin` then `/usr/local/bin` (Obsidian doesn't get the shell's
`PATH`). A missing binary rejects, and the fetchers return `null`, which every
caller renders as a fallback. Results are cached `CACHE_TTL_MS`. Parsing, sorting and due labels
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

## Calendar month view

**Open Calendar** opens `src/calendar-month-view.ts`: a month grid of `ical`
events (same source as the widget's Events section, via `fetchEventsInRange`).
`‹`/`›` or the arrow keys change month, `Today`/`t` jumps back. The month is
view state, so it survives a reload. Clicking a day opens its note in a new tab,
creating an empty `Days/YYYY-MM-DD.md` if there isn't one. Events render through
`renderEventRows` in `src/calendar-events.ts`, shared with the sidebar; an event
with no note takes the area its calendar id is mapped to in settings
(`CALENDAR_AREAS`, **Calendars** section, loaded from `ical calendars`), else
the areas of whichever note claims its calendar in a `calendars:` frontmatter
list. Calendars hidden in settings (`HIDDEN_CALENDARS`) are dropped in
`parseEvents`, so they vanish everywhere. Grid and day-bucketing live in `src/month-grid.ts` (no `obsidian`
import, checked by `npm test`). Multi-day events appear on every day they cover.

## Vault breakdown

**Open Vault Breakdown** opens `src/vault-breakdown-view.ts`: a pie and table of
every Markdown file by top-level folder, re-rendered on vault create, delete and
rename. It counts by folder only: never by `type`, and nothing is excluded.
Grouping lives in `src/vault-breakdown.ts` (no `obsidian` import, checked by
`npm test`). `SLICE_FOLDERS` fixes which folders get a slice and in what order;
the rest fold into Other in the pie but keep their table rows. The order keeps
similar colors from touching for colorblind readers, so re-check adjacent pairs
in both themes before changing it or the `--slice-*` colors in `styles.css`.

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
- Imports may use the `@/` alias for `src/` (configured in both `vite.config.ts` and
  `tsconfig.json`).
