import type { CalendarEvent, EventDetails } from "./types.ts";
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

const web = (text: unknown): string | null => (typeof text === "string" && /^https?:\/\/\S+$/i.test(text.trim()) ? text.trim() : null);
const MEETING = /https:\/\/(?:meet\.google\.com|(?:[\w-]+\.)*(?:zoom\.us|zoomgov\.com)\/(?:j|my|w|s|wc)|teams\.(?:microsoft|live)\.com|(?:[\w-]+\.)*webex\.com|whereby\.com|meet\.jit\.si|facetime\.apple\.com|discord\.(?:gg|com)|(?:[\w-]+\.)?slack\.com\/huddle|(?:[\w-]+\.)*(?:gotomeeting|gotomeet|bluejeans|chime)\.(?:com|me|aws))\/[^\s<>"')\]]+/i;

/** Google Meet has its own field. Other meetings are only a link in the place or the notes. */
function meetingOf(component: any): string | null {
  const field = (name: string) => String(component.getFirstPropertyValue(name) ?? "");
  const own = web(field("x-google-conference"));
  if (own) return own;
  const text = [field("location"), field("url"), field("description")].join("\n").replaceAll("&amp;", "&");
  return MEETING.exec(text)?.[0] ?? null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'", apos: "'" };

/** Notes are often a small web page. This keeps their words, lines and links as plain text. */
export function plainNotes(text: string): string {
  return text
    .replace(/<a\s[^>]*?href=["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi, (_all, url: string, name: string) => {
      const words = name.replace(/<[^>]*>/g, "").trim();
      return !words || words === url || words.startsWith("http") ? url : `${words} (${url})`;
    })
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>|<\/(?:p|div|ul|ol|h\d)>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&(#39|\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    // Lines Google adds around its own meeting details.
    .replace(/^.*(?::~){4,}.*$/gm, "")
    .replace(/^Please do not edit this section\.?$/gim, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 20_000);
}

const ANSWERS: Record<string, EventDetails["guests"][number]["answer"]> = { ACCEPTED: "yes", DECLINED: "no", TENTATIVE: "maybe" };
const REPEATS: Record<string, [string, string]> = { DAILY: ["day", "days"], WEEKLY: ["week", "weeks"], MONTHLY: ["month", "months"], YEARLY: ["year", "years"] };

/** Everything else the calendar says about one event from eventsBetween. */
export function eventDetails(ics: string, id: string): EventDetails | null {
  // An id is the event's own id, a colon and its start, which always takes 24 letters.
  const [uid, start] = [id.slice(0, -25), Date.parse(id.slice(-24))];
  const items: any[] = new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents("vevent").filter((item: any) => String(item.getFirstPropertyValue("uid")) === uid);
  if (!items.length) return null;
  const master = items.find((item) => !item.getFirstProperty("recurrence-id"));
  // A repeating event you changed once has its own entry for that day.
  const item = items.find((one) => one !== master && one.getFirstPropertyValue("dtstart").toJSDate().getTime() === start) ?? master ?? items[0];
  const address = (property: any) => String(property.getFirstValue()).replace(/^mailto:/i, "");
  const organizer = item.getFirstProperty("organizer");
  const host = organizer ? address(organizer).toLowerCase() : "";
  const guests: EventDetails["guests"] = item.getAllProperties("attendee").filter((one: any) => one.getParameter("cutype") !== "RESOURCE").map((one: any) => ({
    name: one.getParameter("cn") || address(one),
    answer: ANSWERS[String(one.getParameter("partstat")).toUpperCase()] ?? "waiting",
    host: address(one).toLowerCase() === host,
  }));
  // Google lists the calendar itself as the host of events without guests, which says nothing.
  if (organizer && guests.length && !guests.some((guest) => guest.host)) guests.unshift({ name: organizer.getParameter("cn") || address(organizer), answer: "yes", host: true });
  const rule = master?.getFirstPropertyValue("rrule");
  const [one, many] = REPEATS[rule?.freq] ?? [];
  return {
    notes: plainNotes(String(item.getFirstPropertyValue("description") ?? "")),
    guests,
    files: item.getAllProperties("attach").flatMap((file: any) => {
      const url = web(String(file.getFirstValue()));
      return url ? [{ name: file.getParameter("filename") || new URL(url).hostname, url }] : [];
    }),
    link: web(String(item.getFirstPropertyValue("url") ?? "")),
    repeats: one ? `Every ${rule.interval > 1 ? `${rule.interval} ${many}` : one}` : null,
  };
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
      meeting: meetingOf(item.component),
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
