import type { CalendarEvent } from "./types.ts";
import ICAL from "./vendor/ical.js";

/** A failure whose message is safe to show: it never contains the calendar's secret address. */
export class CalendarError extends Error {}

const MAX_BYTES = 20 * 1024 * 1024;

export function calendarUrl(input: string): URL {
  const url = new URL(input.trim().replace(/^webcal:/i, "https:"));
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw new CalendarError("The calendar address must start with https://");
  return url;
}

export async function fetchCalendar(input: string): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20_000);
  try {
    return await readCalendar(calendarUrl(input), abort.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function readCalendar(url: URL, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new CalendarError(`The calendar address answered with ${response.status}`);
  if (Number(response.headers.get("content-length")) > MAX_BYTES)
    throw new CalendarError("The calendar is too large to read");
  const text = await response.text();
  if (!text.includes("BEGIN:VCALENDAR"))
    throw new CalendarError("That address is not a calendar. Use the secret address in iCal format");
  return text;
}

/** Events that overlap [from, to), with repeating events expanded and moved or cancelled ones honored. */
export function eventsBetween(ics: string, from: Date, to: Date): CalendarEvent[] {
  const calendar = new ICAL.Component(ICAL.parse(ics));
  for (const zone of calendar.getAllSubcomponents("vtimezone"))
    ICAL.TimezoneService.register(zone);

  const masters = new Map<string, any>();
  const changed: any[] = [];
  for (const component of calendar.getAllSubcomponents("vevent")) {
    const event = new ICAL.Event(component);
    if (event.isRecurrenceException()) changed.push(event);
    else masters.set(event.uid, event);
  }
  const orphans = changed.filter((event) => {
    const master = masters.get(event.uid);
    master?.relateException(event);
    return !master;
  });

  const result: CalendarEvent[] = [];
  const add = (item: any, startTime: any, endTime: any) => {
    if (item.component.getFirstPropertyValue("status") === "CANCELLED") return;
    const start: Date = startTime.toJSDate();
    const end: Date = endTime.toJSDate();
    if (start >= to || (end <= from && !(+start === +end && start >= from))) return;
    result.push({
      id: `${item.uid}:${start.toISOString()}`,
      title: item.summary || "Busy",
      start: start.toISOString(),
      end: end.toISOString(),
      allDay: startTime.isDate,
      location: item.location || null,
    });
  };

  for (const event of [...masters.values(), ...orphans]) {
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate);
      continue;
    }
    const iterator = event.iterator();
    for (let next = iterator.next(); next; next = iterator.next()) {
      if (next.toJSDate() >= to) break;
      const details = event.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate);
    }
  }
  return result.sort((a, b) => a.start.localeCompare(b.start));
}
