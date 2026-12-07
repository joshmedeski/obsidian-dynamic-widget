import type { App } from "obsidian";
import type { VideoStoreData } from "./video-store-scene";
import { titleKey } from "./collections";
import { findCover, isFilePrivate, noteDisplayName, simplifyWikiLink } from "./utils";

const KINDS = new Set(["movie", "tv show"]);

const strings = (value: unknown): string[] =>
  [value].flat(2).filter((v): v is string => typeof v === "string").map((v) => simplifyWikiLink(v));

export function collectVideoStoreData(app: App): VideoStoreData {
  const videos = app.vault.getMarkdownFiles().flatMap((file) => {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!frontmatter || !KINDS.has(frontmatter.type) || isFilePrivate(app, file)) return [];
    const found = findCover(app, frontmatter.cover, file.path);
    const kind = frontmatter.type as "movie" | "tv show";
    return [
      {
        id: file.path,
        title: noteDisplayName(app, file),
        kind,
        tmdb: frontmatter.tmdb ? titleKey(kind === "tv show" ? "tv" : "movie", String(frontmatter.tmdb)) : undefined,
        genres: strings(frontmatter.genres),
        formats: strings(frontmatter.formats ?? frontmatter.format),
        released: Date.parse(String(frontmatter.released ?? "")) || 0,
        cover: found && "file" in found ? found.file.path : null,
        coverIssue: found && "issue" in found ? found.issue : undefined,
      },
    ];
  });
  return { videos };
}
