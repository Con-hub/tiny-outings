import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { buildLegacyDb } from "./fixture-db";

const PORT = 5611;
const base = `http://127.0.0.1:${PORT}`;
const NOW = "2026-12-12T09:00:00Z"; // Saturday
let proc: ChildProcess; let dbPath: string;
const A = "visitor-aaaaaaaaaaaaaaaa", B = "visitor-bbbbbbbbbbbbbbbb";
const get = (path: string, vid?: string) => fetch(base + path, { headers: vid ? { "X-Tiny-Visitor": vid } : {} }).then(r => r.json());
const send = (method: string, path: string, vid: string | undefined, body?: any) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(vid ? { "X-Tiny-Visitor": vid } : {}) }, body: body ? JSON.stringify(body) : undefined });
const ev = (q = "") => get(`/api/events?now=${NOW}&radius=50&lat=54.5973&lng=-5.9301${q}`);

before(async () => {
  dbPath = join(mkdtempSync(join(tmpdir(), "to-")), "t.db");
  buildLegacyDb(dbPath);
  proc = spawn("npx", ["tsx", "server/index.ts"], { env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath, TINY_TEST_NOW: "1", TINY_SKIP_LIVE_RESTORE: "1", NODE_ENV: "development" }, stdio: "ignore" });
  for (let i = 0; i < 80; i++) { try { await fetch(base + "/api/cities"); return; } catch { await new Promise(r => setTimeout(r, 250)); } }
  throw new Error("server did not start");
});
after(() => { proc.kill(); });

test("existing production rows are untouched and not re-seeded", () => {
  const db = new Database(dbPath, { readonly: true });
  assert.equal((db.prepare("SELECT COUNT(*) c FROM events").get() as any).c, 9);       // no seed overwrote/added
  assert.equal((db.prepare("SELECT child_name FROM user_profiles").get() as any).child_name, "Baby Real Name"); // legacy untouched
  assert.equal((db.prepare("SELECT COUNT(*) c FROM favourites").get() as any).c, 1);
  const cols = (db.prepare("PRAGMA table_info(events)").all() as any[]).map(c => c.name);
  assert.ok(cols.includes("confirmed_dates") && cols.includes("end_date"));            // additive migration
  db.close();
});

test("upcoming list: expired and out-of-season gone; groups kept without dates", async () => {
  const titles = (await ev()).map((e: any) => e.title);
  assert.ok(!titles.includes("July One-off Fair"));
  assert.ok(!titles.includes("Yesterday Fair"));
  assert.ok(!titles.includes("Summer Tuesday Splash"));
  for (const t of ["Weekly Thursday Class", "Term Time Wednesday Tots", "Church Baby Group", "Christmas Fair Sunday", "Last Sunday Brunch"]) assert.ok(titles.includes(t), t);
  const church = (await ev()).find((e: any) => e.title === "Church Baby Group");
  assert.equal(church.schedule.state, "discovery");
  assert.equal(church.schedule.nextDate, null);
});

test("day filters use real dates only", async () => {
  const today = (await ev("&day=today")).map((e: any) => e.title);
  assert.deepEqual(today.sort(), ["Preschool Saturday Dance"]);        // Saturday 12th, 09:45 finished by 09:00Z? 09:00Z=09:00 GMT -> still on
  const weekend = (await ev("&day=weekend")).map((e: any) => e.title).sort();
  assert.deepEqual(weekend, ["Christmas Fair Sunday", "Preschool Saturday Dance"]);
  const week = (await ev("&day=this-week")).map((e: any) => e.title);
  assert.ok(week.includes("Weekly Thursday Class") && week.includes("Term Time Wednesday Tots"));
  assert.ok(!week.includes("Church Baby Group") && !week.includes("Last Sunday Brunch"));
  const tomorrow = await ev("&day=tomorrow");
  assert.deepEqual(tomorrow.map((e: any) => e.title), ["Christmas Fair Sunday"]);
  assert.equal(tomorrow[0].schedule.nextDate, "2026-12-13");
});

test("a session that finished earlier today drops out of Today", async () => {
  const late = await get(`/api/events?now=2026-12-12T10:00:00Z&day=today&radius=50&lat=54.5973&lng=-5.9301`);
  assert.deepEqual(late, []);
});

test("Our Picks: featured with real date inside 14 days only", async () => {
  const f = await get(`/api/featured?now=${NOW}&lat=54.5973&lng=-5.9301`);
  const t = f.events.map((e: any) => e.title).sort();
  assert.deepEqual(t, ["Christmas Fair Sunday", "Term Time Wednesday Tots", "Weekly Thursday Class"]);
});

