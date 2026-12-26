import { pruneAiClients } from "./ai-quota.ts";
import type { Env } from "./env.ts";
import { pruneCreationEvents } from "./routes/creation-events.ts";
import { forgetClients } from "./store.ts";

const CLIENT_HASH_RETENTION_MS = 30 * 86_400_000;

/** 每日清理任务。各项互不影响：一项失败时其余照常执行，最后抛出错误，让这次运行记为失败。 */
export async function runDailyCleanup(env: Env, now: number = Date.now()): Promise<void> {
  const results = await Promise.allSettled([
    pruneCreationEvents(env),
    env.DB ? forgetClients(env.DB, now - CLIENT_HASH_RETENTION_MS, now) : undefined,
    env.DB ? pruneAiClients(env.DB, now) : undefined,
  ]);
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}
