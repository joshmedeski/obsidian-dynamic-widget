import { type App, type TFile, normalizePath, requestUrl } from "obsidian";
import {
  type CollectionTitle,
  type Ledger,
  POSTER_PREFIX,
  type Source,
  type TmdbResponse,
  type Shelf,
  type Watch,
  collectionName,
  directed,
  filmKey,
  matchNote,
  yearOf,
  owners,
  inCollection,
  mediaOf,
  pageLimit,
  parseSource,
  shelvedOf,
  sourceName,
  sourceQueries,
  toTitle,
  writeLedger,
} from "./collections";
import type { CoverCache } from "./cover-cache";
import { noteDisplayName } from "./utils";
import { collectVideoStoreData } from "./video-store-data";
import type { StoreVideo, VideoStoreData } from "./video-store-scene";

export const LEDGER_PATH = "Media/watched.json";
const API = "https://api.themoviedb.org/3";
const IMAGES = "https://image.tmdb.org/t/p";
const MAX_PAGES = 50;

export interface Collection {
  file: TFile;
  name: string;
  source: Source;
}

export type Collections = ReturnType<typeof createCollections>;

export function createCollections(app: App, pluginDir: string, tmdbKey: () => string, covers: CoverCache) {
  const adapter = app.vault.adapter;
  const cacheDir = normalizePath(`${pluginDir}/.cache/tmdb`);

  const list = (): Collection[] =>
    app.vault.getMarkdownFiles().flatMap((file) => {
      const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
      const source = frontmatter?.type === "collection" ? parseSource(frontmatter.tmdb, frontmatter.tv) : null;
      return source ? [{ file, name: collectionName(noteDisplayName(app, file)), source }] : [];
    });

  const api = async <T>(path: string): Promise<T> => {
    const key = tmdbKey().trim();
    if (!key) throw new Error("Add your TMDB key in Dynamic Widget's settings");
    const bearer = key.length > 40;
    const url = `${API}/${path}${bearer ? "" : `${path.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(key)}`}`;
    return (await requestUrl({ url, headers: bearer ? { Authorization: `Bearer ${key}` } : {} })).json as T;
  };

  const fetchTitles = async (source: Source): Promise<CollectionTitle[]> => {
    const titles: CollectionTitle[] = [];
    for (const query of sourceQueries(source)) {
      const found: CollectionTitle[] = [];
      const keep = query.directedBy ? directed(await api<TmdbResponse>(`person/${query.directedBy}/movie_credits`)) : null;
      for (let page = 1, pages = 1; page <= Math.min(pages, pageLimit(query, MAX_PAGES)); page++) {
        const response = await api<TmdbResponse>(query.paged ? `${query.path}${query.path.includes("?") ? "&" : "?"}page=${page}` : query.path);
        for (const item of query.items(response)) {
          const media = mediaOf(item, query);
          if (media && (!keep || keep.has(item.id))) found.push(toTitle(item, media));
        }
        pages = response.total_pages ?? 1;
      }
      titles.push(...(query.limit ? found.slice(0, query.limit) : found));
    }
    return inCollection(titles.filter((t) => source.tv || t.kind === "movie"));
  };

  const titles = async (collection: Collection, refresh = false): Promise<CollectionTitle[]> => {
    const path = `${cacheDir}/${sourceName(collection.source)}.json`;
    if (!refresh && (await adapter.exists(path))) {
      const cached = JSON.parse(await adapter.read(path)) as CollectionTitle[];
      if (cached.every((t) => Array.isArray(t.genres))) return cached;
    }
    const fetched = await fetchTitles(collection.source);
    if (!(await adapter.exists(cacheDir))) await adapter.mkdir(cacheDir);
    await adapter.write(path, JSON.stringify(fetched));
    return fetched;
  };

  const ledger = async (): Promise<Ledger> =>
    (await adapter.exists(LEDGER_PATH)) ? (JSON.parse(await adapter.read(LEDGER_PATH)) as Ledger) : {};

  let writing = Promise.resolve();
  const mark = (key: string, watch: Watch | null): Promise<void> => {
    writing = writing.then(() => write(key, watch)).catch((error: unknown) => console.error(`Couldn't update ${LEDGER_PATH}`, error));
    return writing;
  };

  const write = async (key: string, watch: Watch | null): Promise<void> => {
    const current = await ledger();
    if (watch) current[key] = watch;
    else delete current[key];
    const folder = LEDGER_PATH.split("/").slice(0, -1).join("/");
    if (folder && !(await adapter.exists(folder))) await adapter.mkdir(folder);
    await adapter.write(LEDGER_PATH, writeLedger(current));
  };

  const poster = async (cover: string, full = false): Promise<ArrayBuffer> => {
    const path = cover.slice(POSTER_PREFIX.length);
    if (full) return (await requestUrl({ url: `${IMAGES}/w780${path}` })).arrayBuffer;
    return covers.remote(path, `${IMAGES}/w342${path}`);
  };

  const shelves = async (refresh = false): Promise<Shelf[]> => {
    const found: Shelf[] = [];
    for (const collection of list()) {
      try {
        found.push({ name: collection.name, titles: await titles(collection, refresh) });
      } catch (error) {
        console.warn(`Collections: couldn't load ${collection.name}`, error);
      }
    }
    return found;
  };

  const videoStoreData = async (): Promise<VideoStoreData> => {
    const { videos } = collectVideoStoreData(app);
    const watched = await ledger();
    const notes = new Map(videos.flatMap((v) => (v.tmdb ? [[v.tmdb, v] as const] : [])));
    const byFilm = new Map(videos.flatMap((v) => (v.tmdb ? [] : [[filmKey(v.kind, v.title, yearOf(v.released)), v] as const])));
    for (const v of videos) v.watch = shelvedOf(watched, v.tmdb);
    const all = await shelves();
    const owner = owners(all);
    for (const shelf of all) {
      for (const t of shelf.titles) {
        if (owner.get(t.key) !== shelf.name) continue;
        const note = notes.get(t.key) ?? matchNote(byFilm, t.kind, t.title, t.released);
        if (note) {
          note.collection = shelf.name;
          note.watch ??= shelvedOf(watched, t.key);
          continue;
        }
        const watch = shelvedOf(watched, t.key);
        if (!watch) continue;
        videos.push({
          id: t.key,
          title: t.title,
          kind: t.kind,
          released: t.released,
          genres: t.genres,
          formats: [],
          cover: t.poster ? `${POSTER_PREFIX}${t.poster}` : null,
          collection: shelf.name,
          watch,
        } satisfies StoreVideo);
      }
    }
    return { videos };
  };

  return { list, titles, shelves, ledger, mark, poster, videoStoreData };
}

export const tmdbPage = (key: string) => `https://www.themoviedb.org/${key}`;