test("Christmas break: term-time pauses, others continue; summer-only stays out", async () => {
  const xmas = await get(`/api/events?now=2026-12-22T09:00:00Z&radius=50&lat=54.5973&lng=-5.9301`);
  const by = (t: string) => xmas.find((e: any) => e.title === t);
  assert.equal(by("Term Time Wednesday Tots").schedule.state, "paused");
  assert.equal(by("Weekly Thursday Class").schedule.state, "dated");
  assert.equal(by("Weekly Thursday Class").schedule.nextDate, "2026-12-24");
  assert.equal(by("Summer Tuesday Splash"), undefined);
  const july = await get(`/api/events?now=2026-07-08T09:00:00Z&radius=50&lat=54.5973&lng=-5.9301`);
  assert.ok(july.some((e: any) => e.title === "Summer Tuesday Splash"));
});

test("detail returns schedule, including ended state", async () => {
  const d = await get(`/api/events/9?now=${NOW}`);
  assert.equal(d.schedule.state, "ended");
  assert.equal((await get(`/api/events/1?now=${NOW}`)).schedule.status, "unconfirmed");
});

test("two visitors have isolated preferences and saved lists; legacy data never assigned", async () => {
  const pa0 = await get("/api/profile", A);
  assert.equal(pa0.locationCity, "Belfast");               // not the legacy 'Cork' profile
  assert.equal(pa0.onboardingDone, false);
  assert.deepEqual(Object.keys(pa0).sort(), ["ageBands", "distanceRadius", "locationCity", "locationLat", "locationLng", "onboardingDone", "preferredCurrency", "theme"]);
  assert.equal(pa0.theme, null);
  assert.deepEqual(await get("/api/favourites", A), []);   // not legacy favourite #1
  await send("PUT", "/api/profile", A, { locationCity: "Dublin", locationLat: 53.35, locationLng: -6.26, preferredCurrency: "EUR", ageBands: ["baby", "toddler", "bogus"], onboardingDone: true, theme: "dark", childName: "X", childDob: "2026-01-01" });
  const pa = await get("/api/profile", A), pb = await get("/api/profile", B);
  assert.equal(pa.locationCity, "Dublin"); assert.deepEqual(pa.ageBands, ["baby", "toddler"]); assert.equal(pa.onboardingDone, true); assert.equal(pa.theme, "dark");
  assert.equal(pb.locationCity, "Belfast"); assert.deepEqual(pb.ageBands, []); assert.equal(pb.onboardingDone, false); assert.equal(pb.theme, null);
  assert.equal(JSON.stringify(pa).includes("childName"), false);
  const db = new Database(dbPath, { readonly: true });
  assert.equal((db.prepare("PRAGMA table_info(visitor_prefs)").all() as any[]).some(c => /name|dob/.test(c.name)), false);
  db.close();

  const sa = await (await send("POST", "/api/favourites", A, { eventId: 1 })).json();
  await send("POST", "/api/favourites", A, { eventId: 1 });  // idempotent
  assert.equal((await get("/api/favourites", A)).length, 1);
  assert.equal((await get("/api/favourites", B)).length, 0);
  await send("DELETE", `/api/favourites/${sa.id}`, B);        // B cannot remove A's save
  assert.equal((await get("/api/favourites", A)).length, 1);
  assert.ok((await get(`/api/favourites?now=${NOW}`, A))[0].event.schedule);
  await send("DELETE", `/api/favourites/${sa.id}`, A);
  assert.equal((await get("/api/favourites", A)).length, 0);
  // No id supplied: the server issues an anonymous __Host- cookie (HttpOnly, Secure) and a fresh private profile.
  const anon = await send("PUT", "/api/profile", undefined, { distanceRadius: 10 });
  assert.equal(anon.status, 200);
  const sc = anon.headers.get("set-cookie") || "";
  assert.match(sc, /^__Host-tov=[A-Za-z0-9_-]{16,64}; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  assert.match(anon.headers.get("cache-control") || "", /no-store/);
  // Cookie identity is isolated from the header identities used above and from another cookie.
  const c1 = sc.split(";")[0];
  const viaCookie = await (await fetch(base + "/api/profile", { headers: { cookie: c1 } })).json();
  assert.equal(viaCookie.distanceRadius, 10);
  const other = await (await fetch(base + "/api/profile", { headers: { cookie: "__Host-tov=zzzzzzzzzzzzzzzzzz" } })).json();
  assert.notEqual(other.distanceRadius, 10);
});

test("demo reactions and reviews hidden; real feedback preserved", async () => {
  const reviews = await get("/api/events/1/reviews");
  assert.deepEqual(reviews.map((r: any) => r.text), ["Genuinely lovely"]);
  const counts = await get("/api/events/1/reactions");
  assert.equal(counts.beenThere, 1);
  assert.equal((await get("/api/reaction-counts?ids=1"))[1].beenThere, 1);
  await send("POST", "/api/events/1/reviews", A, { text: "Nice", sessionId: "real-2", displayName: "Should be ignored" });
  assert.ok((await get("/api/events/1/reviews")).every((r: any) => r.displayName !== "Should be ignored"));
});
