import { createServer } from "node:http";
import { jwtVerify } from "jose";
import pg from "pg";
import { Server } from "socket.io";

// Cleany's live service (Cleany Mart step 4, docs/mart/README.md): Socket.IO next to the APIs, sharing their database.
//
// - Who hears what: each API gives its signed-in user a ticket (GET /api/v1/shop/live, or /staff/live in the Team app)
//   naming their rooms: `member:<id>` (a customer's own orders), `company:<id>` (a company's shops' orders and their
//   drivers), `branch:<id>` (a login kept to some branches, Mart step 5: their orders, and their drivers with those
//   orders only), `staff:<id>` (a driver's deliveries), `cleany` (Cleany's team: every shop order). The ticket is signed
//   with LIVE_SECRET (the same in the APIs) and only opens the connection (2 minutes): reconnecting needs a new one.
// - What they hear, from the database (NOTIFY cleany_live: a trigger on shop_orders, and the Companies API when a
//   driver's position comes in):
//   `order`    { id, ref, status, at }: the order changed (its status, its driver, a step); ask the API for it.
//   `position` { lat, lng, heading, speedKmh, at, orders: [{ id, km, etaMin, eta }], staffId? }: where the driver of a
//              delivery under way is; a customer hears only their own order's, a company and Cleany's team the driver's
//              (`staffId`) with every delivery they have under way.
// Nothing is sent by the apps over the socket: the drivers' phones send their position to the Companies API (HTTP works
// in the background, and keeps the rules in one place).

export const ISSUER = "cleany";
export const AUDIENCE = "cleany-live";
const ROOM = /^(?:(?:member|company|branch|staff):[0-9a-f-]{36}|cleany)$/i;

/** The rooms a ticket opens (throws for a bad, expired or foreign ticket) */
export async function readTicket(ticket, secret) {
  if (typeof ticket !== "string" || !ticket) throw new Error("TICKET_REQUIRED");
  let payload;
  try {
    ({ payload } = await jwtVerify(ticket, new TextEncoder().encode(secret), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] }));
  } catch (error) {
    throw new Error(error?.code === "ERR_JWT_EXPIRED" ? "TICKET_EXPIRED" : "TICKET_INVALID");
  }
  const rooms = Array.isArray(payload.rooms) ? payload.rooms.filter((r) => typeof r === "string" && ROOM.test(r)) : [];
  if (!rooms.length) throw new Error("TICKET_INVALID");
  return { rooms, subject: String(payload.sub ?? "") };
}

/** Who hears a NOTIFY cleany_live message, and what */
export function relay(io, msg) {
  if (msg?.t === "order" && msg.id) {
    const rooms = [
      "cleany",
      msg.member && `member:${msg.member}`,
      msg.company && `company:${msg.company}`,
      msg.branch && `branch:${msg.branch}`,
      msg.staff && `staff:${msg.staff}`,
      msg.was && `staff:${msg.was}`,
    ].filter(Boolean);
    io.to(rooms).emit("order", { id: msg.id, ref: msg.ref ?? null, status: msg.status ?? null, at: msg.at ?? new Date().toISOString() });
    return rooms.length;
  }
  if (msg?.t === "position" && Array.isArray(msg.orders)) {
    const now = Date.now();
    const orders = msg.orders.map((o) => ({ id: o.id, km: o.km ?? null, etaMin: o.etaMin ?? null, eta: typeof o.etaMin === "number" ? new Date(now + o.etaMin * 60_000).toISOString() : null }));
    const base = { lat: msg.lat, lng: msg.lng, heading: msg.heading ?? null, speedKmh: msg.speedKmh ?? null, at: msg.at };
    // Each customer hears their own delivery only
    msg.orders.forEach((o, i) => o.member && io.to(`member:${o.member}`).emit("position", { ...base, orders: [orders[i]] }));
    io.to(["cleany", msg.company && `company:${msg.company}`].filter(Boolean)).emit("position", { ...base, staffId: msg.staff ?? null, orders });
    // A branch's logins hear the driver with that branch's deliveries only
    const byBranch = new Map();
    msg.orders.forEach((o, i) => o.branch && byBranch.set(o.branch, [...(byBranch.get(o.branch) ?? []), orders[i]]));
    byBranch.forEach((list, branch) => io.to(`branch:${branch}`).emit("position", { ...base, staffId: msg.staff ?? null, orders: list }));
    return orders.length;
  }
  return 0;
}

/**
 * Starts the service: an HTTP server (GET /health) with Socket.IO on `path`, and a database connection listening on
 * cleany_live (reconnecting when it drops). Returns { http, io, port, close }.
 */
export async function startLive({ port = 4330, host = "0.0.0.0", secret, databaseUrl, path = "/socket.io", log = console } = {}) {
  if (!secret || secret.length < 32) throw new Error("LIVE_SECRET must be at least 32 characters");
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  let listening = false;
  const http = createServer((req, res) => {
    if (req.url === "/health" || req.url === `${path}/health`) {
      res.writeHead(listening ? 200 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify({ success: listening, data: { listening, clients: io.engine.clientsCount } }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ success: false, code: "ROUTE_NOT_FOUND", message: "This address doesn't exist" }));
  });
  // Tickets, not cookies: any origin may connect (the dashboard, the web app, the phones)
  const io = new Server(http, { path, serveClient: false, cors: { origin: true, credentials: false }, pingInterval: 25_000, pingTimeout: 20_000 });
  io.use(async (socket, next) => {
    try {
      const t = await readTicket(socket.handshake.auth?.ticket ?? socket.handshake.query?.ticket, secret);
      socket.data.rooms = t.rooms;
      socket.data.subject = t.subject;
      next();
    } catch (error) {
      next(new Error(error.message));
    }
  });
  io.on("connection", (socket) => {
    for (const r of socket.data.rooms) socket.join(r);
    socket.emit("ready", { rooms: socket.data.rooms });
  });

  let client = null;
  let closing = false;
  const connect = async () => {
    const c = new pg.Client({ connectionString: databaseUrl, application_name: "cleany-realtime" });
    const again = (why) => {
      if (client !== c || closing) return;
      listening = false;
      client = null;
      log.error?.(`[live] database connection lost (${why}); again in 5 s`);
      c.end().catch(() => {});
      setTimeout(() => void connect(), 5000).unref();
    };
    c.on("error", (e) => again(e.message));
    c.on("end", () => again("ended"));
    c.on("notification", (n) => {
      try {
        relay(io, JSON.parse(n.payload ?? "{}"));
      } catch (e) {
        log.error?.("[live] bad message", e.message);
      }
    });
    try {
      await c.connect();
      await c.query("LISTEN cleany_live");
      client = c;
      listening = true;
    } catch (e) {
      log.error?.(`[live] can't reach the database (${e.message}); again in 5 s`);
      c.end().catch(() => {});
      if (!closing) setTimeout(() => void connect(), 5000).unref();
    }
  };
  await connect();
  await new Promise((resolve) => http.listen(port, host, resolve));
  const actual = http.address().port;
  log.info?.(`[live] on :${actual}${path} (${listening ? "listening to the database" : "waiting for the database"})`);
  return {
    http,
    io,
    port: actual,
    isListening: () => listening,
    close: async () => {
      closing = true;
      io.close();
      await client?.end().catch(() => {});
      await new Promise((resolve) => http.close(() => resolve()));
    },
  };
}
