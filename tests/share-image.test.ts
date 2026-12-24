import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchesSnapshot, saveImage } from "../src/export/shareImage.ts";

const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) Version/18.6 Mobile/15E148 Safari/604.1", platform: "iPhone", maxTouchPoints: 5 };
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.6 Safari/605.1.15";
const IPAD = { userAgent: MAC_UA, platform: "MacIntel", maxTouchPoints: 5 };
const MAC = { userAgent: MAC_UA, platform: "MacIntel", maxTouchPoints: 0 };
const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile Safari/537.36", platform: "Linux armv81", maxTouchPoints: 5 };

const file = new File(["image"], "note.png", { type: "image/png" });
const share = vi.fn<(data: ShareData) => Promise<void>>();
const canShare = vi.fn<(data: ShareData) => boolean>();
let downloads: string[];

function useDevice(device: typeof IPHONE, extra: object = { share, canShare }) {
  vi.stubGlobal("navigator", { ...device, ...extra });
}

beforeEach(() => {
  vi.useFakeTimers();
  downloads = [];
  share.mockReset().mockResolvedValue(undefined);
  canShare.mockReset().mockReturnValue(true);
  vi.stubGlobal("document", {
    body: { appendChild: () => undefined },
    createElement: () => {
      const link = { href: "", download: "", click: () => downloads.push(link.download), remove: () => undefined };
      return link;
    },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("saveImage", () => {
  it.each([["iPhone", IPHONE], ["iPad reporting itself as a Mac", IPAD]])("hands only the image file to the share sheet on %s", async (_name, device) => {
    useDevice(device);
    await expect(saveImage(file, false)).resolves.toBe("shared");
    expect(share.mock.calls).toEqual([[{ files: [file] }]]);
    expect(downloads).toEqual([]);
  });

  it.each([["Android", ANDROID], ["a Mac", MAC]])("keeps the plain download on %s", async (_name, device) => {
    useDevice(device);
    await expect(saveImage(file, false)).resolves.toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(downloads).toEqual(["note.png"]);
  });

  it("downloads when iOS cannot share files", async () => {
    canShare.mockReturnValue(false);
    useDevice(IPHONE);
    await expect(saveImage(file, false)).resolves.toBe("downloaded");
    useDevice(IPHONE, { share });
    await expect(saveImage(file, false)).resolves.toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(downloads).toHaveLength(2);
  });

  it("does not download after the visitor dismisses the sheet", async () => {
    useDevice(IPHONE);
    share.mockRejectedValue(new DOMException("Dismissed", "AbortError"));
    await expect(saveImage(file, false)).resolves.toBe("cancelled");
    await expect(saveImage(file, true)).resolves.toBe("cancelled");
    expect(downloads).toEqual([]);
  });

  it("asks for another tap once, then downloads", async () => {
    useDevice(IPHONE);
    share.mockRejectedValue(new DOMException("No tap", "NotAllowedError"));
    await expect(saveImage(file, false)).resolves.toBe("needs-tap");
    expect(downloads).toEqual([]);
    await expect(saveImage(file, true)).resolves.toBe("downloaded");
    expect(downloads).toEqual(["note.png"]);
  });

  it("downloads after any other share error", async () => {
    useDevice(IPHONE);
    share.mockRejectedValue(new TypeError("Broken"));
    await expect(saveImage(file, false)).resolves.toBe("downloaded");
    expect(downloads).toEqual(["note.png"]);
  });

  it("opens the sheet synchronously, within the tap", () => {
    useDevice(IPHONE);
    void saveImage(file, true);
    expect(share).toHaveBeenCalledTimes(1);
  });
});

it("reuses an image only while every input is identical", () => {
  const note = {};
  expect(matchesSnapshot([note, "png", 2], [note, "png", 2])).toBe(true);
  expect(matchesSnapshot([note, "png", 2], [{}, "png", 2])).toBe(false);
  expect(matchesSnapshot([note, "png", 2], [note, "jpeg", 2])).toBe(false);
  expect(matchesSnapshot([note, "png", 2], [note, "png", 3])).toBe(false);
});
