import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { env } from "@/config/env";

// Links to a member's private files that work without the token until they expire (`exp`, `sig`): for an image
// widget, a web view or a share sheet. The signature covers the path and query before it, so a link opens only
// what it was made for. The same routes still take the token without them.

const sign = (s: string) => createHmac("sha256", `${env().JWT_SECRET}:signed-files`).update(s).digest("base64url").slice(0, 32);

/** The path with `exp` (seconds) and `sig` added; valid `minutes` from now (a day by default) */
export function signedPath(path: string, minutes = 24 * 60): string {
  const exp = Math.floor(Date.now() / 1000) + minutes * 60;
  const base = `${path}${path.includes("?") ? "&" : "?"}exp=${exp}`;
  return `${base}&sig=${sign(base)}`;
}

/** The request came with a signature of its own path and query that checks out and hasn't expired */
export function hasValidSignature(req: NextRequest): boolean {
  const url = new URL(req.url);
  const sig = url.searchParams.get("sig");
  const exp = Number(url.searchParams.get("exp"));
  if (!sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const full = url.pathname + url.search;
  const at = full.lastIndexOf("&sig=");
  if (at < 0) return false;
  const want = Buffer.from(sign(full.slice(0, at)));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
