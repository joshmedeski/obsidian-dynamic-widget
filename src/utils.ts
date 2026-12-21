import { type App, parseFrontMatterAliases, TFile, type WorkspaceLeaf } from "obsidian";
import { inherited } from "./inherit";

/** Bullet shown for a list item whose note has no `icon`, own or inherited from its areas. */
export const DEFAULT_BULLET = "\u23FA\uFE0F";

export const FOLDER_ROLES = {
  inbox: { label: "Inbox", icon: "📥", folder: "Inbox" },
  active: { label: "Active Projects", icon: "✅", folder: "Projects/Active" },
  waiting: { label: "Waiting For", icon: "⏳", folder: "Projects/Waiting For" },
  someday: { label: "Someday Maybe", icon: "🔮", folder: "Projects/Someday Maybe" },
  areas: { label: "Areas", icon: "🏠", folder: "Areas" },
  goals: { label: "Goals", icon: "🎯", folder: "Goals" },
  relationships: { label: "Relationships", icon: "👥", folder: "Relationships" },
  events: { label: "Events", icon: "📅", folder: "Events" },
  days: { label: "Days", icon: "📅", folder: "Days" },
  resources: { label: "Resources", icon: "📚", folder: "Resources" },
  archives: { label: "Archives", icon: "🗄️", folder: "Archives" },
} as const;

export type FolderRole = keyof typeof FOLDER_ROLES;

export const ROLES = Object.keys(FOLDER_ROLES) as FolderRole[];

export const DEFAULT_FOLDERS = Object.fromEntries(
  ROLES.map((role) => [role, FOLDER_ROLES[role].folder]),
) as Record<FolderRole, string>;

export const FOLDERS: Record<FolderRole, string> = { ...DEFAULT_FOLDERS };

export const DEFAULT_ORDER: FolderRole[] = [...ROLES];

export const ORDER: FolderRole[] = [...DEFAULT_ORDER];

export function isShown(role: FolderRole): boolean {
  return ORDER.includes(role);
}

export function moveRole(order: FolderRole[], role: FolderRole, target: FolderRole): FolderRole[] {
  const rest = order.filter((r) => r !== role);
  rest.splice(order.indexOf(target), 0, role);
  return rest;
}

export const FOLDER_ICONS = Object.fromEntries(
  ROLES.map((role) => [role, FOLDER_ROLES[role].icon]),
) as Record<FolderRole, string>;

export function folderTitle(role: FolderRole): string {
  return `${FOLDER_ICONS[role]} ${FOLDER_ROLES[role].label}`;
}

export function inFolder(path: string | undefined, role: FolderRole): boolean {
  return path?.startsWith(`${FOLDERS[role]}/`) ?? false;
}

export function roleOfFolder(folder: string): FolderRole | undefined {
  return ROLES.find((role) => FOLDERS[role] === folder);
}

export function roleOfPath(path: string): FolderRole | undefined {
  return ROLES.find((role) => inFolder(path, role));
}

export function areaNotePath(name: string): string {
  return `${FOLDERS.areas}/${name}.md`;
}

export function dayNotePath(isoDay: string): string {
  return `${FOLDERS.days}/${isoDay}.md`;
}

function folderIcon(file: TFile): string | undefined {
  const role = roleOfPath(file.path);
  return role ? FOLDER_ICONS[role] : undefined;
}

/** Bullet for a calendar event that has not been captured as a note yet. */
export const DEFAULT_EVENT_BULLET = "\u{1F535}";

type ConfigReader = { getConfig(key: string): unknown };

function createBackgroundTab(app: App): WorkspaceLeaf {
  const vault = app.vault as unknown as ConfigReader;
  const getConfig = vault.getConfig;
  vault.getConfig = (key) =>
    key === "focusNewTab" ? false : getConfig.call(vault, key);
  try {
    return app.workspace.getLeaf("tab");
  } finally {
    vault.getConfig = getConfig;
  }
}

export function openInTab(app: App, file: TFile, background = false): void {
  const leaf = background ? createBackgroundTab(app) : app.workspace.getLeaf("tab");
  void leaf.openFile(file, { active: !background });
}

const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "bmp",
  "svg",
  "webp",
  "avif",
]);

