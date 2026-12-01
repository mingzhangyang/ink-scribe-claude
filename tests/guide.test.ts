import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_CONTENT, getGuideExamples, type GuideLocale } from "../shared/guide.ts";
import { validateEditorialPublishRequest, validatePublishRequest } from "../shared/publishing.ts";
import { llmsTxt, openApiSpec } from "../worker/openapi.ts";
import { guidePage } from "../worker/pages.ts";

const ORIGIN = "https://ink.example";

/** Run the copyable shell example with a fake curl: no requests are sent. */
function runExample(locale: GuideLocale, preflightExit = 0, version: 1 | 2 = 1) {
  const directory = mkdtempSync(join(tmpdir(), "ink-guide-"));
  try {
    const example = getGuideExamples(ORIGIN, locale, version);
    const result = spawnSync("/bin/sh", ["-c", `
guide_call_count=0
curl() {
  guide_call_count=$((guide_call_count + 1))
  printf '%s\\0' "$@" > "$GUIDE_TEST_DIR/$guide_call_count"
  if [ "$guide_call_count" -eq 1 ]; then
    return "$GUIDE_TEST_PREFLIGHT_EXIT"
  fi
  return 0
}
${example.curl}
`], {
      encoding: "utf8",
      timeout: 5000,
      env: {
        PATH: process.env.PATH,
        GUIDE_TEST_DIR: directory,
        GUIDE_TEST_PREFLIGHT_EXIT: String(preflightExit),
        INKSCRIBE_IDEMPOTENCY_KEY: "guide-contract-test",
      },
    });
    const calls: string[][] = [];
    for (let number = 1; existsSync(join(directory, String(number))); number++) {
      calls.push(readFileSync(join(directory, String(number)), "utf8").split("\0").slice(0, -1));
    }
    return { example, result, calls };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("guide wording matches the live interface", () => {
  it.each(["zh", "en"] as const)("keeps %s button names and InkScribe branding aligned", (locale) => {
    const guide = GUIDE_CONTENT[locale];
    const copy = [...guide.users.steps, ...guide.users.notes, ...guide.faq.items].map((part) => part.body).join("\n");
    expect(guide.title).toContain(locale === "zh" ? "墨语笔记" : "InkScribe");
    expect(guide.eyebrow).toContain("InkScribe");
    // These are the exact visible controls from the bilingual editor and Library menus.
    // Keep this contract here rather than importing browser-only i18n into the worker test project.
    const labels = locale === "zh"
      ? ["上传文件", "转化为手写笔记", "不使用 AI，按段落快速排版", "内容", "保存到笔记库", "下载图片"]
      : ["Upload file", "Turn into a handwritten note", "Quick layout by paragraphs, without AI", "Content", "Save to library", "Download image"];
    for (const label of labels) {
      expect(copy).toContain(`“${label}”`);
    }
    expect(guide.users.action.label).toBe(locale === "zh" ? "打开编辑器" : "Open editor");
  });
});

describe("copyable guide examples", () => {
  it.each(["zh", "en"] as const)("validates and publishes the same valid %s request without source text or a key", (locale) => {
    const { example, result, calls } = runExample(locale);
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(calls).toHaveLength(2);
    const payload = JSON.parse(example.json);
    expect(validatePublishRequest(payload)).toEqual({ ok: true, value: payload });
    expect(payload.schemaVersion).toBe(1);
    expect(payload).not.toHaveProperty("text");
    expect(payload.visibility).toBe("unlisted");

    for (const [index, args] of calls.entries()) {
      expect(args).toContain(`${ORIGIN}/api/v1/notes${index === 0 ? "/validate" : ""}`);
      expect(args.some((arg) => /^Authorization:/i.test(arg))).toBe(false);
      expect(args).toContain("Content-Type: application/json");
      expect(args[args.indexOf("--data-binary") + 1]).toBe(example.json);
    }
    expect(calls[0]).not.toContain("Idempotency-Key: guide-contract-test");
    expect(calls[1]).toContain("Idempotency-Key: guide-contract-test");
  });

  it("stops before publishing when the preflight request fails", () => {
    const { result, calls } = runExample("en", 22);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(22);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(`${ORIGIN}/api/v1/notes/validate`);
  });
});


describe("U4 agent documentation", () => {
  it.each(["zh", "en"] as const)("validates and publishes identical native %s JSON with v2 endpoints", locale => {
    const { example, result, calls } = runExample(locale, 0, 2);
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(calls).toHaveLength(2);
    const payload = JSON.parse(example.json);
    expect(validateEditorialPublishRequest(payload)).toEqual({ ok: true, value: payload });
    expect(payload.schemaVersion).toBe(2);
    expect(payload).not.toHaveProperty("note");
    expect(payload).not.toHaveProperty("text");
    expect(payload.appearance.layout).toBe("free-journal");
    for (const [index, args] of calls.entries()) {
      expect(args).toContain(ORIGIN + "/api/v2/notes" + (index === 0 ? "/validate" : ""));
      expect(args[args.indexOf("--data-binary") + 1]).toBe(example.json);
      expect(args.some(arg => /^Authorization:/i.test(arg))).toBe(false);
    }
    expect(calls[1]).toContain("Idempotency-Key: guide-contract-test");
    const stopped = runExample(locale, 22, 2);
    expect(stopped.calls).toHaveLength(1);
    expect(stopped.result.status).toBe(22);
  });

  it.each(["zh", "en"] as const)("serves both contracts in the %s SSR guide", locale => {
    const page = guidePage(ORIGIN, locale);
    for (const term of ["data-guide-code=\"native-json\"", "data-guide-code=\"native-curl\"", "/api/v2/notes/validate", "canvasTheme", "typography", "customPaperInk", "presentation"]) expect(page.body).toContain(term);
  });

  it("keeps machine-readable examples aligned with live validators", () => {
    const spec = openApiSpec();
    const v1 = spec.paths["/api/v1/notes"].post.requestBody.content["application/json"].example;
    const v2 = spec.paths["/api/v2/notes"].post.requestBody.content["application/json"].example;
    expect(validatePublishRequest(v1)).toEqual({ ok: true, value: v1 });
    expect(validateEditorialPublishRequest(v2)).toEqual({ ok: true, value: v2 });
    expect(v1).toEqual(JSON.parse(getGuideExamples(ORIGIN, "en", 1).json));
    expect(v2).toEqual(JSON.parse(getGuideExamples(ORIGIN, "en", 2).json));
    const instructions = llmsTxt(ORIGIN);
    expect(instructions).toContain(getGuideExamples(ORIGIN, "zh", 1).json);
    expect(instructions).toContain(getGuideExamples(ORIGIN, "zh", 2).json);
    for (const term of ["/api/v1/notes/validate", "/api/v2/notes/validate", "canvasTheme", "typography", "customPaperInk", "card-grid"]) expect(instructions).toContain(term);
  });
});
