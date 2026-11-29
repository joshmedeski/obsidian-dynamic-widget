import type { App, TFile } from "obsidian";
import { isFilePrivate, normalizeAreasFrontmatter, simplifyWikiLink } from "./utils";

export interface AreaNode {
  file: TFile;
  priority: number | null;
  children: AreaNode[];
}

export function getTopLevelAreas(app: App): TFile[] {
  const areaFiles = app.vault.getFiles().filter(
    (f) =>
      f.path.startsWith("Areas/") &&
      f.extension === "md" &&
      f.path.split("/").length === 2,
  );

  const topLevel = areaFiles.filter((f) => {
    const metadata = app.metadataCache.getFileCache(f);
    const areas = metadata?.frontmatter?.areas;
    return !areas || (Array.isArray(areas) && areas.length === 0);
  });

  topLevel.sort((a, b) => {
    const aMeta = app.metadataCache.getFileCache(a);
    const bMeta = app.metadataCache.getFileCache(b);
    const aPriority = aMeta?.frontmatter?.priority;
    const bPriority = bMeta?.frontmatter?.priority;

    if (aPriority == null && bPriority == null)
      return a.basename.localeCompare(b.basename);
    if (aPriority == null) return 1;
    if (bPriority == null) return -1;
    return aPriority - bPriority;
  });

  return topLevel;
}

export function getChildAreas(app: App, parentName: string): TFile[] {
  return app.vault
    .getFiles()
    .filter((f: TFile) => {
      if (
        !f.path.startsWith("Areas/") ||
        f.extension !== "md" ||
        f.path.split("/").length !== 2
      )
        return false;
      const metadata = app.metadataCache.getFileCache(f);
      const areas = metadata?.frontmatter?.areas;
      if (!areas) return false;
      return normalizeAreasFrontmatter(areas)
        .map(simplifyWikiLink)
        .includes(parentName);
    })
    .sort((a, b) => a.basename.localeCompare(b.basename));
}

export function getAreaHierarchy(app: App): AreaNode[] {
  const topLevel = getTopLevelAreas(app);

  return topLevel.map((file) => {
    const meta = app.metadataCache.getFileCache(file);
    const priority = meta?.frontmatter?.priority ?? null;

    const children = getChildAreas(app, file.basename).map((childFile) => {
      const childMeta = app.metadataCache.getFileCache(childFile);
      const childPriority = childMeta?.frontmatter?.priority ?? null;

      const grandchildren = getChildAreas(app, childFile.basename).map(
        (gcFile) => {
          const gcMeta = app.metadataCache.getFileCache(gcFile);
          return {
            file: gcFile,
            priority: gcMeta?.frontmatter?.priority ?? null,
            children: [],
          };
        },
      );

      return {
        file: childFile,
        priority: childPriority,
        children: grandchildren,
      };
    });

    return { file, priority, children };
  });
}

export function areaOrder(app: App): Map<string, number> {
  const order = new Map<string, number>();
  const walk = (node: AreaNode) => {
    order.set(node.file.basename, order.size);
    node.children.forEach(walk);
  };
  getAreaHierarchy(app).forEach(walk);
  return order;
}

export function findAreaNode(app: App, name: string): AreaNode | null {
  const walk = (nodes: AreaNode[]): AreaNode | null => {
    for (const node of nodes) {
      if (node.file.basename === name) return node;
      const found = walk(node.children);
      if (found) return found;
    }
    return null;
  };
  return walk(getAreaHierarchy(app));
}

/** Collect all area names under a node (the node itself + all descendants) */
export function collectAreaNames(node: AreaNode): string[] {
  const names = [node.file.basename];
  for (const child of node.children) {
    names.push(...collectAreaNames(child));
  }
  return names;
}

export function getAllAreaFiles(app: App): TFile[] {
  return app.vault
    .getFiles()
    .filter(
      (f) =>
        f.path.startsWith("Areas/") &&
        f.extension === "md" &&
        f.path.split("/").length === 2,
    )
    .sort((a, b) => a.basename.localeCompare(b.basename));
}

/** Parent chain of an area, nearest parent first. */
export function getAreaAncestors(app: App, areaName: string): string[] {
  const byName = new Map(getAllAreaFiles(app).map((f) => [f.basename, f]));
  const chain: string[] = [];
  const seen = new Set<string>([areaName]);
  let current = areaName;

  for (;;) {
    const file = byName.get(current);
    if (!file) break;
    const raw = app.metadataCache.getFileCache(file)?.frontmatter?.areas;
    if (!raw) break;
    const parent = normalizeAreasFrontmatter(raw).map(simplifyWikiLink)[0];
    // A cycle in the frontmatter would otherwise spin here forever.
    if (!parent || seen.has(parent)) break;
    chain.push(parent);
    seen.add(parent);
    current = parent;
  }

  return chain;
}

export function areasOf(app: App, file: TFile): string[] {
  const raw = app.metadataCache.getFileCache(file)?.frontmatter?.areas;
  if (!raw) return [];
  return normalizeAreasFrontmatter(raw).map(simplifyWikiLink);
}

export function visibleAreaFiles(app: App): TFile[] {
  const all = getAllAreaFiles(app);
  const fileByName = new Map(all.map((f) => [f.basename, f]));
  const hidden = (file: TFile): boolean => {
    const seen = new Set<string>();
    for (let f: TFile | undefined = file; f && !seen.has(f.basename); f = fileByName.get(areasOf(app, f)[0])) {
      seen.add(f.basename);
      if (isFilePrivate(app, f)) return true;
    }
    return false;
  };
  return all.filter((f) => !hidden(f));
}
