import {
  type App,
  ItemView,
  Notice,
  setIcon,
  TFile,
  type WorkspaceLeaf,
} from "obsidian";
import { appendAreaPills, noteAreas } from "./area-pill";
import { collectAreaNames, getAreaHierarchy } from "./areas-hierarchy";
import {
  type AreaSuggestion,
  confidenceOf,
  hasAreas,
  suggestAreas,
} from "./area-suggestion";
import { type CalendarEvent, fetchEventsForDate } from "./calendar";
import {
  openOrCreateEventNote,
  renderEventRows,
  stripEventDateSuffix,
  toLocalIsoDate,
} from "./calendar-events";
import { FolderTriageView, openFolderPicker } from "./folder-triage-view";
import { AreasView } from "./areas-view";
import { HomeView, VIEW_TYPE_HOME } from "./home-view";
import { VIEW_TYPE_CALENDAR_MONTH } from "./calendar-month-view";
import { mediaType, openToday, renderRecent, renderToday } from "./home-widgets";
import type DynamicWidgetPlugin from "./main";
import {
  areaIcon,
  DEFAULT_BULLET,
  DEFAULT_EVENT_BULLET,
  eventNoteWhen,
  formatEventNoteWhen,
  formatRelativeDeadline,
  isEventNote,
  isFilePrivate,
  dayFileNameRegex,
  DEFAULT_FOLDERS,
  DEFAULT_ORDER,
  FOLDER_ICONS,
  FOLDER_ROLES,
  FOLDERS,
  type FolderRole,
  folderTitle,
  isShown,
  moveRole,
  ORDER,
  ROLES,
  inFolder,
  formatDayNoteTitle,
  isSameLocalDay,
  noteBullet,
  noteDisplayName,
  isValidHex,
  normalizeAreasFrontmatter,
  onMiddleClick,
  openInTab,
  redactText,
  coverLink,
  resolveCoverFile,
  simplifyWikiLink,
  computeRelativeDateGroups,
  areaNotePath
} from "./utils";
import { noteCover, noteRow } from "./note-row";
import { dueOnDay, type Reminder } from "./reminder-list";
import { fetchReminders, reminderNote, renderReminderRows } from "./reminders";

const AREA_GALAXY_VIEW = "area-galaxy-view";
export const VIEW_TYPE_DYNAMIC_WIDGET = "dynamic-widget-view";
const VIEW_BULLETS: Record<string, string> = {
  [VIEW_TYPE_HOME]: "🏠",
  [VIEW_TYPE_CALENDAR_MONTH]: "🗓️",
};

