import { ACCENTS, EN_FONTS, INKS, PAGE_SIZES, PAPERS, ZH_FONTS } from "./appearance.ts";
import { parseContentLines, splitHighlights } from "./content.ts";
import { EDITORIAL_LIMITS, EDITORIAL_SCHEMA_VERSION, isEditorialDocument, type EditorialDocument } from "./editorial.ts";
import { editorialTitle } from "./native-editorial.ts";
import { DEFAULT_EDITORIAL_THEME, EDITORIAL_THEMES } from "./editorial-theme.ts";
import { DOODLE_FILLS, DOODLE_LIMITS, DOODLE_STROKES, type DoodleSpec } from "./doodle.ts";
import { DIAGRAM_LIMITS, SHORT_FORCE_CALLOUT, matchesNumberIncrement, validDiagramPrimitive, type DiagramBlock } from "./diagram.ts";
import { NOTE_LIMITS, type NoteStructure } from "./note.ts";
import { composeSection, isCardColumns, SECTION_PRESENTATIONS, validTitleAccent } from "./editorial-composition.ts";
import { STYLES, TEMPLATES, type Template } from "./options.ts";
import type { Settings } from "./settings.ts";
import { MAX_STICKERS, MAX_STICKER_Y, STICKER_TYPES, STICKER_VARIANTS, type StickerItem } from "./stickers.ts";
import { cleanText } from "./text.ts";
import { DOODLE_THEMES } from "./themes.ts";

export const PUBLISH_SCHEMA_VERSION = 1;

export type PublishRequest = {
  schemaVersion: typeof PUBLISH_SCHEMA_VERSION;
  note: NoteStructure;
  template?: Template;
  appearance?: Partial<Settings>;
  stickers?: StickerItem[];
  visibility?: "public" | "unlisted";
};

export type PublishedContent = { note: NoteStructure; settings: Settings; stickers: StickerItem[] };
export const EDITORIAL_PUBLISH_VERSION = 2 as const;
export type EditorialPublishRequest = Omit<PublishRequest, "schemaVersion" | "note"> & {
  schemaVersion: typeof EDITORIAL_PUBLISH_VERSION;
  document: EditorialDocument;
  doodleSpec?: DoodleSpec;
};
export type EditorialPublishedContent = {
  document: EditorialDocument; settings: Settings; stickers: StickerItem[]; doodleSpec?: DoodleSpec;
};
export type ValidationIssue = { path: string; code: string; message: string };
export type ValidationResult<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

/** The closed JSON Schema subset used by this contract and its runtime validator. */
type Schema = {
  $schema?: string;
  title?: string;
  description?: string;
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean";
  properties?: Record<string, Schema>;
  required?: readonly string[];
  additionalProperties?: false;
  items?: Schema;
  prefixItems?: Schema[];
  oneOf?: Schema[];
  const?: string | number;
  enum?: readonly string[];
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  default?: string | number;
  /** Formatting is part of the protocol: publishing never sanitizes submitted text. */
  "x-plainText"?: "single-line" | "multiline";
};

const object = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema => ({
  type: "object", properties, required, additionalProperties: false,
});
const choices = (values: readonly string[]): Schema => ({ type: "string", enum: values });
const ids = (values: readonly { id: string }[]) => values.map(({ id }) => id);
const number = (minimum: number, maximum: number, multipleOf?: number): Schema => ({
  type: "number", minimum, maximum, ...(multipleOf ? { multipleOf } : {}),
});
const plainText = (maxLength: number, minLength = 0, multiline = false): Schema => ({
  type: "string", minLength, maxLength, "x-plainText": multiline ? "multiline" : "single-line",
  description: "Plain text, already trimmed; no HTML, Markdown emphasis/backticks, control characters or whitespace normalization. No text is silently changed.",
});

const coordinate = number(0, DOODLE_LIMITS.canvas, 0.1);
const stroke = { stroke: choices(DOODLE_STROKES), width: number(DOODLE_LIMITS.minWidth, DOODLE_LIMITS.maxWidth, 0.1) };
const filled = { ...stroke, fill: choices(DOODLE_FILLS) };
const doodleSchema = object({
  concept: plainText(DOODLE_LIMITS.concept),
  elements: {
    type: "array", minItems: 1, maxItems: DOODLE_LIMITS.maxElements,
    items: {
      oneOf: [
        ...(["line", "arrow"] as const).map((type) => ({
          ...object({ type: { type: "string", const: type }, x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate, ...stroke }),
          description: "Endpoints must differ.",
        })),
        object({ type: { type: "string", const: "circle" }, cx: coordinate, cy: coordinate,
          r: number(DOODLE_LIMITS.minRadius, DOODLE_LIMITS.maxRadius, 0.1), ...filled }),
        { ...object({ type: { type: "string", const: "rect" }, x: coordinate, y: coordinate,
          w: number(DOODLE_LIMITS.minSize, DOODLE_LIMITS.canvas, 0.1), h: number(DOODLE_LIMITS.minSize, DOODLE_LIMITS.canvas, 0.1),
          rx: number(0, DOODLE_LIMITS.maxCornerRadius, 0.1), ...filled }), description: "x + w and y + h must not exceed the 100 × 100 drawing canvas." },
        object({ type: { type: "string", const: "path" },
          points: { type: "array", minItems: DOODLE_LIMITS.minPoints, maxItems: DOODLE_LIMITS.maxPoints,
            items: { type: "array", minItems: 2, maxItems: 2, items: coordinate } },
          closed: { type: "boolean" }, smooth: { type: "boolean" }, ...filled }),
      ],
    },
  },
});


