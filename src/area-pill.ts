import type { App, TFile } from "obsidian";
import { getAreaAncestors } from "./areas-hierarchy";
import {
  isFilePrivate,
  isValidHex,
  redactText,
  resolveAreaFile,
  simplifyWikiLink,
  inFolder
} from "./utils";

function lineage(app: App, area: string): string[] {
  const file = resolveAreaFile(app, area);
  if (!file || inFolder(file.path, "areas")) return [area, ...getAreaAncestors(app, area)];
  const parent = noteAreas(app, file)[0];
  return parent ? [area, parent, ...getAreaAncestors(app, parent)] : [area];
}

function isAreaPrivate(app: App, area: string, privateMode: boolean): boolean {
  if (!privateMode) return false;
  return lineage(app, area).some((name) => {
    const file = resolveAreaFile(app, name);
    return file ? inFolder(file.path, "relationships") || isFilePrivate(app, file) : false;
  });
}

export function areaColor(app: App, area: string | undefined, privateMode: boolean): string | null {
  if (!area || isAreaPrivate(app, area, privateMode)) return null;
  for (const name of lineage(app, area)) {
    const file = resolveAreaFile(app, name);
    const color = file ? app.metadataCache.getFileCache(file)?.frontmatter?.color : undefined;
    if (isValidHex(color)) return color.trim();
  }
  return null;
}

export function noteAreas(app: App, file: TFile): string[] {
  const raw: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.areas;
  const list = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  return list.filter((v): v is string => typeof v === "string").map(simplifyWikiLink);
}

export function appendAreaPills(el: HTMLElement, app: App, areas: string[], privateMode: boolean): void {
  for (const area of areas) {
    const hidden = isAreaPrivate(app, area, privateMode);
    const pill = el.createSpan({ text: hidden ? redactText(area) : area, cls: "area-pill" });
    if (hidden) pill.addClass("dynamic-widget-private");
    const color = areaColor(app, area, privateMode);
    if (color) pill.style.setProperty("--area-color", color);
  }
}
