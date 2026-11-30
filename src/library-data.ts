import type { App } from "obsidian";
import type { LibraryData } from "./library-scene";
import { findCover, isFilePrivate, noteDisplayName, simplifyWikiLink } from "./utils";

const READ_FOLDER = "Archives/";

const strings = (value: unknown): string[] =>
  [value].flat(2).filter((v): v is string => typeof v === "string").map((v) => simplifyWikiLink(v));

export function collectLibraryData(app: App): LibraryData {
  const books = app.vault.getMarkdownFiles().flatMap((file) => {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    if (frontmatter?.type !== "book" || isFilePrivate(app, file)) return [];
    const found = findCover(app, frontmatter.cover, file.path);
    return [
      {
        id: file.path,
        title: noteDisplayName(app, file),
        authors: strings(frontmatter.authors ?? frontmatter.author),
        released: Date.parse(String(frontmatter.released ?? "")) || 0,
        read: file.path.startsWith(READ_FOLDER),
        cover: found && "file" in found ? found.file.path : null,
        coverIssue: found && "issue" in found ? found.issue : undefined,
      },
    ];
  });
  return { books };
}
