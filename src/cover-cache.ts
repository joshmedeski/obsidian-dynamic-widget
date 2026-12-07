import { type App, type TFile, normalizePath, requestUrl } from "obsidian";
import { COVER_PX, decodeImage } from "./record-room-scene";

const QUALITY = 0.85;
const REMOTE = "remote-";

function hash(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

async function shrink(bytes: ArrayBuffer, path: string): Promise<ArrayBuffer> {
  const image = await decodeImage(bytes, path);
  const canvas = activeDocument.createElement("canvas");
  canvas.width = canvas.height = COVER_PX;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, COVER_PX, COVER_PX);
  ctx.drawImage(image, 0, 0, COVER_PX, COVER_PX);
  if (image instanceof ImageBitmap) image.close();
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!jpeg) throw new Error("Canvas toBlob returned null");
  return jpeg.arrayBuffer();
}

export type CoverCache = ReturnType<typeof createCoverCache>;

export function createCoverCache(app: App, pluginDir: string) {
  const adapter = app.vault.adapter;
  const dir = normalizePath(`${pluginDir}/.cache/covers`);
  const fileName = (file: TFile) => `${hash(file.path)}-${file.stat.mtime}.jpg`;
  const pending = new Map<string, Promise<ArrayBuffer>>();

  const ensureDir = async () => {
    if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
  };

  const build = async (file: TFile, path: string) => {
    const bytes = await shrink(await app.vault.readBinary(file), file.path);
    await ensureDir();
    await adapter.writeBinary(path, bytes);
    return bytes;
  };

  const once = (path: string, make: () => Promise<ArrayBuffer>): Promise<ArrayBuffer> => {
    const inFlight = pending.get(path);
    if (inFlight) return inFlight;
    const task = (async () => ((await adapter.exists(path)) ? adapter.readBinary(path) : make()))().finally(() =>
      pending.delete(path),
    );
    pending.set(path, task);
    return task;
  };

  const get = (file: TFile): Promise<ArrayBuffer> => {
    const path = `${dir}/${fileName(file)}`;
    return once(path, () => build(file, path));
  };

  const remote = (key: string, url: string): Promise<ArrayBuffer> => {
    const path = `${dir}/${REMOTE}${hash(key)}.jpg`;
    return once(path, async () => {
      const bytes = await shrink((await requestUrl({ url })).arrayBuffer, url);
      await ensureDir();
      await adapter.writeBinary(path, bytes);
      return bytes;
    });
  };

  const warm = async (files: TFile[]) => {
    await ensureDir();
    const keep = new Set(files.map(fileName));
    for (const path of (await adapter.list(dir)).files) {
      const name = path.split("/").pop() ?? path;
      if (!keep.has(name) && !name.startsWith(REMOTE)) await adapter.remove(path).catch(() => {});
    }
    for (const file of files) {
      await get(file).catch((error: unknown) => console.warn(`Record Room: couldn't cache ${file.path}`, error));
    }
  };

  return { get, remote, warm };
}
