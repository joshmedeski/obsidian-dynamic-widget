import { Platform } from "obsidian";
import { runCli } from "./cli";

const FETCH_TIMEOUT_MS = 3000;
const CACHE_TTL_MS = 30_000;

export type CalendarAttendee = {
  name: string;
  email: string;
};

export type CalendarEvent = {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  allDay: boolean;
  calendar: string;
  calendarId?: string;
  location?: string;
  status?: string;
  availability?: string;
  notes?: string;
  attendees?: CalendarAttendee[];
  organizer?: string;
};

export type CalendarInfo = {
  id: string;
  title: string;
  source: string;
};

type IcalEventJson = {
  id: string;
  title: string;
  calendar_id?: string;
  start_date: string;
  end_date: string;
  all_day: boolean;
  calendar: string;
  location?: string;
  status?: string;
  availability?: string;
  notes?: string;
  attendees?: CalendarAttendee[];
  organizer?: string;
};

type CacheEntry = {
  events: CalendarEvent[];
  expiresAt: number;
};

const cache = new Map<string, CacheEntry>();

export const HIDDEN_CALENDARS = new Set<string>();

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function runIcal(from: string, to: string): Promise<string> {
  return runCli("ical", ["list", "--from", from, "--to", to, "--output", "json"], FETCH_TIMEOUT_MS);
}

function parseEvents(stdout: string): CalendarEvent[] {
  const raw = stdout.trim();
  if (!raw) return [];

  let json: IcalEventJson[];
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(json)) return [];

  const seen = new Set<string>();
  const events: CalendarEvent[] = [];

  for (const ev of json) {
    if (ev.status === "canceled") continue;
    if (ev.calendar_id && HIDDEN_CALENDARS.has(ev.calendar_id)) continue;

    const dedupeKey = `${ev.title}|${ev.start_date}|${ev.all_day ? "d" : "t"}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    events.push({
      id: ev.id,
      title: ev.title,
      startDate: new Date(ev.start_date),
      endDate: new Date(ev.end_date),
      allDay: ev.all_day,
      calendar: ev.calendar,
      calendarId: ev.calendar_id,
      location: ev.location,
      status: ev.status,
      availability: ev.availability,
      notes: ev.notes,
      attendees: ev.attendees,
      organizer: ev.organizer,
    });
  }

  events.sort((a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.startDate.getTime() - b.startDate.getTime();
  });

  return events;
}

export async function fetchCalendars(): Promise<CalendarInfo[]> {
  return JSON.parse(await runCli("ical", ["calendars", "-o", "json"], FETCH_TIMEOUT_MS));
}

export function fetchEventsForDate(
  date: Date,
): Promise<CalendarEvent[] | null> {
  return fetchEventsInRange(date, date);
}

export async function fetchEventsInRange(
  from: Date,
  to: Date,
): Promise<CalendarEvent[] | null> {
  if (!Platform.isDesktopApp || !Platform.isMacOS) return null;

  const fromKey = formatDate(from);
  const toKey = formatDate(to);
  const key = `${fromKey}|${toKey}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.events;
  }

  try {
    const stdout = await runIcal(fromKey, toKey);
    const events = parseEvents(stdout);
    cache.set(key, { events, expiresAt: now + CACHE_TTL_MS });
    return events;
  } catch {
    return null;
  }
}

export function clearCalendarCache(): void {
  cache.clear();
}
