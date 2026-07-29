import { dashboardOverviewData } from "../app/dashboardOverviewData";

export type Track = "AI" | "政策";
export type SourceRow = { id: string; track: Track; name: string; fakeid: string; articleUrl: string };
type DashboardSnapshot = typeof dashboardOverviewData | {
  totals: { ai: number; policy: number; sources: number };
  sources: { ai: unknown[]; policy: unknown[] };
  [key: string]: unknown;
};

async function runtimeEnv() {
  const { env } = await import("cloudflare:workers");
  return env as unknown as { DB?: D1Database; MONITOR_SYNC_TOKEN?: string };
}

async function db() {
  const env = await runtimeEnv();
  if (!env.DB) throw new Error("D1 binding DB is unavailable");
  return env.DB;
}

export async function listSources(): Promise<SourceRow[]> {
  const database = await db();
  const result = await database.prepare(
    "SELECT id, track, name, fakeid, article_url as articleUrl FROM monitor_sources ORDER BY track, created_at, name",
  ).all<SourceRow>();
  if (result.results.length) return result.results;

  const seeds = [
    ...dashboardOverviewData.sources.ai.map((name) => ({ track: "AI" as const, name })),
    ...dashboardOverviewData.sources.policy.map((name) => ({ track: "政策" as const, name })),
  ];
  if (seeds.length) {
    await database.batch(seeds.map((source) => database.prepare(
      "INSERT OR IGNORE INTO monitor_sources (id, track, name, fakeid, article_url) VALUES (?, ?, ?, '', '')",
    ).bind(crypto.randomUUID(), source.track, source.name)));
  }
  return listSources();
}

export async function addSource(track: Track, name: string, articleUrl: string): Promise<SourceRow> {
  const source = { id: crypto.randomUUID(), track, name, fakeid: "", articleUrl };
  const database = await db();
  await database.prepare(
    "INSERT INTO monitor_sources (id, track, name, fakeid, article_url) VALUES (?, ?, ?, '', ?)",
  ).bind(source.id, source.track, source.name, source.articleUrl).run();
  return source;
}

export async function removeSource(id: string) {
  const database = await db();
  await database.prepare("DELETE FROM monitor_sources WHERE id = ?").bind(id).run();
}

export async function getSnapshot() {
  const database = await db();
  const row = await database.prepare(
    "SELECT value FROM app_state WHERE key = 'dashboard_snapshot'",
  ).first<{ value: string }>();
  if (!row?.value) return dashboardOverviewData;
  try { return JSON.parse(row.value); } catch { return dashboardOverviewData; }
}

export async function saveSnapshot(snapshot: unknown) {
  const database = await db();
  await database.prepare(`
    INSERT INTO app_state (key, value, updated_at)
    VALUES ('dashboard_snapshot', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `).bind(JSON.stringify(snapshot)).run();
}

export function withSources(snapshot: DashboardSnapshot, sources: SourceRow[]) {
  const ai = sources.filter((source) => source.track === "AI");
  const policy = sources.filter((source) => source.track === "政策");
  return {
    ...snapshot,
    totals: { ...snapshot.totals, sources: sources.length },
    sources: { ai, policy },
  };
}

export async function monitorAuthorized(request: Request) {
  const expected = (await runtimeEnv()).MONITOR_SYNC_TOKEN;
  return Boolean(expected && request.headers.get("x-monitor-token") === expected);
}
