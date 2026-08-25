"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { ImageDropzone, type ImageDropzoneState } from "@/components/ImageDropzone";
import { ensureSubmissionRow, finalizeSubmission } from "./actions";

const EMPTY_DROPZONE_STATE: ImageDropzoneState = {
  imagePaths: [],
  frontPath: null,
  backPath: null,
  isBusy: false,
};

const fieldClasses =
  "rounded-md border border-line bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none";

export default function SubmitPage() {
  // Generated once, up front — this is the Storage path prefix images
  // upload under from the very first drop, well before any
  // dq_submissions row exists.
  const [submissionId] = useState(() => crypto.randomUUID());

  const [redditUrl, setRedditUrl] = useState("");
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [cardName, setCardName] = useState("");
  const [setName, setSetName] = useState("");
  const [note, setNote] = useState("");
  const [dropzoneState, setDropzoneState] = useState<ImageDropzoneState>(EMPTY_DROPZONE_STATE);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Read at upload-completion time, not closed over — avoids acting on a
  // stale URL if the field changes mid-upload.
  const redditUrlRef = useRef("");

  const handleFirstUpload = useCallback(async () => {
    try {
      await ensureSubmissionRow(submissionId, redditUrlRef.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start the submission.");
    }
  }, [submissionId]);

  const handleDropzoneStateChange = useCallback((state: ImageDropzoneState) => {
    setDropzoneState(state);
  }, []);

  const needsFrontBack = !dropzoneState.frontPath || !dropzoneState.backPath;
  const canSubmit = !isPending && !dropzoneState.isBusy && !needsFrontBack && redditUrl.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const formData = new FormData();
    formData.set("id", submissionId);
    formData.set("reddit_url", redditUrl);
    formData.set("title", title);
    formData.set("author", author);
    formData.set("card_name", cardName);
    formData.set("set_name", setName);
    formData.set("note", note);
    formData.set("front_path", dropzoneState.frontPath ?? "");
    formData.set("back_path", dropzoneState.backPath ?? "");
    for (const path of dropzoneState.imagePaths) {
      formData.append("image_paths", path);
    }

    startTransition(async () => {
      try {
        await finalizeSubmission(formData);
      } catch (err) {
        // NEXT_REDIRECT throws internally on success — only surface real
        // failures to the founder.
        if (err instanceof Error && err.message !== "NEXT_REDIRECT") {
          setError(err.message);
        }
      }
    });
  };

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold">New submission</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Paste a link to a post you found on r/PokeGrading yourself, drop in the card images, and
          add anything worth noting. Nothing here talks to Reddit — you found this post by browsing
          normally.
        </p>
      </div>

      {/* Bottom padding reserves room for the pinned action bar on small
          screens so the last field is never hidden behind it. */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 pb-24 sm:pb-0">
        <label className="flex flex-col gap-1 text-sm font-medium text-ink">
          Reddit post URL
          <input
            type="url"
            required
            value={redditUrl}
            onChange={(e) => {
              setRedditUrl(e.target.value);
              redditUrlRef.current = e.target.value;
            }}
            placeholder="https://www.reddit.com/r/PokeGrading/comments/..."
            className={fieldClasses}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium text-ink">
          Post title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={fieldClasses}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium text-ink">
          Author (u/...)
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className={fieldClasses}
          />
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Card name (optional)
            <input
              type="text"
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
              placeholder="Charizard"
              className={fieldClasses}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Set name (optional)
            <input
              type="text"
              value={setName}
              onChange={(e) => setSetName(e.target.value)}
              placeholder="Base Set"
              className={fieldClasses}
            />
          </label>
        </div>

        <div className="flex flex-col gap-1 text-sm font-medium text-ink">
          Card images
          <ImageDropzone
            submissionId={submissionId}
            onFirstUpload={handleFirstUpload}
            onStateChange={handleDropzoneStateChange}
            disabled={isPending || !redditUrl.trim()}
            disabledReason={!redditUrl.trim() ? "Enter the Reddit URL first." : undefined}
          />
          <p className="text-xs font-normal text-ink-muted">
            Images are resized and uploaded as soon as you add them. Add as many as you want, then
            mark which one is Front and which is Back — only those two go to the grading model; the
            rest are kept as context.
          </p>
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium text-ink">
          Note (optional)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Anything the grading model or draft should know"
            className={fieldClasses}
          />
        </label>

        {error && <p className="text-sm text-danger">{error}</p>}
        {!error && needsFrontBack && dropzoneState.imagePaths.length > 0 && (
          <p className="text-xs text-grade-fair">Choose a front and back image before submitting.</p>
        )}
        {!error && dropzoneState.isBusy && (
          <p className="text-xs text-ink-muted">Images are still uploading…</p>
        )}

        {/* Pinned to the bottom on small screens, within thumb reach —
            static and inline once there's room for it beside the form. */}
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface p-4 sm:static sm:z-auto sm:border-0 sm:bg-transparent sm:p-0">
          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full rounded-md bg-accent px-5 py-3 text-sm font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40 sm:w-auto"
          >
            {isPending ? "Saving…" : "Save submission"}
          </button>
        </div>
      </form>
    </div>
  );
}
