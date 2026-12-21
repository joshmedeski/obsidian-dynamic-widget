import { type App, Notice, Platform, type TFile } from "obsidian";
import { appendAreaPills } from "./area-pill";
import { areaOrder, getAreaAncestors } from "./areas-hierarchy";
import { noteRow } from "./note-row";
import { dueLabel, isOverdue, parseReminders, type Reminder } from "./reminder-list";
import { areasClaiming, isFilePrivate, onMiddleClick, openInTab } from "./utils";

type ExecFile = typeof import("node:child_process").execFile;

const REM_BINARY = "/Users/joshmedeski/go/bin/rem";
const TIMEOUT_MS = 3000;
const CACHE_TTL_MS = 30_000;
const IGNORED_LISTS = new Set(["Groceries"]);

let cache: { reminders: Reminder[]; expiresAt: number } | null = null;

function loadExecFile(): ExecFile | null {
  if (!Platform.isDesktopApp || !Platform.isMacOS) return null;
  const load = (window as unknown as { require?: (id: string) => unknown }).require;
  try {
    return load ? (load("node:child_process") as { execFile: ExecFile }).execFile : null;
  } catch {
    return null;
  }
}

function runRem(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const execFile = loadExecFile();
    if (!execFile) return reject(new Error("Reminders need a macOS desktop vault"));
    execFile(REM_BINARY, args, { timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });
}

export async function fetchReminders(): Promise<Reminder[] | null> {
  if (cache && cache.expiresAt > Date.now()) return cache.reminders;
  try {
    const reminders = parseReminders(await runRem(["list", "--incomplete", "-o", "json"])).filter(
      (r) => !IGNORED_LISTS.has(r.list),
    );
    cache = { reminders, expiresAt: Date.now() + CACHE_TTL_MS };
    return reminders;
  } catch {
    return null;
  }
}

async function completeReminder(reminder: Reminder): Promise<boolean> {
  try {
    await runRem(["complete", reminder.id]);
    cache = null;
    return true;
  } catch (error) {
    new Notice(`Couldn't complete "${reminder.title}": ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

export function reminderNote(app: App, reminder: Reminder): TFile | null {
  return reminder.notePath ? app.metadataCache.getFirstLinkpathDest(reminder.notePath, "") : null;
}

export function areasForList(app: App, list: string): string[] {
  return areasClaiming(app, "reminders", list);
}

export function groupByArea(app: App, reminders: Reminder[]): { label: string; areas: string[]; reminders: Reminder[] }[] {
  const order = areaOrder(app);
  const rank = (area: string | undefined) => {
    if (!area) return Number.POSITIVE_INFINITY;
    const known = [area, ...getAreaAncestors(app, area)].find((name) => order.has(name));
    return known ? (order.get(known) as number) : Number.POSITIVE_INFINITY;
  };
  const groups = new Map<string, { label: string; areas: string[]; reminders: Reminder[] }>();
  for (const reminder of reminders) {
    const area = areasForList(app, reminder.list)[0];
    const label = area ?? reminder.list;
    if (!groups.has(label)) groups.set(label, { label, areas: area ? [area] : [], reminders: [] });
    groups.get(label)?.reminders.push(reminder);
  }
  return [...groups.values()].sort(
    (a, b) => rank(a.areas[0]) - rank(b.areas[0]) || a.label.localeCompare(b.label),
  );
}

function openReminder(app: App, reminder: Reminder, background = false): void {
  const note = reminderNote(app, reminder);
  if (note) openInTab(app, note, background);
  else window.open(`x-apple-reminderkit://REMCDReminder/${reminder.id}`);
}

export function renderReminderRows(
  ulEl: HTMLElement,
  app: App,
  privateMode: boolean,
  reminders: Reminder[],
  options: { showList?: boolean } = {},
): void {
  const now = new Date();
  for (const reminder of reminders) {
    const note = reminderNote(app, reminder);
    const areas = areasForList(app, reminder.list);
    const isPrivate = privateMode && note !== null && isFilePrivate(app, note);
    const { liEl, metaEl } = noteRow(ulEl, app, privateMode, {
      bullet: "",
      title: reminder.title,
      isPrivate,
      onActivate: () => openReminder(app, reminder),
    });
    liEl.addClass("reminder-row");
    onMiddleClick(liEl, () => openReminder(app, reminder, true));

    const checkbox = liEl.createEl("input", {
      type: "checkbox",
      cls: "task-list-item-checkbox reminder-checkbox",
      attr: { "aria-label": `Complete ${reminder.title}` },
    });
    liEl.prepend(checkbox);
    checkbox.addEventListener("click", (event) => {
      event.stopPropagation();
      checkbox.disabled = true;
      liEl.addClass("is-completing");
      void completeReminder(reminder).then((done) => {
        if (done) liEl.remove();
        else {
          checkbox.checked = false;
          checkbox.disabled = false;
          liEl.removeClass("is-completing");
        }
      });
    });

    const due = dueLabel(reminder, now);
    if (due) {
      metaEl.createSpan({
        text: `${reminder.recurring ? "↻ " : ""}${due}`,
        cls: isOverdue(reminder, now) ? "reminder-due is-overdue" : "reminder-due",
      });
    }
    if (reminder.flagged) metaEl.createSpan({ text: "⚑", cls: "reminder-flag" });
    if (options.showList === false || isPrivate) continue;
    if (areas.length > 0) appendAreaPills(metaEl, app, areas, privateMode);
    else metaEl.createSpan({ text: reminder.list, cls: "reminder-list" });
  }
}
