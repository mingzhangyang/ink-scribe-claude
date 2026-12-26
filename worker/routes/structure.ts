import type { StructureRequest, StructureResponse } from "../../shared/api.ts";
import { structureLocally } from "../../shared/heuristic.ts";
import { structureSchemaForStyle, normalizeGeneratedNote, noteLanguage, type NoteStructure } from "../../shared/note.ts";
import { DETAILS, isOneOf, LANGUAGES, STYLES, TEMPLATES, type Language } from "../../shared/options.ts";
import { charLength, detectLanguage, normalizeStructureSource } from "../../shared/text.ts";
import { runJsonTask, type AiBinding } from "../ai.ts";
import { enforceDailyAiLimits } from "../ai-quota.ts";
import { AppError, jsonResponse, readJsonBody } from "../http.ts";
import { buildStructureMessages } from "../prompts.ts";
import type { RouteContext } from "../router.ts";

function enumField<T extends string>(body: Record<string, unknown>, field: string, values: readonly T[], fallback: T): T {
  const value = body[field];
  if (value === undefined || value === null || value === "") return fallback;
  if (!isOneOf(values, value)) {
    throw new AppError(400, "INVALID_REQUEST", `${field} 取值无效，可选值：${values.join(", ")}。`);
  }
  return value;
}

export function validateStructureRequest(body: unknown, maxInputChars: number): StructureRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "请求体必须是 JSON 对象。");
  }
  const record = body as Record<string, unknown>;
  if (typeof record.text !== "string" || record.text.trim() === "") {
    throw new AppError(400, "INVALID_REQUEST", "请粘贴需要整理的文本。");
  }
  const length = charLength(record.text);
  if (length > maxInputChars) {
    throw new AppError(413, "TEXT_TOO_LONG", `文本过长（${length} 字），请控制在 ${maxInputChars} 字以内。`);
  }
  const text = normalizeStructureSource(record.text);
  if (charLength(text) < 2) {
    throw new AppError(400, "INVALID_REQUEST", "文本内容过短，无法整理。");
  }
  return {
    text,
    template: enumField(record, "template", TEMPLATES, "general"),
    language: enumField(record, "language", LANGUAGES, "auto"),
    style: enumField(record, "style", STYLES, "hybrid-cornell"),
    detail: enumField(record, "detail", DETAILS, "standard"),
  };
}

const LANGUAGE_MISMATCH: Record<Language, string> = {
  auto: "Wrong output language: write every text field in the same language as the source text, without translating it.",
  zh: "输出语言不对：所有文字字段都必须使用简体中文。",
  en: "Wrong output language: every text field must be written in English.",
};

export type GeneratedNote = { note: NoteStructure; model: string; attempts: number; warnings: string[]; condensed?: boolean };

/** 把原文整理为 NoteStructure（mock 模式下使用本地启发式整理器），并把用量写入请求日志。 */
export async function generateNoteFromText(ctx: RouteContext, input: StructureRequest): Promise<GeneratedNote> {
  const { env, config, log } = ctx;
  log.inputChars = charLength(input.text);
  log.template = input.template;
  log.style = input.style;

  if (config.mock) {
    log.mock = true;
    return { note: structureLocally(input.text, { template: input.template, detail: input.detail }), model: "local-heuristic", attempts: 0, warnings: [] };
  }
  const model = config.structure.model;
  log.model = model;
  const { system, user } = buildStructureMessages({ ...input, detail: input.detail ?? "standard" });
  // detectLanguage 只区分中日韩文字与其他文字。“跟随原文”时据此核对笔记与原文同属一类：能发现英文等原文被写成中文笔记，
  // 但不替模型选定语言，日文、韩文原文不会被当成中文，法文、德文等原文也不会被改成英文
  const expected = input.language === "auto" ? detectLanguage(input.text) : input.language;
  const result = await runJsonTask(env.AI as unknown as AiBinding, config.structure, {
    system,
    user,
    schemaName: input.style === "editorial" ? "editorial_note" : "note_structure",
    schema: structureSchemaForStyle(input.style) as unknown as Record<string, unknown>,
    normalize: (raw) => normalizeGeneratedNote(raw, input.text, input.style),
    check: (note) => (noteLanguage(note) === expected ? [] : [LANGUAGE_MISMATCH[input.language]]),
    invalidMessage: "无法生成有效的笔记结构，请重试。",
    beforeCall: () => enforceDailyAiLimits(env, ctx.request, config.aiDailyLimits),
    onUsage: (attempts, usage) => {
      log.attempts = attempts;
      log.promptTokens = usage.promptTokens;
      log.completionTokens = usage.completionTokens;
    },
  });
  log.warnings = result.warnings.length;
  if (result.condensed) log.truncated = true;
  return { note: result.value, model, attempts: result.attempts, warnings: result.warnings, condensed: result.condensed };
}

export async function handleStructure(ctx: RouteContext): Promise<Response> {
  const body = await readJsonBody(ctx.request, ctx.config.maxBodyBytes);
  const input = validateStructureRequest(body, ctx.config.maxInputChars);
  const generated = await generateNoteFromText(ctx, input);
  const response: StructureResponse = {
    note: generated.note,
    meta: {
      requestId: ctx.requestId,
      model: generated.model,
      latencyMs: Date.now() - ctx.startedAt,
      attempts: generated.attempts,
      warnings: generated.warnings,
      ...(generated.condensed ? { condensed: true } : {}),
      ...(ctx.config.mock ? { mock: true } : {}),
    },
  };
  return jsonResponse(response);
}
