import type { Numbers, Period, Proceeds, Sale } from "./types.ts";

/** A failure whose message is safe to show: it never contains the key. */
export class StripeError extends Error {}

/** One line on the Stripe balance. Amounts are in cents. */
export interface Line {
  id: string;
  net: number;
  amount: number;
  currency: string;
  /** In seconds. */
  created: number;
  reporting_category: string;
}

const DAY = 86_400_000;
/** Sales and what is taken back from them. Payouts and transfers only move money that was already counted. */
const COUNTS = ["charge", "refund", "refund_failure", "partial_capture_reversal", "dispute", "dispute_reversal", "fee"];
const PAGES = 50;

/** Only a restricted key: it can be made so that it reads and nothing else. */
export function checkStripeKey(input: string): string {
  const key = input.trim();
  if (key.startsWith("sk_")) throw new StripeError("That key can do everything in your Stripe account. Make one that can only read Balance");
  if (key.startsWith("pk_")) throw new StripeError("That is the public key, which cannot read earnings");
  if (!/^rk_(live|test)_\w+$/.test(key)) throw new StripeError("That does not look like a Stripe key. It starts with rk_live_");
  return key;
}

async function readLines(key: string, since: number): Promise<Line[]> {
  const lines: Line[] = [];
  for (let page = 0; page < PAGES; page++) {
    const query = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(since / 1000)) });
    const last = lines.at(-1);
    if (last) query.set("starting_after", last.id);
    const response = await fetch(`https://api.stripe.com/v1/balance_transactions?${query}`, {
      headers: { authorization: `Bearer ${key}` }, redirect: "error", signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 401) throw new StripeError("Stripe did not accept that key");
    if (response.status === 403) throw new StripeError("That Stripe key may not read Balance. Edit it in Stripe and set Balance to Read");
    if (!response.ok) throw new StripeError(`Stripe answered with ${response.status}`);
    const answer = (await response.json()) as { data: Line[]; has_more: boolean };
    lines.push(...answer.data);
    if (!answer.has_more || !answer.data.length) return lines;
  }
  throw new StripeError("This Stripe account has more sales than Homebase can add up");
}

/** Adds the lines up the way the Proceeds page shows them, as one app. */
export function addUp(lines: Line[], app: { id: string; name: string }, now = Date.now()): { periods: Record<Period, Proceeds>; activity: Sale[] } {
  const counted = lines.filter((line) => COUNTS.includes(line.reporting_category));
  const dollars = counted.filter((line) => line.currency === "usd");
  if (counted.length && !dollars.length) throw new StripeError(`${app.name} is paid in ${counted[0]!.currency.toUpperCase()} on Stripe. Homebase can only add up US dollars for now`);
  const today = new Date(now);
  const midnight = (back: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).getTime();
  const between = (from: number, to: number) => dollars.filter((line) => line.created * 1000 >= from && line.created * 1000 < to);
  const sum = (list: Line[]) => list.reduce((all, line) => all + line.net, 0) / 100;
  const sales = (list: Line[]) => list.filter((line) => line.reporting_category === "charge").length;
  const make = (length: number): Proceeds => {
    // A day is the last 24 hours. The others are whole days, with today as the last one.
    const [from, before, end] = length === 1 ? [now - DAY, now - 2 * DAY, now + DAY] : [midnight(length - 1), midnight(length * 2 - 1), now + DAY];
    const [mine, old] = [between(from!, end!), between(before!, from!)];
    const numbers: Numbers = {
      total: sum(mine), before: sum(old), users: 0, usersBefore: 0, sales: sales(mine), salesBefore: sales(old),
      days: length === 1 ? [] : Array.from({ length }, (_, at) => sum(between(midnight(length - 1 - at), midnight(length - 2 - at)))),
    };
    const first = new Date(from!);
    const date = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(first.getDate()).padStart(2, "0")}`;
    return { ...numbers, from: date, at: new Date(now).toISOString(), apps: [{ ...numbers, ...app, platforms: [] }] };
  };
  const activity = between(now - 3 * DAY, now + DAY).filter((line) => ["charge", "refund"].includes(line.reporting_category)).slice(0, 40).map((line): Sale => ({
    id: line.id, app: app.id, appName: app.name, type: line.reporting_category === "refund" ? "refund" : "payment", product: "", country: "",
    price: Math.abs(line.amount) / 100, at: new Date(line.created * 1000).toISOString(),
  }));
  return { periods: { day: make(1), week: make(7), month: make(30) }, activity };
}

/** What one Stripe account brought in, after fees and refunds. Only reads. */
export async function fetchStripe(account: { id: string; name: string; key: string }): Promise<ReturnType<typeof addUp>> {
  const now = Date.now();
  return addUp(await readLines(checkStripeKey(account.key), now - 61 * DAY), { id: `stripe:${account.id}`, name: account.name }, now);
}

/** Superwall and every Stripe account as one list of apps. */
export function together(parts: ReturnType<typeof addUp>[]): ReturnType<typeof addUp> | null {
  if (!parts.length) return null;
  const one = (period: Period): Proceeds => {
    const list = parts.map((part) => part.periods[period]);
    const all = (key: "total" | "before" | "users" | "usersBefore" | "sales" | "salesBefore") => list.reduce((sum, item) => sum + item[key], 0);
    const long = list.toSorted((a, b) => b.days.length - a.days.length)[0]!;
    // The last day is today everywhere, so the days are lined up from the end.
    const fit = (days: number[]) => [...Array<number>(long.days.length - days.length).fill(0), ...days];
    const apps = list.flatMap((item) => item.apps.map((app) => ({ ...app, days: fit(app.days) }))).sort((a, b) => b.total - a.total);
    return {
      total: all("total"), before: all("before"), users: all("users"), usersBefore: all("usersBefore"), sales: all("sales"), salesBefore: all("salesBefore"),
      days: long.days.map((_, at) => list.reduce((sum, item) => sum + fit(item.days)[at]!, 0)),
      from: long.from, at: list.map((item) => item.at).sort()[0]!, apps,
    };
  };
  return {
    periods: { day: one("day"), week: one("week"), month: one("month") },
    activity: parts.flatMap((part) => part.activity).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40),
  };
}
