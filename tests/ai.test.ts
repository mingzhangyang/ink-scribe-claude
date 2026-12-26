import { describe, expect, it } from "vitest";
import { buildModelInputs, extractModelOutput, hitOutputLimit, parseJsonLoose, runJsonTask, upstreamErrorCode, type Usage } from "../worker/ai.ts";
import { loadConfig } from "../worker/config.ts";
import type { Env } from "../worker/env.ts";

const env = (vars: Partial<Env>) => ({ AI: {} as Ai, ...vars }) as Env;
const messages = [
  { role: "system" as const, content: "sys" },
  { role: "user" as const, content: "hello" },
];
const schema = { type: "object" };

describe("model configuration", () => {
  it("uses the default model and profile", () => {
    const config = loadConfig(env({}));
    expect(config.structure.model).toBe("@cf/qwen/qwen3-30b-a3b-fp8");
    expect(config.structure.profile).toMatchObject({ apiStyle: "messages", responseFormat: "json_schema", promptSuffix: "/no_think" });
    expect(config.doodle.model).toBe(config.structure.model);
    expect(config.doodleEnabled).toBe(false);
  });

  it("switches models and call conventions purely through env vars", () => {
    const config = loadConfig(
      env({
        AI_MODEL: "@cf/openai/gpt-oss-120b",
        AI_DOODLE_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        AI_MAX_OUTPUT_TOKENS: "999999",
        AI_TEMPERATURE: "abc",
      }),
    );
    expect(config.structure.profile.apiStyle).toBe("responses");
    expect(config.doodle.profile.apiStyle).toBe("messages");
    expect(config.structure.maxOutputTokens).toBe(8192);
    expect(config.structure.temperature).toBe(0.3);

    const overridden = loadConfig(env({ AI_MODEL: "@cf/unknown/new-model", AI_RESPONSE_FORMAT: "none", AI_EXTRA_PARAMS: '{"top_p":0.9}' }));
    expect(overridden.structure.profile).toMatchObject({ apiStyle: "messages", responseFormat: "none", extraParams: { top_p: 0.9 } });
  });
});

