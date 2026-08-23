/**
 * Browser-only image preparation, run before a card photo ever leaves the
 * device. Phone photos are commonly ~4000x3000 and 3-5 MB; the grading
 * model doesn't benefit from that resolution, and every byte gets paid
 * for three times downstream — the upload itself, base64 encoding (+33%)
 * when /api/analyze forwards it to the grading API, and the POST to that
 * API. Shrinking here is the only place it's free.
 */

const MAX_DIMENSION = 2000;
const JPEG_QUALITY = 0.85;
/** Below this size (and dimension), re-encoding wouldn't help — skip it. */
const SKIP_THRESHOLD_BYTES = 1024 * 1024;

/**
 * Resizes and re-compresses an image file for upload. Scales so the
 * longest edge is at most 2000px (never upscales), re-encodes as JPEG at
 * quality 0.85, and returns the original file untouched if it's already
 * small enough on both axes.
 *
 * Uses `createImageBitmap(file, { imageOrientation: "from-image" })`,
 * which bakes EXIF orientation into the decoded bitmap. Skipping that
 * option is the classic bug here — iPhone portrait shots are stored
 * landscape with an EXIF rotation flag, and canvas drawing ignores EXIF
 * entirely, so without it every portrait photo comes out sideways and
 * the grading model reads the wrong edges as top and bottom.
 */
export async function prepareImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Some formats a browser can't decode (e.g. HEIC without codec
    // support) throw here. Fall back to the original rather than
    // blocking the upload — /api/upload-url still validates content type
    // before accepting it.
    return file;
  }

  try {
    const { width, height } = bitmap;
    const longestEdge = Math.max(width, height);
    const alreadySmallEnough = longestEdge <= MAX_DIMENSION;
    const alreadySmallFile = file.size <= SKIP_THRESHOLD_BYTES;

    if (alreadySmallEnough && alreadySmallFile) {
      return file;
    }

    const scale = Math.min(1, MAX_DIMENSION / longestEdge);
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
    );
    if (!blob) return file;

    const baseName = file.name.replace(/\.[^./\\]+$/, "");
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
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
