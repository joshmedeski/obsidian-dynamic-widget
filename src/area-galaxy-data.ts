import type { App, TFile } from "obsidian";
import type { GalaxyNote } from "./area-galaxy";
import type { GalaxyData, GalaxyDataNote } from "./area-galaxy-scene";
import { areasOf, getAllAreaFiles } from "./areas-hierarchy";
import { DAYS, parseMet } from "./area-galaxy";
import { areaIcon, dayFileNameRegex, FOLDER_ICONS, formatDayNoteTitle, isValidHex, noteBullet } from "./utils";

const NORTH_STAR_PATH = "Brain/North Star.md";
const BRAIN_FOLDER = "Brain/";
const DAYS_FOLDER = "Days/";
const ARCHIVES_FOLDER = "Archives/";
const ASSETS_FOLDER = "Assets/";
const PEOPLE_FOLDER = "Relationships/";

function archivedAreaFiles(app: App, live: Set<string>): TFile[] {
  return app.vault
    .getMarkdownFiles()
    .filter((f) => f.path.startsWith(ARCHIVES_FOLDER) && f.path.split("/").length === 2)
    .filter((f) => app.metadataCache.getFileCache(f)?.frontmatter?.type === "area")
    .filter((f) => !live.has(f.basename));
}

function kindOf(path: string): GalaxyNote["kind"] {
  if (path === NORTH_STAR_PATH) return "north";
  if (path.startsWith(BRAIN_FOLDER)) return "brain";
  if (path.startsWith(DAYS_FOLDER)) return "day";
  return "note";
}

const toNote = (app: App, file: TFile, anchor: string | null, backlinks: number): GalaxyDataNote => ({
  id: file.path,
  title: dayFileNameRegex.test(file.basename) ? formatDayNoteTitle(file.basename) : file.basename,
  icon: noteBullet(app, file, ""),
  kind: kindOf(file.path),
  person: file.path.startsWith(PEOPLE_FOLDER),
  met: parseMet(app.metadataCache.getFileCache(file)?.frontmatter?.met_on),
  project: app.metadataCache.getFileCache(file)?.frontmatter?.type === "project",
  folder: file.path.includes("/") ? file.path.split("/")[0] : null,
  areas: areasOf(app, file),
  anchor,
  words: file.stat.size / 6,
  backlinks,
  modified: file.stat.mtime,
});

export function galaxyNote(app: App, path: string): GalaxyDataNote | null {
  const file = app.vault.getFileByPath(path);
  if (!file || file.extension !== "md" || path.startsWith(ASSETS_FOLDER)) return null;
  const backlinks = Object.values(app.metadataCache.resolvedLinks).filter((targets) => path in targets).length;
  return toNote(app, file, null, backlinks);
}

export function collectGalaxyData(app: App): GalaxyData {
  const liveFiles = getAllAreaFiles(app);
  const archivedFiles = archivedAreaFiles(app, new Set(liveFiles.map((f) => f.basename)));
  const archived = new Set(archivedFiles.map((f) => f.basename));
  const areaFiles = [...liveFiles, ...archivedFiles];
  const anchorPaths = new Set(areaFiles.map((f) => f.path));
  const files = app.vault.getMarkdownFiles().filter((f) => !f.path.startsWith(ASSETS_FOLDER));
  const { resolvedLinks } = app.metadataCache;

  const backlinks = new Map<string, number>();
  for (const source of Object.keys(resolvedLinks)) {
    for (const target of Object.keys(resolvedLinks[source])) backlinks.set(target, (backlinks.get(target) ?? 0) + 1);
  }

  const indexOf = new Map(files.map((f, i) => [f.path, i]));
  const links: [number, number][] = [];
  for (const source of Object.keys(resolvedLinks)) {
    const a = indexOf.get(source);
    if (a === undefined) continue;
    for (const target of Object.keys(resolvedLinks[source])) {
      const b = indexOf.get(target);
      if (b !== undefined && b !== a) links.push([a, b]);
    }
  }

  return {
    areas: areaFiles.map((file) => {
      const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
      const color = frontmatter?.color;
      const priority = Number(frontmatter?.priority);
      return {
        name: file.basename,
        parent: areasOf(app, file)[0] ?? null,
        archived: archived.has(file.basename),
        color: isValidHex(color) ? color.trim() : null,
        priority: frontmatter?.priority != null && Number.isFinite(priority) ? priority : null,
        path: file.path,
        icon: areaIcon(app, file.basename) ?? null,
      };
    }),
    notes: files.map((file) =>
      toNote(app, file, anchorPaths.has(file.path) ? file.basename : null, backlinks.get(file.path) ?? 0),
    ),
    links,
    labelIcons: { [DAYS]: FOLDER_ICONS.Days },
  };
}

export async function collectAreaLibraryData(app: App): Promise<GalaxyData & { northText: string }> {
  const file = app.vault.getFileByPath(NORTH_STAR_PATH);
  const text = file ? await app.vault.cachedRead(file) : "";
  return { ...collectGalaxyData(app), northText: text.replace(/^---\n[\s\S]*?\n---\n/, "") };
}
