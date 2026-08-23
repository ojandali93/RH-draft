import { describe, expect, it } from "vitest";
import { extractImageUrls } from "./extract";
import type { RedditPost } from "./client";

/**
 * Inline fixtures only — no network calls. These mirror the shapes
 * Reddit actually returns (trimmed to the fields extract.ts reads).
 */
function basePost(overrides: Partial<RedditPost>): RedditPost {
  return {
    id: "abc123",
    name: "t3_abc123",
    title: "Is this worth grading?",
    author: "some_redditor",
    permalink: "/r/PokeGrading/comments/abc123/is_this_worth_grading/",
    url: "",
    selftext: "",
    is_self: false,
    created_utc: 1700000000,
    ...overrides,
  };
}

describe("extractImageUrls", () => {
  it("extracts a direct image link via post_hint", () => {
    const post = basePost({
      post_hint: "image",
      url: "https://i.redd.it/direct1.jpg",
    });

    expect(extractImageUrls(post)).toEqual(["https://i.redd.it/direct1.jpg"]);
  });

  it("extracts a direct image link via URL extension when post_hint is absent", () => {
    const post = basePost({ url: "https://i.redd.it/direct2.png" });

    expect(extractImageUrls(post)).toEqual(["https://i.redd.it/direct2.png"]);
  });

  it("extracts gallery images ordered by gallery_data.items, not object key order", () => {
    const post = basePost({
      url: "https://www.reddit.com/gallery/abc123",
      gallery_data: {
        items: [
          { media_id: "zzz", id: 1 },
          { media_id: "aaa", id: 2 },
          { media_id: "mmm", id: 3 },
        ],
      },
      // Deliberately inserted in a different order than gallery_data.items
      // to prove ordering doesn't come from Object.keys().
      media_metadata: {
        aaa: { status: "valid", s: { u: "https://preview.redd.it/aaa.jpg?a=1" } },
        mmm: { status: "valid", s: { u: "https://preview.redd.it/mmm.jpg?a=1" } },
        zzz: { status: "valid", s: { u: "https://preview.redd.it/zzz.jpg?a=1" } },
      },
    });

    expect(extractImageUrls(post)).toEqual([
      "https://preview.redd.it/zzz.jpg?a=1",
      "https://preview.redd.it/aaa.jpg?a=1",
      "https://preview.redd.it/mmm.jpg?a=1",
    ]);
  });

  it("skips gallery items whose status is not valid", () => {
    const post = basePost({
      url: "https://www.reddit.com/gallery/abc123",
      gallery_data: {
        items: [{ media_id: "ok" }, { media_id: "pending" }],
      },
      media_metadata: {
        ok: { status: "valid", s: { u: "https://preview.redd.it/ok.jpg" } },
        pending: { status: "unprocessed" },
      },
    });

    expect(extractImageUrls(post)).toEqual(["https://preview.redd.it/ok.jpg"]);
  });

  it("extracts images from the preview block", () => {
    const post = basePost({
      url: "https://www.reddit.com/r/PokeGrading/comments/abc123/x/",
      is_self: true,
      preview: {
        images: [
          {
            source: {
              url: "https://preview.redd.it/previewonly.jpg?width=640&auto=webp",
              width: 640,
              height: 480,
            },
          },
        ],
      },
    });

    expect(extractImageUrls(post)).toEqual([
      "https://preview.redd.it/previewonly.jpg?width=640&auto=webp",
    ]);
  });

  it("extracts image URLs pasted into a self post's selftext", () => {
    const post = basePost({
      is_self: true,
      url: "https://www.reddit.com/r/PokeGrading/comments/abc123/x/",
      selftext:
        "Check out this Charizard: https://imgur.com/front.jpg and the back https://imgur.com/back.png as well.",
    });

    expect(extractImageUrls(post)).toEqual([
      "https://imgur.com/front.jpg",
      "https://imgur.com/back.png",
    ]);
  });

  it("follows crosspost_parent_list to find the parent's media", () => {
    const parent = basePost({
      id: "parent1",
      name: "t3_parent1",
      post_hint: "image",
      url: "https://i.redd.it/parentimage.jpg",
    });
    const crosspost = basePost({
      id: "child1",
      name: "t3_child1",
      url: "https://www.reddit.com/r/PokeGrading/comments/child1/x/",
      crosspost_parent_list: [parent],
    });

    expect(extractImageUrls(crosspost)).toEqual([
      "https://i.redd.it/parentimage.jpg",
    ]);
  });

  it("dedupes direct and preview URLs for the same image by pathname, keeping the direct one first", () => {
    const post = basePost({
      post_hint: "image",
      url: "https://i.redd.it/shared.jpg",
      preview: {
        images: [
          {
            source: {
              url: "https://preview.redd.it/shared.jpg?width=960&sig=abc",
              width: 960,
              height: 720,
            },
          },
        ],
      },
    });

    expect(extractImageUrls(post)).toEqual(["https://i.redd.it/shared.jpg"]);
  });

  it("does not infinite-loop on a self-referential crosspost", () => {
    const selfReferential = basePost({
      id: "loop1",
      name: "t3_loop1",
      url: "https://www.reddit.com/r/PokeGrading/comments/loop1/x/",
    });
    // Simulate a cycle: the post lists itself as its own crosspost parent.
    selfReferential.crosspost_parent_list = [selfReferential];

    expect(() => extractImageUrls(selfReferential)).not.toThrow();
    expect(extractImageUrls(selfReferential)).toEqual([]);
  });

  it("returns nothing for a text-only self post", () => {
    const post = basePost({
      is_self: true,
      url: "https://www.reddit.com/r/PokeGrading/comments/abc123/x/",
      selftext:
        "Got this from a booster box, curious what people think of the centering.",
    });

    expect(extractImageUrls(post)).toEqual([]);
  });
});
