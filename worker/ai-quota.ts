import { clientHash } from "./client.ts";
import type { Env } from "./env.ts";
import { AppError } from "./http.ts";
import { logEvent } from "./log.ts";

const DAY_MS = 86_400_000;

export type DailyAiLimits = { site: number; client: number };
type Scope = keyof DailyAiLimits;

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** D1 不可用时的单实例计数，只能提供有限保护（与 rate-limit.ts 的内存限流相同）。 */
let memoryUsage = { day: "", site: 0, clients: new Map<string, number>() };

/** 占用一次调用；已达上限时返回是哪一项上限。 */
function takeFromMemory(day: string, client: string, limits: DailyAiLimits): Scope | null {
  if (memoryUsage.day !== day) memoryUsage = { day, site: 0, clients: new Map() };
  const calls = memoryUsage.clients.get(client) ?? 0;
  if (memoryUsage.site >= limits.site) return "site";
  if (calls >= limits.client) return "client";
  memoryUsage.site++;
  memoryUsage.clients.set(client, calls + 1);
  return null;
}

/**
 * 每条语句同时完成判断与计数，并发请求不会超出上限；达到上限时不更新任何行。
 * 先计客户端：超出个人上限的请求不占用全站次数。全站已满时不再为新客户端写入记录。
 */
async function takeFromDatabase(db: D1Database, day: string, client: string, limits: DailyAiLimits): Promise<Scope | null> {
  const own = await db.prepare(`INSERT INTO ai_client_usage (day, client_hash, calls)
      SELECT ?, ?, 1 WHERE COALESCE((SELECT calls FROM ai_usage WHERE day = ?), 0) < ?
    ON CONFLICT(day, client_hash) DO UPDATE SET calls = calls + 1 WHERE calls < ?`)
    .bind(day, client, day, limits.site, limits.client).run();
  if (own.meta.changes === 1) {
    const site = await db.prepare(`INSERT INTO ai_usage (day, calls) VALUES (?, 1)
      ON CONFLICT(day) DO UPDATE SET calls = calls + 1 WHERE calls < ?`).bind(day, limits.site).run();
    return site.meta.changes === 1 ? null : "site";
  }
  const used = await db.prepare("SELECT calls FROM ai_usage WHERE day = ?").bind(day).first<{ calls: number }>();
  return (used?.calls ?? 0) >= limits.site ? "site" : "client";
}

async function takeCall(env: Env, request: Request, day: string, limits: DailyAiLimits): Promise<Scope | null> {
  // 哈希包含日期：不同日期的记录之间、与发布记录之间都无法互相关联
  const client = await clientHash(env, request, `ai-client:${day}`);
  if (!env.DB) return takeFromMemory(day, client, limits);
  try {
    return await takeFromDatabase(env.DB, day, client, limits);
  } catch {
    // 存储故障或迁移 0008、0009 尚未应用时，AI 整理继续可用
    logEvent("ai.daily_limit_fallback", {});
    return takeFromMemory(day, client, limits);
  }
}

const LIMIT_MESSAGE: Record<Scope, string> = {
  site: "全站今天的 AI 调用次数已用完，北京时间早上 8 点恢复。",
  client: "你所在的网络今天的 AI 调用次数已用完，北京时间早上 8 点恢复。",
};

/**
 * 每日模型调用上限：全站与每个客户端（按 IP，见 client.ts）。每次真正调用模型前执行一次（修复重试另计一次），
 * 按 UTC 日期计数，与 Workers AI 每日免费额度的重置时间一致。
 */
export async function enforceDailyAiLimits(env: Env, request: Request, limits: DailyAiLimits, now: number = Date.now()): Promise<void> {
  const options = { retryAfterSeconds: Math.ceil((DAY_MS - (now % DAY_MS)) / 1000) };
  if (limits.site <= 0 || limits.client <= 0) throw new AppError(429, "AI_RATE_LIMITED", "本站暂停了 AI 调用。", options);
  const exceeded = await takeCall(env, request, utcDay(now), limits);
  if (!exceeded) return;
  logEvent("ai.daily_limit_reached", { scope: exceeded, limit: limits[exceeded] });
  throw new AppError(429, "AI_RATE_LIMITED", LIMIT_MESSAGE[exceeded], options);
}

/** 客户端计数只在当天有用，删除之前日期的记录。 */
export async function pruneAiClients(db: D1Database, now: number): Promise<void> {
  await db.prepare("DELETE FROM ai_client_usage WHERE day < ?").bind(utcDay(now)).run();
}

/** 仅供测试使用。 */
export function resetMemoryAiUsage(): void {
  memoryUsage = { day: "", site: 0, clients: new Map() };
}