describe("buildModelInputs", () => {
  it("builds Workers AI native JSON mode inputs", () => {
    const task = loadConfig(env({ AI_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" })).structure;
    const inputs = buildModelInputs(task, messages, "note", schema);
    expect(inputs).toMatchObject({ messages, max_tokens: 2048, response_format: { type: "json_schema", json_schema: schema } });
  });

  it("appends the model's prompt suffix to the last user message", () => {
    const task = loadConfig(env({})).structure;
    const inputs = buildModelInputs(task, messages, "note", schema) as { messages: Array<{ content: string }> };
    expect(inputs.messages[1].content).toBe("hello\n/no_think");
    expect(inputs.messages[0].content).toBe("sys");
  });

  it("builds OpenAI-compatible and Responses-style inputs", () => {
    const glm = loadConfig(env({ AI_MODEL: "@cf/zai-org/glm-5.3-flash" })).structure;
    expect(buildModelInputs(glm, messages, "note", schema)).toMatchObject({
      response_format: { type: "json_schema", json_schema: { name: "note", schema, strict: false } },
      reasoning_effort: "low",
    });
    const oss = loadConfig(env({ AI_MODEL: "@cf/openai/gpt-oss-120b" })).structure;
    expect(buildModelInputs(oss, messages, "note", schema)).toMatchObject({
      instructions: "sys",
      input: [{ role: "user", content: "hello" }],
      max_output_tokens: 2048,
      text: { format: { type: "json_schema", name: "note", schema } },
      reasoning: { effort: "low" },
    });
  });
});

describe("extractModelOutput", () => {
  it("reads every supported output shape", () => {
    expect(extractModelOutput("raw").text).toBe("raw");
    expect(extractModelOutput({ response: "{}" }).text).toBe("{}");
    expect(extractModelOutput({ response: { a: 1 } }).object).toEqual({ a: 1 });
    expect(extractModelOutput({ choices: [{ message: { content: "c" } }], usage: { prompt_tokens: 3, completion_tokens: 4 } })).toEqual({
      text: "c",
      usage: { promptTokens: 3, completionTokens: 4 },
    });
    expect(
      extractModelOutput({
        output: [
          { type: "reasoning", content: [{ type: "reasoning_text", text: "thinking" }] },
          { type: "message", content: [{ type: "output_text", text: "answer" }] },
        ],
        usage: { input_tokens: 5, output_tokens: 6 },
      }),
    ).toEqual({ text: "answer", usage: { promptTokens: 5, completionTokens: 6 } });
  });
});

describe("parseJsonLoose", () => {
  it("handles fences, think blocks and surrounding prose", () => {
    expect(parseJsonLoose('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonLoose('<think>\n</think>\n{"a":2}')).toEqual({ a: 2 });
    expect(parseJsonLoose('Sure! Here it is: {"a":3} Hope this helps.')).toEqual({ a: 3 });
    expect(() => parseJsonLoose("no json")).toThrow();
  });
});

describe("upstreamErrorCode", () => {
  it("extracts Workers AI error numbers but never digits echoed from user text", () => {
    expect(upstreamErrorCode(new Error("InferenceUpstreamError: 3040: Capacity temporarily exceeded"))).toBe("3040");
    expect(upstreamErrorCode(new Error("5007: No such model"))).toBe("5007");
    expect(upstreamErrorCode(new Error("Invalid input near '预算 9876 万元'"))).toBeUndefined();
    expect(upstreamErrorCode(new Error("input: 2024: 年度计划"))).toBeUndefined();
  });
});

describe("hitOutputLimit", () => {
  it("trusts the stop reason and falls back to the token count", () => {
    expect(hitOutputLimit({ choices: [{ finish_reason: "length" }] }, 0, 2048)).toBe(true);
    expect(hitOutputLimit({ choices: [{ finish_reason: "stop" }] }, 2048, 2048)).toBe(false);
    expect(hitOutputLimit({ response: "{", finish_reason: "length" }, 0, 2048)).toBe(true);
    expect(hitOutputLimit({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }, 0, 2048)).toBe(true);
    expect(hitOutputLimit({ status: "incomplete", incomplete_details: { reason: "content_filter" } }, 2048, 2048)).toBe(false);
    expect(hitOutputLimit({ response: "{" }, 2048, 2048)).toBe(true);
    expect(hitOutputLimit({ choices: [{ finish_reason: null }] }, 2047, 2048)).toBe(false);
    expect(hitOutputLimit("{", 0, 2048)).toBe(false);
  });
});

describe("runJsonTask", () => {
  const truncation = (outputs: Array<{ text: string; reason: string } | Error>, maxRetries = 1) => {
    const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const task = { ...loadConfig(env({})).structure, maxRetries, timeoutMs: 60_000 };
    const ai = {
      run: async (_model: string, inputs: Record<string, unknown>) => {
        calls.push(inputs as (typeof calls)[number]);
        const output = outputs[calls.length - 1];
        if (output instanceof Error) throw output;
        return { choices: [{ message: { content: output.text }, finish_reason: output.reason }] };
      },
    };
    const run = () => runJsonTask(ai, task, {
      system: "SYSTEM",
      user: "SOURCE",
      schemaName: "x",
      schema: {},
      normalize: (raw: unknown) => ({ ok: true as const, value: raw as string, warnings: [] }),
      check: (value) => (value === "wrong" ? ["wrong language"] : []),
      invalidMessage: "invalid",
    });
    return { run, calls };
  };

  it("asks for a shorter note from the source instead of repairing output that was cut off", async () => {
    const { run, calls } = truncation([{ text: '{"title":"PARTIAL', reason: "length" }, { text: '"short"', reason: "stop" }]);
    expect(await run()).toMatchObject({ value: "short", attempts: 2, condensed: true });
    expect(calls[1].messages.map((message) => message.role)).toEqual(["system", "user"]);
    expect(calls[1].messages[1].content).toMatch(/^SOURCE\n\n.*被截断.*压缩/);
    expect(JSON.stringify(calls[1])).not.toContain("PARTIAL");
  });

  it("tells output that stays too long apart from output that is merely invalid", async () => {
    const cut = { text: '{"title":"', reason: "length" };
    const broken = { text: "not json", reason: "stop" };
    await expect(truncation([cut, cut]).run()).rejects.toMatchObject({ code: "AI_OUTPUT_TRUNCATED", status: 502 });
    await expect(truncation([broken, cut]).run()).rejects.toMatchObject({ code: "AI_OUTPUT_TRUNCATED" });
    await expect(truncation([cut, broken]).run()).rejects.toMatchObject({ code: "AI_OUTPUT_INVALID" });
    await expect(truncation([cut], 0).run()).rejects.toMatchObject({ code: "AI_OUTPUT_TRUNCATED" });
    await expect(truncation([cut, new Error("Request timed out")]).run()).rejects.toMatchObject({ code: "AI_TIMEOUT" });
  });

  it("keeps complete JSON that ends exactly at the limit, and a usable result when its repair is cut off", async () => {
    const complete = truncation([{ text: '"done"', reason: "length" }]);
    const result = await complete.run();
    expect(result).toMatchObject({ value: "done", attempts: 1, warnings: [] });
    expect(result.condensed).toBeFalsy();
    const kept = await truncation([{ text: '"wrong"', reason: "stop" }, { text: '"cu', reason: "length" }]).run();
    expect(kept).toMatchObject({ value: "wrong", attempts: 2, warnings: ["wrong language"] });
    expect(kept.condensed).toBeFalsy();
  });

  it("reports accumulated usage even when every attempt is invalid", async () => {
    const task = { ...loadConfig(env({})).structure, maxRetries: 1, timeoutMs: 60_000 };
    const ai = { run: async () => ({ response: "not json", usage: { prompt_tokens: 100, completion_tokens: 20 } }) };
    const reports: Array<[number, Usage]> = [];
    await expect(
      runJsonTask(ai, task, {
        system: "s",
        user: "u",
        schemaName: "x",
        schema: {},
        normalize: () => ({ ok: false, errors: ["bad"] }),
        invalidMessage: "invalid",
        onUsage: (attempts, usage) => reports.push([attempts, usage]),
      }),
    ).rejects.toMatchObject({ code: "AI_OUTPUT_INVALID" });
    expect(reports.at(-1)).toEqual([2, { promptTokens: 200, completionTokens: 40 }]);
  });

  it("asks the model to fix failed checks, then keeps a valid result instead of failing", async () => {
    const task = { ...loadConfig(env({})).structure, maxRetries: 1, timeoutMs: 60_000 };
    const outputs = ["中文", "仍是中文", "English"];
    const calls: Array<Record<string, any>> = [];
    const ai = { run: async (_model: string, inputs: Record<string, unknown>) => { calls.push(inputs); return { response: JSON.stringify(outputs[calls.length - 1]) }; } };
    const job = {
      system: "s",
      user: "u",
      schemaName: "x",
      schema: {},
      normalize: (raw: unknown) => ({ ok: true as const, value: String(raw), warnings: [] }),
      check: (value: string) => (/^[A-Za-z]+$/.test(value) ? [] : ["wrong language"]),
      invalidMessage: "invalid",
    };
    const kept = await runJsonTask(ai, task, job);
    expect(kept).toMatchObject({ value: "中文", attempts: 2, warnings: ["wrong language"] });
    expect(calls[1].messages.at(-1).content).toContain("wrong language");

    outputs.splice(0, 2, "中文");
    calls.length = 0;
    expect(await runJsonTask(ai, task, job)).toMatchObject({ value: "English", attempts: 2, warnings: ["模型输出经过一次修复"] });

    // A failed repair call (timeout, quota) must not throw away the valid first result.
    for (const failure of [new Error("Request timed out"), new Error("4006: daily free allocation exceeded")]) {
      let n = 0;
      const failing = { run: async () => { if (n++ === 0) return { response: JSON.stringify("中文") }; throw failure; } };
      expect(await runJsonTask(failing, task, job)).toMatchObject({ value: "中文", attempts: 2, warnings: ["wrong language"] });
    }
  });
});
