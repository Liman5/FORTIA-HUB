import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { assistanceMessagesHref } from "./lib/shared/fortiaAssistance";

/**
 * FORTIA HUB — Proxy de protection des pages privées (Next.js 16).
 * Vérifie la signature du JWT de session (cookie HttpOnly `fh_session`) avant
 * de laisser accéder aux pages qui nécessitent une authentification.
 *
 * Note : il s'agit d'une protection d'accès par URL. La validation complète
 * (session active en base, révocation) reste faite côté serveur dans les
 * routes API via `getCurrentUser()` et `GET /api/auth/session`.
 */

const SESSION_COOKIE_NAME = "fh_session";

export const config = {
  matcher: ["/member/:path*", "/settings/:path*", "/notifications/:path*", "/messages/:path*", "/course/:slug/learn", "/formation-accompagnee/:path*", "/assistance/:path*", "/instructor/protection/:path*"],
};

export async function proxy(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const valid = await isSessionJwtValid(token);

  if (!valid) {
    // Page privée demandée sans session valide → redirection vers la connexion.
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    const reader = /^\/course\/[^/]+\/learn\/?$/.test(req.nextUrl.pathname);
    const lesson = reader ? req.nextUrl.searchParams.get("lesson") : null;
    const next = reader && lesson && lesson.length <= 128
      ? req.nextUrl.pathname + "?" + new URLSearchParams({ lesson }).toString()
      : req.nextUrl.pathname;
    if(req.nextUrl.pathname==="/messages" && req.nextUrl.searchParams.get("section")==="assistance"){
      loginUrl.search="";
      loginUrl.searchParams.set("next",assistanceMessagesHref(req.nextUrl.searchParams));
      return NextResponse.redirect(loginUrl);
    }
    const thread = req.nextUrl.pathname === "/messages" ? req.nextUrl.searchParams.get("c") : null;
    if (reader || thread) loginUrl.search = "";
    if (thread && /^[a-z0-9_-]{1,128}$/i.test(thread)) {
      loginUrl.searchParams.set("next", "/messages?" + new URLSearchParams({ c: thread }).toString());
      return NextResponse.redirect(loginUrl);
    }
    // Les nouveaux espaces privés conservent uniquement les paramètres nécessaires au dossier.
    const privateProtection = /^\/(formation-accompagnee|assistance|instructor\/protection)(?:\/|$)/.test(req.nextUrl.pathname);
    if (privateProtection) {
      const params = new URLSearchParams();
      const names = req.nextUrl.pathname.startsWith("/assistance") ? ["c", "case", "enrollmentId", "dispute", "courseId", "purchaseIssue"] :
        req.nextUrl.pathname.startsWith("/instructor/protection") ? ["courseId"] : [];
      for (const key of names) {
        const value = req.nextUrl.searchParams.get(key);
        if (value && ((key === "dispute" || key === "purchaseIssue") ? value === "1" : /^[a-z0-9_-]{1,128}$/i.test(value))) params.set(key, value);
      }
      loginUrl.search = "";
      loginUrl.searchParams.set("next", req.nextUrl.pathname + (params.size ? "?" + params.toString() : ""));
      return NextResponse.redirect(loginUrl);
    }
    loginUrl.searchParams.set("next", next);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

/**
 * Vérifie uniquement la signature et l'expiration du JWT (léger, sans accès
 * base : le proxy ne doit pas créer de connexion Prisma à chaque requête).
 */
async function isSessionJwtValid(token?: string): Promise<boolean> {
  if (!token) return false;
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) return false;
  try {
    await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"],
    });
    return true;
  } catch {
    return false;
  }
}
