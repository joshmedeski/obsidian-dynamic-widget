import type { App } from "obsidian";
import type { RecordRoomData } from "./record-room-scene";
import { findCover, isFilePrivate, noteDisplayName, simplifyWikiLink } from "./utils";

const ARTIST_FIELD = "artists";
const GENRES_FIELD = "genres";
const PURCHASED_FIELD = "purchased";
const RELEASED_FIELD = "released";
const FORMAT_FIELDS = ["format", "formats"];
const OWNED_FORMAT = "vinyl";

function text(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" ? simplifyWikiLink(first) : "";
}

function isVinyl(frontmatter: Record<string, unknown>): boolean {
  return FORMAT_FIELDS.flatMap((field) => [frontmatter[field]].flat(2)).some(
    (value) => typeof value === "string" && simplifyWikiLink(value).toLowerCase() === OWNED_FORMAT,
  );
}

export function collectRecordRoomData(app: App): RecordRoomData {
  const albums = app.vault
    .getMarkdownFiles()
    .filter((file) => {
      const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
      return frontmatter?.type === "album" && isVinyl(frontmatter) && !isFilePrivate(app, file);
    })
    .map((file) => {
      const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
      const found = findCover(app, frontmatter.cover, file.path);
      return {
        id: file.path,
        title: noteDisplayName(app, file),
        artist: text(frontmatter[ARTIST_FIELD]),
        genres: [frontmatter[GENRES_FIELD]].flat().filter((g): g is string => typeof g === "string").map(simplifyWikiLink),
        purchased: Date.parse(String(frontmatter[PURCHASED_FIELD] ?? "")) || 0,
        released: Date.parse(String(frontmatter[RELEASED_FIELD] ?? "")) || 0,
        cover: found && "file" in found ? found.file.path : null,
        coverIssue: found && "issue" in found ? found.issue : undefined,
      };
    });
  return { albums };
}
