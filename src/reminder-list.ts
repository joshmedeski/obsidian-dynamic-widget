export interface Reminder {
  id: string;
  title: string;
  list: string;
  due: Date | null;
  flagged: boolean;
  recurring: boolean;
  notePath: string | null;
}

interface RemJson {
  id: string;
  name: string;
  list_name: string;
  due_date?: string | null;
  flagged?: boolean;
  recurring?: boolean;
  url?: string;
}

export function notePathFromUrl(url: string | undefined): string | null {
  if (!url?.startsWith("obsidian://open?")) return null;
  return new URLSearchParams(url.slice("obsidian://open?".length)).get("file");
}

export function parseReminders(stdout: string): Reminder[] {
  let json: unknown;
  try {
    json = JSON.parse(stdout.trim() || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(json)) return [];
  return sortReminders(
    (json as RemJson[]).map((r) => ({
      id: r.id,
      title: r.name,
      list: r.list_name,
      due: r.due_date ? new Date(r.due_date) : null,
      flagged: Boolean(r.flagged),
      recurring: Boolean(r.recurring),
      notePath: notePathFromUrl(r.url),
    })),
  );
}

export function sortReminders(reminders: Reminder[]): Reminder[] {
  const key = (r: Reminder) => r.due?.getTime() ?? Number.POSITIVE_INFINITY;
  return [...reminders].sort((a, b) => key(a) - key(b) || a.title.localeCompare(b.title));
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function dueOnDay(reminder: Reminder, day: Date, withOverdue: boolean): boolean {
  if (!reminder.due) return false;
  const due = startOfDay(reminder.due);
  const target = startOfDay(day);
  return due === target || (withOverdue && due < target);
}

export function isOverdue(reminder: Reminder, now: Date): boolean {
  if (!reminder.due) return false;
  const hasTime = reminder.due.getHours() !== 0 || reminder.due.getMinutes() !== 0;
  return hasTime ? reminder.due < now : startOfDay(reminder.due) < startOfDay(now);
}

function clock(date: Date): string {
  if (date.getHours() === 0 && date.getMinutes() === 0) return "";
  const hour = date.getHours() % 12 || 12;
  const minutes = date.getMinutes() ? `:${String(date.getMinutes()).padStart(2, "0")}` : "";
  return `${hour}${minutes}${date.getHours() < 12 ? "am" : "pm"}`;
}

export function dueLabel(reminder: Reminder, now: Date): string {
  if (!reminder.due) return "";
  const days = Math.round((startOfDay(reminder.due) - startOfDay(now)) / 86_400_000);
  const day =
    days === 0
      ? "Today"
      : days === 1
        ? "Tomorrow"
        : days === -1
          ? "Yesterday"
          : reminder.due.toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              ...(reminder.due.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
            });
  return [day, clock(reminder.due)].filter(Boolean).join(" ");
}
