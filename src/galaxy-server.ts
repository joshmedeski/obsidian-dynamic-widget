import type { Events, Plugin } from "obsidian";
import { collectAreaLibraryData, collectGalaxyData, galaxyNote } from "./area-galaxy-data";
import { openNotePath } from "./area-galaxy-view";
import { POSTER_PREFIX } from "./collections";
import type { Collections } from "./collections-data";
import type { CoverCache } from "./cover-cache";
import { shotPath } from "./room-shots";
import { collectRecordRoomData } from "./record-room-data";
import { collectLibraryData } from "./library-data";

const REST_PLUGIN_ID = "obsidian-local-rest-api";
const REST_LOADED_EVENT = "obsidian-local-rest-api:loaded";

interface Request {
  query: Record<string, string | undefined>;
}
interface Response {
  type(contentType: string): Response;
  status(code: number): Response;
  send(body: string | Buffer): void;
  json(body: unknown): void;
}
interface Route {
  get(handler: (req: Request, res: Response) => void | Promise<void>): Route;
}
interface RestApi {
  addRoute(path: string): Route;
  addPublicRoute(path: string): Route;
  unregister(): void;
}
interface RestPlugin {
  getPublicApi(manifest: Plugin["manifest"]): RestApi;
}

const page = (script: string, title: string, home: string) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: #05060a; color: #e6e8ef; font: 16px system-ui, sans-serif; }
canvas { display: block; }
form { position: fixed; inset: 0; display: grid; place-content: center; gap: 12px; text-align: center; }
.title { position: fixed; left: 16px; top: 16px; margin: 0; font-size: 20px; font-weight: 600; letter-spacing: 0.02em; pointer-events: none; }
.title a { pointer-events: auto; color: inherit; text-decoration: none; margin-right: 8px; padding: 2px 10px; border-radius: 10px; border: 1px solid #333a4a; background: rgba(10, 12, 20, 0.85); }
.help { position: fixed; right: 16px; top: 16px; max-width: min(640px, calc(100vw - 32px)); padding: 12px 16px; border-radius: 12px; background: rgba(10, 12, 20, 0.85); border: 1px solid #333a4a; font-size: 14px; }
.help summary { cursor: pointer; font-weight: 600; }
.help table { margin-top: 8px; border-collapse: collapse; }
.help td { padding: 3px 12px 3px 0; vertical-align: top; }
.help td:first-child { font-weight: 600; white-space: nowrap; }
.help td:last-child { color: #8a90a0; }
input, button { font: inherit; padding: 10px 14px; border-radius: 10px; border: 1px solid #333a4a; background: #11141d; color: inherit; }
</style>
</head>
<body><h1 class="title"><a href="${home}" title="All views">⌂</a>${title}</h1><script type="module" src="${script}"></script></body>
</html>`;

const HOME_TITLE = "Josh's Second Brain";

const homePage = (views: { route: string; title: string }[]) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${HOME_TITLE}</title>
<style>
body { margin: 0; min-height: 100vh; background: #05060a; color: #e6e8ef; font: 16px system-ui, sans-serif; }
h1 { margin: 0; padding: 48px 48px 0; font-size: 44px; font-weight: 700; letter-spacing: -0.02em; }
main { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 32px; padding: 32px 48px 48px; }
a { display: block; color: inherit; text-decoration: none; border-radius: 20px; overflow: hidden; background: #11141d; border: 1px solid #333a4a; transition: transform 150ms ease, border-color 150ms ease; }
a:hover, a:focus-visible { transform: scale(1.02); border-color: #8a90a0; }
img { display: block; width: 100%; aspect-ratio: 2 / 1; object-fit: cover; }
h2 { margin: 0; padding: 20px 24px; font-size: 28px; font-weight: 600; }
</style>
</head>
<body><h1>${HOME_TITLE}</h1><main>${views
  .map((v) => `<a href="${v.route}"><img src="${v.route}.jpg" alt=""><h2>${v.title}</h2></a>`)
  .join("")}</main></body>
</html>`;

export function registerGalaxyRoutes(plugin: Plugin, covers: CoverCache, collections: Collections): void {
  const base = `/${plugin.manifest.id}/galaxy`;
  const records = `/${plugin.manifest.id}/records`;
  const videos = `/${plugin.manifest.id}/videos`;
  const library = `/${plugin.manifest.id}/library`;
  const city = `/${plugin.manifest.id}/city`;
  const areaLibrary = `/${plugin.manifest.id}/area-library`;
  let api: RestApi | null = null;
  let active: string | null = null;
  const track = () => {
    const path = openNotePath(plugin.app);
    if (path !== undefined) active = path;
  };

  const register = () => {
    api?.unregister();
    const rest = (plugin.app as unknown as { plugins: { plugins: Record<string, RestPlugin | undefined> } }).plugins
      .plugins[REST_PLUGIN_ID];
    api = rest?.getPublicApi(plugin.manifest) ?? null;
    if (!api) return;
    const home = `/${plugin.manifest.id}`;
    const views = [
      { route: base, title: "Galaxy" },
      { route: records, title: "Record Room" },
      { route: videos, title: "Video Store" },
      { route: library, title: "Library" },
      { route: city, title: "City" },
      { route: areaLibrary, title: "Area Library" },
    ];
    api.addPublicRoute(home).get((_req, res) => res.type("html").send(homePage(views)));
    for (const { route, title } of views) {
      const rest = api;
      const file = `${plugin.manifest.dir}/${route.split("/").pop()}`;
      const script = `${file}.js`;
      rest.addPublicRoute(route).get((_req, res) => res.type("html").send(page(`${route}.js`, title, home)));
      rest.addPublicRoute(`${route}.jpg`).get(async (_req, res) => {
        const shot = shotPath(plugin.manifest.dir ?? "", route.split("/").pop() ?? "");
        const adapter = plugin.app.vault.adapter;
        res.type("jpg").send(Buffer.from(await adapter.readBinary((await adapter.exists(shot)) ? shot : `${file}.jpg`)));
      });
      rest.addPublicRoute(`${route}.js`).get(async (_req, res) => {
        res.type("application/javascript").send(await plugin.app.vault.adapter.read(script));
      });
      rest.addPublicRoute(`${route}/version`).get(async (_req, res) => {
        res.type("text/plain").send(String((await plugin.app.vault.adapter.stat(script))?.mtime ?? 0));
      });
    }
    const withCovers = <T>(route: string, collect: () => T | Promise<T>, covered: (data: T) => (string | null)[]) => {
      const rest = api as RestApi;
      let coverPaths = new Set<string>();
      const data = async () => {
        const result = await collect();
        coverPaths = new Set(covered(result).filter((c): c is string => !!c));
        return result;
      };
      rest.addRoute(`${route}/data`).get(async (_req, res) => res.json(await data()));
      rest.addRoute(`${route}/cover`).get(async (req, res) => {
        const path = req.query.path ?? "";
        if (!coverPaths.has(path)) await data();
        if (path.startsWith(POSTER_PREFIX) && coverPaths.has(path)) {
          return res.type("jpg").send(Buffer.from(await collections.poster(path, !!req.query.full)));
        }
        const file = coverPaths.has(path) ? plugin.app.vault.getFileByPath(path) : null;
        if (!file) return res.status(404).send("Not a cover");
        if (req.query.full) return res.type(file.extension).send(Buffer.from(await plugin.app.vault.readBinary(file)));
        res.type("jpg").send(Buffer.from(await covers.get(file)));
      });
    };
    withCovers(records, () => collectRecordRoomData(plugin.app), (d) => d.albums.map((a) => a.cover));
    api.addRoute(`${records}/note`).get(async (req, res) => {
      const path = req.query.path ?? "";
      const known = collectRecordRoomData(plugin.app).albums.some((a) => a.id === path);
      const file = known ? plugin.app.vault.getFileByPath(path) : null;
      if (!file) return res.status(404).send("Not a record");
      const text = await plugin.app.vault.cachedRead(file);
      const end = plugin.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
      res.type("text/plain").send(text.slice(end).trim());
    });
    withCovers(videos, () => collections.videoStoreData(), (d) => d.videos.map((v) => v.cover));
    withCovers(library, () => collectLibraryData(plugin.app), (d) => d.books.map((b) => b.cover));
    api.addRoute(`${base}/active`).get((_req, res) =>
      res.json({ path: active, note: active ? galaxyNote(plugin.app, active) : null }),
    );
    api.addRoute(`${base}/data`).get((_req, res) => res.json(collectGalaxyData(plugin.app)));
    api.addRoute(`${city}/data`).get((_req, res) => res.json(collectGalaxyData(plugin.app)));
    api.addRoute(`${areaLibrary}/data`).get(async (_req, res) => res.json(await collectAreaLibraryData(plugin.app)));
  };

  plugin.app.workspace.onLayoutReady(() => {
    track();
    register();
  });
  plugin.registerEvent(plugin.app.workspace.on("active-leaf-change", track));
  plugin.registerEvent(plugin.app.workspace.on("file-open", track));
  plugin.registerEvent((plugin.app.workspace as Events).on(REST_LOADED_EVENT, register));
  plugin.register(() => api?.unregister());
}
