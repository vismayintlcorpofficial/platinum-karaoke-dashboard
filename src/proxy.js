import { NextResponse } from "next/server";
import { canAccess } from "@/lib/auth/roles";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

// Runs before every matched request (Next 16 "proxy", formerly middleware).
export async function proxy(request) {
  const { pathname, search } = request.nextUrl;
  const session = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
  );

  // Home page: send people where they belong
  if (pathname === "/") {
    return NextResponse.redirect(
      new URL(session ? "/admin" : "/login", request.url),
    );
  }

  // Already signed in? Skip the login page.
  if (pathname === "/login") {
    return session
      ? NextResponse.redirect(new URL("/admin", request.url))
      : NextResponse.next();
  }

  // Everything under /admin needs a valid session...
  if (!session) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    const response = NextResponse.redirect(url);
    response.cookies.delete(SESSION_COOKIE); // clear expired/tampered cookie
    return response;
  }

  // ...and a role that's allowed on this page
  if (!canAccess(session.role, pathname)) {
    const url = new URL("/admin", request.url);
    url.searchParams.set("denied", pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/admin/:path*"],
};
