import type { RedditPost } from "./client";

/**
 * Extracts every card image URL from a Reddit post. Reddit exposes
 * images in five different shapes depending on how the post was made;
 * handling only the "obvious" one (post_hint === "image") silently
 * drops most real-world input, since galleries and crossposts are
 * extremely common on r/PokeGrading.
 *
 * This module does no network I/O. It operates on posts already fetched
 * via lib/reddit/client.ts (or, in tests, on inline fixtures), so
 * raw_json=1 has already been applied upstream and URLs here are
 * expected to be properly unescaped.
 */

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|gif|webp)(?:$|\?)/i;
const SELFTEXT_IMAGE_URL_RE =
  /https?:\/\/\S*?\.(?:jpe?g|png|gif|webp)\b[^\s)>\]"']*/gi;

/** Groups a URL by its path, ignoring host and query/signature. */
function pathnameKey(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function isDirectImageUrl(post: RedditPost): boolean {
  return post.post_hint === "image" || IMAGE_EXTENSION_RE.test(post.url ?? "");
}

/**
 * Extracts image URLs from a single post, without following crossposts.
 * Order matters: direct, then gallery, then preview, then selftext —
 * later sources never override a URL already found by an earlier one
 * for the same image (see dedupe rule below).
 */
function extractOwnImageUrls(post: RedditPost): string[] {
  const seen = new Map<string, string>(); // pathname -> first URL seen

  const add = (url: string | undefined | null) => {
    if (!url) return;
    const key = pathnameKey(url);
    if (!seen.has(key)) seen.set(key, url);
  };

  // 1. Direct link.
  if (isDirectImageUrl(post)) {
    add(post.url);
  }

  // 2. Gallery — order comes from gallery_data.items, NOT
  // Object.keys(media_metadata), which is unordered/insertion-order and
  // not guaranteed to match the gallery's display order. Entries whose
  // media isn't ready/valid are skipped.
  if (post.gallery_data?.items && post.media_metadata) {
    for (const item of post.gallery_data.items) {
      const meta = post.media_metadata[item.media_id];
      if (!meta || meta.status !== "valid") continue;
      add(meta.s?.u);
    }
  }

  // 3. Preview block (present on both direct-link and self posts with
  // link previews). Deduped against direct link above by pathname —
  // same filename, different host (i.redd.it vs preview.redd.it).
  if (post.preview?.images) {
    for (const img of post.preview.images) {
      add(img.source?.url);
    }
  }

  // 4. Image URLs pasted directly into a self post's body text.
  if (post.is_self && post.selftext) {
    const matches = post.selftext.match(SELFTEXT_IMAGE_URL_RE) ?? [];
    for (const match of matches) add(match);
  }

  return Array.from(seen.values());
}

/**
 * Extracts every image URL for a post, following crosspost parents.
 * `visited` guards against a post (directly or transitively) listing
 * itself as its own crosspost parent.
 */
export function extractImageUrls(
  post: RedditPost,
  visited: Set<string> = new Set()
): string[] {
  const id = post.name || post.id;
  if (id && visited.has(id)) {
    return [];
  }
  if (id) visited.add(id);

  const seen = new Map<string, string>();
  const add = (url: string) => {
    const key = pathnameKey(url);
    if (!seen.has(key)) seen.set(key, url);
  };

  for (const url of extractOwnImageUrls(post)) {
    add(url);
  }

  // 5. Crossposts — the crossposting post itself usually carries no
  // image fields; the media lives on crosspost_parent_list.
  if (post.crosspost_parent_list) {
    for (const parent of post.crosspost_parent_list) {
      for (const url of extractImageUrls(parent, visited)) {
        add(url);
      }
    }
  }

  return Array.from(seen.values());
}
