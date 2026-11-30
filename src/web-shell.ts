import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";

const KEY_STORAGE = "area-galaxy-api-key";
const LABEL_PX = 64;
const RELOAD_POLL_MS = 1500;
const LIT_TEXT = "#05060a";

function apiKey(): string | null {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("key");
  if (fromHash) {
    localStorage.setItem(KEY_STORAGE, fromHash);
    history.replaceState(null, "", location.pathname);
  }
  return localStorage.getItem(KEY_STORAGE);
}

function askForKey(message: string): void {
  const form = document.createElement("form");
  form.innerHTML = `<p></p><input type="password" placeholder="Local REST API key" autocomplete="off"><button>Open</button>`;
  (form.querySelector("p") as HTMLElement).textContent = message;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    localStorage.setItem(KEY_STORAGE, (form.querySelector("input") as HTMLInputElement).value.trim());
    location.reload();
  });
  document.body.appendChild(form);
}

export type Panel = Mesh<PlaneGeometry, MeshBasicMaterial>;
const PANEL = new PlaneGeometry(1, 1);

export function textPanel(lines: { text: string; color: string; weight: number }[], pill?: string): Panel {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const font = (weight: number) => `${weight} ${LABEL_PX * 0.75}px system-ui, sans-serif`;
  const width = Math.max(
    ...lines.map((l) => {
      ctx.font = font(l.weight);
      return ctx.measureText(l.text).width;
    }),
  );
  canvas.width = Math.ceil(width + LABEL_PX * (pill ? 1 : 0.5));
  canvas.height = LABEL_PX * lines.length;
  if (pill) {
    ctx.fillStyle = pill;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
    ctx.fill();
  }
  lines.forEach((l, i) => {
    ctx.font = font(l.weight);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = pill ? 0 : 8;
    ctx.fillStyle = pill ? LIT_TEXT : l.color;
    ctx.fillText(l.text, canvas.width / 2, LABEL_PX * (i + 0.5));
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Mesh(
    PANEL,
    new MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }),
  );
  sprite.userData.aspect = canvas.width / canvas.height;
  sprite.userData.lines = lines.length;
  sprite.renderOrder = 10;
  return sprite;
}

function watchForRebuilds(base: string): void {
  const version = () =>
    fetch(`${base}/version`, { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null);
  void version().then((loaded) => {
    setInterval(async () => {
      const current = await version();
      if (loaded && current && current !== loaded) location.reload();
    }, RELOAD_POLL_MS);
  });
}

export interface Connection<T> {
  data: T;
  auth: Record<string, string>;
  base: string;
  openNote(path: string): void;
}

export async function connect<T>(): Promise<Connection<T> | null> {
  const key = apiKey();
  if (!key) {
    askForKey("Paste the Local REST API key from Obsidian's settings.");
    return null;
  }
  const auth = { Authorization: `Bearer ${key}` };
  const base = location.pathname.replace(/\/$/, "");
  watchForRebuilds(base);
  const response = await fetch(`${base}/data`, { headers: auth });
  if (response.status === 401 || response.status === 403) {
    localStorage.removeItem(KEY_STORAGE);
    askForKey("That key was rejected. Paste the current one.");
    return null;
  }
  return {
    data: (await response.json()) as T,
    auth,
    base,
    openNote: (path) => void fetch(`/open/${encodeURI(path)}?newLeaf=true`, { method: "POST", headers: auth }),
  };
}
