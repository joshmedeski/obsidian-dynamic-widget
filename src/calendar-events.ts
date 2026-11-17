import type { App, TFile } from "obsidian";
import { appendAreaPills, noteAreas } from "./area-pill";
import type { CalendarEvent } from "./calendar";
import {
  areaIcon,
  areasForCalendar,
  DEFAULT_EVENT_BULLET,
  eventNoteWhen,
  isFilePrivate,
  noteBullet,
  onMiddleClick,
  openInTab,
  redactText,
} from "./utils";

const EVENT_NOTES_DIR = "Events";
const CALENDAR_STYLES: Record<string, { icon: string; color: string }> = {
  "United States holidays": { icon: "🇺🇸", color: "#B22234" },
};

function formatEventClock(date: Date): { time: string; meridiem: string } {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return {
    // On-the-hour times drop ":00" -- "11" rather than "11:00".
    time:
      minutes === 0
        ? String(hour12)
        : `${hour12}:${String(minutes).padStart(2, "0")}`,
    meridiem: hours < 12 ? "am" : "pm",
  };
}

/**
 * Compact range for a sidebar that has little room: "11-11:30am", "7-9pm",
 * "11:30am-1pm". The meridiem is written once when both ends share it, which
 * is the common case for a single meeting, and on both ends when they differ
 * or when the event runs past midnight into another day.
 */
function formatEventTimeRange(start: Date, end: Date): string {
  const from = formatEventClock(start);
  const to = formatEventClock(end);

  if (start.getTime() === end.getTime()) {
    return `${from.time}${from.meridiem}`;
  }

  const sameDay = start.toDateString() === end.toDateString();
  const shareMeridiem = sameDay && from.meridiem === to.meridiem;
  const fromLabel = shareMeridiem ? from.time : `${from.time}${from.meridiem}`;
  return `${fromLabel}-${to.time}${to.meridiem}`;
}

function sanitizeFilenameSegment(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatEventDateLabel(date: Date): string {
  return date
    .toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
    .replace(/,/g, "");
}

const MONTH_NAMES =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?" +
  "|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY_NAMES =
  "(?:mon|tues?|wed(?:nes)?|thur?s?|fri|sat(?:ur)?|sun)(?:day)?\\.?,?\\s+";
const DAY_OF_MONTH = "\\d{1,2}(?:st|nd|rd|th)?";

/**
 * A trailing parenthesised date: "(Aug 2025)", "(Sep 1 2026)", "(Oct, 2024)",
 * "(Thu, Aug 21, 2025)", "(2026-07-08)", "(2024)". Only date-shaped content
 * matches, so "(Session 5)" and "USAF Growth Edge (for 2025)" survive.
 */
const TRAILING_DATE_SUFFIX = new RegExp(
  `\\s*\\((?:${WEEKDAY_NAMES})?(?:` +
    "\\d{4}-\\d{2}-\\d{2}" +
    `|(?:${MONTH_NAMES})\\.?,?\\s+${DAY_OF_MONTH},?\\s+\\d{4}` +
    `|(?:${MONTH_NAMES})\\.?,?\\s+\\d{4}` +
    "|\\d{4}" +
    ")\\)$",
  "i",
);

/**
 * Note filenames carry the event date to keep them unique ("USAF Meeting (Aug
 * 2025)"), which is noise in a list that prints the date on its own line.
 * Restores the original if stripping would leave nothing behind.
 */
export function stripEventDateSuffix(label: string): string {
  const stripped = label.replace(TRAILING_DATE_SUFFIX, "").trim();
  return stripped.length > 0 ? stripped : label;
}

function buildEventNoteFilename(event: CalendarEvent): string {
  const title = sanitizeFilenameSegment(event.title) || "Event";
  const dateLabel = formatEventDateLabel(event.startDate);
  return `${title} (${dateLabel})`;
}

/**
 * Recurring events reuse one id across occurrences, so a captured note is
 * identified by the id *and* the day it happened on.
 */
function eventNoteKey(calendarId: string, date: Date): string {
  return `${calendarId}#${toLocalIsoDate(date)}`;
}

function toLocalIsoDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export function toLocalIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDurationMmSs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function buildEventNoteContent(event: CalendarEvent, areas: string[]): string {
  const isMeeting = Boolean(event.attendees && event.attendees.length > 0);
  const lines: string[] = ["---"];
  lines.push(`type: ${isMeeting ? "meeting" : "event"}`);
  lines.push(`calendar_id: ${event.id}`);
  lines.push(
    `when: ${event.allDay ? toLocalIsoDate(event.startDate) : toLocalIsoDateTime(event.startDate)}`,
  );

  if (isMeeting && !event.allDay) {
    const duration = event.endDate.getTime() - event.startDate.getTime();
    lines.push(`length: ${formatDurationMmSs(duration)}`);
  }

  lines.push("aliases:");
  lines.push(`  - "${event.title.replace(/"/g, '\\"')}"`);

  if (areas.length === 0) {
    lines.push("areas: []");
  } else {
    lines.push("areas:");
    for (const area of areas) {
      lines.push(`  - "[[${area.replace(/"/g, '\\"')}]]"`);
    }
  }

  if (isMeeting && event.attendees) {
    lines.push("with:");
    for (const attendee of event.attendees) {
      const label = attendee.name || attendee.email;
      if (!label) continue;
      lines.push(`  - "[[${label.replace(/"/g, '\\"')}]]"`);
    }
  }

  if (event.location) {
    lines.push(`location: ${JSON.stringify(event.location)}`);
  }

  lines.push("---");
  lines.push("");

  if (event.notes) {
    lines.push(event.notes.trim());
    lines.push("");
  }

  return lines.join("\n");
}

export function renderEventRows(
  ulEl: HTMLElement,
  app: App,
  privateMode: boolean,
  events: CalendarEvent[],
): void {
  const notes = eventNotesByCalendarId(app);
  for (const ev of events) {
    const liEl = ulEl.createEl("li", {
      cls: "dw-list-item is-row",
    });
    liEl.setAttribute("role", "button");
    liEl.setAttribute("tabindex", "0");

    // Once an event has been captured, the note is the thing worth showing --
    // it carries any rename or icon the event title doesn't know about.
    const note = eventNoteFor(notes, ev);
    const meta = note ? app.metadataCache.getFileCache(note) : null;
    const isPrivate = Boolean(note && privateMode && isFilePrivate(app, note));

    let label = ev.title;
    if (note) {
      label = stripEventDateSuffix(meta?.frontmatter?.title || note.basename);
    }

    const areas = note
      ? noteAreas(app, note)
      : areasForCalendar(app, ev.calendar);

    const icon = note
      ? noteBullet(app, note, DEFAULT_EVENT_BULLET)
      : (CALENDAR_STYLES[ev.calendar]?.icon ??
        areas.map((area) => areaIcon(app, area)).find(Boolean) ??
        DEFAULT_EVENT_BULLET);
    liEl.style.setProperty("--emoji-bullet", `"${icon}"`);

    const titleEl = liEl.createEl("div", {
      text: isPrivate ? redactText(label) : label,
      cls: "dw-list-title",
    });
    if (isPrivate) {
      titleEl.classList.add("dynamic-widget-private");
    }

    const metaEl = liEl.createEl("div", {
      cls: "dw-list-meta calendar-event-meta",
    });
    metaEl.createEl("span", {
      text: ev.allDay
        ? "All day"
        : formatEventTimeRange(ev.startDate, ev.endDate),
      cls: "calendar-event-time",
    });
    if (areas.length > 0 && !isPrivate) {
      appendAreaPills(metaEl, app, areas, privateMode);
    } else if (!isPrivate && areas.length === 0 && CALENDAR_STYLES[ev.calendar]) {
      metaEl
        .createSpan({ text: ev.calendar, cls: "area-pill" })
        .style.setProperty("--area-color", CALENDAR_STYLES[ev.calendar].color);
    } else if (areas.length > 0 || ev.calendar) {
      const source = areas.length > 0 ? areas.join(", ") : ev.calendar;
      const sourceEl = metaEl.createEl("span", {
        text: isPrivate ? redactText(source) : source,
        cls: "calendar-event-source",
      });
      if (isPrivate) {
        sourceEl.classList.add("dynamic-widget-private");
      }
    }
    liEl.addEventListener("click", () => {
      openOrCreateEventNote(app, ev);
    });
    onMiddleClick(liEl, () => openOrCreateEventNote(app, ev, true));
    liEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openOrCreateEventNote(app, ev);
      }
    });
  }
}

