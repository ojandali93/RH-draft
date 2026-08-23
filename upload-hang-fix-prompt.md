Fix a hang in the /submit image pipeline.

## Observed behaviour

Uploading a single photo sits on "uploading and optimizing" indefinitely — five
minutes with no change. Evidence from the browser:

- **No network request is made at all.** No `POST /api/upload-url`, no PUT to
  Supabase Storage. Only page assets appear in the Network tab.
- **No error is logged from our code.** The only console errors come from an
  unrelated browser extension content script.

So it fails inside `prepareImage()`, before any network call, and it is not
throwing — a promise is never settling. A rejection would have surfaced as an
unhandled rejection; silence means a hang.

## Root causes to handle

Fix all of these rather than picking one — they're all cheap, and the current
code can hang on any of them.

**1. `canvas.toBlob()` never invoking its callback.** If it's wrapped in
`new Promise` with no timeout, a callback that never fires hangs forever with no
error. This is the most likely culprit given the total silence. Prefer
`OffscreenCanvas.convertToBlob()` where available (it returns a real promise);
otherwise wrap `toBlob` with a timeout that rejects rather than hanging.

**2. HEIC input.** iPhones shoot HEIC by default. `createImageBitmap` cannot
decode HEIC in Chrome. Detect it *before* attempting decode — check the file
extension and MIME type — and fail fast with a message naming the file and
saying to export it as JPEG. Do not add a HEIC decoding library; the fix belongs
at the source, and a silent partial decode is worse than a clear refusal.

Note the bucket only permits image/jpeg, image/png and image/webp, so a HEIC
upload would be rejected downstream anyway. Catching it in the browser turns a
confusing storage error into an actionable one.

**3. `createImageBitmap` unsupported or hanging.** Wrap in a timeout. On failure,
fall back to `new Image()` + `URL.createObjectURL` + canvas draw. If that also
fails, fall back to uploading the original file unmodified — a large upload is
strictly better than no upload.

**4. Concurrency slot never released.** If the 3-at-a-time limiter releases its
slot only on success, one stuck file blocks everything behind it forever. Release
in a `finally`.

## Required invariant

**No file may ever sit in a pending state indefinitely.** Every file must reach
`uploaded` or `error` within a bounded time. Concretely:

- Wrap the entire per-file pipeline in a timeout (30s is generous)
- On timeout or any thrown error, set that file to an error state with a short
  human-readable reason, and a Retry control
- Never leave a spinner as the terminal state
- `console.error` the underlying error so the console shows something next time

## Degradation order

Try in order, and stop at the first that works:

1. `createImageBitmap` with `{ imageOrientation: "from-image" }` → canvas → blob
2. `createImageBitmap` without options → canvas → blob
3. `new Image()` + object URL → canvas → blob
4. Upload the original file unresized

Steps 1–3 are optimizations. Step 4 always works for a decodable image, so the
common failure mode should be "uploaded but larger than ideal", never "stuck".

If the file is over 10 MB and every resize path failed, error rather than
uploading — two 12 MB images become ~32 MB of base64 to the grading API.

## UI

The dropzone should show per-file state: `preparing` → `uploading` → `uploaded`,
or `error` with the reason. Include the before/after size on success, and note
when the original was uploaded because resizing failed, so a silent regression to
full-size uploads is visible rather than invisible.

## Verify

- A normal JPEG uploads and shows a size reduction
- A `.heic` file fails immediately with a clear message naming the file — not a
  spinner, not a 30-second wait
- Temporarily forcing `createImageBitmap` to reject still results in a successful
  upload via a fallback path
- Temporarily forcing every path to fail produces an error state with Retry
  within 30 seconds
- Uploading five files at once completes all five
- `npm run build`, `npm run lint`, `npm test` pass
