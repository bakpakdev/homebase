import type { Numbers, Period, Proceeds, Sale } from "./types.ts";

/** A failure whose message is safe to show: it never contains the key. */
export class SuperwallError extends Error {}

const PERIODS = { day: "last_24_hours", week: "last_7_days", month: "last_30_days" } as const;

interface Statistic {
  key: string;
  value: { value: unknown };
  previous_value?: { value: unknown };
  trend?: { value: number }[];
}
interface Statistics {
  computed_at: number;
  params: { from: string };
  statistics: Statistic[];
}
interface ProjectStatistics extends Omit<Statistics, "statistics"> {
  projects: { project_id: number; name: string; applications: { id: number; platform: string }[]; statistics: Statistic[] }[];
}

interface ProjectEntry {
  id: string;
  name: string;
  organization_id: number;
  applications?: { id: string }[];
}
interface Transaction {
  id: string;
  event_type: string;
  price: number | null;
  purchased_at: string;
  country_code: string | null;
  product: { label: string } | null;
}

async function ask<T>(key: string, address: string): Promise<T> {
  const send = () => fetch(`https://api.superwall.com/v2/${address}`, {
    headers: { authorization: `Bearer ${key}` },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  // One dropped connection, as when a laptop wakes up, is not worth a message.
  const response = await send().catch(() => new Promise((next) => setTimeout(next, 1000)).then(send));
  if (response.status === 401) throw new SuperwallError("Superwall did not accept that. Sign in again, or check the key");
  if (response.status === 403) throw new SuperwallError("Superwall did not allow reading Projects and Applications");
  if (!response.ok) throw new SuperwallError(`Superwall answered with ${response.status}`);
  return (await response.json()) as T;
}

/** Superwall calls it grossProceeds, but it is what is left after refunds, taxes and store fees. */
function money(statistics: Statistic[]): Numbers {
  const find = (key: string) => statistics.find((item) => item.key === key);
  const amount = (value: unknown) => (typeof value === "number" ? value : 0);
  const [found, users, sales] = [find("grossProceeds"), find("newUsers"), find("transactionCompletes")];
  return {
    total: amount(found?.value.value), before: amount(found?.previous_value?.value),
    users: amount(users?.value.value), usersBefore: amount(users?.previous_value?.value),
    sales: amount(sales?.value.value), salesBefore: amount(sales?.previous_value?.value),
    days: (found?.trend ?? []).map((point) => amount(point.value)),
  };
}

const PLATFORMS: Record<string, string> = { IOS: "iPhone", ANDROID: "Android", WEB: "Web", STRIPE: "Stripe", PADDLE: "Paddle" };

/** What every app earned, for each period. Only reads; nothing here changes anything in Superwall. */
export async function fetchProceeds(input: string): Promise<{ periods: Record<Period, Proceeds>; activity: Sale[] }> {
  const key = input.trim();
  if (key.startsWith("pk_")) throw new SuperwallError("That is an app's public key, which cannot read earnings. Sign in with Superwall instead");
  if (!/^[\w.-]+$/.test(key)) throw new SuperwallError("That does not look like a Superwall key");
  const { data } = await ask<{ data: ProjectEntry[] }>(key, "projects?limit=100");
  const owners = [...new Set(data.map((project) => project.organization_id))];

  const read = async (period: Period): Promise<Proceeds> => {
    const query = `environment=PRODUCTION&date_preset=${PERIODS[period]}`;
    const answers = await Promise.all(owners.map((id) => ask<ProjectStatistics>(key, `organizations/${id}/project-statistics?${query}`)));
    const apps = await Promise.all(
      answers.flatMap((answer) => answer.projects).map(async (project) => ({
        id: String(project.project_id),
        name: project.name,
        ...money(project.statistics),
        // One app on iPhone and Android is two entries in Superwall, so show what each brought in.
        platforms: project.applications.length < 2 ? [] : await Promise.all(
          project.applications.map(async ({ id, platform }) => ({
            name: PLATFORMS[platform] ?? platform,
            total: money((await ask<Statistics>(key, `projects/${project.project_id}/applications/${id}/statistics?${query}`)).statistics).total,
          })),
        ),
      })),
    );
    const sum = (list: number[]) => list.reduce((all, one) => all + one, 0);
    const all = (key: Exclude<keyof Numbers, "days">) => sum(apps.map((app) => app[key]));
    return {
      total: all("total"), before: all("before"), users: all("users"), usersBefore: all("usersBefore"), sales: all("sales"), salesBefore: all("salesBefore"),
      days: Array.from({ length: Math.max(0, ...apps.map((app) => app.days.length)) }, (_, i) => sum(apps.map((app) => app.days[i] ?? 0))),
      from: answers[0]?.params.from.slice(0, 10) ?? "",
      at: new Date(Math.min(Date.now(), ...answers.map((answer) => answer.computed_at))).toISOString(),
      apps: apps.sort((a, b) => b.total - a.total),
    };
  };
  const [day, week, month, activity] = await Promise.all([read("day"), read("week"), read("month"), readActivity(key, data)]);
  return { periods: { day, week, month }, activity };
}

/** The latest purchases, trials and cancellations. The page works without them, so a failure here is not passed on. */
async function readActivity(key: string, projects: ProjectEntry[]): Promise<Sale[]> {
  const query = new URLSearchParams({ environment: "PRODUCTION", from: new Date(Date.now() - 3 * 86_400_000).toISOString(), to: new Date().toISOString() });
  const lists = await Promise.all(projects.flatMap((project) => (project.applications ?? []).map(async ({ id }) => {
    try {
      const { data } = await ask<{ data: Transaction[] }>(key, `projects/${project.id}/applications/${id}/recent-transactions?${query}`);
      return data.map((item): Sale => ({
        id: item.id, app: String(project.id), appName: project.name, type: item.event_type,
        product: item.product?.label ?? "", country: item.country_code ?? "", price: item.price ?? 0, at: item.purchased_at,
      }));
    } catch {
      return [];
    }
  })));
  return lists.flat().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
}
