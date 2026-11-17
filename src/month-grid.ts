type Span = { startDate: Date; endDate: Date };

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const start = addDays(first, -first.getDay());
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weeks = Math.ceil((first.getDay() + daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

export function eventsOnDay<T extends Span>(events: T[], day: Date): T[] {
  const dayStart = day.getTime();
  const dayEnd = addDays(day, 1).getTime();
  return events.filter((ev) => {
    const start = ev.startDate.getTime();
    return (start >= dayStart && start < dayEnd) || (start < dayStart && ev.endDate.getTime() > dayStart);
  });
}
