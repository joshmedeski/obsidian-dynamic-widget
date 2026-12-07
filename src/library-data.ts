import type { App } from "obsidian";
import type { LibraryData } from "./library-scene";
import { findCover, noteDisplayName, simplifyWikiLink } from "./utils";

const READ_FOLDER = "Archives/";
const READING_FOLDER = "Projects/Active/";

const strings = (value: unknown): string[] =>
  [value].flat(2).filter((v): v is string => typeof v === "string").map((v) => simplifyWikiLink(v));

export function collectLibraryData(app: App): LibraryData {
  const books = app.vault.getMarkdownFiles().flatMap((file) => {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    if (frontmatter?.type !== "book") return [];
    const found = findCover(app, frontmatter.cover, file.path);
    return [
      {
        id: file.path,
        title: noteDisplayName(app, file),
        authors: strings(frontmatter.authors ?? frontmatter.author),
        released: Date.parse(String(frontmatter.released ?? "")) || 0,
        read: file.path.startsWith(READ_FOLDER),
        reading: file.path.startsWith(READING_FOLDER),
        cover: found && "file" in found ? found.file.path : null,
        coverIssue: found && "issue" in found ? found.issue : undefined,
      },
    ];
  });
  return { books };
}
