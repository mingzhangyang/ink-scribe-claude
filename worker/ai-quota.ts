import { clientHash } from "./client.ts";
import type { Env } from "./env.ts";
import { AppError } from "./http.ts";
import { logEvent } from "./log.ts";

const DAY_MS = 86_400_000;

export type DailyAiLimits = { site: number; client: number };
type Scope = keyof DailyAiLimits;

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/**
 * 两个计数在同一个 D1 事务中预留。第一条同时检查两种上限。
 * 第二条必须紧跟第一条，用 SQLite changes() 跳过未获客户端额度的请求。
 */
async function takeFromDatabase(db: D1Database, day: string, client: string, limits: DailyAiLimits): Promise<Scope | null> {
  const [own, site] = await db.batch([
    db.prepare(`INSERT INTO ai_client_usage (day, client_hash, calls)
        SELECT ?, ?, 1 WHERE COALESCE((SELECT calls FROM ai_usage WHERE day = ?), 0) < ?
      ON CONFLICT(day, client_hash) DO UPDATE SET calls = calls + 1 WHERE calls < ?`)
      .bind(day, client, day, limits.site, limits.client),
    db.prepare(`INSERT INTO ai_usage (day, calls)
        SELECT ?, 1 WHERE changes() = 1
      ON CONFLICT(day) DO UPDATE SET calls = calls + 1 WHERE calls < ?`).bind(day, limits.site),
  ]);
  if (!own?.success || !site?.success) throw new Error("Quota reservation failed");
  if (own.meta.changes === 1 && site.meta.changes === 1) return null;
  if (own.meta.changes !== 0 || site.meta.changes !== 0) throw new Error("Inconsistent quota reservation");

  // 仅用于说明是哪一项用完，查询失败也不能放行。
  const used = await db.prepare("SELECT calls FROM ai_usage WHERE day = ?").bind(day).first<{ calls: number }>();
  return (used?.calls ?? 0) >= limits.site ? "site" : "client";
}

async function takeCall(env: Env, request: Request, day: string, limits: DailyAiLimits): Promise<Scope | null> {
  try {
    if (!env.DB) throw new Error("Missing quota database");
    const client = await clientHash(env, request, `ai-client:${day}`);
    return await takeFromDatabase(env.DB, day, client, limits);
  } catch {
    // 可能已经提交但未收到响应。禁止重试扣减、退款或改用独立计数。
    logEvent("ai.daily_limit_unavailable", { reason: env.DB ? "reservation" : "missing_db" });
    throw new AppError(503, "AI_UNAVAILABLE", "暂时无法确认 AI 调用额度，请稍后重试。", { retryAfterSeconds: 60 });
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
