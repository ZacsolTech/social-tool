import { NextResponse, type NextRequest } from "next/server";
import { isKnownTopLevel } from "@/lib/routes";
import { zacbosRedirect } from "@/lib/zacbos";

/** Matches no route in src/app (three segments), so Next answers with its not-found page and a real 404. */
const NOT_FOUND_PATH = "/_not-found/_/_";

export async function proxy(req: NextRequest) {
  // Redirects created in ZACBOS come first: they usually point away from pages that no longer exist.
  // (Next 16's proxy runs on Node.js, which the ZACBOS database needs.)
  const redirect = await zacbosRedirect(req);
  if (redirect) return redirect;
  // Unknown top-level paths get a real 404 before rendering starts (see src/lib/routes.ts).
  // A rewrite can't set the status itself, so it points at a path no route matches.
  if (!isKnownTopLevel(req.nextUrl.pathname)) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, req.url));
  return NextResponse.next();
}

export const config = {
  // Pages only: not the API, Next's own files or generated icons.
  matcher: ["/((?!api/|_next/|pwa-icon/|favicon\\.ico$|icon\\.svg$|manifest\\.webmanifest$).*)"],
};
