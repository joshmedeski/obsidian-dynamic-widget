import type { Events, Plugin } from "obsidian";
import { collectGalaxyData } from "./area-galaxy-data";

const REST_PLUGIN_ID = "obsidian-local-rest-api";
const REST_LOADED_EVENT = "obsidian-local-rest-api:loaded";

interface Response {
  type(contentType: string): Response;
  send(body: string): void;
  json(body: unknown): void;
}
interface Route {
  get(handler: (req: unknown, res: Response) => void | Promise<void>): Route;
}
interface RestApi {
  addRoute(path: string): Route;
  addPublicRoute(path: string): Route;
  unregister(): void;
}
interface RestPlugin {
  getPublicApi(manifest: Plugin["manifest"]): RestApi;
}

const page = (script: string) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Area Galaxy</title>
<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: #05060a; color: #e6e8ef; font: 16px system-ui, sans-serif; }
canvas { display: block; }
form { position: fixed; inset: 0; display: grid; place-content: center; gap: 12px; text-align: center; }
input, button { font: inherit; padding: 10px 14px; border-radius: 10px; border: 1px solid #333a4a; background: #11141d; color: inherit; }
</style>
</head>
<body><script type="module" src="${script}"></script></body>
</html>`;

export function registerGalaxyRoutes(plugin: Plugin): void {
  const base = `/${plugin.manifest.id}/galaxy`;
  let api: RestApi | null = null;

  const register = () => {
    api?.unregister();
    const rest = (plugin.app as unknown as { plugins: { plugins: Record<string, RestPlugin | undefined> } }).plugins
      .plugins[REST_PLUGIN_ID];
    api = rest?.getPublicApi(plugin.manifest) ?? null;
    if (!api) return;
    api.addPublicRoute(base).get((_req, res) => res.type("html").send(page(`${base}.js`)));
    api.addPublicRoute(`${base}.js`).get(async (_req, res) => {
      const script = await plugin.app.vault.adapter.read(`${plugin.manifest.dir}/galaxy.js`);
      res.type("application/javascript").send(script);
    });
    api.addRoute(`${base}/data`).get((_req, res) => res.json(collectGalaxyData(plugin.app)));
  };

  plugin.app.workspace.onLayoutReady(register);
  plugin.registerEvent((plugin.app.workspace as Events).on(REST_LOADED_EVENT, register));
  plugin.register(() => api?.unregister());
}
