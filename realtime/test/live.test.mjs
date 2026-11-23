import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { SignJWT } from "jose";
import pg from "pg";
import { io as connectTo } from "socket.io-client";
import { AUDIENCE, ISSUER, startLive } from "../src/live.mjs";

// The live service against the database (DATABASE_URL, as the APIs' tests): tickets open their rooms only, and the
// database's NOTIFY cleany_live reaches the right ones. Run: DATABASE_URL=… npm test -w realtime

const SECRET = "live-test-secret-that-is-at-least-32-characters";
const DATABASE_URL = process.env.DATABASE_URL;
let live;
let db;
const sockets = [];

const ticket = (rooms, secret = SECRET, seconds = 60) =>
  new SignJWT({ rooms }).setProtectedHeader({ alg: "HS256" }).setSubject("test").setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime(`${seconds}s`).sign(new TextEncoder().encode(secret));

/** A connected socket with the ticket (or the error it was refused with) */
function join(t) {
  return new Promise((resolve, reject) => {
    const s = connectTo(`http://127.0.0.1:${live.port}`, { path: "/socket.io", auth: { ticket: t }, transports: ["websocket"], reconnection: false });
    sockets.push(s);
    s.on("ready", (r) => resolve({ s, rooms: r.rooms }));
    s.on("connect_error", (e) => reject(e));
  });
}

/** What a socket hears of `event` in the next moment */
function hear(s, event, ms = 1500) {
  const got = [];
  s.on(event, (m) => got.push(m));
  return new Promise((resolve) => setTimeout(() => resolve(got), ms));
}

before(async () => {
  assert.ok(DATABASE_URL, "DATABASE_URL is needed");
  live = await startLive({ port: 0, host: "127.0.0.1", secret: SECRET, databaseUrl: DATABASE_URL, log: { info() {}, error() {} } });
  db = new pg.Client({ connectionString: DATABASE_URL });
  await db.connect();
});

after(async () => {
  for (const s of sockets) s.close();
  await db?.end();
  await live?.close();
});

test("[live] a ticket opens its rooms only; a wrong, expired or foreign one is refused", async () => {
  const health = await fetch(`http://127.0.0.1:${live.port}/health`).then((r) => r.json());
  assert.deepEqual([health.success, health.data.listening], [true, true]);
  const member = `member:${randomUUID()}`;
  const ok = await join(await ticket([member, "nope", "staff:x"]));
  assert.deepEqual(ok.rooms, [member]);
  await assert.rejects(join(await ticket([member], "another-secret-that-is-at-least-32-characters")), /TICKET_INVALID/);
  await assert.rejects(join(await ticket([member], SECRET, -10)), /TICKET_EXPIRED/);
  await assert.rejects(join(undefined), /TICKET_REQUIRED/);
  await assert.rejects(join(await ticket(["nope"])), /TICKET_INVALID/);
});

