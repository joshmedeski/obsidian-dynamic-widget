---
name: room
description: Build a new 3D "room" view in this plugin that shelves a kind of vault note (records, videos, books, games…) in a walkable three.js space, first as an Obsidian view, later as a WebXR headset page. Use when the user wants a new room, store, library or shelf view of their notes, says "like the record room / video store", or asks to add the web/headset version of an existing room.
---

# Room

A room turns every note of one `type:` into an object on a shelf you can walk up to, browse and open. Two rooms exist; copy their shape, not their decor.

| Reference | Record room | Video store |
|---|---|---|
| Layout (pure) | `src/record-room.ts` | `src/video-store.ts` |
| Test | `scripts/check-record-room.ts` | `scripts/check-video-store.ts` |
| Data | `src/record-room-data.ts` | `src/video-store-data.ts` |
| Scene | `src/record-room-scene.ts`, `src/record-room-decor.ts` | `src/video-store-scene.ts` |
| Obsidian shell | `src/record-room-view.ts` | `src/video-store-view.ts` |
| WebXR shell | `src/records-web.ts` | `src/videos-web.ts` |

Read the video store files before writing anything: they are the smaller, more recent copy of the pattern.

## Before code

1. Survey the notes: tally frontmatter keys and values for the target `type:` across the vault (`~/c/second-brain`). Know which fields exist (cover, authors/artists, released, formats, genres) and how many notes there are.
2. Get a reference photo from the user and describe back what you'll build from it.
3. Settle with the user: which notes qualify (e.g. physical formats only), shelf order, and sections.

## Phase 1: Obsidian view

Build in this order, one file each, named `<room>.ts`, `<room>-data.ts`, `<room>-scene.ts`, `<room>-view.ts`:

1. **Layout** (`<room>.ts`): sorting, sections, slots, signs. No `obsidian` or `three` import. Units are metres.
2. **Test** (`scripts/check-<room>.ts`): `node:assert/strict` checks of order and layout; append it to `npm test` in `package.json`.
3. **Data** (`<room>-data.ts`): `collect<Room>Data(app)` maps notes to plain JSON. Skip `isFilePrivate`, resolve covers with `findCover`, names with `noteDisplayName`, links with `simplifyWikiLink`. The type lives in the scene file.
4. **Scene** (`<room>-scene.ts`): `create<Room>(container, data, loadCover)` plus `BACKGROUND` and `describe`. Reuse from `record-room-scene.ts` instead of rewriting: `walker`, `caption`, `drywall`, `metricUVs`, `canvasTexture`, `decodeImage`, `limiter`, `hue`, `wrap`, `COVER_PX`, `LABEL_H`. Decor is plain geometry and canvas textures; lights stay few (hemisphere plus a handful of spots or one directional), no shadows.
5. **View** (`<room>-view.ts`): copy `video-store-view.ts`. Drag looks, WASD walks, click browses, Enter or a second click opens, ⌘-click opens in background, Esc backs out.
6. **Wire** `src/main.ts`: `registerView` with `covers`, an `Open <Room>` command, an `activate<Room>View` method, and add the room's covers to the `covers.warm` list.
7. **Document** a `## <Room>` section in `CLAUDE.md` matching the existing ones, and add the new test to the Commands table.

Then `npm test && npm run build`, and ask the user to check it in Obsidian (the build writes straight into the vault).

8. **A door, and start at it.** Every room has a door; its `eye` stands just inside it, and `look` comes from `startLook` (45° from straight in, toward the far corner away from the door), so the room fills the view on load in Obsidian, on the web page, in the headset (`standAtEye` subtracts `startYaw`) and in the generated screenshot.
9. **Screenshot and Views card, every time.** Every room gets a card on the Views page (`/obsidian-dynamic-widget`, `homePage` in `src/galaxy-server.ts`): add `{ route, title }` to `views`, and add the room to `rooms` in `src/room-shots.ts` (its scene must return `settled()`, `eye`, `look`, `far`), which renders the card's screenshot from the start pose on every plugin load. Never take one by hand. The card links to the room's web page, so a new room ships with Phase 2's route and bundle too.

## Phase 2: WebXR page

Needed for the Views card (step 9), so it ships with every room.

1. `src/<short>-web.ts`, copied from `videos-web.ts` (runs on import; never import it from plugin code).
2. `vite.web.config.ts`: add the entry to the `source` map.
3. `package.json`: a `dev:<short>` script and a `WEB_ENTRY=<short>` step in `build`.
4. `src/galaxy-server.ts`: a route const, an entry in `views`, and a `withCovers(...)` call.
5. `src/room-shots.ts`: an entry in `rooms`, so the card gets its generated screenshot.
6. `CLAUDE.md`: the headset paragraph and the `npm run dev:<short>` row.

## Rules

- Never import `obsidian` in the layout file, and never `node:` at top level anywhere in plugin code.
- Covers always go through `src/cover-cache.ts`; never load originals into WebGL.
- Every new constant gets a name in the layout or scene file, so the CLAUDE.md section can refer to it.
- Commit on `main`, one commit per phase, conventional format (`feat(<room>): …`).
