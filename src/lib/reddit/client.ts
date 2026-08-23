/**
 * READ-ONLY Reddit client. Not currently imported by any page or API
 * route in this app — see README.md "Reddit interaction". It exists to
 * demonstrate the read-only design this project commits to, ready to
 * wire up if/when Reddit approves Data API access.
 *
 * This file must never grow a write method (postComment, vote, submit,
 * sendMessage, etc.). If you're tempted to add one, stop — see the
 * project's top-level constraint in README.md.
 *
 * Runtime-agnostic on purpose: only global `fetch` is used, no Node
 * built-ins (no `http`, no `fs`, no Buffer-only APIs), so this can run
 * unchanged in a Deno edge function or any other fetch-capable runtime.
 */

const TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const OAUTH_BASE_URL = "https://oauth.reddit.com";

/** How long before actual expiry we treat a cached token as stale. */
const TOKEN_REFRESH_SKEW_MS = 60_000;

export interface RedditClientConfig {
  clientId?: string;
  clientSecret?: string;
  userAgent?: string;
}

interface CachedToken {
  accessToken: string;
  /** Epoch ms after which the token should be treated as expired. */
  expiresAt: number;
}

/**
 * Reddit's "post" object as returned by the listing endpoints, trimmed
 * to the fields this app reads. Left loose (not exhaustive) since Reddit
 * returns many fields this app has no use for.
 */
export interface RedditPost {
  id: string;
  name: string;
  title: string;
  author: string;
  permalink: string;
  url: string;
  selftext: string;
  is_self: boolean;
  is_gallery?: boolean;
  post_hint?: string;
  gallery_data?: {
    items: Array<{ media_id: string; id?: number }>;
  };
  media_metadata?: Record<
    string,
    {
      status: string;
      e?: string;
      s?: { u?: string; gif?: string; mp4?: string };
    }
  >;
  preview?: {
    images: Array<{
      source: { url: string; width: number; height: number };
    }>;
  };
  crosspost_parent_list?: RedditPost[];
  created_utc: number;
}

interface Listing<T> {
  kind: string;
  data: {
    children: Array<{ kind: string; data: T }>;
    after: string | null;
    before: string | null;
  };
}

/**
 * App-only (client_credentials) Reddit API client. No username or
 * password is ever used — this authenticates as the app itself, with no
 * user context, which is sufficient for reading public subreddit
 * listings and is the minimum-privilege auth mode Reddit offers.
 */
export class RedditClient {
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly userAgent?: string;
  private cachedToken: CachedToken | null = null;

  constructor(config: RedditClientConfig = {}) {
    this.clientId = config.clientId ?? process.env.REDDIT_CLIENT_ID;
    this.clientSecret = config.clientSecret ?? process.env.REDDIT_CLIENT_SECRET;
    this.userAgent = config.userAgent ?? process.env.REDDIT_USER_AGENT;
    // Deliberately does not throw here — construction should always
    // succeed so the client can be instantiated at module scope; the
    // clear error happens on first actual use, in getAccessToken().
  }

  /**
   * Returns credentials, throwing a clear error if any are missing.
   * Returning them (rather than narrowing `this` via a type predicate)
   * sidesteps a TS limitation: `asserts this is {...}` can't safely
   * narrow private fields.
   */
  private requireConfig(): {
    clientId: string;
    clientSecret: string;
    userAgent: string;
  } {
    if (!this.clientId || !this.clientSecret || !this.userAgent) {
      throw new Error(
        "RedditClient is missing credentials. Set REDDIT_CLIENT_ID, " +
          "REDDIT_CLIENT_SECRET, and REDDIT_USER_AGENT. (This client is " +
          "not currently wired into the app — see README.md.)"
      );
    }
    return {
      clientId: this.clientId,
      clientSecret: this.clientSecret,
      userAgent: this.userAgent,
    };
  }

  private async getAccessToken(): Promise<string> {
    const { clientId, clientSecret, userAgent } = this.requireConfig();

    if (
      this.cachedToken &&
      this.cachedToken.expiresAt > Date.now() + TOKEN_REFRESH_SKEW_MS
    ) {
      return this.cachedToken.accessToken;
    }

    const basicAuth = btoa(`${clientId}:${clientSecret}`);

    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": userAgent,
      },
      // grant_type=client_credentials: app-only auth, no user context.
      body: "grant_type=client_credentials",
    });

    if (!res.ok) {
      throw new Error(
        `Reddit token request failed: ${res.status} ${res.statusText}`
      );
    }

    const json = (await res.json()) as {
      access_token: string;
      expires_in: number;
    };

    this.cachedToken = {
      accessToken: json.access_token,
      // Tokens last ~1 hour; cache until just before that.
      expiresAt: Date.now() + json.expires_in * 1000,
    };

    return this.cachedToken.accessToken;
  }

  private async getJson<T>(path: string, params: Record<string, string> = {}) {
    const { userAgent } = this.requireConfig();
    const token = await this.getAccessToken();

    const url = new URL(`${OAUTH_BASE_URL}${path}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    // raw_json=1 is required on every request: without it Reddit
    // HTML-escapes ampersands in signed preview/gallery image URLs
    // (`&amp;` instead of `&`), and every subsequent image download off
    // that URL 403s because the escaped query string breaks the
    // signature. See lib/reddit/extract.ts, which consumes these URLs.
    url.searchParams.set("raw_json", "1");

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": userAgent,
      },
    });

    // Reddit rate-limits per OAuth client; surface it for the caller's
    // own logging rather than swallowing it.
    const remaining = res.headers.get("x-ratelimit-remaining");
    const used = res.headers.get("x-ratelimit-used");
    const resetSeconds = res.headers.get("x-ratelimit-reset");
    console.log(
      `[reddit] x-ratelimit-remaining=${remaining} used=${used} reset=${resetSeconds}s`
    );

    if (!res.ok) {
      throw new Error(`Reddit API request failed: ${res.status} ${res.statusText}`);
    }

    return (await res.json()) as T;
  }

  /**
   * The only read method this client exposes. Fetches the newest posts
   * in a subreddit. There is deliberately no method for anything else
   * (comments, search, user history, votes, messages, submission) —
   * add one only alongside an explicit product decision to expand scope,
   * and never a write method under any circumstance.
   */
  async getNewPosts(
    subreddit: string,
    options: { limit?: number } = {}
  ): Promise<RedditPost[]> {
    const limit = options.limit ?? 25;
    const listing = await this.getJson<Listing<RedditPost>>(
      `/r/${subreddit}/new`,
      { limit: String(limit) }
    );
    return listing.data.children.map((child) => child.data);
  }
}
