import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientHash } from "../worker/client.ts";
import type { Env } from "../worker/env.ts";
import { runDailyCleanup } from "../worker/maintenance.ts";
import { resetMemoryRateLimit } from "../worker/rate-limit.ts";
import { handleApi } from "../worker/router.ts";
import { createTestD1 } from "./helpers/d1.ts";

const NOTE = {
  title: "测试标题",
  cues: [{ keyword: "要点", note: "说明" }],
  sections: [{ heading: "小节", content: "原文内容的整理。", highlights: ["整理"] }],
  summary: "总结",
  doodlePrompt: "一本书",
  doodleTheme: "book",
};
const ENGLISH_NOTE = {
  ...NOTE,
  title: "Title",
  cues: [{ keyword: "Point", note: "Detail" }],
  sections: [{ heading: "Part", content: "Some organized content.", highlights: ["organized"] }],
  summary: "Summary",
  doodlePrompt: "a book",
};
const NOON = Date.UTC(2026, 11, 26, 12);

let env: Env;
let run: ReturnType<typeof vi.fn>;
let client = 0;
let logs: string[];

/** 默认每次请求换一个 IPv4 地址，每分钟限流不参与这里的测试。 */
async function structure(body: unknown = { text: "一段需要整理的原文内容。" }, ip = `198.51.100.${++client}`) {
  const response = await handleApi(new Request("https://ink.example/api/structure", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
    body: JSON.stringify(body),
  }), env, () => {});
  return { response, body: (await response.json()) as Record<string, any> };
}

const usage = async () => (await env.DB!.prepare("SELECT day, calls FROM ai_usage ORDER BY day").all<{ day: string; calls: number }>()).results.map((row) => ({ ...row }));

const clientCalls = async () => (await env.DB!.prepare("SELECT COALESCE(SUM(calls), 0) AS n FROM ai_client_usage").first<{ n: number }>())!.n;