/**
 * Notes created from calendar events keep the event's id in `calendar_id`.
 * Built once per render so the events list doesn't rescan the vault per row.
 *
 * Every occurrence of a recurring event shares one id -- April's and May's
 * USAF Meeting are the same `calendar_id` -- so the day is part of the key.
 * Notes captured before that (id, no `when`) are still keyed by bare id.
 */
function eventNotesByCalendarId(app: App): Map<string, TFile> {
  const notes = new Map<string, TFile>();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    const id = frontmatter?.calendar_id;
    if (typeof id !== "string") continue;
    const key =
      frontmatter?.when == null
        ? id
        : eventNoteKey(id, eventNoteWhen(app, file).date);
    if (!notes.has(key)) {
      notes.set(key, file);
    }
  }
  return notes;
}

/** The note captured for this exact occurrence, if there is one. */
function eventNoteFor(
  notes: Map<string, TFile>,
  event: CalendarEvent,
): TFile | undefined {
  return (
    notes.get(eventNoteKey(event.id, event.startDate)) ?? notes.get(event.id)
  );
}

export async function openOrCreateEventNote(
  app: App,
  event: CalendarEvent,
  background = false,
): Promise<void> {
  const existing = eventNoteFor(eventNotesByCalendarId(app), event);

  if (existing) {
    openInTab(app, existing, background);
    return;
  }

  // The folder is a plain vault folder, not a plugin-managed one -- a fresh
  // vault (or a user who deleted it) should not lose the capture.
  if (!app.vault.getAbstractFileByPath(EVENT_NOTES_DIR)) {
    try {
      await app.vault.createFolder(EVENT_NOTES_DIR);
    } catch (err) {
      console.error("Failed to create events folder", err);
    }
  }

  const path = pickEventNotePath(app, event);
  const content = buildEventNoteContent(
    event,
    areasForCalendar(app, event.calendar),
  );
  try {
    const file = await app.vault.create(path, content);
    openInTab(app, file, background);
  } catch (err) {
    console.error("Failed to create event note", err);
  }
}

function pickEventNotePath(app: App, event: CalendarEvent): string {
  const base = buildEventNoteFilename(event);
  const candidatePath = `${EVENT_NOTES_DIR}/${base}.md`;
  if (!app.vault.getAbstractFileByPath(candidatePath)) {
    return candidatePath;
  }
  let n = 2;
  while (
    app.vault.getAbstractFileByPath(`${EVENT_NOTES_DIR}/${base} (${n}).md`) &&
    n < 100
  ) {
    n += 1;
  }
  return `${EVENT_NOTES_DIR}/${base} (${n}).md`;
}