const diagramPoint: Schema = { type: "array", minItems: 2, maxItems: 2,
  prefixItems: [number(0, DIAGRAM_LIMITS.width), number(0, DIAGRAM_LIMITS.height)] };
const labelSchema = plainText(DIAGRAM_LIMITS.maxLabel, 1);
const lineOptions = { label: labelSchema, dashed: { type: "boolean" } as Schema,
  guide: { type: "boolean" } as Schema, double: { type: "boolean" } as Schema };
const primitiveSchema: Schema = { oneOf: [
  ...(["line", "arrow"] as const).map((type) => object({
    type: { type: "string", const: type }, from: diagramPoint, to: diagramPoint, ...lineOptions,
    ...(type === "arrow" ? { callout: { type: "string", const: SHORT_FORCE_CALLOUT } as Schema } : {}),
  }, ["type", "from", "to"])),
  object({ type: { type: "string", const: "polyline" },
    points: { type: "array", minItems: 2, maxItems: DIAGRAM_LIMITS.maxPoints, items: diagramPoint },
    dashed: { type: "boolean" }, guide: { type: "boolean" } }, ["type", "points"]),
  object({ type: { type: "string", const: "rect" }, at: diagramPoint,
    width: number(1, 1000), height: number(1, 750), rotation: number(-180, 180) },
    ["type", "at", "width", "height"]),
  object({ type: { type: "string", const: "circle" }, center: diagramPoint,
    r: number(1, 375) }, ["type", "center", "r"]),
  object({ type: { type: "string", const: "ellipse" }, center: diagramPoint,
    rx: number(1, 500), ry: number(1, 375), rotation: number(-180, 180) },
    ["type", "center", "rx", "ry"]),
  object({ type: { type: "string", const: "arc" }, center: diagramPoint,
    radius: number(1, 375), startDeg: number(-360, 360), sweepDeg: number(-360, 360), label: labelSchema },
    ["type", "center", "radius", "startDeg", "sweepDeg"]),
  object({ type: { type: "string", const: "label" }, at: diagramPoint, text: labelSchema }),
]};
const commonDiagramFields = {
  afterSection: { type: "integer", minimum: 0, maximum: NOTE_LIMITS.maxSections - 1 } as Schema,
  caption: plainText(DIAGRAM_LIMITS.maxCaption), handDrawn: { type: "boolean" } as Schema,
  jitterPx: number(0, 3, 0.1),
};
const diagramSchema: Schema = { oneOf: [
  object({ ...commonDiagramFields, template: { type: "string", const: "inclined-plane" },
    params: object({ thetaDeg: number(5, 60), friction: { type: "boolean" } }) },
    ["afterSection", "template", "params"]),
  object({ ...commonDiagramFields, template: { type: "string", const: "right-triangle" },
    params: object({ legRatio: number(0.25, 4) }) }, ["afterSection", "template", "params"]),
  object({ ...commonDiagramFields, template: { type: "string", const: "number-line" },
    params: object({ start: number(-1000, 1000), end: number(-1000, 1000), step: number(0.1, 1000) }) },
    ["afterSection", "template", "params"]),
  object({ ...commonDiagramFields, template: { type: "string", const: "coordinate-plane" },
    params: object({ grid: { type: "boolean" }, quadrants: choices(["all", "first"]),
      function: choices(["none", "linear", "quadratic", "sine", "cosine", "exponential", "logarithm"]),
      keyPoints: { type: "boolean" } }, ["grid", "quadrants"]) },
    ["afterSection", "template", "params"]),
  object({ ...commonDiagramFields, primitives: { type: "array", minItems: 1,
    maxItems: DIAGRAM_LIMITS.maxPrimitives, items: primitiveSchema } }, ["afterSection", "primitives"]),
]};
const diagramsSchema: Schema = { type: "array", maxItems: DIAGRAM_LIMITS.maxBlocks, items: diagramSchema };

