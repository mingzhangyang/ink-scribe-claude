import { afterEach, describe, expect, it, vi } from "vitest";
import { createJSONStorage } from "zustand/middleware";
import { browserStorage } from "../src/state/browserStorage.ts";

afterEach(() => vi.unstubAllGlobals());

describe("browser storage availability", () => {
  it("lets Zustand fall back to memory when a runtime exposes undefined storage", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", undefined);
    expect(createJSONStorage(browserStorage)).toBeUndefined();
  });

  it("uses available storage normally", () => {
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", storage);
    expect(browserStorage()).toBe(storage);
  });
});
