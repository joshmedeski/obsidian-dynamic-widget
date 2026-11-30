import type { Events, Plugin } from "obsidian";
import { collectGalaxyData, galaxyNote } from "./area-galaxy-data";
import { openNotePath } from "./area-galaxy-view";
import type { CoverCache } from "./cover-cache";
import { collectRecordRoomData } from "./record-room-data";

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

const page = (script: string, title: string) => `<!doctype html>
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
.help { position: fixed; right: 16px; top: 16px; max-width: min(640px, calc(100vw - 32px)); padding: 12px 16px; border-radius: 12px; background: rgba(10, 12, 20, 0.85); border: 1px solid #333a4a; font-size: 14px; }
.help summary { cursor: pointer; font-weight: 600; }
.help table { margin-top: 8px; border-collapse: collapse; }
.help td { padding: 3px 12px 3px 0; vertical-align: top; }
.help td:first-child { font-weight: 600; white-space: nowrap; }
.help td:last-child { color: #8a90a0; }
input, button { font: inherit; padding: 10px 14px; border-radius: 10px; border: 1px solid #333a4a; background: #11141d; color: inherit; }
</style>
</head>
<body><h1 class="title">${title}</h1><script type="module" src="${script}"></script></body>
</html>`;

export function registerGalaxyRoutes(plugin: Plugin, covers: CoverCache): void {
  const base = `/${plugin.manifest.id}/galaxy`;
  const records = `/${plugin.manifest.id}/records`;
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
    const web = (route: string, title: string) => {
      const rest = api as RestApi;
      const script = `${plugin.manifest.dir}/${route.split("/").pop()}.js`;
      rest.addPublicRoute(route).get((_req, res) => res.type("html").send(page(`${route}.js`, title)));
      rest.addPublicRoute(`${route}.js`).get(async (_req, res) => {
        res.type("application/javascript").send(await plugin.app.vault.adapter.read(script));
      });
      rest.addPublicRoute(`${route}/version`).get(async (_req, res) => {
        res.type("text/plain").send(String((await plugin.app.vault.adapter.stat(script))?.mtime ?? 0));
      });
    };
    web(base, "Josh's Galaxy");
    web(records, "Record Room");
    let coverPaths = new Set<string>();
    const recordData = () => {
      const data = collectRecordRoomData(plugin.app);
      coverPaths = new Set(data.albums.flatMap((a) => (a.cover ? [a.cover] : [])));
      return data;
    };
    api.addRoute(`${records}/data`).get((_req, res) => res.json(recordData()));
    api.addRoute(`${records}/cover`).get(async (req, res) => {
      const path = req.query.path ?? "";
      if (!coverPaths.has(path)) recordData();
      const file = coverPaths.has(path) ? plugin.app.vault.getFileByPath(path) : null;
      if (!file) return res.status(404).send("Not an album cover");
      res.type("jpg").send(Buffer.from(await covers.get(file)));
    });
    api.addRoute(`${base}/active`).get((_req, res) =>
      res.json({ path: active, note: active ? galaxyNote(plugin.app, active) : null }),
    );
    api.addRoute(`${base}/data`).get((_req, res) => res.json(collectGalaxyData(plugin.app)));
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