const noteSchema = object({
  title: plainText(NOTE_LIMITS.title, 1),
  titleAccent: { ...plainText(NOTE_LIMITS.title, 1), description: "Optional exact unique substring of title, not the entire title; editorial layout only." },
  date: plainText(NOTE_LIMITS.date, 1),
  cues: { type: "array", maxItems: NOTE_LIMITS.maxCues,
    items: object({ keyword: plainText(NOTE_LIMITS.cueKeyword, 1), note: plainText(NOTE_LIMITS.cueNote) }) },
  sections: { type: "array", minItems: 1, maxItems: NOTE_LIMITS.maxSections,
    items: object({
      heading: plainText(NOTE_LIMITS.heading, 1),
      content: plainText(NOTE_LIMITS.content, 1, true),
      cardColumns: { type: "integer", minimum: 2, maximum: 4, description: "Optional explicit grid width (2–4), only for card-grid presentation. Omit for automatic width." },
      presentation: { ...choices(SECTION_PRESENTATIONS), description: "Optional editorial layout. columns/intro: two paragraphs separated by a blank line; card-grid/comparison: 2–8/2 label: body lines; steps: sequential numbered label: body lines; metrics: 2–4 label: compact numeric value lines; callout/quote: one plain line. Specialized roles require empty highlights. Verify facts before publishing." },
      highlights: { type: "array", maxItems: NOTE_LIMITS.maxHighlights, items: plainText(NOTE_LIMITS.highlight, 1),
        description: "Distinct phrases that each retain at least one non-overlapping match within a rendered content line after list markers are removed (Unicode case-insensitive). Earlier highlights take precedence over later overlapping matches." },
    }, ["content", "highlights"]) },
  summary: plainText(NOTE_LIMITS.summary, 0, true),
  diagrams: diagramsSchema,
  doodlePrompt: plainText(NOTE_LIMITS.doodlePrompt, 1),
  doodleTheme: choices(DOODLE_THEMES),
  doodleSpec: doodleSchema,
}, ["title", "cues", "sections", "summary"]);

