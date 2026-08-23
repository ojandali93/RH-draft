"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatBytes, prepareImage, withTimeout } from "@/lib/images/prepare";

export interface ImageDropzoneState {
  /** Every successfully uploaded image, in the order they were added. */
  imagePaths: string[];
  frontPath: string | null;
  backPath: string | null;
  /** True while anything is still being prepared, queued, or uploading. */
  isBusy: boolean;
}

interface ImageDropzoneProps {
  /** Storage-path prefix for this submission — generated before any row exists. */
  submissionId: string;
  /** Called exactly once, the moment the first image finishes uploading. */
  onFirstUpload: () => void | Promise<void>;
  onStateChange: (state: ImageDropzoneState) => void;
  disabled?: boolean;
  /** Shown next to the dropzone while disabled, e.g. "Enter the Reddit URL first." */
  disabledReason?: string;
}

type ItemStatus = "preparing" | "queued" | "uploading" | "done" | "error";

interface ImageItem {
  id: string;
  /** Kept so Retry can redo the whole pipeline without re-picking the file. */
  originalFile: File;
  previewUrl: string;
  originalSize: number;
  preparedSize: number | null;
  status: ItemStatus;
  path: string | null;
  error: string | null;
  preparedFile: File | null;
  /** True if resizing was attempted and failed, and the original was uploaded instead. */
  resizeFailed: boolean;
}

const MAX_CONCURRENT_UPLOADS = 3;
/** Every per-file stage is bounded — nothing may sit "in progress" forever. */
const UPLOAD_TIMEOUT_MS = 30000;

const STATUS_LABEL: Record<ItemStatus, string> = {
  preparing: "Preparing…",
  queued: "Queued…",
  uploading: "Uploading…",
  done: "Done",
  error: "Error",
};

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i;

/**
 * Loose enough to catch HEIC and other images the browser reports with
 * an empty or unrecognized `type` (common on drag-and-drop from mobile
 * file pickers) — so they still show up as a thumbnail with a clear
 * error, rather than silently vanishing at the filter step.
 */
function looksLikeImage(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return IMAGE_EXTENSION_RE.test(file.name);
}

/**
 * Drop target + picker for card images. Owns the whole client-side
 * pipeline: resize/compress (lib/images/prepare.ts), request a signed
 * upload URL (/api/upload-url), then PUT straight to Supabase Storage —
 * file bytes never pass through a Server Action or this app's own
 * server. Also owns explicit front/back selection, since positional
 * "first two images" assignment was the actual bug: a real upload was
 * nine photos where the true front/back were 8th and 4th.
 *
 * Invariant: no file may sit in a pending state indefinitely. Every item
 * reaches "done" or "error" within a bounded time — prepareImage() has
 * its own internal timeout, uploads are wrapped in one here, and each
 * file's pipeline runs independently so one stuck file can never block
 * the others (see addFiles: it fires each file's pipeline without
 * awaiting the previous one).
 */
