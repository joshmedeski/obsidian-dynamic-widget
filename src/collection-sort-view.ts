import { type App, FuzzySuggestModal, ItemView, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { type CollectionTitle, type Ledger, POSTER_PREFIX, type Watch, queue, watchOf } from "./collections";
import type { Collection, Collections } from "./collections-data";

export const VIEW_TYPE_COLLECTION_SORT = "collection-sort-view";

const KEYS: Record<string, Watch | "undo"> = {
  KeyL: "seen",
  ArrowRight: "seen",
  KeyK: "want",
  ArrowUp: "want",
  KeyH: "skip",
  ArrowLeft: "skip",
  KeyU: "undo",
};

export const SORT_ALL = "*";

interface Item {
  title: CollectionTitle;
  collection: string;
}

export class CollectionSortView extends ItemView {
  private path: string | null = null;
  private items: Item[] = [];
  private ledger: Ledger = {};
  private undo: string[] = [];
  private posterUrl: string | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private collections: Collections,
    private openStore: () => void,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_COLLECTION_SORT;
  }

  getDisplayText(): string {
    return this.path === SORT_ALL ? "All Collections" : (this.collection()?.name ?? "Sort Collection");
  }

  getIcon(): string {
    return "layers";
  }

  getState(): Record<string, unknown> {
    return { path: this.path };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const path = (state as { path?: unknown } | null)?.path;
    if (typeof path === "string" && path !== this.path) {
      this.path = path;
      await this.loadItems();
    }
    await super.setState(state, result);
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    this.contentEl.addClass("collection-sort-view");
    this.contentEl.tabIndex = 0;
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !(e.code in KEYS)) return;
      e.preventDefault();
      const action = KEYS[e.code];
      void (action === "undo" ? this.back() : this.decide(action));
    });
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose(): Promise<void> {
    this.dropPoster();
  }

  private collection(): Collection | undefined {
    return this.collections.list().find((c) => c.file.path === this.path);
  }

  private message(text: string): void {
    this.contentEl.empty();
    this.contentEl.createDiv({ cls: "collection-sort-empty", text });
  }

  private async loadItems(): Promise<void> {
    const all = this.path === SORT_ALL;
    const collection = all ? undefined : this.collection();
    if (!all && !collection) return this.message(`No collection note at ${this.path}`);
    this.message(`Loading ${collection?.name ?? "every collection"}…`);
    try {
      this.items = collection
        ? (await this.collections.titles(collection, true)).map((title) => ({ title, collection: collection.name }))
        : queue(await this.collections.shelves());
    } catch (error) {
      return this.message(String(error));
    }
    this.ledger = await this.collections.ledger();
    this.undo = [];
    (this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
    this.render();
  }

  private next(): Item | undefined {
    return this.items.find((i) => !watchOf(this.ledger, i.title.key));
  }

  private async decide(watch: Watch): Promise<void> {
    const current = this.next()?.title;
    if (!current) return;
    this.ledger[current.key] = watch;
    this.undo.push(current.key);
    this.render();
    await this.collections.mark(current.key, watch);
  }

  private async back(): Promise<void> {
    const key = this.undo.pop();
    if (!key) return;
    delete this.ledger[key];
    this.render();
    await this.collections.mark(key, null);
  }

  private dropPoster(): void {
    if (this.posterUrl) URL.revokeObjectURL(this.posterUrl);
    this.posterUrl = null;
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    this.dropPoster();
    const done = (items: Item[]) => items.filter((i) => watchOf(this.ledger, i.title.key)).length;
    const count = (w: Watch) => this.items.filter((i) => watchOf(this.ledger, i.title.key) === w).length;
    const card = el.createDiv({ cls: "collection-sort-card" });
    const item = this.next();
    if (!item) {
      card.createDiv({ cls: "collection-sort-progress", text: `${this.items.length} / ${this.items.length}` });
      card.createDiv({ cls: "collection-sort-title", text: "All sorted" });
      card.createDiv({ cls: "collection-sort-meta", text: `Seen ${count("seen")} · Want to see ${count("want")} · Skipped ${count("skip")}` });
      const row = card.createDiv({ cls: "collection-sort-actions" });
      row.createEl("button", { text: "Undo (u)" }).onclick = () => void this.back();
      row.createEl("button", { text: "Open Video Store", cls: "mod-cta" }).onclick = this.openStore;
      el.focus();
      return;
    }
    const current = item.title;
    const shelf = this.items.filter((i) => i.collection === item.collection);
    const overall = this.path === SORT_ALL ? ` · ${done(this.items)} / ${this.items.length} overall` : "";
    card.createDiv({ cls: "collection-sort-progress", text: `${item.collection} · ${done(shelf)} / ${shelf.length}${overall}` });
    const poster = card.createDiv({ cls: "collection-sort-poster" });
    poster.createDiv({ cls: "collection-sort-placeholder", text: current.title });
    if (current.poster) {
      void this.collections
        .poster(`${POSTER_PREFIX}${current.poster}`, true)
        .then((bytes) => {
          if (this.next()?.title.key !== current.key) return;
          this.dropPoster();
          this.posterUrl = URL.createObjectURL(new Blob([bytes]));
          poster.empty();
          poster.createEl("img", { attr: { src: this.posterUrl, alt: current.title } });
        })
        .catch((error: unknown) => console.warn(`Collection sort: no poster for ${current.title}`, error));
    }
    const year = current.released ? new Date(current.released).getUTCFullYear() : null;
    card.createDiv({ cls: "collection-sort-title", text: current.title });
    card.createDiv({ cls: "collection-sort-meta", text: [year, current.kind === "tv show" ? "TV" : null].filter(Boolean).join(" · ") });
    const row = card.createDiv({ cls: "collection-sort-actions" });
    row.createEl("button", { text: "← Skip (h)" }).onclick = () => void this.decide("skip");
    row.createEl("button", { text: "↑ Want to see (k)" }).onclick = () => void this.decide("want");
    row.createEl("button", { text: "Seen (l) →", cls: "mod-cta" }).onclick = () => void this.decide("seen");
    const undo = card.createEl("button", { text: "Undo (u)", cls: "clickable-icon", attr: this.undo.length ? {} : { disabled: "" } });
    undo.onclick = () => void this.back();
    el.focus();
  }
}

class CollectionPickerModal extends FuzzySuggestModal<Collection> {
  constructor(
    app: App,
    private collections: Collections,
    private onPick: (collection: Collection) => void,
  ) {
    super(app);
    this.setPlaceholder("Sort which collection…");
    this.emptyStateText = "No notes with type: collection and a tmdb: source";
  }

  getItems(): Collection[] {
    return this.collections.list();
  }

  getItemText(collection: Collection): string {
    return collection.name;
  }

  onChooseItem(collection: Collection): void {
    this.onPick(collection);
  }
}

export const openCollectionPicker = (app: App, collections: Collections, onPick: (collection: Collection) => void) =>
  new CollectionPickerModal(app, collections, onPick).open();