test("[live] an order's change reaches its customer, its company, its drivers and Cleany's team; a position its own customer only", async () => {
  const [member, other, company, staff, was] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const [a, b, c, d, w, t] = await Promise.all([
    join(await ticket([`member:${member}`])),
    join(await ticket([`member:${other}`])),
    join(await ticket([`company:${company}`])),
    join(await ticket([`staff:${staff}`])),
    join(await ticket([`staff:${was}`])),
    join(await ticket(["cleany"])),
  ]);
  const heard = Promise.all([a, b, c, d, w, t].map((x) => hear(x.s, "order")));
  const id = randomUUID();
  await db.query(`SELECT pg_notify('cleany_live', $1)`, [JSON.stringify({ t: "order", id, ref: "CS-TEST", status: "packed", member, company, staff, was, at: "2026-11-23T09:00:00Z" })]);
  const [toA, toB, toC, toD, toW, toT] = await heard;
  assert.deepEqual(toA, [{ id, ref: "CS-TEST", status: "packed", at: "2026-11-23T09:00:00Z" }]);
  assert.equal(toB.length, 0, "another customer hears nothing");
  assert.deepEqual([toC.length, toD.length, toW.length, toT.length], [1, 1, 1, 1]);

  const where = Promise.all([a, b, c, t].map((x) => hear(x.s, "position")));
  const mine = randomUUID();
  const theirs = randomUUID();
  await db.query(`SELECT pg_notify('cleany_live', $1)`, [
    JSON.stringify({
      t: "position",
      staff,
      company,
      lat: 25.29,
      lng: 51.5,
      heading: 90,
      speedKmh: 30,
      at: "2026-11-23T09:01:00Z",
      orders: [
        { id: mine, member, km: 2.5, etaMin: 7 },
        { id: theirs, member: other, km: 4, etaMin: 10 },
      ],
    }),
  ]);
  const [pA, pB, pC, pT] = await where;
  assert.deepEqual(pA.map((p) => p.orders.map((o) => o.id)), [[mine]]);
  assert.equal(pA[0].staffId, undefined, "a customer isn't told who the driver is here");
  assert.deepEqual([pA[0].lat, pA[0].orders[0].etaMin, typeof pA[0].orders[0].eta], [25.29, 7, "string"]);
  assert.deepEqual(pB.map((p) => p.orders.map((o) => o.id)), [[theirs]]);
  assert.deepEqual([pC[0].staffId, pC[0].orders.length, pT[0].orders.length], [staff, 2, 2]);
});

test("[live] a branch's logins hear that branch's orders, and its drivers with that branch's deliveries only (Mart step 5)", async () => {
  const [company, branch, elsewhere, staff] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const [mine, theirs] = await Promise.all([join(await ticket([`branch:${branch}`])), join(await ticket([`branch:${elsewhere}`]))]);
  const heard = Promise.all([mine, theirs].map((x) => hear(x.s, "order")));
  const id = randomUUID();
  await db.query(`SELECT pg_notify('cleany_live', $1)`, [JSON.stringify({ t: "order", id, ref: "CS-BRANCH", status: "confirmed", company, branch, at: "2026-11-23T09:00:00Z" })]);
  const [toMine, toTheirs] = await heard;
  assert.deepEqual(toMine.map((m) => m.id), [id]);
  assert.equal(toTheirs.length, 0, "another branch hears nothing");

  const where = Promise.all([mine, theirs].map((x) => hear(x.s, "position")));
  const [one, two] = [randomUUID(), randomUUID()];
  await db.query(`SELECT pg_notify('cleany_live', $1)`, [
    JSON.stringify({
      t: "position",
      staff,
      company,
      lat: 25.3,
      lng: 51.5,
      at: "2026-11-23T09:01:00Z",
      orders: [
        { id: one, member: randomUUID(), branch, km: 1, etaMin: 4 },
        { id: two, member: randomUUID(), branch: elsewhere, km: 3, etaMin: 8 },
      ],
    }),
  ]);
  const [pMine, pTheirs] = await where;
  assert.deepEqual(pMine.map((p) => [p.staffId, p.orders.map((o) => o.id)]), [[staff, [one]]]);
  assert.deepEqual(pTheirs.map((p) => p.orders.map((o) => o.id)), [[two]]);
});

test("[live] the database's trigger tells of an order's change (migration 038)", async () => {
  const { rows } = await db.query(`SELECT id, member_id FROM shop_orders WHERE failed_at IS NULL ORDER BY created_at DESC LIMIT 1`);
  if (!rows.length) return; // a database without orders: nothing to change
  const order = rows[0];
  const { s } = await join(await ticket([`member:${order.member_id}`]));
  const heard = hear(s, "order");
  // A change that counts (a failed delivery's time), put back right after
  await db.query(`UPDATE shop_orders SET failed_at = now() WHERE id = $1`, [order.id]);
  await db.query(`UPDATE shop_orders SET failed_at = NULL WHERE id = $1`, [order.id]);
  const got = await heard;
  assert.ok(got.some((m) => m.id === order.id), "the customer heard of it");
});