export function ImageDropzone({
  submissionId,
  onFirstUpload,
  onStateChange,
  disabled,
  disabledReason,
}: ImageDropzoneProps) {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [frontId, setFrontId] = useState<string | null>(null);
  const [backId, setBackId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const supabaseRef = useRef(createClient());
  const itemsRef = useRef<ImageItem[]>([]);
  const uploadQueueRef = useRef<string[]>([]);
  const activeUploadsRef = useRef(0);
  const nextIndexRef = useRef(0);
  const firstUploadFiredRef = useRef(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Revoke object URLs on unmount so we don't leak them for the life of
  // the tab.
  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) URL.revokeObjectURL(item.previewUrl);
    };
  }, []);

  async function uploadItemInner(id: string, preparedFile: File) {
    const index = nextIndexRef.current++;
    const res = await fetch("/api/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ submissionId, index, contentType: preparedFile.type }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? "Failed to get an upload URL.");
    }
    const { path, token } = (await res.json()) as { path: string; token: string };

    const { error: uploadError } = await supabaseRef.current.storage
      .from("dq-cards")
      .uploadToSignedUrl(path, token, preparedFile);
    if (uploadError) throw new Error(uploadError.message);

    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: "done", path } : it)));

    if (!firstUploadFiredRef.current) {
      firstUploadFiredRef.current = true;
      await onFirstUpload();
    }
  }

  async function uploadItem(id: string) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: "uploading" } : it)));

    const item = itemsRef.current.find((it) => it.id === id);
    if (!item?.preparedFile) return;

    try {
      await withTimeout(
        uploadItemInner(id, item.preparedFile),
        UPLOAD_TIMEOUT_MS,
        `Uploading "${item.originalFile.name}"`
      );
    } catch (err) {
      console.error(`[ImageDropzone] upload failed for "${item.originalFile.name}":`, err);
      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? {
                ...it,
                status: "error",
                error: err instanceof Error ? err.message : "Upload failed.",
              }
            : it
        )
      );
    }
  }

  function pumpQueue() {
    while (
      activeUploadsRef.current < MAX_CONCURRENT_UPLOADS &&
      uploadQueueRef.current.length > 0
    ) {
      const id = uploadQueueRef.current.shift();
      if (!id) break;
      activeUploadsRef.current += 1;
      // .finally() guarantees the concurrency slot is released even if
      // uploadItem's own try/catch somehow doesn't run (it always
      // should, but this is the backstop) — one stuck file must never
      // permanently block the other two upload slots.
      void uploadItem(id).finally(() => {
        activeUploadsRef.current -= 1;
        pumpQueue();
      });
    }
  }

  async function prepareAndEnqueue(id: string, file: File) {
    try {
      const result = await prepareImage(file);
      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? {
                ...it,
                preparedFile: result.file,
                preparedSize: result.file.size,
                resizeFailed: result.resizeFailed,
                status: "queued",
              }
            : it
        )
      );
      uploadQueueRef.current.push(id);
      pumpQueue();
    } catch (err) {
      // prepareImage() is timeout-bounded internally, so this always
      // fires within TOTAL_TIMEOUT_MS — it never hangs silently.
      console.error(`[ImageDropzone] failed to prepare "${file.name}":`, err);
      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? {
                ...it,
                status: "error",
                error: err instanceof Error ? err.message : "Failed to prepare image.",
              }
            : it
        )
      );
    }
  }

  async function addFiles(incoming: FileList | null) {
    if (!incoming) return;
    const files = Array.from(incoming).filter(looksLikeImage);
    if (files.length === 0) return;

    const newItems: ImageItem[] = files.map((f) => ({
      id: crypto.randomUUID(),
      originalFile: f,
      previewUrl: URL.createObjectURL(f),
      originalSize: f.size,
      preparedSize: null,
      status: "preparing",
      path: null,
      error: null,
      preparedFile: null,
      resizeFailed: false,
    }));
    setItems((prev) => [...prev, ...newItems]);

    // Fire each file's pipeline independently — deliberately not
    // awaited in sequence. A slow or stuck file must never hold up the
    // ones after it; this is what let one bad photo hang the whole drop
    // before.
    for (const item of newItems) {
      void prepareAndEnqueue(item.id, item.originalFile);
    }
  }

  const retry = (id: string) => {
    const item = itemsRef.current.find((it) => it.id === id);
    if (!item) return;

    if (item.preparedFile) {
      // Failed during upload — the prepared file is still good, just
      // re-enter the upload queue rather than re-compressing.
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, status: "queued", error: null } : it))
      );
      uploadQueueRef.current.push(id);
      pumpQueue();
    } else {
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, status: "preparing", error: null } : it))
      );
      void prepareAndEnqueue(id, item.originalFile);
    }
  };

  const removeAt = (id: string) => {
    setItems((prev) => {
      const item = prev.find((it) => it.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((it) => it.id !== id);
    });
    setFrontId((prev) => (prev === id ? null : prev));
    setBackId((prev) => (prev === id ? null : prev));
  };

  const setFront = (id: string) => {
    setFrontId(id);
    setBackId((prev) => (prev === id ? null : prev));
  };
  const setBack = (id: string) => {
    setBackId(id);
    setFrontId((prev) => (prev === id ? null : prev));
  };

  // Effective front/back: an explicit pick if it's still valid, else the
  // first two uploaded images in add order — visible and overridable
  // rather than invisible and assumed.
  const doneItems = items.filter((it): it is ImageItem & { path: string } =>
    it.status === "done" && it.path !== null
  );
  const effectiveFrontId =
    frontId && doneItems.some((it) => it.id === frontId) ? frontId : doneItems[0]?.id ?? null;
  const effectiveBackId =
    backId && doneItems.some((it) => it.id === backId) && backId !== effectiveFrontId
      ? backId
      : doneItems.find((it) => it.id !== effectiveFrontId)?.id ?? null;

  useEffect(() => {
    const isBusy = items.some(
      (it) => it.status === "preparing" || it.status === "queued" || it.status === "uploading"
    );
    onStateChange({
      imagePaths: doneItems.map((it) => it.path),
      frontPath: doneItems.find((it) => it.id === effectiveFrontId)?.path ?? null,
      backPath: doneItems.find((it) => it.id === effectiveBackId)?.path ?? null,
      isBusy,
    });
    // Only re-run when the underlying image state actually changes —
    // onStateChange/onFirstUpload are re-created every render by the
    // caller and aren't meant to retrigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, effectiveFrontId, effectiveBackId]);

  const isDisabled = Boolean(disabled);

  return (
    <div className="flex flex-col gap-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isDisabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!isDisabled && (e.key === "Enter" || e.key === " ")) inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDisabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!isDisabled) void addFiles(e.dataTransfer.files);
        }}
        className={`flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
          isDragging
            ? "border-neutral-900 bg-neutral-50"
            : "border-neutral-300 hover:border-neutral-400"
        } ${isDisabled ? "pointer-events-none opacity-50" : ""}`}
      >
        <p className="text-sm font-medium text-neutral-700">
          Drop card images here, or click to choose files
        </p>
        <p className="text-xs text-neutral-500">
          Any order — pick Front and Back below once they&rsquo;re uploaded
        </p>
        <input
          ref={inputRef}
          type="file"
          // HEIC is intentionally selectable — prepareImage() rejects it
          // immediately with a clear, named error instead of it just
          // being invisible in the OS file dialog.
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          multiple
          className="hidden"
          disabled={isDisabled}
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {isDisabled && disabledReason && (
        <p className="text-xs text-amber-600">{disabledReason}</p>
      )}

      {items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((item) => {
            const isFront = item.id === effectiveFrontId;
            const isBack = item.id === effectiveBackId;
            return (
              <li
                key={item.id}
                className={`flex flex-col gap-1.5 rounded-md border p-2 ${
                  isFront || isBack ? "border-neutral-900" : "border-neutral-200"
                }`}
              >
                <div className="group relative aspect-square overflow-hidden rounded-md bg-neutral-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.previewUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                  {(isFront || isBack) && (
                    <span className="absolute left-1 top-1 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                      {isFront ? "Front" : "Back"}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeAt(item.id)}
                    className="absolute right-1 top-1 hidden rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white group-hover:block"
                  >
                    Remove
                  </button>
                </div>

                <div className="text-[11px] text-neutral-500">
                  {item.preparedSize !== null ? (
                    <span>
                      {formatBytes(item.originalSize)}
                      {item.preparedSize !== item.originalSize && (
                        <> → {formatBytes(item.preparedSize)}</>
                      )}
                    </span>
                  ) : (
                    <span>{formatBytes(item.originalSize)}</span>
                  )}
                </div>
                {item.resizeFailed && (
                  <div className="text-[11px] text-amber-600">
                    Resize failed — uploaded at full size
                  </div>
                )}
                <div
                  className={`text-[11px] ${
                    item.status === "error" ? "text-rose-600" : "text-neutral-400"
                  }`}
                >
                  {item.status === "error" && item.error ? item.error : STATUS_LABEL[item.status]}
                </div>
                {item.status === "error" && (
                  <button
                    type="button"
                    onClick={() => retry(item.id)}
                    className="self-start rounded border border-rose-300 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                  >
                    Retry
                  </button>
                )}

                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setFront(item.id)}
                    disabled={item.status !== "done"}
                    className={`flex-1 rounded border px-1.5 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
                      isFront
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-neutral-300 text-neutral-600 hover:bg-neutral-50"
                    }`}
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    onClick={() => setBack(item.id)}
                    disabled={item.status !== "done"}
                    className={`flex-1 rounded border px-1.5 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
                      isBack
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-neutral-300 text-neutral-600 hover:bg-neutral-50"
                    }`}
                  >
                    Back
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
