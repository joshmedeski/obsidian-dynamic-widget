export type Watch = "seen" | "want" | "skip";
export type Shelved = Exclude<Watch, "skip">;
export type Ledger = Record<string, string>;
const WATCHES = new Set<string>(["seen", "want", "skip"]);
export type Media = "movie" | "tv";

export interface CollectionTitle {
  key: string;
  title: string;
  kind: "movie" | "tv show";
  released: number;
  poster: string | null;
  genres: string[];
}

export interface Source {
  kind: "company" | "keyword" | "collection" | "list" | "person" | "top_rated";
  id: number;
  tv: boolean;
}

export interface TmdbItem {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  genre_ids?: number[];
  media_type?: string;
  job?: string;
}

export interface TmdbResponse {
  results?: TmdbItem[];
  parts?: TmdbItem[];
  items?: TmdbItem[];
  crew?: TmdbItem[];
  total_pages?: number;
}

export interface Query {
  path: string;
  media: Media | null;
  paged: boolean;
  limit?: number;
  directedBy?: number;
  items: (response: TmdbResponse) => TmdbItem[];
}

export const GENRES: Record<number, string> = {
  12: "Adventure",
  14: "Fantasy",
  16: "Animation",
  18: "Drama",
  27: "Horror",
  28: "Action",
  35: "Comedy",
  36: "History",
  37: "Western",
  53: "Thriller",
  80: "Crime",
  99: "Documentary",
  878: "Science Fiction",
  9648: "Mystery",
  10402: "Music",
  10749: "Romance",
  10751: "Family",
  10752: "War",
  10759: "Action & Adventure",
  10762: "Kids",
  10763: "News",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10766: "Soap",
  10767: "Talk",
  10768: "War & Politics",
  10770: "TV Movie",
};

export const POSTER_PREFIX = "tmdb:";
export const FEATURE_MINUTES = 40;
export const TOP_RATED = 200;
export const PAGE_SIZE = 20;
export const TOP_RATED_MIN_VOTES = 5000;

export function parseSource(value: unknown, tv: unknown = true): Source | null {
  const match = /^(company|keyword|collection|list|person|top_rated)(?:\/(\d+))?$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const kind = match[1] as Source["kind"];
  const id = match[2] ? Number(match[2]) : kind === "top_rated" ? TOP_RATED : null;
  return id === null ? null : { kind, id, tv: tv !== false };
}

export const sourceName = (s: Source) => `${s.kind}-${s.id}-features${s.tv ? "" : "-no-tv"}`;

export function sourceQueries(s: Source): Query[] {
  switch (s.kind) {
    case "collection":
      return [{ path: `collection/${s.id}`, media: "movie", paged: false, items: (r) => r.parts ?? [] }];
    case "list":
      return [{ path: `list/${s.id}`, media: null, paged: true, items: (r) => r.items ?? [] }];
    case "person":
      return [{ path: `discover/movie?with_crew=${s.id}&with_runtime.gte=${FEATURE_MINUTES}`, media: "movie", paged: true, directedBy: s.id, items: (r) => r.results ?? [] }];
    case "top_rated":
      return [{ path: `discover/movie?sort_by=vote_average.desc&vote_count.gte=${TOP_RATED_MIN_VOTES}&with_runtime.gte=${FEATURE_MINUTES}`, media: "movie", paged: true, limit: s.id, items: (r) => r.results ?? [] }];
  }
  const filter = s.kind === "company" ? "with_companies" : "with_keywords";
  const discover = (path: string, media: Media): Query => ({ path, media, paged: true, items: (r) => r.results ?? [] });
  return [
    discover(`discover/movie?${filter}=${s.id}&with_runtime.gte=${FEATURE_MINUTES}`, "movie"),
    discover(`discover/tv?${filter}=${s.id}`, "tv"),
  ].filter((q) => s.tv || q.media === "movie");
}

export const mediaOf = (item: TmdbItem, query: Query): Media | null =>
  query.media ?? (item.media_type === "movie" || item.media_type === "tv" ? item.media_type : null);

export const directed = (credits: TmdbResponse) => new Set((credits.crew ?? []).filter((c) => c.job === "Director").map((c) => c.id));

export const pageLimit = (query: Query, max: number) => (query.limit ? Math.ceil(query.limit / PAGE_SIZE) : query.paged ? max : 1);

export const titleKey = (media: Media, id: number | string) => `${media}/${id}`;

export const toTitle = (item: TmdbItem, media: Media): CollectionTitle => ({
  key: titleKey(media, item.id),
  title: item.title ?? item.name ?? "Untitled",
  kind: media === "tv" ? "tv show" : "movie",
  released: Date.parse(item.release_date || item.first_air_date || "") || 0,
  poster: item.poster_path ?? null,
  genres: (item.genre_ids ?? []).flatMap((id) => (GENRES[id] ? [GENRES[id]] : [])),
});

const releasedAsc = (a: CollectionTitle, b: CollectionTitle) =>
  (a.released || Number.MAX_SAFE_INTEGER) - (b.released || Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title);

export function inCollection(titles: CollectionTitle[]): CollectionTitle[] {
  const seen = new Set<string>();
  return titles.filter((t) => !seen.has(t.key) && seen.add(t.key)).sort(releasedAsc);
}

export const watchOf = (ledger: Ledger, key: string | undefined): Watch | undefined =>
  key && WATCHES.has(ledger[key]) ? (ledger[key] as Watch) : undefined;

export const unsorted = (titles: CollectionTitle[], ledger: Ledger) => titles.filter((t) => !watchOf(ledger, t.key));

export const shelvedOf = (ledger: Ledger, key: string | undefined): Shelved | undefined => {
  const watch = watchOf(ledger, key);
  return watch === "skip" ? undefined : watch;
};

export interface Shelf {
  name: string;
  titles: CollectionTitle[];
}

const normalTitle = (title: string) =>
  title.toLowerCase().replace(/&/g, "and").normalize("NFKD").replace(/[^a-z0-9]/g, "");

export const yearOf = (released?: number) => (released ? new Date(released).getUTCFullYear() : undefined);

export const filmKey = (kind: string, title: string, year?: number) => `${kind}|${normalTitle(title)}|${year ?? ""}`;

export function matchNote<T>(byFilm: Map<string, T>, kind: string, title: string, released?: number): T | undefined {
  const year = yearOf(released);
  const years = year ? [year, year - 1, year + 1, undefined] : [undefined];
  for (const y of years) {
    const found = byFilm.get(filmKey(kind, title, y));
    if (found) return found;
  }
}

export const collectionName = (noteName: string) => noteName.replace(/ Collection$/, "");

export function owners(shelves: Shelf[]): Map<string, string> {
  const ranked = [...shelves].sort((a, b) => a.titles.length - b.titles.length || a.name.localeCompare(b.name));
  const owner = new Map<string, string>();
  for (const shelf of ranked) for (const t of shelf.titles) if (!owner.has(t.key)) owner.set(t.key, shelf.name);
  return owner;
}

export function queue(shelves: Shelf[]): { title: CollectionTitle; collection: string }[] {
  const owner = owners(shelves);
  return [...shelves]
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((shelf) => shelf.titles.filter((t) => owner.get(t.key) === shelf.name).map((title) => ({ title, collection: shelf.name })));
}

export function writeLedger(ledger: Ledger): string {
  const sorted = Object.fromEntries(Object.entries(ledger).sort(([a], [b]) => a.localeCompare(b)));
  return `${JSON.stringify(sorted, null, 2)}\n`;
}
