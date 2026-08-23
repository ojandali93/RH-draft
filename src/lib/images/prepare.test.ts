import { describe, expect, it } from "vitest";
import { formatBytes, prepareImage, withTimeout } from "./prepare";

/**
 * These tests run in Node (no canvas/createImageBitmap), so they cover
 * the parts of prepare.ts that don't require a real browser decode:
 * the timeout guarantee itself (the actual hang this file exists to
 * fix), and the HEIC/non-image short-circuits that run before any
 * decode is attempted. The canvas/createImageBitmap fallback chain is
 * exercised manually in-browser — see upload-hang-fix-prompt.md.
 */

describe("withTimeout", () => {
  it("resolves when the promise settles before the timeout", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1000, "test")).resolves.toBe("ok");
  });

  it("rejects with a labeled error when the promise never settles — the actual hang this fixes", async () => {
    const neverSettles = new Promise(() => {
      // Deliberately never resolves or rejects, e.g. a canvas.toBlob()
      // callback that never fires.
    });
    await expect(withTimeout(neverSettles, 20, "stuck stage")).rejects.toThrow(
      /stuck stage timed out after 20ms/
    );
  });

  it("propagates the original rejection reason when the promise rejects first", async () => {
    await expect(withTimeout(Promise.reject(new Error("boom")), 1000, "test")).rejects.toThrow(
      "boom"
    );
  });
});

describe("formatBytes", () => {
  it("formats bytes, kilobytes, and megabytes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(3_670_016)).toBe("3.5 MB");
  });
});

describe("prepareImage — pre-decode short-circuits", () => {
  it("rejects a .heic file immediately, naming the file, without attempting to decode", async () => {
    const file = new File([new Uint8Array(10)], "IMG_1234.heic", { type: "image/heic" });
    await expect(prepareImage(file)).rejects.toThrow(/IMG_1234\.heic/);
  });

  it("detects HEIC by extension even when the browser reports an empty MIME type", async () => {
    const file = new File([new Uint8Array(10)], "photo.HEIC", { type: "" });
    await expect(prepareImage(file)).rejects.toThrow(/HEIC/);
  });

  it("passes non-image files through untouched rather than attempting to decode them", async () => {
    const file = new File([new Uint8Array(10)], "notes.txt", { type: "text/plain" });
    const result = await prepareImage(file);
    expect(result).toEqual({ file, usedOriginal: true, resizeFailed: false });
  });
});
