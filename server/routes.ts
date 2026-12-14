import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { seedDatabase } from "./seed";
import { CITIES } from "./cities";
import { randomBytes } from "crypto";
import type { PublicPrefs } from "@shared/schema";

const AGE_BANDS = ["baby", "toddler", "preschooler"];
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const VISITOR_RE = /^[A-Za-z0-9_-]{16,64}$/;
const COOKIE = "__Host-tov";
function cookieId(req: any): string | null {
  const raw = req.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === COOKIE) {
      const v = part.slice(i + 1).trim();
      return VISITOR_RE.test(v) ? v : null;
    }
  }
  return null;
}
/**
 * Anonymous visitor id: an HttpOnly __Host- cookie issued by the server. If cookies are
 * unavailable (for example a sandboxed preview frame) the client echoes the id back in an
 * X-Tiny-Visitor header held in memory only. Used by personal endpoints only; always private.
 */
function visitorId(req: any, res: any): string {
  res.setHeader("Cache-Control", "private, no-store");
  const fromCookie = cookieId(req);
  const hdr = req.get("x-tiny-visitor");
  const id = fromCookie || (hdr && VISITOR_RE.test(hdr) ? hdr : randomBytes(16).toString("hex"));
  if (!fromCookie) res.append("Set-Cookie", `${COOKIE}=${id}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`);
  res.setHeader("X-Tiny-Visitor", id);
  res.setHeader("Access-Control-Expose-Headers", "X-Tiny-Visitor");
  return id;
}
/** Test hook: ?now=ISO is honoured only outside production so date boundaries can be tested. */
function requestNow(req: any): Date {
  if ((process.env.NODE_ENV !== "production" || process.env.TINY_TEST_NOW === "1") && typeof req.query.now === "string") {
    const d = new Date(req.query.now);
    if (!isNaN(d.getTime())) return d;
  }
  return new Date();
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Seed the database on first start
  seedDatabase();

  // Cities list
  app.get("/api/cities", (_req, res) => {
    res.json(CITIES);
  });

  // ── Anonymous visitor preferences ──
  // The client keeps a random token in its own browser and sends it as X-Tiny-Visitor.
  // No account, name or date of birth is collected or returned. Legacy shared
  // profile/favourite rows are never read or assigned to visitors.
  app.get("/api/profile", async (req, res) => {
    const id = visitorId(req, res);
    res.json(await storage.getPrefs(id));
  });

  app.put("/api/profile", async (req, res) => {
    const id = visitorId(req, res);
    const body = req.body ?? {};
    const patch: Partial<PublicPrefs> = {};
    if (typeof body.locationCity === "string" && body.locationCity.trim()) patch.locationCity = body.locationCity.trim().slice(0, 60);
    if (isNum(body.locationLat) && body.locationLat >= -90 && body.locationLat <= 90) patch.locationLat = body.locationLat;
    if (isNum(body.locationLng) && body.locationLng >= -180 && body.locationLng <= 180) patch.locationLng = body.locationLng;
    if (body.preferredCurrency === "GBP" || body.preferredCurrency === "EUR") patch.preferredCurrency = body.preferredCurrency;
    if (isNum(body.distanceRadius) && body.distanceRadius >= 1 && body.distanceRadius <= 200) patch.distanceRadius = Math.round(body.distanceRadius);
    if (Array.isArray(body.ageBands)) patch.ageBands = Array.from(new Set(body.ageBands.filter((b: any) => AGE_BANDS.includes(b))));
    if (typeof body.onboardingDone === "boolean") patch.onboardingDone = body.onboardingDone;
    if (body.theme === "light" || body.theme === "dark" || body.theme === null) patch.theme = body.theme;
    res.json(await storage.updatePrefs(id, patch));
  });

  // Events
  app.get("/api/events", async (req, res) => {
    const { lat, lng, radius, ageBands, category, day, free, search, sort } = req.query;
    const filters: any = {};
    if (lat) filters.lat = parseFloat(lat as string);
    if (lng) filters.lng = parseFloat(lng as string);
    if (radius) filters.radius = parseInt(radius as string);
    if (ageBands) filters.ageBands = (ageBands as string).split(",");
    if (category) filters.category = category as string;
    if (day) filters.day = day as string;
    if (free === "true") filters.freeOnly = true;
    if (search) filters.search = search as string;
    if (sort) filters.sort = sort as string;
    filters.now = requestNow(req);
    const result = await storage.getEvents(filters);
    res.json(result);
  });

  app.get("/api/events/:id", async (req, res) => {
    const event = await storage.getEvent(parseInt(req.params.id), requestNow(req));
    if (!event) return res.status(404).json({ message: "Event not found" });
    res.json(event);
  });

  // Places
  app.get("/api/places", async (req, res) => {
    const { lat, lng, radius, ageBands, category, search } = req.query;
    const filters: any = {};
    if (lat) filters.lat = parseFloat(lat as string);
    if (lng) filters.lng = parseFloat(lng as string);
    if (radius) filters.radius = parseInt(radius as string);
    if (ageBands) filters.ageBands = (ageBands as string).split(",");
    if (category) filters.category = category as string;
    if (search) filters.search = search as string;
    const result = await storage.getPlaces(filters);
    res.json(result);
  });

  app.get("/api/places/:id", async (req, res) => {
    const place = await storage.getPlace(parseInt(req.params.id));
    if (!place) return res.status(404).json({ message: "Place not found" });
    res.json(place);
  });

  // Featured (Our Picks): featured sessions with a real date in the next 14 days
  app.get("/api/featured", async (req, res) => {
    const lat = parseFloat(req.query.lat as string) || 54.5973;
    const lng = parseFloat(req.query.lng as string) || -5.9301;
    const bands = req.query.ageBands ? (req.query.ageBands as string).split(",").filter(b => AGE_BANDS.includes(b)) : undefined;
    res.json(await storage.getFeatured(lat, lng, bands, requestNow(req)));
  });

  // Saved list: private to the visitor
  app.get("/api/favourites", async (req, res) => {
    const id = visitorId(req, res);
    if (!id) return res.json([]);
    const now = requestNow(req);
    const saves = await storage.getSaves(id);
    const enriched = await Promise.all(saves.map(async (f) => {
      if (f.eventId) return { ...f, event: (await storage.getEvent(f.eventId, now)) ?? null, place: null };
      if (f.placeId) return { ...f, event: null, place: (await storage.getPlace(f.placeId)) ?? null };
      return { ...f, event: null, place: null };
    }));
    res.json(enriched);
  });

  app.post("/api/favourites", async (req, res) => {
    const id = visitorId(req, res);
    const eventId = Number.isInteger(req.body?.eventId) ? req.body.eventId : undefined;
    const placeId = Number.isInteger(req.body?.placeId) ? req.body.placeId : undefined;
    if (!eventId && !placeId) return res.status(400).json({ message: "eventId or placeId required" });
    res.json(await storage.addSave(id, eventId, placeId));
  });

  app.delete("/api/favourites/:id", async (req, res) => {
    const id = visitorId(req, res);
    const ok = await storage.removeSave(id, parseInt(req.params.id));
    res.json({ success: ok });
  });

  // Sponsors
  app.get("/api/sponsors", async (_req, res) => {
    const activeSponsors = await storage.getActiveSponsors();
    res.json(activeSponsors);
  });

  // Reactions
  app.get("/api/events/:id/reactions", async (req, res) => {
    const eventId = parseInt(req.params.id);
    const sessionId = (req.query.sessionId as string) || "";
    const counts = await storage.getReactionCounts(eventId);
    const hasBeenThere = sessionId ? await storage.hasReacted(eventId, sessionId, "been_there") : false;
    const hasRecommended = sessionId ? await storage.hasReacted(eventId, sessionId, "recommend") : false;
    res.json({ ...counts, hasBeenThere, hasRecommended });
  });

  app.post("/api/events/:id/reactions", async (req, res) => {
    const eventId = parseInt(req.params.id);
    const { type, sessionId } = req.body;
    if (!type || !sessionId) return res.status(400).json({ message: "type and sessionId required" });
    if (type !== "been_there" && type !== "recommend") return res.status(400).json({ message: "Invalid reaction type" });
    const already = await storage.hasReacted(eventId, sessionId, type);
    if (already) return res.status(409).json({ message: "Already reacted" });
    const reaction = await storage.addReaction({ eventId, type, sessionId, createdAt: new Date().toISOString() });
    const counts = await storage.getReactionCounts(eventId);
    res.json({ reaction, ...counts });
  });

  // Batch reaction counts (for event cards)
  app.get("/api/reaction-counts", async (req, res) => {
    const ids = (req.query.ids as string || "").split(",").map(Number).filter(Boolean);
    const counts = await storage.getEventReactionCounts(ids);
    res.json(counts);
  });

  // Reviews
  app.get("/api/events/:id/reviews", async (req, res) => {
    const eventId = parseInt(req.params.id);
    const eventReviews = await storage.getReviews(eventId);
    res.json(eventReviews);
  });

  app.post("/api/events/:id/reviews", async (req, res) => {
    const eventId = parseInt(req.params.id);
    const { text, sessionId } = req.body;
    const displayName = "A parent"; // names are not collected
    if (!text || !sessionId) return res.status(400).json({ message: "text and sessionId required" });
    if (text.length > 200) return res.status(400).json({ message: "Review too long (max 200 chars)" });
    const review = await storage.addReview({ eventId, displayName, text, sessionId, createdAt: new Date().toISOString() });
    res.json(review);
  });

  return httpServer;
}
