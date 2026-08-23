/**
 * Browser-only image preparation, run before a card photo ever leaves the
 * device. Phone photos are commonly ~4000x3000 and 3-5 MB; the grading
 * model doesn't benefit from that resolution, and every byte gets paid
 * for three times downstream — the upload itself, base64 encoding (+33%)
 * when /api/analyze forwards it to the grading API, and the POST to that
 * API. Shrinking here is the only place it's free.
 *
 * Hard invariant: prepareImage() must never hang. It either resolves
 * (with the resized file, or the original as a fallback) or rejects,
 * always within TOTAL_TIMEOUT_MS. A previous version wrapped
 * `canvas.toBlob()` in a bare `new Promise` with no timeout — if the
 * callback never fired (which happens), the promise never settled, no
 * error was ever thrown, and the caller sat on "preparing" forever with
 * nothing in the console. Every stage below is timeout-wrapped for
 * exactly that reason.
 */

const MAX_DIMENSION = 2000;
const JPEG_QUALITY = 0.85;
/** Below this size (and dimension), re-encoding wouldn't help — skip it. */
const SKIP_THRESHOLD_BYTES = 1024 * 1024;
/** Budget for one decode/encode stage before moving to the next fallback. */
const STAGE_TIMEOUT_MS = 8000;
/** Hard ceiling for the whole pipeline, across every fallback attempt. */
const TOTAL_TIMEOUT_MS = 30000;
/**
 * If every resize path fails AND the original is bigger than this,
 * refuse rather than upload — two 12 MB originals becomes ~32 MB of
 * base64 on the way to the grading API.
 */
const MAX_UNRESIZED_UPLOAD_BYTES = 10 * 1024 * 1024;

const HEIC_EXTENSION_RE = /\.hei[cf]$/i;
const HEIC_MIME_TYPES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

function isHeic(file: File): boolean {
  return HEIC_EXTENSION_RE.test(file.name) || HEIC_MIME_TYPES.has(file.type.toLowerCase());
}

/**
 * Races `promise` against a timer; rejects with a labeled error if the
 * timer wins. Exported so callers with their own hang-risk stages (e.g.
 * ImageDropzone's upload step) can apply the same bounded-time
 * guarantee instead of a bespoke copy.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });
}

export interface PrepareResult {
  file: File;
  /** True if what's being uploaded is the original, unresized file. */
  usedOriginal: boolean;
  /**
   * True only when resizing was attempted and every fallback failed —
   * i.e. usedOriginal is a degradation, not an intentional skip because
   * the file was already small. Surfaced in the UI so a silent
   * regression to full-size uploads is visible.
   */
  resizeFailed: boolean;
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeViaImageBitmap(file: File, withOrientation: boolean): Promise<Decoded> {
  const bitmap = await withTimeout(
    createImageBitmap(file, withOrientation ? { imageOrientation: "from-image" } : undefined),
    STAGE_TIMEOUT_MS,
    withOrientation ? "createImageBitmap (EXIF-aware)" : "createImageBitmap (default)"
  );
  return {
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    cleanup: () => bitmap.close(),
  };
}

/**
 * Last-resort decode via <img> + object URL, for browsers where
 * createImageBitmap is missing, rejects, or hangs. Note: unlike
 * createImageBitmap with imageOrientation: "from-image", drawing an
 * <img> onto a canvas doesn't reliably re-apply EXIF rotation across all
 * browsers — acceptable here because this only runs after both
 * createImageBitmap attempts have already failed, and an upright-ish
 * upload beats no upload.
 */
async function decodeViaImageElement(file: File): Promise<Decoded> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("<img> element failed to load the file"));
        img.src = url;
      }),
      STAGE_TIMEOUT_MS,
      "<img> element decode"
    );
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function encodeToJpeg(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const longestEdge = Math.max(width, height);
  const scale = Math.min(1, MAX_DIMENSION / longestEdge);
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  // Prefer OffscreenCanvas.convertToBlob() — it returns a real promise.
  // canvas.toBlob() below is the fallback for browsers without it, and
  // is exactly the API that hung silently before this rewrite.
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable (OffscreenCanvas)");
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
    return withTimeout(
      canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY }),
      STAGE_TIMEOUT_MS,
      "convertToBlob"
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  return withTimeout(
    new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("canvas.toBlob returned null"))),
        "image/jpeg",
        JPEG_QUALITY
      );
    }),
    STAGE_TIMEOUT_MS,
    "canvas.toBlob"
  );
}

