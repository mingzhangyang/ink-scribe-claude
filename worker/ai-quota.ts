import type { Env } from "./env.ts";
import { AppError } from "./http.ts";
import { logEvent } from "./log.ts";

const DAY_MS = 86_400_000;

/** D1 不可用时的单实例计数，只能提供有限保护（与 rate-limit.ts 的内存限流相同）。 */
let memoryUsage = { day: "", calls: 0 };

function takeFromMemory(day: string, limit: number): boolean {
  if (memoryUsage.day !== day) memoryUsage = { day, calls: 0 };
  if (memoryUsage.calls >= limit) return false;
  memoryUsage.calls++;
  return true;
}

async function takeCall(env: Env, day: string, limit: number): Promise<boolean> {
  if (limit <= 0) return false;
  if (!env.DB) return takeFromMemory(day, limit);
  try {
    // 判断与计数在同一条语句中完成，并发请求不会超出上限；达到上限时不更新任何行
    const result = await env.DB.prepare(`INSERT INTO ai_usage (day, calls) VALUES (?, 1)
      ON CONFLICT(day) DO UPDATE SET calls = calls + 1 WHERE calls < ?`).bind(day, limit).run();
    return result.meta.changes === 1;
  } catch {
    // 存储故障或迁移 0008 尚未应用时，AI 整理继续可用
    logEvent("ai.daily_limit_fallback", {});
    return takeFromMemory(day, limit);
  }
}

/**
 * 全站每日模型调用上限。每次真正调用模型前执行一次（修复重试另计一次），按 UTC 日期计数，
 * 与 Workers AI 每日免费额度的重置时间一致。
 */
export async function enforceDailyAiLimit(env: Env, limit: number, now: number = Date.now()): Promise<void> {
  if (await takeCall(env, new Date(now).toISOString().slice(0, 10), limit)) return;
  logEvent("ai.daily_limit_reached", { limit });
  const message = limit <= 0 ? "本站暂停了 AI 调用。" : "全站今天的 AI 调用次数已用完，北京时间早上 8 点恢复。";
  throw new AppError(429, "AI_RATE_LIMITED", message, { retryAfterSeconds: Math.ceil((DAY_MS - (now % DAY_MS)) / 1000) });
}

/** 仅供测试使用。 */
export function resetMemoryAiUsage(): void {
  memoryUsage = { day: "", calls: 0 };
}