export function coverLink(cover: unknown): string | null {
  let value = cover;
  while (Array.isArray(value)) value = value[0];
  if (typeof value !== "string") return null;
  const markdown = value.match(/\]\(<?([^)>]+)>?\)/);
  let link = (markdown ? markdown[1] : value)
    .trim()
    .replace(/^!/, "")
    .replace(/\[\[|\]\]/g, "")
    .split("|")[0]
    .split("#")[0]
    .trim();
  try {
    link = decodeURI(link);
  } catch {}
  return link || null;
}

export type CoverResult = { file: TFile } | { issue: string } | null;

export function findCover(app: App, cover: unknown, sourcePath: string): CoverResult {
  if (cover === undefined || cover === null || cover === "") return null;
  const link = coverLink(cover);
  if (!link) return { issue: `unreadable cover value ${JSON.stringify(cover)}` };
  if (/^https?:\/\//i.test(link)) return { issue: `external URL ${link}` };
  const file = app.metadataCache.getFirstLinkpathDest(link, sourcePath) ?? app.vault.getFileByPath(link);
  if (!file) return { issue: `no file named ${link}` };
  if (!IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) return { issue: `${file.path} isn't an image` };
  return { file };
}

export function resolveCoverFile(
  app: App,
  cover: unknown,
  sourcePath: string,
): TFile | null {
  const found = findCover(app, cover, sourcePath);
  return found && "file" in found ? found.file : null;
}

export function onMiddleClick(el: HTMLElement | SVGElement, handler: () => void): void {
  el.addEventListener("mousedown", (event: MouseEvent) => {
    if (event.button !== 1) return;
    event.preventDefault();
    handler();
  });
}

export function normalizeAreasFrontmatter(
  areas: string | string[],
): string[] {
  return typeof areas === "string" ? [areas] : areas;
}

export function resolveAreaFile(app: App, name: string): TFile | null {
  return (
    app.vault.getFileByPath(areaNotePath(name)) ??
    app.metadataCache.getFirstLinkpathDest(name, "")
  );
}

function ownIcon(app: App, file: TFile): string | undefined {
  const icon = app.metadataCache.getFileCache(file)?.frontmatter?.icon;
  return typeof icon === "string" && icon.length > 0 ? icon : undefined;
}

function areaFilesOf(app: App, file: TFile): TFile[] {
  const areas = app.metadataCache.getFileCache(file)?.frontmatter?.areas;
  return normalizeAreasFrontmatter(areas ?? [])
    .map((area) => resolveAreaFile(app, simplifyWikiLink(area)))
    .filter((area): area is TFile => area !== null);
}

function inheritedIcon(app: App, file: TFile): string | undefined {
  return inherited(
    file,
    (f) => ownIcon(app, f),
    (f) => areaFilesOf(app, f),
  );
}

export function areaIcon(app: App, areaName: string): string | undefined {
  const file = resolveAreaFile(app, areaName);
  return file ? inheritedIcon(app, file) : undefined;
}

export function noteBullet(
  app: App,
  file: TFile,
  fallback: string = DEFAULT_BULLET,
): string {
  return inheritedIcon(app, file) ?? folderIcon(file) ?? fallback;
}

export function noteDisplayName(app: App, file: TFile): string {
  const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
  if (inFolder(file.path, "relationships")) {
    const alias = parseFrontMatterAliases(frontmatter ?? null)?.[0];
    if (alias) return alias;
  }
  const title = frontmatter?.title;
  return typeof title === "string" && title ? title : file.basename;
}

export function isFilePrivate(app: App, file: TFile): boolean {
  const metadata = app.metadataCache.getFileCache(file);
  if (metadata?.frontmatter?.private === true) return true;
  const areas = normalizeAreasFrontmatter(metadata?.frontmatter?.areas);
  if (!areas?.length) return false;
  for (const area of areas) {
    const areaName = simplifyWikiLink(area);
    const areaFile = app.vault.getAbstractFileByPath(areaNotePath(areaName));
    if (!(areaFile instanceof TFile)) continue;
    const areaMeta = app.metadataCache.getFileCache(areaFile);
    if (areaMeta?.frontmatter?.private === true) return true;
  }
  return false;
}

export const CALENDAR_AREAS: Record<string, string> = {};

export function areasForCalendar(app: App, event: { calendar: string; calendarId?: string }): string[] {
  const area = event.calendarId && CALENDAR_AREAS[event.calendarId];
  return area ? [area] : areasClaiming(app, "calendars", event.calendar);
}

export function areasClaiming(app: App, key: string, name: string): string[] {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return [];

  const matches: string[] = [];
  for (const file of app.vault.getMarkdownFiles()) {
    const claimed = app.metadataCache.getFileCache(file)?.frontmatter?.[key];
    if (claimed == null) continue;

    const declared = (
      Array.isArray(claimed) ? claimed : [claimed]
    ).filter((entry): entry is string => typeof entry === "string");

    const owns = declared.some(
      (entry) => simplifyWikiLink(entry).toLowerCase() === wanted,
    );
    if (owns) matches.push(file.basename);
  }
  return matches;
}

export function simplifyWikiLink(link: string): string {
  // Strip the [[ ]] wrapper, then drop any alias (everything after the first |)
  // so aliased links like [[Child Note|My Alias]] resolve to their target path.
  return link.replace(/\[\[|\]\]/g, "").split("|")[0].trim();
}

const BLOCK = "\u2588";

export function redactText(original: string): string {
  return original.replace(/\S/g, BLOCK);
}

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isValidHex(v: unknown): v is string {
  return typeof v === "string" && HEX_COLOR.test(v.trim());
}

export function formatDate(timestamp: number): string {
  const formatted = new Date(timestamp).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return formatted.replace(/\s?(AM|PM)$/i, (_, p) => p.toLowerCase());
}

export function formatRelativeDeadline(
  deadline: string | number | Date,
): string | null {
  const dueDay = deadlineToLocalDay(deadline);
  if (!dueDay) return null;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round(
    (dueDay.getTime() - today.getTime()) / 86_400_000,
  );

  const [from, to] = days < 0 ? [dueDay, today] : [today, dueDay];
  const months = monthsBetween(from, to);
  if (months === 0) {
    const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    return `🏁 ${rtf.format(days, "day")}`;
  }

  const anchor = addMonths(from, months);
  const rest = Math.round((to.getTime() - anchor.getTime()) / 86_400_000);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  const span = rest
    ? `${plural(months, "month")} and ${plural(rest, "day")}`
    : plural(months, "month");
  return days < 0 ? `🏁 ${span} ago` : `🏁 in ${span}`;
}

function addMonths(date: Date, months: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDay));
}

