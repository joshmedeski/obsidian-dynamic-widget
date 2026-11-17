import { ItemView, Scope, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { fetchEventsInRange } from "./calendar";
import { renderEventRows, toLocalIsoDate } from "./calendar-events";
import type DynamicWidgetPlugin from "./main";
import { eventsOnDay, monthGrid } from "./month-grid";
import { isSameLocalDay } from "./utils";

export const VIEW_TYPE_CALENDAR_MONTH = "calendar-month-view";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export class CalendarMonthView extends ItemView {
  private year = new Date().getFullYear();
  private month = new Date().getMonth();
  private renderToken = 0;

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
      return [{ day, list: cell.createEl("ul", { cls: "dw-list calendar-month-events" }) }];
    });

    const status = el.createDiv({ cls: "calendar-month-status", text: "Loading events…" });
    void fetchEventsInRange(cells[0].day, cells[cells.length - 1].day).then((events) => {
      if (token !== this.renderToken) return;
      if (events === null) {
        status.setText("Calendar events need a macOS desktop vault.");
        return;
      }
      status.remove();
      for (const { day, list } of cells) {
        renderEventRows(list, this.app, this.plugin.privateMode, eventsOnDay(events, day));
      }
    });
  }

  private async openDayNote(day: Date): Promise<void> {
    const path = `Days/${toLocalIsoDate(day)}.md`;
    const file = this.app.vault.getFileByPath(path) ?? (await this.app.vault.create(path, ""));
    await this.app.workspace.getLeaf("tab").openFile(file);
  }
}