const appearanceProperties: Record<string, Schema> = {
  editorialTheme: { ...choices(EDITORIAL_THEMES), default: DEFAULT_EDITORIAL_THEME, description: "Editorial only: classic uses a warm magazine palette; custom uses paper and ink. Both use print fonts." },
  layout: choices(STYLES), paper: choices(ids(PAPERS)), zhFont: choices(ids(ZH_FONTS)), enFont: choices(ids(EN_FONTS)),
  ink: choices(ids(INKS)), accent: choices(ids(ACCENTS)), pageSize: choices(ids(PAGE_SIZES)),
  multiHighlight: { type: "boolean",
    description: "Color highlight phrases in note order through the accent palette, starting from accent; colors repeat only after the palette is used up. Defaults to false: every highlight uses accent." },
  fontSize: number(12, 28), lineHeight: number(1.3, 2.4), letterSpacing: number(-0.02, 0.15), naturalness: number(0, 1),
  doodleMode: { ...choices(["auto", "theme", "none"]), description: "auto uses note.doodleSpec or its built-in theme; theme uses appearance.doodleTheme; none hides illustrations." },
  doodleTheme: choices(DOODLE_THEMES),
  seed: { type: "integer", minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
  overflow: { ...choices(["expand", "error"]), default: "expand",
    description: "After bounded fitting, expand switches to a long page; error blocks image export if the fixed page still overflows. Layout is checked by the browser, not by the publication API." },
};
const appearanceSchema = object(appearanceProperties, []);
const settingsSchema = object(appearanceProperties);
const stickerSchema: Schema = {
  oneOf: STICKER_TYPES.map((type) => ({ ...object({
    id: { type: "string", pattern: "^[\\w-]{1,40}$", minLength: 1, maxLength: 40 },
    type: { type: "string", const: type },
    x: { type: "integer", minimum: -40, maximum: 880 },
    y: { type: "integer", minimum: -40, maximum: MAX_STICKER_Y },
    rotation: number(-180, 180, 0.1), scale: number(0.3, 3, 0.01),
    variant: choices(type === "custom-doodle" ? DOODLE_THEMES : ids(STICKER_VARIANTS[type])),
    flip: { type: "boolean", description: "Mirror the sticker horizontally. Defaults to false." },
    ...(type === "custom-doodle" ? { doodle: doodleSchema } : {}),
  }, ["id", "type", "x", "y", "rotation", "scale"]),
    ...(type === "custom-doodle" ? { description: "Provide variant or doodle. When both are present, doodle supplies the drawing." } : {}),
  })),
};
const stickersSchema: Schema = { type: "array", maxItems: MAX_STICKERS, items: stickerSchema };

// Native E1 document schema uses the same bounded primitives as its runtime
// guard. That guard additionally enforces unique IDs, global budgets and hero
// placement; those cross-field constraints cannot be expressed by this walker.
const E = EDITORIAL_LIMITS;
const editorialTextField = (maxLength: number): Schema => ({ type: "string", maxLength });
const et = editorialTextField;
const arr = (items: Schema, minItems: number, maxItems: number): Schema => ({ type: "array", items, minItems, maxItems });
const block = (type: string, props: Record<string, Schema>, required: string[]): Schema =>
  object({ id: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$" }, type: { type: "string", const: type }, ...props }, ["id", "type", ...required]);
const editorialCard = object({ title: et(E.heading), body: et(E.cardBody), eyebrow: et(E.short) }, ["title", "body"]);
const editorialHero = block("hero", {
  title: arr(object({ text: et(E.heading), tone: choices(["ink", "accent"]) }, ["text"]), 1, 8),
  eyebrow: et(E.short), subtitle: et(E.heading), date: et(E.short),
}, ["title"]);
const editorialLeaf: Schema = { oneOf: [
  block("section-header", { title: et(E.heading), number: et(16), eyebrow: et(E.short) }, ["title"]),
  block("paragraph", { text: et(E.body), highlights: arr(et(NOTE_LIMITS.highlight), 0, NOTE_LIMITS.maxHighlights) }, ["text"]),
  block("card-grid", { columns: { type: "integer", minimum: 2, maximum: 4 }, title: et(E.heading), items: arr(editorialCard, 1, E.cards) }, ["columns", "items"]),
  block("steps", { items: arr(editorialCard, 1, E.cards) }, ["items"]),
  block("metrics", { items: arr(object({ value: et(32), label: et(E.short), detail: et(E.cardBody) }, ["value", "label"]), 1, 4) }, ["items"]),
  block("comparison", { items: arr(editorialCard, 2, 2) }, ["items"]),
  block("callout", { title: et(E.heading), text: et(E.body), tone: choices(["neutral", "accent", "contrast"]) }, ["text"]),
  block("quote", { text: et(E.body), attribution: et(E.short) }, ["text"]),
  block("diagram", { diagram: diagramSchema }, ["diagram"]),
  block("divider", {}, []),
] };
const editorialColumns = block("columns", {
  ratio: choices(["equal", "1:2", "2:1"]), columns: arr(arr(editorialLeaf, 1, E.columnBlocks), 2, 2),
}, ["ratio", "columns"]);
const editorialDocumentSchema = object({
  kind: { type: "string", const: "editorial" }, schemaVersion: { type: "integer", const: EDITORIAL_SCHEMA_VERSION },
  language: choices(["zh", "en"]),
  blocks: { type: "array", minItems: 1, maxItems: E.rootBlocks, prefixItems: [editorialHero],
    items: { oneOf: [...editorialLeaf.oneOf!, editorialColumns] },
    description: "First block is hero; globally unique IDs; at most 64 blocks, 24,000 display characters and two diagrams across all columns." },
});
export const EDITORIAL_PUBLISH_REQUEST_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "InkScribe native editorial publication",
  ...object({
    schemaVersion: { type: "integer", const: EDITORIAL_PUBLISH_VERSION },
    document: editorialDocumentSchema, template: { ...choices(TEMPLATES), default: "general" },
    appearance: object({ ...appearanceProperties, layout: { type: "string", const: "editorial" } }, []),
    stickers: stickersSchema, doodleSpec: doodleSchema,
    visibility: { ...choices(["public", "unlisted"]), default: "unlisted" },
  }, ["schemaVersion", "document"]),
};
const editorialSnapshotSchema = object({
  document: editorialDocumentSchema, settings: object({ ...appearanceProperties, layout: { type: "string", const: "editorial" } }),
  stickers: stickersSchema, doodleSpec: doodleSchema,
}, ["document", "settings", "stickers"]);

export const PUBLISH_COMPONENT_SCHEMAS = {
  NoteStructure: noteSchema, EditorialDocument: editorialDocumentSchema, Appearance: appearanceSchema, Settings: settingsSchema,
  DoodleSpec: doodleSchema, DiagramBlock: diagramSchema, DiagramPrimitive: primitiveSchema,
  Diagrams: diagramsSchema, Sticker: stickerSchema, Stickers: stickersSchema,
};

/** OpenAPI embeds this very schema; the runtime below consumes it without separate limit tables. */
export function publishRequestSchema(): Schema {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "InkScribe agent publication",
    ...object({
      schemaVersion: { type: "integer", const: PUBLISH_SCHEMA_VERSION },
      note: noteSchema,
      template: { ...choices(TEMPLATES), default: "general" },
      appearance: appearanceSchema,
      stickers: stickersSchema,
      visibility: { ...choices(["public", "unlisted"]), default: "unlisted" },
    }, ["schemaVersion", "note"]),
  };
}

export const PUBLISH_REQUEST_SCHEMA = publishRequestSchema();
const publishedContentSchema = object({ note: noteSchema, settings: settingsSchema, stickers: stickersSchema });

const SCHEMA_KEYWORDS = new Set([
  "$schema", "title", "description", "type", "properties", "required", "additionalProperties", "items", "oneOf",
  "const", "enum", "minLength", "maxLength", "pattern", "minItems", "maxItems", "prefixItems", "minimum", "maximum", "multipleOf", "default", "x-plainText",
]);

/** Fail during module initialization if a future contract adds a rule this walker cannot enforce. */
function assertSupported(schema: Schema): void {
  if (Object.keys(schema).some((key) => !SCHEMA_KEYWORDS.has(key))) throw new Error("Unsupported publication schema keyword");
  if (schema.oneOf) {
    const discriminators = schema.oneOf.map((branch) =>
      branch.properties?.type?.const !== undefined ? "type:" + branch.properties.type.const
        : branch.properties?.template?.const !== undefined ? "template:" + branch.properties.template.const
          : branch.properties?.primitives ? "primitives:present" : null);
    if (discriminators.some((value) => !value) || new Set(discriminators).size !== discriminators.length) {
      throw new Error("Publication unions must have distinct type/template discriminators");
    }
    schema.oneOf.forEach(assertSupported);
  } else if (schema.type === "object") {
    if (!schema.properties || schema.additionalProperties !== false
      || schema.required?.some((key) => !Object.hasOwn(schema.properties!, key))) throw new Error("Invalid publication object schema");
    Object.values(schema.properties).forEach(assertSupported);
  } else if (schema.type === "array") {
    if (!schema.items && !schema.prefixItems?.length) throw new Error("Publication arrays require item or tuple schemas");
    if (schema.items) assertSupported(schema.items);
    schema.prefixItems?.forEach(assertSupported);
  } else if (!["string", "number", "integer", "boolean"].includes(schema.type ?? "")) {
    throw new Error("Unsupported publication schema type");
  }
}

assertSupported(PUBLISH_REQUEST_SCHEMA);
assertSupported(publishedContentSchema);
assertSupported(EDITORIAL_PUBLISH_REQUEST_SCHEMA);
assertSupported(editorialSnapshotSchema);

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const propertyPath = (path: string, key: string) => /^[A-Za-z_$][\w$]*$/.test(key)
  ? (path ? `${path}.${key}` : key) : `${path}[${JSON.stringify(key)}]`;
const MAX_ISSUES = 64;
const issue = (issues: ValidationIssue[], path: string, code: string, message: string) => {
  if (issues.length < MAX_ISSUES) issues.push({ path: path || "$", code, message });
};

/** No dynamic code generation: this deliberately supports only the closed subset declared above. */
function check(schema: Schema, value: unknown, path: string, issues: ValidationIssue[]): void {
  if (issues.length >= MAX_ISSUES) return;
  if (schema.oneOf) {
    // Select the expected discriminator from the schema, including when the payload omits it.
    const branch = isRecord(value) && schema.oneOf.find((s) =>
      s.properties?.type?.const !== undefined ? s.properties.type.const === value.type
        : s.properties?.template?.const !== undefined ? s.properties.template.const === value.template
          : !!s.properties?.primitives && Object.hasOwn(value, "primitives") && !Object.hasOwn(value, "template"));
    const discriminator = schema.oneOf.some((s) => s.properties?.type?.const !== undefined) ? "type" : "template";
    if (!branch) issue(issues, propertyPath(path, discriminator),
      "INVALID_TYPE", "Expected a supported diagram, drawing, or sticker type.");
    else check(branch, value, path, issues);
    return;
  }
  if (schema.const !== undefined && value !== schema.const) {
    issue(issues, path, "INVALID_VALUE", `Expected ${JSON.stringify(schema.const)}.`);
    return;
  }
  switch (schema.type) {
    case "object": {
      if (!isRecord(value)) return issue(issues, path, "INVALID_TYPE", "Expected an object.");
      const properties = schema.properties!;
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key)) issue(issues, propertyPath(path, key), "REQUIRED", "This field is required.");
      }
      for (const key of Object.keys(value)) {
        const fieldPath = propertyPath(path, key);
        if (!Object.hasOwn(properties, key)) issue(issues, fieldPath, "UNKNOWN_FIELD", "This field is not part of the publication contract.");
        else check(properties[key], value[key], fieldPath, issues);
      }
      return;
    }
    case "array":
      if (!Array.isArray(value)) return issue(issues, path, "INVALID_TYPE", "Expected an array.");
      if (schema.minItems !== undefined && value.length < schema.minItems) issue(issues, path, "TOO_FEW_ITEMS", `Provide at least ${schema.minItems} items.`);
      if (schema.maxItems !== undefined && value.length > schema.maxItems) issue(issues, path, "TOO_MANY_ITEMS", `Provide no more than ${schema.maxItems} items.`);
      value.slice(0, schema.maxItems ?? value.length).forEach((item, index) => {
        const itemSchema = schema.prefixItems?.[index] ?? schema.items;
        if (itemSchema) check(itemSchema, item, `${path}[${index}]`, issues);
      });
      return;
    case "string": {
      if (typeof value !== "string") return issue(issues, path, "INVALID_TYPE", "Expected a string.");
      const length = Array.from(value).length;
      if (schema.minLength !== undefined && length < schema.minLength) issue(issues, path, "TOO_SHORT", `Provide at least ${schema.minLength} characters.`);
      if (schema.maxLength !== undefined && length > schema.maxLength) issue(issues, path, "TOO_LONG", `Use no more than ${schema.maxLength} characters.`);
      if (schema.enum && !schema.enum.includes(value)) issue(issues, path, "INVALID_VALUE", "Choose a value listed in the schema.");
      if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) issue(issues, path, "INVALID_FORMAT", "The value does not match the schema's pattern.");
      if (schema["x-plainText"] && cleanText(value, schema.maxLength!, { multiline: schema["x-plainText"] === "multiline" }) !== value) {
        issue(issues, path, "TEXT_REQUIRES_EDIT", "Submit plain, already-trimmed text without markup, control characters or redundant whitespace. Publishing never rewrites text.");
      }
      return;
    }
    case "integer":
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || (schema.type === "integer" && !Number.isSafeInteger(value))) {
        return issue(issues, path, "INVALID_TYPE", schema.type === "integer" ? "Expected a safe integer." : "Expected a finite number.");
      }
      if (schema.minimum !== undefined && value < schema.minimum) issue(issues, path, "OUT_OF_RANGE", `Minimum is ${schema.minimum}.`);
      if (schema.maximum !== undefined && value > schema.maximum) issue(issues, path, "OUT_OF_RANGE", `Maximum is ${schema.maximum}.`);
      if (schema.multipleOf) {
        if (!matchesNumberIncrement(value, schema.multipleOf))
          issue(issues, path, "INVALID_PRECISION", `Use increments of ${schema.multipleOf}.`);
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") issue(issues, path, "INVALID_TYPE", "Expected a boolean.");
      return;
    default:
      throw new Error("Unsupported publication schema type");
  }
}