function monthsBetween(from: Date, to: Date): number {
  let months =
    (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  if (addMonths(from, months) > to) months--;
  return months;
}

// YAML `deadline: 2026-04-21` (unquoted) is parsed as a JS Date at UTC midnight,
// which falls on the previous local day in timezones west of UTC. Pin to the
// calendar day the user wrote, regardless of timezone.
function deadlineToLocalDay(
  deadline: string | number | Date,
): Date | null {
  if (typeof deadline === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(deadline);
    if (match) {
      return new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
      );
    }
    const parsed = new Date(deadline);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(
      parsed.getFullYear(),
      parsed.getMonth(),
      parsed.getDate(),
    );
  }
  if (deadline instanceof Date) {
    if (Number.isNaN(deadline.getTime())) return null;
    return new Date(
      deadline.getUTCFullYear(),
      deadline.getUTCMonth(),
      deadline.getUTCDate(),
    );
  }
  if (typeof deadline === "number") {
    const parsed = new Date(deadline);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(
      parsed.getFullYear(),
      parsed.getMonth(),
      parsed.getDate(),
    );
  }
  return null;
}

/**
 * Notes captured from a calendar event carry `calendar_id`; ones written by
 * hand only declare `type: event` / `type: meeting`. Either marks the note as
 * belonging in the Events section rather than the Inbox.
 */
export function isEventNote(app: App, file: TFile): boolean {
  const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
  if (!frontmatter) return false;
  if (typeof frontmatter.calendar_id === "string") return true;
  if (frontmatter.type === "event" || frontmatter.type === "meeting") {
    return true;
  }
  // Older meeting notes (Granola imports especially) predate `type`, but
  // attendees plus a timestamp is a meeting either way. `with` alone is not
  // enough -- projects name the people they involve too.
  const attendees = frontmatter.with;
  const hasAttendees = Array.isArray(attendees)
    ? attendees.length > 0
    : typeof attendees === "string" && attendees.length > 0;
  return hasAttendees && frontmatter.when != null;
}

/**
 * When an event note happened, from its `when` frontmatter. Falls back to the
 * file's creation time so a hand-written note with no `when` still sorts.
 * `hasTime` is false for all-day events (`when: 2026-09-04`), which should
 * render without a clock.
 */