function toJpegFile(file: File, blob: Blob): File {
  const baseName = file.name.replace(/\.[^./\\]+$/, "");
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}

const DECODE_STRATEGIES: Array<{
  label: string;
  decode: (file: File) => Promise<Decoded>;
}> = [
  { label: "createImageBitmap (EXIF-aware)", decode: (f) => decodeViaImageBitmap(f, true) },
  { label: "createImageBitmap (default)", decode: (f) => decodeViaImageBitmap(f, false) },
  { label: "<img> element", decode: decodeViaImageElement },
];

async function prepareImageInner(file: File): Promise<PrepareResult> {
  for (const strategy of DECODE_STRATEGIES) {
    let decoded: Decoded | null = null;
    try {
      decoded = await strategy.decode(file);

      const longestEdge = Math.max(decoded.width, decoded.height);
      const alreadySmallEnough = longestEdge <= MAX_DIMENSION && file.size <= SKIP_THRESHOLD_BYTES;
      if (alreadySmallEnough) {
        return { file, usedOriginal: true, resizeFailed: false };
      }

      const blob = await encodeToJpeg(decoded.source, decoded.width, decoded.height);
      return { file: toJpegFile(file, blob), usedOriginal: false, resizeFailed: false };
    } catch (err) {
      console.error(`[prepareImage] ${strategy.label} failed for "${file.name}":`, err);
      // Fall through to the next strategy.
    } finally {
      decoded?.cleanup();
    }
  }

  // Every resize path failed. Upload the original unmodified — strictly
  // better than getting stuck, unless it's big enough that skipping the
  // resize would blow up the grading API's base64 payload.
  if (file.size > MAX_UNRESIZED_UPLOAD_BYTES) {
    throw new Error(
      `${file.name} (${formatBytes(file.size)}) couldn't be resized in this browser and is too ` +
        `large to upload unresized. Try a different browser, or resize/re-export it manually.`
    );
  }

  console.error(
    `[prepareImage] every resize strategy failed for "${file.name}" — uploading the original unmodified.`
  );
  return { file, usedOriginal: true, resizeFailed: true };
}

/**
 * Resizes and re-compresses an image file for upload. Scales so the
 * longest edge is at most 2000px (never upscales), re-encodes as JPEG at
 * quality 0.85, and returns the original file untouched if it's already
 * small enough on both axes.
 *
 * Tries, in order, stopping at the first that works: createImageBitmap
 * with EXIF-aware orientation, createImageBitmap without it, then a
 * plain <img> element. If all three fail, falls back to uploading the
 * original file unresized (refusing only if it's over 10 MB). The whole
 * call is bounded by TOTAL_TIMEOUT_MS regardless of how far the
 * fallback chain gets — it always resolves or rejects, never hangs.
 *
 * HEIC files (iPhone's default format) are rejected immediately with a
 * message naming the file — Chrome can't decode HEIC, so silently
 * trying and hanging/failing deep in the fallback chain would be far
 * more confusing than refusing up front. The dq-cards bucket only
 * accepts jpeg/png/webp anyway; this just turns that into an actionable
 * message instead of a storage error two steps later.
 */
export async function prepareImage(file: File): Promise<PrepareResult> {
  if (isHeic(file)) {
    throw new Error(
      `"${file.name}" is a HEIC photo — this browser can't process HEIC. Export it as JPEG ` +
        `(iPhone: Settings → Camera → Formats → "Most Compatible", or re-share it as JPEG) and try again.`
    );
  }

  if (!file.type.startsWith("image/")) {
    return { file, usedOriginal: true, resizeFailed: false };
  }

  return withTimeout(prepareImageInner(file), TOTAL_TIMEOUT_MS, `Preparing "${file.name}"`);
}

/** Formats a byte count for display, e.g. "3.5 MB", "350 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unitIndex]}`;
}
