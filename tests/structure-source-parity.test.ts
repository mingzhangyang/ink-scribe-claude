import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeGeneratedNote } from "../shared/note.ts";
import { STYLES } from "../shared/options.ts";
import { structureText } from "../src/api.ts";
import { validateStructureRequest } from "../worker/routes/structure.ts";

const request = { text: "Count: 12\nRate: 90%", template: "general", language: "en", style: "editorial" } as const;
const metrics = { content: request.text, presentation: "metrics", highlights: [] };
const quote = { content: "Keep the source.", presentation: "quote", highlights: [] };
const note = { title: "Report", cues: [], summary: "", sections: [metrics, quote] };
const meta = { requestId: "source-parity", model: "test", latencyMs: 1, attempts: 1, warnings: [] };

// Exercise the Worker request validator and its real generation normalizer,
// then replay the response through the client gate with the unmodified input.
describe("generation source normalization parity", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(STYLES)("accepts cleaned metrics and quotes in %s", async style => {
    const text = "  **Coun\u200Bt:** **12**\r\nRate: <strong>90%</strong>\u2028<em>Keep the\uFEFF source.</em>";
    const original = { ...request, text, style };
    const input = validateStructureRequest(original, 1000);
    expect(input.text).toBe("  **Count:** **12**\nRate: <strong>90%</strong>\n<em>Keep the source.</em>");
    const checked = normalizeGeneratedNote(note, input.text, input.style);
    expect(checked.ok).toBe(true);
    if (!checked.ok) throw new Error(checked.errors.join("; "));
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => Response.json({ note: checked.value, meta }));
    vi.stubGlobal("fetch", fetch);
    const response = await structureText(original);
    expect(response.note).toEqual(checked.value);
    expect(response.note.sections).toEqual([metrics, quote]);
    expect(JSON.parse(fetch.mock.calls[0][1]!.body as string).text).toBe(text);
  });

  it.each([
    { text: "Coun\u200Bt: 1<br>2\nRate: 90%", section: metrics },
    { text: "Coun\u200Bt: 1**2**\nRate: 90%", section: metrics },
    { text: "Coun\u200Bt: 1\u20282\nRate: 90%", section: metrics },
    { text: "Coun\u200Bt: 90%\nRate: 12", section: metrics },
    { text: "Keep the\u200B<br> source.", section: quote },
    { text: "Keep the\u200B\u2029 source.", section: quote },
  ])("rejects synthesized evidence from $text at both boundaries", async ({ text, section }) => {
    const original = { ...request, text };
    const input = validateStructureRequest(original, 1000);
    const invalid = { ...note, sections: [section] };
    expect(normalizeGeneratedNote(invalid, input.text, input.style).ok).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ note: invalid, meta })));
    await expect(structureText(original)).rejects.toMatchObject({ detail: { code: "AI_OUTPUT_INVALID" } });
  });
});