beforeEach(() => {
  resetMemoryRateLimit();
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  client = 0;
  logs = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line: unknown) => { logs.push(String(line)); });
  }
  run = vi.fn(async () => ({ response: NOTE }));
  env = { AI: { run } as unknown as Ai, DB: createTestD1(), AI_MODEL: "@cf/test/model", AI_DAILY_LIMIT: "3" };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("site-wide daily AI limit", () => {
  it("stops calling the model at the limit and recovers on the next UTC day", async () => {
    for (let i = 0; i < 3; i++) expect((await structure()).response.status).toBe(200);
    const limited = await structure();
    expect(limited.response.status).toBe(429);
    expect(limited.body.error).toMatchObject({ code: "AI_RATE_LIMITED", retryAfterSeconds: 43_200 });
    expect(limited.response.headers.get("Retry-After")).toBe("43200");
    expect(run).toHaveBeenCalledTimes(3);
    expect(logs).toContain('{"event":"ai.daily_limit_reached","scope":"site","limit":3}');

    vi.setSystemTime(NOON + 43_199_000);
    expect((await structure()).response.headers.get("Retry-After")).toBe("1");
    vi.setSystemTime(NOON + 43_200_000);
    expect((await structure()).response.status).toBe(200);
    expect(await usage()).toEqual([{ day: "2026-12-26", calls: 3 }, { day: "2026-12-27", calls: 1 }]);
  });

  it("holds when requests arrive together", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => structure()));
    expect(results.filter(({ response }) => response.status === 200)).toHaveLength(3);
    expect(run).toHaveBeenCalledTimes(3);
    expect(await clientCalls()).toBe(3);
  });

  it("counts repair calls, but not rejected requests or the mock mode", async () => {
    expect((await structure({ text: "" })).response.status).toBe(400);
    env.AI_MOCK = "true";
    expect((await structure()).response.status).toBe(200);
    env.AI_MOCK = undefined;
    expect(await usage()).toEqual([]);
    run.mockResolvedValueOnce({ response: "not json" });
    expect((await structure()).body.meta.attempts).toBe(2);
    expect(await usage()).toEqual([{ day: "2026-12-26", calls: 2 }]);
  });

  it("keeps a usable note when the limit is reached before its repair call", async () => {
    env.AI_DAILY_LIMIT = "1";
    run.mockResolvedValue({ response: ENGLISH_NOTE });
    const kept = await structure();
    expect(kept.response.status).toBe(200);
    expect(kept.body.meta).toMatchObject({ attempts: 1, warnings: [expect.any(String)] });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("reports the limit when it is reached with nothing usable yet", async () => {
    env.AI_DAILY_LIMIT = "1";
    run.mockResolvedValue({ response: "not json" });
    expect((await structure()).body.error.code).toBe("AI_RATE_LIMITED");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("covers AI illustrations with the same count", async () => {
    env.DOODLE_API_ENABLED = "true";
    env.AI_DAILY_LIMIT = "1";
    expect((await structure()).response.status).toBe(200);
    const doodle = await handleApi(new Request("https://ink.example/api/doodle", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ concept: "一本书" }),
    }), env, () => {});
    expect(doodle.status).toBe(429);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("turns AI off at 0 and defaults to 500", async () => {
    env.AI_DAILY_LIMIT = "0";
    expect((await structure()).body.error.code).toBe("AI_RATE_LIMITED");
    expect(run).not.toHaveBeenCalled();
    env.AI_DAILY_LIMIT = undefined;
    await env.DB!.prepare("INSERT INTO ai_usage (day, calls) VALUES ('2026-12-26', 499)").run();
    expect((await structure()).response.status).toBe(200);
    expect((await structure()).response.status).toBe(429);
  });

  it.each([
    ["without a database, as in previews", async () => { env.DB = undefined; }],
    ["when deployed before migration 0008", async () => { await env.DB!.prepare("DROP TABLE ai_usage").run(); }],
    ["when deployed before migration 0009", async () => { await env.DB!.prepare("DROP TABLE ai_client_usage").run(); }],
  ])("blocks real model calls %s", async (_, arrange) => {
    await arrange();
    const result = await structure();
    expect(result.response.status).toBe(503);
    expect(result.response.headers.get("Retry-After")).toBe("60");
    expect(result.body.error).toMatchObject({ code: "AI_UNAVAILABLE", retryAfterSeconds: 60 });
    expect(logs.some((line) => line.includes("ai.daily_limit_unavailable"))).toBe(true);
    env.AI_MOCK = "true";
    expect((await structure()).response.status).toBe(200);
    expect(run).not.toHaveBeenCalled();
  });

  it("resumes the same site budget after intermittent D1 failures", async () => {
    const batch = vi.spyOn(env.DB!, "batch");
    for (const status of [200, 503, 503, 200, 200, 429]) {
      if (status === 503) batch.mockRejectedValueOnce(new Error("offline"));
      expect((await structure()).response.status).toBe(status);
    }
    expect(run).toHaveBeenCalledTimes(3);
    expect(await usage()).toEqual([{ day: "2026-12-26", calls: 3 }]);
    expect(await clientCalls()).toBe(3);
  });

  it("rolls back the client reservation if the site write fails", async () => {
    await env.DB!.exec("CREATE TRIGGER fail_site BEFORE INSERT ON ai_usage BEGIN SELECT RAISE(ABORT, 'offline'); END;");
    expect((await structure()).response.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
    expect(await clientCalls()).toBe(0);
    expect(await usage()).toEqual([]);
    await env.DB!.exec("DROP TRIGGER fail_site");
    expect((await structure()).response.status).toBe(200);
    expect(await clientCalls()).toBe(1);
  });

  it("requires confirmation of both writes", async () => {
    vi.spyOn(env.DB!, "batch").mockResolvedValueOnce([]);
    expect((await structure()).response.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it("never admits a request on a lost commit acknowledgement", async () => {
    env.AI_DAILY_LIMIT = "1";
    const db = env.DB!;
    const commit = db.batch.bind(db);
    vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
      await commit(statements);
      throw new Error("reply lost");
    });
    expect((await structure()).response.status).toBe(503);
    expect((await structure()).response.status).toBe(429);
    expect(run).not.toHaveBeenCalled();
    expect(await usage()).toEqual([{ day: "2026-12-26", calls: 1 }]);
    expect(await clientCalls()).toBe(1);
  });

  it("never reopens exhausted quota on a failed scope lookup", async () => {
    env.AI_DAILY_LIMIT = "1";
    expect((await structure()).response.status).toBe(200);
    const db = env.DB!;
    const prepare = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation((sql) => {
      if (sql.startsWith("SELECT calls FROM ai_usage")) throw new Error("read failed");
      return prepare(sql);
    });
    expect((await structure()).response.status).toBe(503);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("checks storage again before repair and preserves a usable first result", async () => {
    run.mockImplementationOnce(async () => {
      vi.spyOn(env.DB!, "batch").mockRejectedValueOnce(new Error("offline"));
      return { response: ENGLISH_NOTE };
    });
    const kept = await structure();
    expect(kept.response.status).toBe(200);
    expect(kept.body.meta).toMatchObject({ attempts: 1, warnings: [expect.any(String)] });
    expect(run).toHaveBeenCalledTimes(1);
    expect(await clientCalls()).toBe(1);
  });

  it("blocks repair without a usable first result during an outage", async () => {
    run.mockImplementationOnce(async () => {
      vi.spyOn(env.DB!, "batch").mockRejectedValueOnce(new Error("offline"));
      return { response: "not json" };
    });
    expect((await structure()).response.status).toBe(503);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await clientCalls()).toBe(1);
  });

  it("fails closed for illustrations as well", async () => {
    env.DOODLE_API_ENABLED = "true";
    env.DB = undefined;
    const response = await handleApi(new Request("https://ink.example/api/doodle", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ concept: "一本书" }),
    }), env, () => {});
    expect(response.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("per-client daily AI limit", () => {
  const from = (ip: string) => structure(undefined, ip);
  const clients = async () => (await env.DB!.prepare("SELECT day, client_hash, calls FROM ai_client_usage ORDER BY day, calls DESC").all<{ day: string; client_hash: string; calls: number }>()).results;

  beforeEach(() => {
    env.AI_DAILY_LIMIT = "100";
    env.AI_DAILY_LIMIT_PER_CLIENT = "2";
  });

  it("stops one client without spending the site's calls or blocking others", async () => {
    for (let i = 0; i < 2; i++) expect((await from("203.0.113.1")).response.status).toBe(200);
    for (let i = 0; i < 5; i++) {
      const limited = await from("203.0.113.1");
      expect(limited.response.status).toBe(429);
      expect(limited.body.error).toMatchObject({ code: "AI_RATE_LIMITED", retryAfterSeconds: 43_200, message: expect.stringContaining("你所在的网络") });
    }
    expect(logs).toContain('{"event":"ai.daily_limit_reached","scope":"client","limit":2}');
    expect(await usage()).toEqual([{ day: "2026-12-26", calls: 2 }]);
    expect((await from("203.0.113.2")).response.status).toBe(200);
    vi.setSystemTime(NOON + 43_200_000);
    expect((await from("203.0.113.1")).response.status).toBe(200);
  });

  it("holds for concurrent requests and across the addresses of one IPv6 /64", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => from(`2001:db8:1:2::${i + 1}`)));
    expect(results.filter(({ response }) => response.status === 200)).toHaveLength(2);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("names the site limit, and stores nothing for new clients, once the site is out of calls", async () => {
    env.AI_DAILY_LIMIT = "1";
    expect((await from("203.0.113.1")).response.status).toBe(200);
    for (const ip of ["203.0.113.1", "203.0.113.2"]) expect((await from(ip)).body.error.message).toContain("全站");
    expect(await clients()).toHaveLength(1);
  });

  it("stores hashes that differ between days and from published notes, and drops them the next day", async () => {
    env.CLIENT_HASH_SECRET = "a deployment secret";
    await from("203.0.113.1");
    vi.setSystemTime(NOON + 86_400_000);
    await from("203.0.113.1");
    const rows = await clients();
    expect(rows.map((row) => row.day)).toEqual(["2026-12-26", "2026-12-27"]);
    const published = await clientHash(env, new Request("https://ink.example/", { headers: { "CF-Connecting-IP": "203.0.113.1" } }));
    expect(new Set([published, ...rows.map((row) => row.client_hash)]).size).toBe(3);
    await runDailyCleanup(env, NOON + 86_400_000);
    expect((await clients()).map((row) => row.day)).toEqual(["2026-12-27"]);
    expect(await usage()).toHaveLength(2);
  });

  it("turns AI off at 0 and defaults to 50", async () => {
    env.AI_DAILY_LIMIT_PER_CLIENT = "0";
    expect((await from("203.0.113.1")).body.error).toMatchObject({ code: "AI_RATE_LIMITED", message: "本站暂停了 AI 调用。" });
    expect(run).not.toHaveBeenCalled();
    env.AI_DAILY_LIMIT_PER_CLIENT = undefined;
    await from("203.0.113.1");
    await env.DB!.prepare("UPDATE ai_client_usage SET calls = 49").run();
    expect((await from("203.0.113.1")).response.status).toBe(200);
    expect((await from("203.0.113.1")).response.status).toBe(429);
  });

  it("keeps the same client budget across an outage", async () => {
    const ip = "203.0.113.1";
    expect((await from(ip)).response.status).toBe(200);
    vi.spyOn(env.DB!, "batch").mockRejectedValueOnce(new Error("offline"));
    for (const status of [503, 200, 429]) expect((await from(ip)).response.status).toBe(status);
    expect(run).toHaveBeenCalledTimes(2);
    expect(await clientCalls()).toBe(2);
    expect(await usage()).toEqual([{ day: "2026-12-26", calls: 2 }]);
    expect((await from("203.0.113.2")).response.status).toBe(200);
  });
});
