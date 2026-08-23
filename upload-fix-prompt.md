Fix image upload on /submit. It currently fails with "Body exceeded 1 MB limit"
because files are posted through a Server Action.

Do not fix this by raising `serverActions.bodySizeLimit`. That only moves the
wall — Vercel enforces a ~4.5 MB request cap in production, so it would work
locally and fail on deploy. Uploads must not pass through the Next.js server.

## 1. Resize in the browser before upload

Add `src/lib/images/prepare.ts`.

Phone photos are ~4000×3000 and 3–5 MB each. The grading model doesn't benefit
from that resolution, and every byte is paid for three times: upload, then
base64 (which inflates 33%), then the POST to the grading API.

```ts
export async function prepareImage(file: File): Promise<File>
```

- Draw to a canvas, scale so the longest edge is at most 2000px, never upscale
- Export JPEG at quality 0.85
- Preserve EXIF orientation — `createImageBitmap(file, { imageOrientation: "from-image" })`
  handles this; without it iPhone portrait shots arrive rotated and the grading
  model reads the wrong edges as top and bottom
- Return the original if it's already under 2000px and below 1 MB
- Typical result: 3.5 MB → ~350 KB with no visible loss at grading detail

Show original → compressed size per file in the dropzone so it's obvious this ran.

## 2. Upload straight to Supabase Storage

Files go browser → Supabase, never touching a Server Action.

Add a route `src/app/api/upload-url/route.ts`:

- Accepts `{ fileName, contentType }`
- Server-side, using the service role client, calls
  `storage.from("dq-cards").createSignedUploadUrl(path)`
- Path shape: `${submissionId}/${index}-${crypto.randomUUID()}.jpg`
- Returns `{ signedUrl, path, token }`
- Reject content types outside image/jpeg, image/png, image/webp

Client flow on /submit:

1. `prepareImage()` each file
2. Request a signed upload URL per file
3. `supabase.storage.from("dq-cards").uploadToSignedUrl(path, token, file)`
4. Collect the returned paths
5. Only then call the existing Server Action with `{ redditUrl, note, imagePaths }` —
   strings only, so the body stays a few hundred bytes

Show per-file progress. Uploads should run concurrently, capped at 3 at a time.

The bucket stays private. Never call `getPublicUrl`. Display continues to use
short-lived signed download URLs as it already does.

## 3. Handle a failed submit

Images now land in storage before the row exists. If the user abandons the page
after uploading, those objects are orphaned.

Write to `dq_submissions` with `status = 'new'` immediately on first successful
upload, then update it as the rest complete. A partial row is easy to spot and
delete; an orphaned object in a bucket is not.

## 4. Front and back selection — the actual bug behind the bug

Positional assignment ("first image is front, second is back") is wrong in
practice. A real upload just now was nine photos where the first two were corner
close-ups and the full front and back were 8th and 4th. That silently sends two
close-ups to the grading API and produces a confident, meaningless grade.

Replace positional assignment with explicit selection:

- Each thumbnail gets a control to mark it **Front** or **Back**
- Exactly one of each may be selected; selecting a new one clears the old
- Submit is disabled until both are chosen, with the reason shown
- Only those two are sent to the grading API; the rest are stored and displayed
  on the review page as context but not graded
- Persist which paths were chosen — add `front_path text` and `back_path text`
  to `dq_submissions` via a new migration, rather than relying on array order

Default the selection to the first two images so the common case stays fast, but
make it visibly overridable rather than invisible and assumed.

## Verify

- `npm run build`, `npm run lint`, `npm test` all pass
- Uploading nine 4 MB photos succeeds
- A portrait iPhone photo appears upright on the review page
- Submit is blocked until front and back are both chosen
- No `getPublicUrl` anywhere; `dq-cards` still private
- Server Action payload contains no file data