export function eventNoteWhen(
  app: App,
  file: TFile,
): { date: Date; hasTime: boolean } {
  const when = app.metadataCache.getFileCache(file)?.frontmatter?.when;
  const parsed = parseEventWhen(when);
  return parsed ?? { date: new Date(file.stat.ctime), hasTime: true };
}

function parseEventWhen(
  when: unknown,
): { date: Date; hasTime: boolean } | null {
  if (typeof when === "string") {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(when.trim());
    if (dateOnly) {
      return {
        date: new Date(
          Number(dateOnly[1]),
          Number(dateOnly[2]) - 1,
          Number(dateOnly[3]),
        ),
        hasTime: false,
      };
    }
    // `2026-09-04T09:30:00` with no offset is parsed as local time, which is
    // how this plugin writes it.
    const parsed = new Date(when);
    return Number.isNaN(parsed.getTime())
      ? null
      : { date: parsed, hasTime: true };
  }
  // Unquoted YAML dates arrive as Date objects pinned to UTC midnight, which
  // is the previous local day west of UTC -- read the UTC fields back out.
  if (when instanceof Date) {
    if (Number.isNaN(when.getTime())) return null;
    const isMidnightUtc =
      when.getUTCHours() === 0 &&
      when.getUTCMinutes() === 0 &&
      when.getUTCSeconds() === 0;
    if (isMidnightUtc) {
      return {
        date: new Date(
          when.getUTCFullYear(),
          when.getUTCMonth(),
          when.getUTCDate(),
        ),
        hasTime: false,
      };
    }
    return { date: when, hasTime: true };
  }
  if (typeof when === "number") {
    const parsed = new Date(when);
    return Number.isNaN(parsed.getTime())
      ? null
      : { date: parsed, hasTime: true };
  }
  return null;
}

/** "Tue, Sep 2" for an all-day event, "Tue, Sep 2 · 9:30am" otherwise. */
export function formatEventNoteWhen(date: Date, hasTime: boolean): string {
  const day = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    // Only worth the space once the event is outside the current year.
    year:
      date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
  if (!hasTime) return day;
  const time = date
    .toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(/\s?(AM|PM)$/i, (_, p) => p.toLowerCase());
  return `${day} · ${time}`;
}

/** Whether two dates land on the same local calendar day. */
export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const dayFileNameRegex = /^\d{4}-\d{2}-\d{2}$/;

export function formatDayNoteTitle(basename: string): string {
  const [year, month, day] = basename.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const label = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (isSameLocalDay(date, now)) return `${label} (today)`;
  if (isSameLocalDay(date, yesterday)) return `${label} (yesterday)`;
  return label;
}

export function computeRelativeDateGroups(
  now: Date,
): { label: string; minMs: number; maxMs: number }[] {
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();

  const startOfYesterday = startOfToday - 86400000;

  const dayOfWeek = now.getDay();
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const startOfThisWeek = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysFromMonday,
  ).getTime();

  const startOfLastWeek = startOfThisWeek - 7 * 86400000;

  const startOfThisMonth = new Date(
    now.getFullYear(),
    now.getMonth(),
    1,
  ).getTime();

  const startOfLastMonth = new Date(
    now.getFullYear(),
    now.getMonth() - 1,
    1,
  ).getTime();

  const startOfThisYear = new Date(now.getFullYear(), 0, 1).getTime();
  const startOfLastYear = new Date(now.getFullYear() - 1, 0, 1).getTime();

  return [
    { label: "Today", minMs: startOfToday, maxMs: Number.POSITIVE_INFINITY },
    { label: "Yesterday", minMs: startOfYesterday, maxMs: startOfToday },
    { label: "This Week", minMs: startOfThisWeek, maxMs: startOfYesterday },
    { label: "Last Week", minMs: startOfLastWeek, maxMs: startOfThisWeek },
    {
      label: "This Month",
      minMs: startOfThisMonth,
      maxMs: startOfLastWeek,
    },
    {
      label: "Last Month",
      minMs: startOfLastMonth,
      maxMs: startOfThisMonth,
    },
    { label: "This Year", minMs: startOfThisYear, maxMs: startOfLastMonth },
    { label: "Last Year", minMs: startOfLastYear, maxMs: startOfThisYear },
    { label: "Previously", minMs: 0, maxMs: startOfLastYear },
  ];
}
