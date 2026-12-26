import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetMemoryAiUsage } from "../worker/ai-quota.ts";
import type { Env } from "../worker/env.ts";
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

/** 每次请求换一个 IPv4 地址，每分钟限流不参与这里的测试。 */
async function structure(body: unknown = { text: "一段需要整理的原文内容。" }) {
  const response = await handleApi(new Request("https://ink.example/api/structure", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.51.100.${++client}` },
    body: JSON.stringify(body),
  }), env, () => {});
  return { response, body: (await response.json()) as Record<string, any> };
}

const usage = async () => (await env.DB!.prepare("SELECT day, calls FROM ai_usage ORDER BY day").all<{ day: string; calls: number }>()).results.map((row) => ({ ...row }));

beforeEach(() => {
  resetMemoryRateLimit();
  resetMemoryAiUsage();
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
    expect(logs).toContain('{"event":"ai.daily_limit_reached","limit":3}');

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
  ])("keeps AI available and counts per instance %s", async (_, arrange) => {
    await arrange();
    for (let i = 0; i < 3; i++) expect((await structure()).response.status).toBe(200);
    expect((await structure()).response.status).toBe(429);
    vi.setSystemTime(NOON + 43_200_000);
    expect((await structure()).response.status).toBe(200);
  });
});
