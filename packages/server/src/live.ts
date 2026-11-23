import { SignJWT } from "jose";
import { AppError } from "./errors";

// The live service (realtime/, Socket.IO; Cleany Mart step 4). Each API gives its signed-in user a short ticket naming
// the rooms they may hear: a customer their own orders, a company its shops' orders and drivers, a driver their
// deliveries, Cleany's team every shop order. The service checks it with the same secret (LIVE_SECRET), joins those
// rooms and relays what happens in them: `order` (an order changed: ask the API for it) and `position` (where its
// driver is, how far and how long). Polling the API stays the fallback.

export const LIVE_ISSUER = "cleany";
export const LIVE_AUDIENCE = "cleany-live";
/** A ticket only opens the connection: get a new one to connect again */
export const TICKET_SECONDS = 120;
export const LIVE_EVENTS = ["order", "position"] as const;

/** `branch:<id>`: a login kept to some of its company's branches (Mart step 5) hears those branches' orders and drivers */
export type LiveRoom = `member:${string}` | `company:${string}` | `branch:${string}` | `staff:${string}` | "cleany";

/**
 * A ticket for the live service, with where to connect (`url`, `path`). LIVE_OFF when the API has no LIVE_SECRET (the
 * live service isn't set up there): the apps keep asking for the order every few seconds.
 */
export async function liveTicket(config: { secret?: string | null; url?: string | null }, rooms: LiveRoom[], subject: string) {
  if (!config.secret) throw new AppError("LIVE_OFF", "Live updates aren't on here: ask for the order every few seconds instead");
  const ticket = await new SignJWT({ rooms })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(subject)
    .setIssuer(LIVE_ISSUER)
    .setAudience(LIVE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${TICKET_SECONDS}s`)
    .sign(new TextEncoder().encode(config.secret));
  return { url: config.url || "http://localhost:4330", path: "/socket.io", ticket, expiresIn: TICKET_SECONDS, rooms, events: [...LIVE_EVENTS] };
}