function checkDoodle(doodle: DoodleSpec, path: string, issues: ValidationIssue[]): void {
  doodle.elements.forEach((element, index) => {
    const p = `${path}.elements[${index}]`;
    if ((element.type === "line" || element.type === "arrow") && element.x1 === element.x2 && element.y1 === element.y2) {
      issue(issues, p, "EMPTY_DRAWING", "Line endpoints must differ.");
    }
    if (element.type === "rect") {
      if (Math.round((element.x + element.w) * 10) > DOODLE_LIMITS.canvas * 10) issue(issues, `${p}.w`, "OUT_OF_BOUNDS", "The rectangle must fit within the drawing canvas.");
      if (Math.round((element.y + element.h) * 10) > DOODLE_LIMITS.canvas * 10) issue(issues, `${p}.h`, "OUT_OF_BOUNDS", "The rectangle must fit within the drawing canvas.");
    }
  });
}

function checkRenderedHighlights(content: string, highlights: string[], path: string, issues: ValidationIssue[]): void {
  const lines = parseContentLines(content).flatMap((line) => line.kind === "gap" ? [] : [line.text]);
  const renderedHighlights = new Set(lines.flatMap((line) => splitHighlights(line, highlights)
    .flatMap((run) => run.highlight === null ? [] : [run.highlight])));
  const seen = new Set<string>();
  highlights.forEach((highlight, highlightIndex) => {
    const p = `${path}[${highlightIndex}]`;
    const pattern = new RegExp(highlight.replace(/[.*+?^${}()|[\]\\]/g, "\\function checkNote(note: NoteStructure, path: string, issues: ValidationIssue[]): void {
  if (note.titleAccent !== undefined && !validTitleAccent(note.title, note.titleAccent))
    issue(issues, path + ".titleAccent", "INVALID_EDITORIAL_PRESENTATION", "Use an exact unique substring of title, not the whole title.");
  note.sections.forEach((section, index) => {
    if (section.cardColumns !== undefined && (section.presentation !== "card-grid" || !isCardColumns(section.cardColumns)))
      issue(issues, path + ".sections[" + index + "].cardColumns", "INVALID_EDITORIAL_PRESENTATION", "Use 2, 3 or 4 columns only with card-grid presentation.");
    if (section.presentation !== undefined && !composeSection(section, section.presentation))
      issue(issues, path + ".sections[" + index + "].presentation", "INVALID_EDITORIAL_PRESENTATION", "Content must match the selected module format; use paragraph to preserve arbitrary content and inline highlights.");
    const lines = parseContentLines(section.content).flatMap((line) => line.kind === "gap" ? [] : [line.text]);
    const renderedHighlights = new Set(lines.flatMap((line) => splitHighlights(line, section.highlights)
      .flatMap((run) => run.highlight === null ? [] : [run.highlight])));
    const seen = new Set<string>();
    section.highlights.forEach((highlight, highlightIndex) => {
      const p = `${path}.sections[${index}].highlights[${highlightIndex}]`;
      const pattern = new RegExp(highlight.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
      // Match the renderer's Unicode case folding, without rewriting the submitted phrase.
      const actual = lines.map((line) => line.match(pattern)?.[0]).find((match) => match !== undefined);
      if (!actual) issue(issues, p, "HIGHLIGHT_NOT_FOUND", "The phrase must occur within a rendered content line, without a list marker.");
      else if (seen.has(actual)) issue(issues, p, "DUPLICATE_HIGHLIGHT", "Each highlight must identify a distinct phrase.");
      else {
        seen.add(actual);
        if (!renderedHighlights.has(highlightIndex)) issue(issues, p, "HIGHLIGHT_SHADOWED", "Every matching occurrence overlaps an earlier highlight. Remove or revise this phrase so at least one non-overlapping occurrence remains.");
      }
    });
  });
  note.diagrams?.forEach((diagram: DiagramBlock, index) => {
"), "iu");
    // Match the renderer's Unicode case folding, without rewriting the submitted phrase.
    const actual = lines.map((line) => line.match(pattern)?.[0]).find((match) => match !== undefined);
    if (!actual) issue(issues, p, "HIGHLIGHT_NOT_FOUND", "The phrase must occur within a rendered content line, without a list marker.");
    else if (seen.has(actual)) issue(issues, p, "DUPLICATE_HIGHLIGHT", "Each highlight must identify a distinct phrase.");
    else {
      seen.add(actual);
      if (!renderedHighlights.has(highlightIndex)) issue(issues, p, "HIGHLIGHT_SHADOWED", "Every matching occurrence overlaps an earlier highlight. Remove or revise this phrase so at least one non-overlapping occurrence remains.");
    }
  });
}

function checkNote(note: NoteStructure, path: string, issues: ValidationIssue[]): void {
  if (note.titleAccent !== undefined && !validTitleAccent(note.title, note.titleAccent))
    issue(issues, path + ".titleAccent", "INVALID_EDITORIAL_PRESENTATION", "Use an exact unique substring of title, not the whole title.");
  note.sections.forEach((section, index) => {
    if (section.cardColumns !== undefined && (section.presentation !== "card-grid" || !isCardColumns(section.cardColumns)))
      issue(issues, path + ".sections[" + index + "].cardColumns", "INVALID_EDITORIAL_PRESENTATION", "Use 2, 3 or 4 columns only with card-grid presentation.");
    if (section.presentation !== undefined && !composeSection(section, section.presentation))
      issue(issues, path + ".sections[" + index + "].presentation", "INVALID_EDITORIAL_PRESENTATION", "Content must match the selected module format; use paragraph to preserve arbitrary content and inline highlights.");
    checkRenderedHighlights(section.content, section.highlights, `${path}.sections[${index}].highlights`, issues);
  });
  note.diagrams?.forEach((diagram: DiagramBlock, index) => {
    const p = `${path}.diagrams[${index}]`;
    if (diagram.afterSection >= note.sections.length) issue(issues, `${p}.afterSection`, "OUT_OF_RANGE", "The referenced section does not exist.");
    if (diagram.template === "number-line") {
      if (diagram.params.end <= diagram.params.start) issue(issues, `${p}.params.end`, "OUT_OF_RANGE", "End must exceed start.");
      else if ((diagram.params.end - diagram.params.start) / diagram.params.step > 18 + 1e-8)
        issue(issues, `${p}.params.step`, "TOO_MANY_TICKS", "Use 19 or fewer tick marks.");
    }
    diagram.primitives?.forEach((primitive, i) => {
      if (!validDiagramPrimitive(primitive)) issue(issues, `${p}.primitives[${i}]`, "INVALID_GEOMETRY",
        "Shape must be nondegenerate and fit completely within the diagram canvas.");
    });
  });
  if (note.doodleSpec) checkDoodle(note.doodleSpec, `${path}.doodleSpec`, issues);
}

function checkStickers(stickers: StickerItem[], path: string, issues: ValidationIssue[]): void {
  const ids = new Set<string>();
  stickers.forEach((sticker, index) => {
    const p = `${path}[${index}]`;
    if (ids.has(sticker.id)) issue(issues, `${p}.id`, "DUPLICATE_ID", "Each sticker must have a unique ID.");
    ids.add(sticker.id);
    if (sticker.type === "custom-doodle" && !sticker.variant && !sticker.doodle) {
      issue(issues, p, "DRAWING_REQUIRED", "A custom doodle sticker requires variant or doodle.");
    }
    if (sticker.doodle) checkDoodle(sticker.doodle, `${p}.doodle`, issues);
  });
}

function validate<T>(schema: Schema, input: unknown, path: string, semantics?: (value: T, issues: ValidationIssue[]) => void): ValidationResult<T> {
  const issues: ValidationIssue[] = [];
  check(schema, input, path, issues);
  if (issues.length === 0) semantics?.(input as T, issues);
  return issues.length ? { ok: false, issues } : { ok: true, value: input as T };
}

export function validatePublishRequest(input: unknown): ValidationResult<PublishRequest> {
  return validate<PublishRequest>(PUBLISH_REQUEST_SCHEMA, input, "", (value, issues) => {
    checkNote(value.note, "note", issues);
    checkStickers(value.stickers ?? [], "stickers", issues);
  });
}

/** New published snapshots are validated without any lossy AI-output normalization. */
export function validatePublishedContent(input: unknown): ValidationResult<PublishedContent> {
  // Older v1 snapshots lack this additive preference. Default only the new field.
  const compatible = isRecord(input) && isRecord(input.settings) && !Object.hasOwn(input.settings, "editorialTheme")
    ? { ...input, settings: { ...input.settings, editorialTheme: DEFAULT_EDITORIAL_THEME } } : input;
  return validate<PublishedContent>(publishedContentSchema, compatible, "", (value, issues) => {
    checkNote(value.note, "note", issues);
    checkStickers(value.stickers, "stickers", issues);
  });
}

export function validatePublishedNote(input: unknown): ValidationResult<NoteStructure> {
  return validate<NoteStructure>(noteSchema, input, "note", (value, issues) => checkNote(value, "note", issues));
}

export function validatePublishedStickers(input: unknown): ValidationResult<StickerItem[]> {
  return validate<StickerItem[]>(stickersSchema, input, "stickers", (value, issues) => checkStickers(value, "stickers", issues));
}

export function validatePublishAppearance(input: unknown): ValidationResult<Partial<Settings>> {
  return validate<Partial<Settings>>(appearanceSchema, input, "appearance");
}

function checkNativeEditorial(document: EditorialDocument, issues: ValidationIssue[]): void {
  if (!isEditorialDocument(document)) {
    issue(issues, "document", "INVALID_EDITORIAL_DOCUMENT", "Check block IDs, first hero, text/diagram budgets and native module constraints.");
    return;
  }
  if (!editorialTitle(document).trim()) issue(issues, "document.blocks[0].title", "REQUIRED", "The published hero must have a nonempty title.");
  document.blocks.forEach((block, index) => {
    const path = `document.blocks[${index}]`;
    if (block.type === "paragraph") checkRenderedHighlights(block.text, block.highlights ?? [], `${path}.highlights`, issues);
    else if (block.type === "columns") block.columns.forEach((column, columnIndex) => {
      column.forEach((leaf, leafIndex) => {
        if (leaf.type === "paragraph") checkRenderedHighlights(leaf.text, leaf.highlights ?? [], `${path}.columns[${columnIndex}][${leafIndex}].highlights`, issues);
      });
    });
  });
}

export function validateEditorialPublishRequest(input: unknown): ValidationResult<EditorialPublishRequest> {
  return validate<EditorialPublishRequest>(EDITORIAL_PUBLISH_REQUEST_SCHEMA, input, "", (value, issues) => {
    checkNativeEditorial(value.document, issues);
    checkStickers(value.stickers ?? [], "stickers", issues);
    if (value.doodleSpec) checkDoodle(value.doodleSpec, "doodleSpec", issues);
  });
}

export function validateEditorialPublishedContent(input: unknown): ValidationResult<EditorialPublishedContent> {
  return validate<EditorialPublishedContent>(editorialSnapshotSchema, input, "", (value, issues) => {
    checkNativeEditorial(value.document, issues);
    checkStickers(value.stickers, "stickers", issues);
    if (value.doodleSpec) checkDoodle(value.doodleSpec, "doodleSpec", issues);
  });
}
