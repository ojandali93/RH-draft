import { afterEach, describe, expect, it, vi } from "vitest";
import { RedditClient } from "./client";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("RedditClient", () => {
  it("constructs without throwing even when credentials are absent", () => {
    expect(() => new RedditClient({})).not.toThrow();
  });

  it("throws a clear error on first use when credentials are missing", async () => {
    const client = new RedditClient({});
    await expect(client.getNewPosts("PokeGrading")).rejects.toThrow(
      /missing credentials/i
    );
  });

  it("authenticates app-only (client_credentials) and always sends raw_json=1", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push({ url, init });

      if (url.startsWith("https://www.reddit.com/api/v1/access_token")) {
        expect(init?.body).toBe("grant_type=client_credentials");
        return new Response(
          JSON.stringify({ access_token: "test-token", expires_in: 3600 }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          kind: "Listing",
          data: { children: [], after: null, before: null },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    const client = new RedditClient({
      clientId: "id",
      clientSecret: "secret",
      userAgent: "web:reverseholo-draft-queue:0.1.0 (by /u/testuser)",
    });

    await client.getNewPosts("PokeGrading", { limit: 10 });

    const listingCall = calls.find((c) => c.url.includes("/r/PokeGrading/new"));
    expect(listingCall).toBeDefined();

    const listingUrl = new URL(listingCall!.url);
    expect(listingUrl.searchParams.get("raw_json")).toBe("1");
    expect(listingUrl.searchParams.get("limit")).toBe("10");

    const authHeader = new Headers(listingCall!.init?.headers).get("authorization");
    expect(authHeader).toBe("Bearer test-token");
  });

  it("caches the access token across multiple calls within its lifetime", async () => {
    let tokenRequests = 0;

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("https://www.reddit.com/api/v1/access_token")) {
        tokenRequests += 1;
        return new Response(
          JSON.stringify({ access_token: "cached-token", expires_in: 3600 }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          kind: "Listing",
          data: { children: [], after: null, before: null },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    const client = new RedditClient({
      clientId: "id",
      clientSecret: "secret",
      userAgent: "web:reverseholo-draft-queue:0.1.0 (by /u/testuser)",
    });

    await client.getNewPosts("PokeGrading");
    await client.getNewPosts("PokeGrading");

    expect(tokenRequests).toBe(1);
  });
});
