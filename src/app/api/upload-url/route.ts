import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";

const EXT_BY_CONTENT_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * POST /api/upload-url
 * Body: { submissionId: string, index: number, contentType: string }
 *
 * Mints a short-lived signed upload URL/token so the browser can PUT a
 * card image straight into the private `dq-cards` bucket, never through
 * this app's own server. A Server Action's body is capped (locally by
 * config, ~4.5 MB by Vercel in production regardless of config) — file
 * bytes must never be posted through one.
 *
 * The service role key that authorizes `createSignedUploadUrl` never
 * leaves this handler; the browser only ever sees the resulting token,
 * which is scoped to this one path.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const submissionId = body?.submissionId;
  const index = body?.index;
  const contentType = body?.contentType;

  if (typeof submissionId !== "string" || !submissionId) {
    return NextResponse.json(
      { error: "submissionId is required." },
      { status: 400 }
    );
  }

  const ext = typeof contentType === "string" ? EXT_BY_CONTENT_TYPE[contentType] : undefined;
  if (!ext) {
    return NextResponse.json(
      { error: "contentType must be image/jpeg, image/png, or image/webp." },
      { status: 400 }
    );
  }

  const safeIndex = typeof index === "number" && Number.isFinite(index) ? index : 0;
  const path = `${submissionId}/${safeIndex}-${crypto.randomUUID()}.${ext}`;

  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.storage
    .from("dq-cards")
    .createSignedUploadUrl(path);

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create an upload URL." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    signedUrl: data.signedUrl,
    path: data.path,
    token: data.token,
  });
}