function skillTitle(file: TFile): string | undefined {
  if (file.basename !== "SKILL" || !file.parent?.name) return undefined;
  const words = `${file.parent.name} skill`.split(/[\s_-]+/);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

type TimeGroup =
  | { compareRule: "start-of-day"; staleLabel: string; updatedLabel: string }
  | { compareRule: "relative-date" }
  | { compareRule: "day-heatmap" };

type FolderWithTitle = {
  /** Path prefix the section collects, unless `match` overrides it. */
  folder: string;
  title: string;
  timeGroup?: TimeGroup;
  layout?: "grid" | "events";
  /**
   * Frontmatter-driven sections (Events) live across folders, so they select
   * their files by predicate instead of by path prefix.
   */
  match?: (app: App, file: TFile) => boolean;
  /** Drops files another section owns -- Inbox hands its events to Events. */
  exclude?: (app: App, file: TFile) => boolean;
};

const relativeDate: TimeGroup = { compareRule: "relative-date" };

const SECTION_OPTIONS: Partial<Record<FolderRole, Partial<FolderWithTitle>>> = {
  inbox: { exclude: isEventNote },
  relationships: { layout: "grid" },
  someday: { timeGroup: relativeDate },
  archives: { timeGroup: relativeDate, exclude: isEventNote },
  days: { timeGroup: { compareRule: "day-heatmap" } },
};

function section(role: FolderRole): FolderWithTitle {
  if (role === "events") {
    return { folder: "", title: folderTitle("events"), layout: "events", match: isEventNote };
  }
  return { folder: `${FOLDERS[role]}/`, title: folderTitle(role), ...SECTION_OPTIONS[role] };
}

const sectionsExcept = (skip: FolderRole): FolderWithTitle[] =>
  ORDER.filter((role) => role !== skip).map(section);

const areaSections = () => sectionsExcept("days");

const relationshipSections = () => sectionsExcept("relationships");

const dailySections = (): FolderWithTitle[] =>
  isShown("inbox") ? [{ ...section("inbox"), timeGroup: relativeDate }] : [];

type FilesByFolder = { folder: FolderWithTitle; files: TFile[] }[];

export class DynamicWidgetView extends ItemView {
  contentEl: HTMLElement = document.createElement("div");
  private plugin: DynamicWidgetPlugin;
  private suggestionCache = new Map<string, AreaSuggestion>();
  private configuring = false;

  constructor(leaf: WorkspaceLeaf, plugin: DynamicWidgetPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_DYNAMIC_WIDGET;
  }

  getDisplayText(): string {
    return "Dynamic Widget";
  }

  getIcon(): string {
    return "activity";
  }

  refreshContent(): void {
    this.updateContent();
  }

  private makeUlLinkListWithTitle(
    title: string,
    list: TFile[] | undefined,
  ): Element {
    if (!list || list.length === 0) {
      return document.createElement("div");
    }
    const sectionEl = document.createElement("section");
    sectionEl.createEl("h3", { text: title });
    const ulEl = this.makeUlLinkList(list);
    sectionEl.appendChild(ulEl);
    return sectionEl;
  }

  private makeUlLinkListWithTimeGroups(
    title: string,
    files: TFile[],
    startOfDay: Date,
    staleLabel: string,
    updatedLabel: string,
  ): Element {
    if (!files || files.length === 0) {
      return document.createElement("div");
    }

    const startMs = startOfDay.getTime();
    const stale = files.filter((f) => f.stat.mtime < startMs);
    const updated = files.filter((f) => f.stat.mtime >= startMs);

    const sectionEl = document.createElement("section");
    sectionEl.createEl("h3", { text: title });

    if (stale.length > 0) {
      sectionEl.createEl("h4", {
        text: staleLabel,
        cls: "dynamic-widget-time-group-label",
      });
      sectionEl.appendChild(this.makeUlLinkList(stale));
    }

    if (updated.length > 0) {
      sectionEl.createEl("h4", {
        text: updatedLabel,
        cls: "dynamic-widget-time-group-label",
      });
      sectionEl.appendChild(this.makeUlLinkList(updated));
    }

    return sectionEl;
  }

  private makeUlLinkListWithRelativeDateGroups(
    title: string,
    files: TFile[],
  ): Element {
    if (!files || files.length === 0) {
      return document.createElement("div");
    }

    const groups = computeRelativeDateGroups(new Date());
    const sectionEl = document.createElement("section");
    sectionEl.createEl("h3", { text: title });

    const seen = new Set<string>();
    for (const group of groups) {
      const groupFiles = files
        .filter(
          (f) =>
            !seen.has(f.path) &&
            f.stat.mtime >= group.minMs &&
            f.stat.mtime < group.maxMs,
        )
        .sort((a, b) => b.stat.mtime - a.stat.mtime);

      for (const f of groupFiles) seen.add(f.path);

      if (groupFiles.length === 0) continue;

      sectionEl.createEl("h4", {
        text: group.label,
        cls: "dynamic-widget-time-group-label",
      });
      sectionEl.appendChild(this.makeUlLinkList(groupFiles));
    }

    return sectionEl;
  }

  private makeDaysHeatmap(title: string, files: TFile[]): Element {
    if (!files || files.length === 0) {
      return document.createElement("div");
    }

    const linked = new Map<string, TFile>();
    for (const file of files) {
      if (!file.basename.match(dayFileNameRegex)) continue;
      linked.set(file.basename, file);
    }

    if (linked.size === 0) {
      return document.createElement("div");
    }

    const keys = [...linked.keys()].sort();
    const parseKey = (key: string): Date => {
      const [y, m, d] = key.split("-").map(Number);
      return new Date(y, m - 1, d);
    };
    const minDate = parseKey(keys[0]);
    const maxDate = parseKey(keys[keys.length - 1]);

    const minDayOfWeek = minDate.getDay();
    const minDaysFromMonday = minDayOfWeek === 0 ? 6 : minDayOfWeek - 1;
    const snappedMin = new Date(
      minDate.getFullYear(),
      minDate.getMonth(),
      minDate.getDate() - minDaysFromMonday,
    );
    const maxDayOfWeek = maxDate.getDay();
    const maxDaysToSunday = maxDayOfWeek === 0 ? 0 : 7 - maxDayOfWeek;
    const snappedMax = new Date(
      maxDate.getFullYear(),
      maxDate.getMonth(),
      maxDate.getDate() + maxDaysToSunday,
    );

    type Cell = { date: Date; file?: TFile };
    type Week = { monday: Date; cells: Cell[] };
    const weeks: Week[] = [];
    const cursor = new Date(snappedMin);
    while (cursor.getTime() <= snappedMax.getTime()) {
      const monday = new Date(cursor);
      const cells: Cell[] = [];
      for (let row = 0; row < 7; row++) {
        const cellDate = new Date(cursor);
        const file = linked.get(toLocalIsoDate(cellDate));
        cells.push(file ? { date: cellDate, file } : { date: cellDate });
        cursor.setDate(cursor.getDate() + 1);
      }
      weeks.push({ monday, cells });
    }

    const activeFile = this.app.workspace.getActiveFile();
    const suppressInteractivity =
      this.plugin.privateMode &&
      activeFile !== null &&
      (inFolder(activeFile.path, "relationships") ||
        isFilePrivate(this.app, activeFile));

    const sectionEl = document.createElement("section");
    sectionEl.classList.add("dynamic-widget-heatmap");
    sectionEl.createEl("h3", { text: title });

    const chunksEl = sectionEl.createEl("div", {
      cls: "dynamic-widget-heatmap-chunks",
    });

    const CELL_SIZE = 11;
    const CELL_GAP = 2;
    const CELL_PITCH = CELL_SIZE + CELL_GAP;
    const MIN_WEEKS_PER_CHUNK = 4;

    const MIN_LABEL_GAP = 3;

    const renderChunks = (weeksPerChunk: number): void => {
      chunksEl.empty();
      for (let start = 0; start < weeks.length; start += weeksPerChunk) {
        const chunkWeeks = weeks.slice(start, start + weeksPerChunk);
        const chunkEl = chunksEl.createEl("div", {
          cls: "dynamic-widget-heatmap-chunk",
        });
        const yearsEl = chunkEl.createEl("div", {
          cls: "dynamic-widget-heatmap-years",
        });
        const monthsEl = chunkEl.createEl("div", {
          cls: "dynamic-widget-heatmap-months",
        });
        const gridEl = chunkEl.createEl("div", {
          cls: "dynamic-widget-heatmap-grid",
        });

        let lastYear = -1;
        let lastYearCol = Number.NEGATIVE_INFINITY;
        let lastMonth = -1;
        let lastMonthCol = Number.NEGATIVE_INFINITY;

        chunkWeeks.forEach((week, col) => {
          const year = week.monday.getFullYear();
          const month = week.monday.getMonth();

          if (year !== lastYear && col - lastYearCol >= MIN_LABEL_GAP) {
            const yearLabel = yearsEl.createEl("span", {
              text: `'${String(year).slice(-2)}`,
            });
            yearLabel.style.gridColumn = String(col + 1);
            lastYearCol = col;
          }
          if (year !== lastYear) lastYear = year;

          if (month !== lastMonth && col - lastMonthCol >= MIN_LABEL_GAP) {
            const monthName = week.monday.toLocaleDateString("en-US", {
              month: "short",
            });
            const labelEl = monthsEl.createEl("span", { text: monthName });
            labelEl.style.gridColumn = String(col + 1);
            lastMonthCol = col;
          }
          if (month !== lastMonth) lastMonth = month;

          for (const cell of week.cells) {
            const cellEl = gridEl.createEl("div", {
              cls: "dynamic-widget-heatmap-cell",
            });
            if (cell.file) {
              cellEl.classList.add("is-linked");
              if (!suppressInteractivity) {
                const file = cell.file;
                cellEl.setAttribute(
                  "title",
                  cell.date.toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }),
                );
                cellEl.setAttribute("role", "button");
                cellEl.setAttribute("tabindex", "0");
                cellEl.addEventListener("click", (event) => {
                  event.preventDefault();
                  this.app.workspace.getLeaf("tab").openFile(file);
                });
                onMiddleClick(cellEl, () => openInTab(this.app, file, true));
                cellEl.addEventListener("keydown", (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    this.app.workspace.getLeaf("tab").openFile(file);
                  }
                });
              }
            } else {
              cellEl.setAttribute("aria-hidden", "true");
            }
          }
        });
      }
    };

    let currentWeeksPerChunk = Math.min(weeks.length, 20);
    renderChunks(currentWeeksPerChunk);

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (width <= 0) return;
      const fit = Math.floor(width / CELL_PITCH);
      const next = Math.max(MIN_WEEKS_PER_CHUNK, Math.min(weeks.length, fit));
      if (next !== currentWeeksPerChunk) {
        currentWeeksPerChunk = next;
        renderChunks(next);
      }
    });
    observer.observe(chunksEl);
    this.register(() => observer.disconnect());

    return sectionEl;
  }

  /**
   * Card grid for cover-photo folders (Relationships). Files arrive already
   * sorted most-recently-modified first by `filesByFolders`; the grid keeps
   * that order and lets CSS auto-fill decide how many fit per row.
   */
  private makeCoverGrid(title: string, files: TFile[]): Element {
    if (files.length === 0) {
      return document.createElement("div");
    }

    const activeFile = this.app.workspace.getActiveFile();
    const sectionEl = document.createElement("section");
    sectionEl.createEl("h3", { text: title });
    const gridEl = sectionEl.createEl("div", { cls: "dynamic-widget-grid" });
    for (const note of files) this.makeCoverCard(gridEl, note, activeFile);
    return sectionEl;
  }

  private isNotePrivate(note: TFile): boolean {
    return (
      this.plugin.privateMode &&
      (inFolder(note.path, "relationships") || isFilePrivate(this.app, note))
    );
  }

  private noteCoverFile(note: TFile): TFile | null {
    if (this.isNotePrivate(note)) return null;
    return resolveCoverFile(
      this.app,
      this.app.metadataCache.getFileCache(note)?.frontmatter?.cover,
      note.path,
    );
  }

  private makeCoverCard(
    gridEl: HTMLElement,
    note: TFile,
    activeFile: TFile | null,
  ): void {
    const metadata = this.app.metadataCache.getFileCache(note);
    const isPrivate = this.isNotePrivate(note);
    const isActive = activeFile !== null && activeFile.path === note.path;

    const cardEl = gridEl.createEl("div", {
      cls: "dynamic-widget-grid-item",
    });
    if (isActive) {
      cardEl.classList.add("is-active");
    }

    const icon = metadata?.frontmatter?.icon;
    const rawTitle = noteDisplayName(this.app, note);
    const label = isPrivate ? redactText(rawTitle) : rawTitle;

    const coverFile = this.noteCoverFile(note);

    // The badge sits outside the circle's `overflow: hidden`, so the cover
    // needs a positioned wrapper of its own.
    const coverWrapEl = cardEl.createEl("div", {
      cls: "dynamic-widget-grid-cover-wrap",
    });
    const coverEl = coverWrapEl.createEl("div", {
      cls: "dynamic-widget-grid-cover",
    });
    if (coverFile) {
      coverEl.createEl("img", {
        attr: {
          src: this.app.vault.getResourcePath(coverFile),
          alt: label,
        },
      });
      // With a photo the icon reads better as a badge on the circle than
      // inline with the name.
      if (icon) {
        coverWrapEl.createEl("span", {
          cls: "dynamic-widget-grid-icon",
          text: icon,
        });
      }
    } else {
      coverEl.classList.add("is-placeholder");
      coverEl.createEl("span", { text: icon || rawTitle.charAt(0) });
    }

    const nameEl = cardEl.createEl("div", {
      cls: "dynamic-widget-grid-name",
      text: label,
    });
    if (isPrivate) {
      nameEl.classList.add("dynamic-widget-private");
    }

    if (!isPrivate && !isActive) {
      cardEl.setAttribute("role", "button");
      cardEl.setAttribute("tabindex", "0");
      const open = (event: Event): void => {
        event.preventDefault();
        this.app.workspace.getLeaf("tab").openFile(note);
      };
      cardEl.addEventListener("click", open);
      onMiddleClick(cardEl, () => openInTab(this.app, note, true));
      cardEl.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") open(event);
      });
    }
  }

  private deadlineLabel(note: TFile): string | undefined {
    const deadline =
      this.app.metadataCache.getFileCache(note)?.frontmatter?.deadline;
    if (deadline == null || inFolder(note.path, "archives")) return undefined;
    return formatRelativeDeadline(deadline) || undefined;
  }

  private renderOpenTabs(): void {
    if (!this.plugin.sidebarTabs) return;
    const current = this.app.workspace.getMostRecentLeaf();
    const sectionEl = this.contentEl.createEl("section");
    sectionEl.createEl("h3", { text: "🗂️ Tabs" });
    const ulEl = sectionEl.createEl("ul", { cls: "dw-list dw-tabs" });

    const tabs: { leaf: WorkspaceLeaf; file: TFile | null }[] = [];
    this.app.workspace.iterateRootLeaves((leaf) => {
      const path = leaf.getViewState().state?.file;
      const file =
        typeof path === "string" ? this.app.vault.getFileByPath(path) : null;
      tabs.push({ leaf, file });
    });

    const isDay = (file: TFile | null) =>
      !!file && dayFileNameRegex.test(file.basename);

    for (const { leaf, file } of tabs) {
      const { liEl } = noteRow(ulEl, this.app, this.plugin.privateMode, {
        bullet: !file
          ? (VIEW_BULLETS[leaf.view.getViewType()] ?? DEFAULT_BULLET)
          : isDay(file)
            ? "🌅"
            : noteBullet(this.app, file),
        title: !file
          ? leaf.getDisplayText()
          : isDay(file)
            ? formatDayNoteTitle(file.basename)
            : this.app.metadataCache.getFileCache(file)?.frontmatter?.title ||
              skillTitle(file) ||
              file.basename,
        description: file ? this.deadlineLabel(file) : undefined,
        isActive: leaf === current,
        isPrivate: file ? this.isNotePrivate(file) : false,
        onActivate: () =>
          this.app.workspace.setActiveLeaf(leaf, { focus: true }),
      });
      onMiddleClick(liEl, () => leaf.detach());
      const closeEl = liEl.createEl("button", {
        cls: "clickable-icon dw-tab-close",
        attr: { "aria-label": "Close tab" },
      });
      setIcon(closeEl, "x");
      closeEl.addEventListener("click", (event) => {
        event.stopPropagation();
        leaf.detach();
      });
    }
  }

  private makeUlLinkList(list: TFile[] | undefined): Element {
    if (!list || list.length === 0) {
      return document.createElement("div");
    }
    const ulEl = document.createElement("ul");
    const activeFile = this.app.workspace.getActiveFile();

    ulEl.classList.add("dw-list");

    const sorted = list.sort((a, b) => {
      const aMetadata = this.app.metadataCache.getFileCache(a);
      const bMetadata = this.app.metadataCache.getFileCache(b);
      const areaA = aMetadata?.frontmatter?.areas?.[0]; // might not exist
      const areaB = bMetadata?.frontmatter?.areas?.[0]; // might not exist
      if (areaA && areaB) {
        return areaA.localeCompare(areaB);
      }
      if (areaA && !areaB) return -1;
      if (!areaA && areaB) return 1;
      if (!areaA && !areaB) return 0;
    });
    const withCover = sorted.filter((note) => this.noteCoverFile(note));
    const rows = sorted.filter((note) => !this.noteCoverFile(note));
    for (const note of rows) {
      const isActive = activeFile?.path === note.path;
      const isPrivate = this.isNotePrivate(note);
      const { liEl } = noteRow(ulEl, this.app, this.plugin.privateMode, {
        bullet: noteBullet(this.app, note),
        title: this.app.metadataCache.getFileCache(note)?.frontmatter?.title || note.basename,
        description: this.deadlineLabel(note),
        isActive,
        isPrivate,
        onActivate: isPrivate ? undefined : () => void this.app.workspace.getLeaf("tab").openFile(note),
      });
      if (!isActive && !isPrivate) onMiddleClick(liEl, () => openInTab(this.app, note, true));
    }
    if (withCover.length === 0) return ulEl;

    const containerEl = document.createElement("div");
    const gridEl = containerEl.createEl("div", {
      cls: "dynamic-widget-grid is-media",
    });
    for (const note of withCover) this.makeCoverCard(gridEl, note, activeFile);
    if (rows.length > 0) containerEl.appendChild(ulEl);
    return containerEl;
  }

  /**
   * Event notes read by date, not by modification time: what is coming up
   * matters more than what was touched last. Upcoming runs soonest-first so
   * the next thing sits at the top of its group; past runs newest-first.
   */
  private makeEventNotesList(title: string, files: TFile[]): Element {
    if (files.length === 0) {
      return document.createElement("div");
    }

    const dated = files.map((file) => ({
      file,
      ...eventNoteWhen(this.app, file),
    }));
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();

    const startOfTomorrow = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    ).getTime();

    const soonestFirst = (a: (typeof dated)[number], b: (typeof dated)[number]) =>
      a.date.getTime() - b.date.getTime();
    const upcoming = dated
      .filter((entry) => entry.date.getTime() >= startOfTomorrow)
      .sort(soonestFirst);
    const today = dated
      .filter((entry) => {
        const ms = entry.date.getTime();
        return ms >= startOfToday && ms < startOfTomorrow;
      })
      .sort(soonestFirst);
    const past = dated
      .filter((entry) => entry.date.getTime() < startOfToday)
      .sort((a, b) => b.date.getTime() - a.date.getTime());

    const sectionEl = document.createElement("section");
    sectionEl.createEl("h3", { text: title });

    const groups: { label: string; entries: typeof dated }[] = [
      { label: "Today", entries: today },
      { label: "Upcoming", entries: upcoming },
    ];
    // Years of meetings pile up behind an active area, so the past gets the
    // same relative-date buckets the other sections use -- keyed on the
    // event's own date rather than when the file was last touched.
    for (const bucket of computeRelativeDateGroups(now)) {
      groups.push({
        label: bucket.label,
        entries: past.filter(
          (entry) =>
            entry.date.getTime() >= bucket.minMs &&
            entry.date.getTime() < bucket.maxMs,
        ),
      });
    }

    for (const group of groups) {
      if (group.entries.length === 0) continue;
      sectionEl.createEl("h4", {
        text: group.label,
        cls: "dynamic-widget-time-group-label",
      });
      sectionEl.appendChild(this.makeEventNoteRows(group.entries));
    }
    return sectionEl;
  }

  private makeEventNoteRows(
    entries: { file: TFile; date: Date; hasTime: boolean }[],
  ): Element {
    const activeFile = this.app.workspace.getActiveFile();
    const ulEl = document.createElement("ul");
    ulEl.classList.add("dw-list");

    for (const { file, date, hasTime } of entries) {
      const meta = this.app.metadataCache.getFileCache(file);

      // The filename carries the date for uniqueness; the row already shows it.
      const label = stripEventDateSuffix(
        meta?.frontmatter?.title || file.basename,
      );

      const isActive = activeFile?.path === file.path;
      const { liEl } = noteRow(ulEl, this.app, this.plugin.privateMode, {
        bullet: noteBullet(this.app, file, DEFAULT_EVENT_BULLET),
        cover: noteCover(this.app, file),
        title: label,
        description: formatEventNoteWhen(date, hasTime),
        descriptionCls: "calendar-event-meta",
        areas: noteAreas(this.app, file),
        isActive,
        isPrivate: Boolean(
          this.plugin.privateMode && isFilePrivate(this.app, file),
        ),
        onActivate: () => {
          this.app.workspace.getLeaf("tab").openFile(file);
        },
      });
      if (!isActive) onMiddleClick(liEl, () => openInTab(this.app, file, true));
    }
    return ulEl;
  }

  private filesByFolders(
    allFiles: TFile[],
    folders: FolderWithTitle[],
  ): FilesByFolder {
    const notesByFolder: FilesByFolder = [];
    for (const folderWithTitle of folders) {
      const { match, exclude } = folderWithTitle;
      const files = allFiles
        .filter((file) => {
          if (file.extension !== "md") return false;
          if (exclude?.(this.app, file)) return false;
          return match
            ? match(this.app, file)
            : file.path.startsWith(folderWithTitle.folder);
        })
        .sort((a, b) => b.stat.mtime - a.stat.mtime);
      if (files) {
        notesByFolder.push({ folder: folderWithTitle, files });
      }
    }
    return notesByFolder;
  }

  private renderFolderSection(
    folder: FolderWithTitle,
    files: TFile[],
  ): Element {
    const { timeGroup } = folder;
    if (folder.layout === "grid") {
      return this.makeCoverGrid(folder.title, files);
    }
    if (folder.layout === "events") {
      return this.makeEventNotesList(folder.title, files);
    }
    if (!timeGroup) {
      return this.makeUlLinkListWithTitle(folder.title, files);
    }
    switch (timeGroup.compareRule) {
      case "start-of-day": {
        const now = new Date();
        const startOfDay = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
        );
        return this.makeUlLinkListWithTimeGroups(
          folder.title,
          files,
          startOfDay,
          timeGroup.staleLabel,
          timeGroup.updatedLabel,
        );
      }
      case "relative-date":
        return this.makeUlLinkListWithRelativeDateGroups(folder.title, files);
      case "day-heatmap":
        return this.makeDaysHeatmap(folder.title, files);
    }
  }

  private readonly simplifyWikiLink = simplifyWikiLink;

  private normalizeAreasFrontmatter = normalizeAreasFrontmatter;

  private getFilesByArea(area: string): TFile[] {
    return this.app.vault.getFiles().filter((file) => {
      const metadata = this.app.metadataCache.getFileCache(file);

      const fileAreas: string[] | undefined = this.normalizeAreasFrontmatter(
        metadata?.frontmatter?.areas,
      );
      if (!fileAreas?.length) {
        return false;
      }

      const fileHasArea = fileAreas.map(this.simplifyWikiLink).includes(area);
      return fileHasArea;
    });
  }

  private getFilesByDayCreated(date: Date) {
    const files = this.app.vault
      .getFiles()
      .filter((file) => {
        const fileDate = new Date(file.stat.ctime);
        return (
          file.extension === "md" &&
          fileDate.getFullYear() === date.getFullYear() &&
          fileDate.getMonth() === date.getMonth() &&
          fileDate.getDate() === date.getDate()
        );
      })
      .sort((a, b) => {
        return (
          new Date(b.stat.ctime).getTime() - new Date(a.stat.ctime).getTime()
        );
      });

    const newFiles = this.makeUlLinkListWithTitle("🌱 Created", files);
    this.contentEl.appendChild(newFiles);
  }

  private getFilesByDayModified(date: Date) {
    const files = this.app.vault
      .getFiles()
      .filter((file) => {
        const fileDate = new Date(file.stat.mtime);
        return (
          file.extension === "md" &&
          fileDate.getFullYear() === date.getFullYear() &&
          fileDate.getMonth() === date.getMonth() &&
          fileDate.getDate() === date.getDate()
        );
      })
      .sort((a, b) => {
        return (
          new Date(b.stat.mtime).getTime() - new Date(a.stat.mtime).getTime()
        );
      });

    const newFiles = this.makeUlLinkListWithTitle("🪴 Modified", files);
    this.contentEl.appendChild(newFiles);
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass("dynamic-widget-container");

    // Create and store reference to content container
    this.contentEl = container.createEl("div", {
      cls: "dynamic-widget-content",
    });

    // Initial content update
    this.updateContent();

    // Listen for active file changes
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view === this) return;
        this.updateContent();
      }),
    );

    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.updateContent()),
    );

    this.registerInterval(
      window.setInterval(() => {
        if (this.app.workspace.getMostRecentLeaf()?.view instanceof HomeView) {
          this.updateContent();
        }
      }, 60_000),
    );

    // Listen for file modifications
    this.registerEvent(
      this.app.metadataCache.on("changed", (file: TFile) => {
        const activeFile = this.app.workspace.getActiveFile();
        if (!activeFile) return;
        if (activeFile.path === file.path) {
          this.updateContent();
          return;
        }
        // Relationship view depends on backlinks from other files, so any
        // metadata change elsewhere can alter what should render.
        if (inFolder(activeFile.path, "relationships")) {
          this.updateContent();
        }
      }),
    );

    // Listen for file movements/renames
    this.registerEvent(
      this.app.vault.on("rename", (file: TFile) => {
        const activeFile = this.app.workspace.getActiveFile();

        // If the currently active file was moved, always update
        if (activeFile && activeFile.path === file.path) {
          this.updateContent();
          return;
        }

        // Update when any file with the same area is moved
        if (activeFile) {
          const metadata = this.app.metadataCache.getFileCache(activeFile);
          const currentArea = metadata?.frontmatter?.area;
          if (currentArea) {
            const movedFileMetadata = this.app.metadataCache.getFileCache(file);
            const movedFileArea = movedFileMetadata?.frontmatter?.area;
            // Update if the moved file shares the same area
            if (
              movedFileArea &&
              movedFileArea.replace(/\[\[|\]\]/g, "") ===
                currentArea.replace(/\[\[|\]\]/g, "")
            ) {
              this.updateContent();
            }
          }
        }
      }),
    );

    // Listen for file deletions
    this.registerEvent(
      this.app.vault.on("delete", () => {
        // Update when any file with the same area is deleted
        const activeFile = this.app.workspace.getActiveFile();
        if (activeFile) {
          const metadata = this.app.metadataCache.getFileCache(activeFile);
          const currentArea = metadata?.frontmatter?.area;
          if (currentArea) {
            // Since the file is deleted, we can't check its metadata
            // So we update the widget to reflect the deletion
            this.updateContent();
          }
        }
      }),
    );
  }

  private determineActiveFileType(
    activeFile: TFile | null,
  ): "area" | "areas" | "day" | "relationship" | "other" {
    if (!activeFile) {
      return "other";
    }
    if (inFolder(activeFile.path, "areas")) {
      return "area";
    }
    if (inFolder(activeFile.path, "relationships")) {
      return "relationship";
    }
    const metadata = this.app.metadataCache.getFileCache(activeFile);
    if (metadata?.frontmatter?.areas) {
      return "areas";
    }
    if (activeFile.basename.match(dayFileNameRegex)) {
      return "day";
    }
    return "other";
  }

  private renderImage(coverUrl: string): void {
    const imgEl = this.contentEl.createEl("img", {
      cls: "area-cover-image",
      attr: { src: coverUrl, alt: "Cover image" },
    });
    imgEl.style.maxWidth = "100%";
    imgEl.style.borderRadius = "8px";
    imgEl.style.marginBottom = "10px";
    this.contentEl.appendChild(imgEl);
  }

  private renderVideo(coverUrl: string): void {
    const videoEl = this.contentEl.createEl("video", {
      cls: "area-cover-image",
      attr: {
        src: coverUrl,
        autoplay: "",
        muted: "",
        alt: "Cover video",
      },
    });
    videoEl.style.maxWidth = "100%";
    videoEl.style.borderRadius = "8px";
    videoEl.style.marginBottom = "10px";
    this.contentEl.appendChild(videoEl);
  }

  private renderMedia({
    cover,
    activeFilePath,
  }: {
    cover: unknown;
    activeFilePath: string;
  }): void {
    if (!cover) return;

    // Skip media rendering entirely for private files
    if (this.plugin.privateMode) {
      const activeFile = this.app.workspace.getActiveFile();
      if (activeFile && isFilePrivate(this.app, activeFile)) return;
    }

    const link = coverLink(cover);
    const coverFile = link
      ? (this.app.metadataCache.getFirstLinkpathDest(link, activeFilePath) ??
        this.app.vault.getFileByPath(link))
      : null;

    if (!coverFile) return;

    const coverUrl = this.app.vault.getResourcePath(coverFile);
    const fileExtension = coverFile.extension.toLowerCase();

    // Define image and video extensions
    const imageExtensions = [
      "jpg",
      "jpeg",
      "png",
      "gif",
      "bmp",
      "svg",
      "webp",
      "avif",
    ];
    const videoExtensions = ["mp4", "webm", "ogg", "mov", "avi", "mkv"];

    if (imageExtensions.includes(fileExtension)) {
      this.renderImage(coverUrl);
    } else if (videoExtensions.includes(fileExtension)) {
      this.renderVideo(coverUrl);
    }
  }

  private renderAreaContent(activeFile: TFile): void {
    const metadata = this.app.metadataCache.getFileCache(activeFile);

    let areas: string[] = [];

    if (inFolder(activeFile.path, "areas")) {
      areas = [activeFile.basename];
    } else {
      // Use areas frontmatter
      const areasFrontmatter = this.normalizeAreasFrontmatter(
        metadata?.frontmatter?.areas,
      );
      if (areasFrontmatter && areasFrontmatter.length > 0) {
        areas = areasFrontmatter.map(this.simplifyWikiLink);
      }
    }

    if (areas.length > 0) {
      const areasFiles: TFile[] = [];
      const areasHeaderEl = this.contentEl.createEl("div", {
        cls: "areas-header",
      });
      areasHeaderEl.style.display = "flex";
      areasHeaderEl.style.flexWrap = "wrap";
      areasHeaderEl.style.gap = "10px";

      for (const area of areas) {
        const icon = metadata?.frontmatter?.icon;
        const isAreaPrivate =
          this.plugin.privateMode &&
          (() => {
            const areaFile = this.app.vault
              .getFiles()
              .find((f) => f.path === areaNotePath(area));
            return areaFile ? isFilePrivate(this.app, areaFile) : false;
          })();

        const displayText = isAreaPrivate
          ? redactText(area)
          : `${icon ? `${icon} ` : ""}${area}`;
        const h2 = areasHeaderEl.createEl("h2", { text: displayText });
        if (isAreaPrivate) {
          h2.classList.add("dynamic-widget-private");
        }

        const areaFiles = this.getFilesByArea(area);
        areasFiles.push(...areaFiles);
      }
      const uniqueFiles = Array.from(
        new Map(areasFiles.map((file) => [file.path, file])).values(),
      );
      const folders = this.filesByFolders(uniqueFiles, areaSections());
      for (const folder of folders) {
        const areaSection = this.renderFolderSection(
          folder.folder,
          folder.files,
        );
        if (areaSection) {
          this.contentEl.appendChild(areaSection);
        }
      }
    }
  }

  private renderAreasContent(activeFile: TFile): void {
    const metadata = this.app.metadataCache.getFileCache(activeFile);

    let areas: string[] = [];

    if (inFolder(activeFile.path, "areas")) {
      areas = [activeFile.basename];
    } else {
      // Use areas frontmatter
      const areasFrontmatter = this.normalizeAreasFrontmatter(
        metadata?.frontmatter?.areas,
      );
      if (areasFrontmatter && areasFrontmatter.length > 0) {
        areas = areasFrontmatter.map(this.simplifyWikiLink);
      }
    }

    if (areas.length > 0) {
      const areasFiles: TFile[] = [];
      const areasHeaderEl = this.contentEl.createEl("div", {
        cls: "areas-header",
      });
      areasHeaderEl.style.display = "flex";
      areasHeaderEl.style.flexWrap = "wrap";
      areasHeaderEl.style.gap = "10px";

      for (const area of areas) {
        const filesByArea = this.getFilesByArea(area).filter((file) => {
          return !inFolder(file.path, "areas");
        });
        areasFiles.push(...filesByArea);
      }
      const uniqueFiles = Array.from(
        new Map(areasFiles.map((file) => [file.path, file])).values(),
      );
      const folders = this.filesByFolders(uniqueFiles, areaSections());
      for (const folder of folders) {
        const areaSection = this.renderFolderSection(
          folder.folder,
          folder.files,
        );
        if (areaSection) {
          this.contentEl.appendChild(areaSection);
        }
      }
    }
  }

  private renderRelationshipContent(activeFile: TFile): void {
    const metadata = this.app.metadataCache.getFileCache(activeFile);

    const resolved = this.app.metadataCache.resolvedLinks;
    const backlinks: TFile[] = [];
    for (const sourcePath in resolved) {
      if (!resolved[sourcePath]?.[activeFile.path]) continue;
      if (sourcePath === activeFile.path) continue;
      const source = this.app.vault.getAbstractFileByPath(sourcePath);
      if (source instanceof TFile && source.extension === "md") {
        backlinks.push(source);
      }
    }

    const folders = this.filesByFolders(backlinks, relationshipSections());
    for (const folder of folders) {
      const section = this.renderFolderSection(folder.folder, folder.files);
      if (section) {
        this.contentEl.appendChild(section);
      }
    }
  }

  private renderDateContent(): void {
    const activeFile = this.app.workspace.getActiveFile();
    if (!activeFile) {
      return;
    }

    const basename = activeFile.basename;
    if (!basename.match(dayFileNameRegex)) {
      return;
    }

    const [year, month, day] = basename.split("-").map(Number);
    const noteDate = new Date(year, month - 1, day); // month is 0-indexed
    this.contentEl.createEl("h2", {
      text: `🌅 ${formatDayNoteTitle(basename)}`,
    });

    this.renderCalendarEventsSection(noteDate);
    const isToday = isSameLocalDay(noteDate, new Date());
    this.renderRemindersSection((r) => dueOnDay(r, noteDate, isToday));

    const allFiles = this.app.vault.getFiles();

    // Inbox section
    const folders = this.filesByFolders(allFiles, dailySections());
    for (const folder of folders) {
      const section = this.renderFolderSection(folder.folder, folder.files);
      this.contentEl.appendChild(section);
    }

    // Active Projects grouped by area priority
    this.renderFolderByArea(allFiles, "active");

    // Waiting For grouped by area priority
    this.renderFolderByArea(allFiles, "waiting");
  }

  private renderRemindersSection(include: (reminder: Reminder) => boolean): void {
    const sectionEl = this.contentEl.createEl("section");
    void fetchReminders().then((all) => {
      const reminders = all?.filter(include) ?? [];
      if (!sectionEl.isConnected || reminders.length === 0) {
        sectionEl.remove();
        return;
      }
      sectionEl.createEl("h3", { text: "⏰ Reminders" });
      renderReminderRows(sectionEl.createEl("ul", { cls: "dw-list" }), this.app, this.plugin.privateMode, reminders);
    });
  }

  private renderCalendarEventsSection(date: Date): void {
    const sectionEl = this.contentEl.createEl("section");
    sectionEl.createEl("h3", { text: "📅 Events" });
    const bodyEl = sectionEl.createEl("div", {
      cls: "calendar-events-body",
    });
    bodyEl.createEl("p", {
      text: "Loading events…",
      cls: "calendar-events-empty",
    });

    fetchEventsForDate(date).then((events) => {
      if (!sectionEl.isConnected) return;
      // No calendar access (or the helper failed): the notes already captured
      // for this day are the next best answer, so fall back to them rather
      // than dropping the section and showing the day no events at all.
      if (events === null) {
        const captured = this.eventNotesForDate(date);
        if (captured.length === 0) {
          sectionEl.remove();
          return;
        }
        bodyEl.empty();
        bodyEl.appendChild(this.makeEventNoteRows(captured));
        return;
      }
      this.populateCalendarEvents(bodyEl, events);
    });
  }

  /** Captured event notes whose `when` lands on `date`, earliest first. */
  private eventNotesForDate(
    date: Date,
  ): { file: TFile; date: Date; hasTime: boolean }[] {
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => isEventNote(this.app, file))
      .map((file) => ({ file, ...eventNoteWhen(this.app, file) }))
      .filter((entry) => isSameLocalDay(entry.date, date))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  private populateCalendarEvents(
    bodyEl: HTMLElement,
    events: CalendarEvent[],
  ): void {
    bodyEl.empty();

    if (events.length === 0) {
      bodyEl.createEl("p", {
        text: "No events today.",
        cls: "calendar-events-empty",
      });
      return;
    }

    renderEventRows(
      bodyEl.createEl("ul", { cls: "dw-list" }),
      this.app,
      this.plugin.privateMode,
      events,
    );
  }

  private renderFolderByArea(allFiles: TFile[], role: FolderRole): void {
    if (!isShown(role)) return;
    const projects = allFiles.filter(
      (f) => inFolder(f.path, role) && f.extension === "md" && !mediaType(this.app, f),
    );
    if (projects.length === 0) return;

    const sectionEl = document.createElement("section");
    sectionEl.createEl("h3", { text: folderTitle(role) });

    const hierarchy = getAreaHierarchy(this.app);
    const claimed = new Set<string>();

    for (const node of hierarchy) {
      const areaNames = collectAreaNames(node);
      const matching = projects.filter((f) => {
        if (claimed.has(f.path)) return false;
        const meta = this.app.metadataCache.getFileCache(f);
        const fileAreas = meta?.frontmatter?.areas;
        if (!fileAreas) return false;
        return this.normalizeAreasFrontmatter(fileAreas)
          .map(this.simplifyWikiLink)
          .some((a) => areaNames.includes(a));
      });

      if (matching.length === 0) continue;

      for (const f of matching) claimed.add(f.path);

      const label =
        node.priority != null
          ? `${node.priority}. ${node.file.basename}`
          : node.file.basename;

      const groupEl = sectionEl.createEl("div", {
        cls: "dynamic-widget-area-group",
      });

      const areaMeta = this.app.metadataCache.getFileCache(node.file);
      const isAreaPrivate =
        this.plugin.privateMode && isFilePrivate(this.app, node.file);
      const rawColor = areaMeta?.frontmatter?.color;
      const color =
        !isAreaPrivate && isValidHex(rawColor) ? rawColor.trim() : null;
      if (color) {
        groupEl.classList.add("has-color");
        groupEl.style.setProperty("--area-color", color);
      }

      groupEl.createEl("h4", {
        text: label,
        cls: "dynamic-widget-time-group-label",
      });
      groupEl.appendChild(this.makeUlLinkList(matching));
    }

    // Uncategorized projects (no area match)
    const uncategorized = projects.filter((f) => !claimed.has(f.path));
    if (uncategorized.length > 0) {
      const groupEl = sectionEl.createEl("div", {
        cls: "dynamic-widget-area-group",
      });
      groupEl.createEl("h4", {
        text: "Uncategorized",
        cls: "dynamic-widget-time-group-label",
      });
      groupEl.appendChild(this.makeUlLinkList(uncategorized));
    }

    this.contentEl.appendChild(sectionEl);
  }

  private renderAreaSuggestions(activeFile: TFile): void {
    if (this.plugin.privateMode && isFilePrivate(this.app, activeFile)) {
      return;
    }
    if (hasAreas(this.app, activeFile)) {
      return;
    }

    const cached = this.suggestionCache.get(activeFile.path);

    const sectionEl = this.contentEl.createEl("section", {
      cls: "dw-area-suggestion",
    });
    sectionEl.createEl("h3", { text: "\u{1F9ED} Suggested Areas" });
    const bodyEl = sectionEl.createEl("div");

    if (cached) {
      this.renderSuggestionResult(bodyEl, activeFile, cached);
      return;
    }

    const buttonEl = bodyEl.createEl("button", {
      text: "Suggest areas",
      cls: "dw-area-suggestion-run",
    });
    buttonEl.addEventListener("click", async () => {
      buttonEl.disabled = true;
      buttonEl.setText("Classifying\u2026");
      try {
        const result = await suggestAreas(this.app, activeFile);
        this.suggestionCache.set(activeFile.path, result);
        if (this.app.workspace.getActiveFile()?.path !== activeFile.path) {
          return;
        }
        bodyEl.empty();
        this.renderSuggestionResult(bodyEl, activeFile, result);
      } catch (error) {
        bodyEl.empty();
        bodyEl.createEl("div", {
          text: error instanceof Error ? error.message : String(error),
          cls: "dw-area-suggestion-error",
        });
      }
    });
  }

  private appliedAreas(file: TFile): Set<string> {
    const raw = this.app.metadataCache.getFileCache(file)?.frontmatter?.areas;
    if (!raw) return new Set();
    return new Set(normalizeAreasFrontmatter(raw).map(simplifyWikiLink));
  }

  private async applyArea(file: TFile, area: string): Promise<void> {
    await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
      const existing = frontmatter.areas
        ? normalizeAreasFrontmatter(frontmatter.areas)
        : [];
      const names = existing.map(simplifyWikiLink);
      if (!names.includes(area)) {
        existing.push(`[[${area}]]`);
      }
      frontmatter.areas = existing;
    });
  }

  private renderSuggestionResult(
    bodyEl: HTMLElement,
    activeFile: TFile,
    result: AreaSuggestion,
  ): void {
    if (result.abstained) {
      bodyEl.createEl("div", {
        text: `No confident match \u2014 falls back to ${result.areas.join(" ")}`,
        cls: "dw-area-suggestion-abstained",
      });
    } else {
      const applied = this.appliedAreas(activeFile);
      const ulEl = bodyEl.createEl("ul", { cls: "dw-list" });

      for (const choice of result.choices) {
        // The area names its own lineage tail; showing it again says nothing.
        const lineage = choice.lineage.filter((name) => name !== choice.area);
        const isApplied = applied.has(choice.area);

        const { liEl, titleEl } = noteRow(ulEl, this.app, this.plugin.privateMode, {
          bullet: areaIcon(this.app, choice.area) ?? DEFAULT_BULLET,
          title: choice.area,
          description: lineage.length > 0 ? lineage.join(" \u2039 ") : undefined,
          onActivate: isApplied
            ? undefined
            : () => {
                void this.applyAreaFromRow(activeFile, choice.area);
              },
        });

        if (isApplied) {
          liEl.classList.add("is-applied");
          titleEl.createEl("span", {
            text: "\u2713",
            cls: "dw-area-suggestion-check",
          });
        }

        // Absolutely positioned, so it does not matter that the description
        // was appended before it.
        liEl.createEl("span", {
          text: choice.score.toFixed(2),
          cls: `dw-area-suggestion-score is-${confidenceOf(choice.score)}`,
        });
      }
    }

    const detailsEl = bodyEl.createEl("details", {
      cls: "dw-area-suggestion-json",
    });
    detailsEl.createEl("summary", { text: `JSON (${result.strategy})` });
    detailsEl.createEl("pre").createEl("code", {
      text: JSON.stringify(result, null, 2),
    });
  }

  private async applyAreaFromRow(file: TFile, area: string): Promise<void> {
    try {
      await this.applyArea(file, area);
      new Notice(`Added [[${area}]]`);
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  private updateContent() {
    if (!this.contentEl) {
      return;
    }
    this.contentEl.empty();
    if (this.configuring) this.renderFolderConfig();
    else this.renderContent();
    this.renderConfigToggle();
  }

  private renderConfigToggle(): void {
    const button = this.contentEl.createEl("button", {
      text: this.configuring ? "Done" : "\u2699\uFE0F Folders",
      cls: "dw-config-toggle",
    });
    button.addEventListener("click", () => {
      this.configuring = !this.configuring;
      this.updateContent();
    });
  }

  private renderFolderConfig(): void {
    const sectionEl = this.contentEl.createEl("section");
    sectionEl.createEl("h3", { text: "\u2699\uFE0F Folders" });
    const ulEl = sectionEl.createEl("ul", { cls: "dw-list dw-config-list" });
    for (const role of ORDER) this.renderFolderConfigRow(ulEl, role);

    const hidden = ROLES.filter((role) => !isShown(role));
    if (hidden.length > 0) {
      sectionEl.createEl("h4", { text: "Hidden", cls: "dynamic-widget-time-group-label" });
      const hiddenEl = sectionEl.createEl("ul", { cls: "dw-list" });
      for (const role of hidden) {
        noteRow(hiddenEl, this.app, false, {
          bullet: FOLDER_ICONS[role],
          title: FOLDER_ROLES[role].label,
          description: "Click to show",
          onActivate: () => void this.plugin.setLayout({ order: [...ORDER, role] }),
        }).liEl.addClass("is-hidden-role");
      }
    }

    const customized =
      ROLES.some((role) => FOLDERS[role] !== DEFAULT_FOLDERS[role]) || ORDER.join() !== DEFAULT_ORDER.join();
    if (customized) {
      const reset = sectionEl.createEl("button", { text: "Reset to defaults", cls: "dw-config-reset" });
      reset.addEventListener("click", () =>
        void this.plugin.setLayout({ folders: DEFAULT_FOLDERS, order: DEFAULT_ORDER }),
      );
    }
  }

  private renderFolderConfigRow(ulEl: HTMLElement, role: FolderRole): void {
    const folder = FOLDERS[role];
    const missing = !this.app.vault.getFolderByPath(folder);
    const { liEl } = noteRow(ulEl, this.app, false, {
      bullet: FOLDER_ICONS[role],
      title: FOLDER_ROLES[role].label,
      description: missing ? `${folder} (not found)` : folder,
      descriptionCls: missing ? "dw-config-missing" : undefined,
      onActivate: () =>
        openFolderPicker(
          this.app,
          (picked) => void this.plugin.setLayout({ folders: { [role]: picked } }),
          `Folder for ${FOLDER_ROLES[role].label}\u2026`,
        ),
    });
    liEl.toggleClass("is-custom", folder !== DEFAULT_FOLDERS[role]);
    liEl.draggable = true;
    liEl.dataset.role = role;

    const hide = liEl.createEl("button", {
      cls: "clickable-icon dw-config-hide",
      attr: { "aria-label": `Hide ${FOLDER_ROLES[role].label}` },
    });
    setIcon(hide, "x");
    hide.addEventListener("click", (event) => {
      event.stopPropagation();
      void this.plugin.setLayout({ order: ORDER.filter((r) => r !== role) });
    });
    hide.addEventListener("keydown", (event) => event.stopPropagation());

    const move = (target: FolderRole | undefined) => {
      if (target && target !== role) void this.plugin.setLayout({ order: moveRole(ORDER, role, target) });
    };
    liEl.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      move(ORDER[ORDER.indexOf(role) + (event.key === "ArrowUp" ? -1 : 1)]);
    });
    liEl.addEventListener("dragstart", (event) => {
      event.dataTransfer?.setData("text/plain", role);
      liEl.addClass("is-dragging");
    });
    liEl.addEventListener("dragend", () => liEl.removeClass("is-dragging"));
    liEl.addEventListener("dragover", (event) => {
      event.preventDefault();
      liEl.addClass("is-drop-target");
    });
    liEl.addEventListener("dragleave", () => liEl.removeClass("is-drop-target"));
    liEl.addEventListener("drop", (event) => {
      event.preventDefault();
      liEl.removeClass("is-drop-target");
      const dragged = event.dataTransfer?.getData("text/plain") as FolderRole | undefined;
      if (dragged && ROLES.includes(dragged)) {
        void this.plugin.setLayout({ order: moveRole(ORDER, dragged, role) });
      }
    });
  }

  private renderContent(): void {
    const mainView = this.app.workspace.getMostRecentLeaf()?.view;
    if (mainView?.getViewType() === AREA_GALAXY_VIEW) return;
    if (mainView instanceof FolderTriageView) {
      mainView.renderQueue(this.contentEl);
      return;
    }

    if (mainView instanceof AreasView) {
      this.renderOpenTabs();
      return;
    }

    const activeFile = this.app.workspace.getActiveFile();
    if (activeFile && !(mainView instanceof HomeView)) {
      this.renderMedia({
        cover: this.app.metadataCache.getFileCache(activeFile)?.frontmatter?.cover,
        activeFilePath: activeFile.path,
      });
    }

    this.renderOpenTabs();
    if (mainView instanceof HomeView) {
      const sectionEl = this.contentEl.createEl("section");
      sectionEl.createEl("h3", { text: "🕘 Recent" });
      const ctx = {
        app: this.app,
        plugin: this.plugin,
        open: (file: TFile) => void this.app.workspace.getLeaf(false).openFile(file),
      };
      renderRecent(sectionEl, ctx);
      const todayEl = this.contentEl.createEl("section", { cls: "home-today" });
      const today = new Date().toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      todayEl.createEl("h3", { text: `📅 ${today}` });
      todayEl.addEventListener("click", () => openToday(ctx));
      void renderToday(todayEl, ctx, (event, background) => {
        void openOrCreateEventNote(this.app, event, background);
      });
      return;
    }

    if (!activeFile) {
      const allFiles = this.app.vault.getFiles();

      // Inbox section
      const folders = this.filesByFolders(allFiles, dailySections());
      for (const folder of folders) {
        const section = this.renderFolderSection(folder.folder, folder.files);
        if (section) {
          this.contentEl.appendChild(section);
        }
      }

      // Active Projects grouped by area priority
      this.renderFolderByArea(allFiles, "active");
      return;
    }

    const activeFileType = this.determineActiveFileType(activeFile);

    if (activeFileType !== "day" && activeFileType !== "area") {
      this.renderAreaSuggestions(activeFile);
    }
    if (activeFileType !== "day") {
      this.renderRemindersSection((r) => reminderNote(this.app, r)?.path === activeFile.path);
    }

    switch (activeFileType) {
      case "area":
        this.renderAreaContent(activeFile);
        break;
      case "areas":
        this.renderAreasContent(activeFile);
        break;
      case "day":
        this.renderDateContent();
        break;
      case "relationship":
        this.renderRelationshipContent(activeFile);
        break;
      default:
        break;
    }
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose() {
    this.contentEl = document.createElement("div");
  }
}
