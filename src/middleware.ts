import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * This app is single-user and, once deployed, publicly reachable. An
 * unauthenticated request must get a login page — never data, and never
 * a route handler that goes on to spend Anthropic or grading-API budget.
 * Protects every route and every /api/* handler except the health check
 * (Render's health check itself carries no session) and the sign-in flow
 * itself (or nobody could ever reach it).
 */
const PUBLIC_PATHS = ["/login", "/auth/callback", "/api/health"];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const allowedEmail = process.env.ALLOWED_EMAIL?.trim().toLowerCase();

  if (!url || !anonKey || !allowedEmail) {
    // Misconfiguration, not "no session" — fail closed rather than
    // silently letting every request through unauthenticated.
    console.error("[middleware] missing Supabase or ALLOWED_EMAIL config; refusing all requests.");
    return respondUnauthenticated(request, pathname);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() (not getSession()) — it revalidates against Supabase's auth
  // server rather than trusting a locally-decoded JWT, which is the
  // difference between "authenticated" and "presented a cookie."
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const authorized = Boolean(user?.email && user.email.toLowerCase() === allowedEmail);

  if (!authorized) {
    return respondUnauthenticated(request, pathname);
  }

  return response;
}

function respondUnauthenticated(request: NextRequest, pathname: string) {
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
