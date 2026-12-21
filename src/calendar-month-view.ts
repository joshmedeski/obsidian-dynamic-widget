import { ItemView, Scope, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { fetchEventsInRange } from "./calendar";
import { renderEventRows, toLocalIsoDate } from "./calendar-events";
import type DynamicWidgetPlugin from "./main";
import { eventsOnDay, monthGrid, packCovers } from "./month-grid";
import { eventNoteWhen, isFilePrivate, isSameLocalDay, noteDisplayName, openInTab, resolveCoverFile, FOLDERS, dayNotePath } from "./utils";

export const VIEW_TYPE_CALENDAR_MONTH = "calendar-month-view";

const MEDIA_RATIOS: Record<string, number> = { album: 1, movie: 2 / 3, "tv show": 2 / 3, game: 3 / 4 };

const COVER_GAP = 2;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export class CalendarMonthView extends ItemView {
  private year = new Date().getFullYear();
  private month = new Date().getMonth();
  private renderToken = 0;
  private observers: ResizeObserver[] = [];

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: DynamicWidgetPlugin,
  ) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
    this.scope.register([], "ArrowLeft", () => this.shift(-1));
    this.scope.register([], "ArrowRight", () => this.shift(1));
    this.scope.register([], "t", () => this.goToToday());
  }

  getViewType(): string {
    return VIEW_TYPE_CALENDAR_MONTH;
  }

  getDisplayText(): string {
    return "Calendar";
  }

  getIcon(): string {
    return "calendar";
  }

  getState(): Record<string, unknown> {
    return { year: this.year, month: this.month };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const s = state as { year?: number; month?: number } | null;
    if (typeof s?.year === "number" && typeof s.month === "number") {
      this.year = s.year;
      this.month = s.month;
    }
    await super.setState(state, result);
    this.render();
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    this.contentEl.addClass("calendar-month-view");
    this.render();
  }

  private shift(months: number): void {
    const next = new Date(this.year, this.month + months, 1);
    this.year = next.getFullYear();
    this.month = next.getMonth();
    this.app.workspace.requestSaveLayout();
    this.render();
  }

  private goToToday(): void {
    const now = new Date();
    this.year = now.getFullYear();
    this.month = now.getMonth();
    this.app.workspace.requestSaveLayout();
    this.render();
  }

  private render(): void {
    const token = ++this.renderToken;
    const el = this.contentEl;
    this.disconnectObservers();
    el.empty();

    const header = el.createDiv("calendar-month-header");
    header.createEl("h2", {
      text: new Date(this.year, this.month, 1).toLocaleDateString([], {
        month: "long",
        year: "numeric",
      }),
    });
    const nav = header.createDiv("calendar-month-nav");
    nav.createEl("button", { text: "‹", attr: { "aria-label": "Previous month" } })
      .addEventListener("click", () => this.shift(-1));
    nav.createEl("button", { text: "Today" }).addEventListener("click", () => this.goToToday());
    nav.createEl("button", { text: "›", attr: { "aria-label": "Next month" } })
      .addEventListener("click", () => this.shift(1));

    const grid = el.createDiv("calendar-month-grid");
    for (const name of WEEKDAYS) grid.createDiv({ cls: "calendar-month-weekday", text: name });

    const days = monthGrid(this.year, this.month);
    const today = new Date();
    const cells = days.flatMap((day) => {
      if (day.getMonth() !== this.month) {
        grid.createDiv("calendar-month-blank");
        return [];
      }
      const cell = grid.createDiv("calendar-month-day");
      if (isSameLocalDay(day, today)) cell.addClass("is-today");
      cell.createDiv({ cls: "calendar-month-date", text: String(day.getDate()) });
      cell.addEventListener("click", (event) => {
        if ((event.target as HTMLElement).closest(".dw-list-item")) return;
        void this.openDayNote(day);
      });
      const list = cell.createEl("ul", { cls: "dw-list calendar-month-events" });
      this.renderDayMedia(cell, day);
      return [{ day, list }];
    });

    const status = el.createDiv({ cls: "calendar-month-status", text: "Loading events…" });
    void fetchEventsInRange(cells[0].day, cells[cells.length - 1].day).then((events) => {
      if (token !== this.renderToken) return;
      if (events === null) {
        status.setText("Calendar events need the ical CLI on macOS desktop.");
        return;
      }
      status.remove();
      for (const { day, list } of cells) {
        renderEventRows(list, this.app, this.plugin.privateMode, eventsOnDay(events, day));
      }
    });
  }

  private renderDayMedia(cell: HTMLElement, day: Date): void {
    const media = new Map<string, { file: TFile; ratio: number }>();
    for (const file of this.app.vault.getFolderByPath(FOLDERS.events)?.children ?? []) {
      if (!(file instanceof TFile) || file.extension !== "md") continue;
      const hasCover = this.app.metadataCache.getFileCache(file)?.frontmatter?.cover;
      if (hasCover && isSameLocalDay(eventNoteWhen(this.app, file).date, day)) {
        media.set(file.path, { file, ratio: 1 });
      }
    }
    const dayNote = this.app.vault.getFileByPath(dayNotePath(toLocalIsoDate(day)));
    for (const link of dayNote ? this.app.metadataCache.getFileCache(dayNote)?.links ?? [] : []) {
      const target = this.app.metadataCache.getFirstLinkpathDest(link.link, dayNote?.path ?? "");
      const ratio = target && MEDIA_RATIOS[this.app.metadataCache.getFileCache(target)?.frontmatter?.type];
      if (target && ratio) media.set(target.path, { file: target, ratio });
    }
    if (media.size === 0) return;

    const box = cell.createDiv("calendar-month-media");
    const items = [...media.values()].map(({ file, ratio }) => {
      const hidden = this.plugin.privateMode && isFilePrivate(this.app, file);
      const cover = hidden
        ? null
        : resolveCoverFile(this.app, this.app.metadataCache.getFileCache(file)?.frontmatter?.cover, file.path);
      const item = createDiv({
        cls: "calendar-month-medium",
        attr: { "aria-label": hidden ? "Private" : noteDisplayName(this.app, file) },
      });
      const entry = { item, ratio };
      if (cover) {
        const img = item.createEl("img", { attr: { src: this.app.vault.getResourcePath(cover), alt: "" } });
        img.addEventListener("load", () => {
          if (img.naturalHeight === 0) return;
          entry.ratio = img.naturalWidth / img.naturalHeight;
          layout();
        });
      }
      item.addEventListener("click", (event) => {
        event.stopPropagation();
        openInTab(this.app, file);
      });
      return entry;
    });

    const layout = () => {
      const { rows, heights } = packCovers(
        items.map((i) => i.ratio),
        box.clientWidth,
        box.clientHeight,
        COVER_GAP,
      );
      box.empty();
      rows.forEach((row, j) => {
        const rowEl = box.createDiv("calendar-month-media-row");
        for (const i of row) {
          const { item, ratio } = items[i];
          item.style.height = `${heights[j]}px`;
          item.style.width = `${heights[j] * ratio}px`;
          rowEl.appendChild(item);
        }
      });
    };
    const observer = new ResizeObserver(layout);
    observer.observe(box);
    this.observers.push(observer);
  }

  private disconnectObservers(): void {
    for (const observer of this.observers) observer.disconnect();
    this.observers = [];
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose(): Promise<void> {
    this.disconnectObservers();
  }

  private async openDayNote(day: Date): Promise<void> {
    const path = dayNotePath(toLocalIsoDate(day));
    const file = this.app.vault.getFileByPath(path) ?? (await this.app.vault.create(path, ""));
    await this.app.workspace.getLeaf("tab").openFile(file);
  }
}
