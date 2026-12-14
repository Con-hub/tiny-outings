import {
  type Event, type InsertEvent, events,
  type Place, type InsertPlace, places,
  type PublicPrefs, visitorPrefs, visitorSaves,
  type Sponsor, type InsertSponsor, sponsors,
  type Reaction, type InsertReaction, reactions,
  type Review, type InsertReview, reviews,
} from "@shared/schema";
import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq, and, notLike } from "drizzle-orm";
import { scheduleInfo, dayRange, datesInRange, londonNow, addDays, type ScheduleInfo } from "@shared/schedule";

const sqlite = new Database(process.env.DB_PATH || "data.db");
sqlite.pragma("journal_mode = WAL");

// Create tables if they don't exist (needed for fresh deploys like Render)
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT,
    venue_name TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    cost REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'GBP',
    is_free INTEGER NOT NULL DEFAULT 1,
    age_bands TEXT NOT NULL,
    recurring INTEGER NOT NULL DEFAULT 0,
    recurrence_pattern TEXT,
    child_features TEXT NOT NULL DEFAULT '[]',
    external_url TEXT,
    is_featured INTEGER NOT NULL DEFAULT 0,
    start_date TEXT,
    end_date TEXT,
    exceptions TEXT,
    pauses TEXT,
    confirmed_dates TEXT,
    schedule_confirmed INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS places (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    age_bands TEXT NOT NULL,
    child_features TEXT NOT NULL DEFAULT '[]',
    opening_hours TEXT,
    website TEXT,
    is_featured INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS user_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_city TEXT NOT NULL DEFAULT 'Belfast',
    location_lat REAL NOT NULL DEFAULT 54.5973,
    location_lng REAL NOT NULL DEFAULT -5.9301,
    child_name TEXT,
    child_dob TEXT,
    preferred_currency TEXT NOT NULL DEFAULT 'GBP',
    distance_radius INTEGER NOT NULL DEFAULT 5
  );
  CREATE TABLE IF NOT EXISTS sponsors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    tagline TEXT NOT NULL,
    category TEXT NOT NULL,
    city TEXT NOT NULL,
    website TEXT,
    logo_emoji TEXT NOT NULL DEFAULT '🏪',
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    session_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    display_name TEXT NOT NULL,
    text TEXT NOT NULL,
    session_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS visitor_prefs (
    visitor_id TEXT PRIMARY KEY,
    location_city TEXT NOT NULL DEFAULT 'Belfast',
    location_lat REAL NOT NULL DEFAULT 54.5973,
    location_lng REAL NOT NULL DEFAULT -5.9301,
    preferred_currency TEXT NOT NULL DEFAULT 'GBP',
    distance_radius INTEGER NOT NULL DEFAULT 5,
    age_bands TEXT NOT NULL DEFAULT '[]',
    onboarding_done INTEGER NOT NULL DEFAULT 0,
    theme TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS visitor_saves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visitor_id TEXT NOT NULL,
    event_id INTEGER,
    place_id INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_visitor_saves_visitor ON visitor_saves (visitor_id);
  CREATE TABLE IF NOT EXISTS favourites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    event_id INTEGER,
    place_id INTEGER
  );
`);

// Additive migration for databases created before the schedule columns existed.
// Only ADDs nullable columns; never drops, renames or rewrites existing data.
{
  const have = new Set((sqlite.prepare("PRAGMA table_info(events)").all() as { name: string }[]).map(c => c.name));
  const add: [string, string][] = [
    ["start_date", "TEXT"], ["end_date", "TEXT"], ["exceptions", "TEXT"],
    ["pauses", "TEXT"], ["confirmed_dates", "TEXT"], ["schedule_confirmed", "INTEGER DEFAULT 0"],
  ];
  for (const [name, type] of add) {
    if (!have.has(name)) sqlite.exec(`ALTER TABLE events ADD COLUMN ${name} ${type}`);
  }
  const havePrefs = new Set((sqlite.prepare("PRAGMA table_info(visitor_prefs)").all() as { name: string }[]).map(c => c.name));
  if (!havePrefs.has("theme")) sqlite.exec("ALTER TABLE visitor_prefs ADD COLUMN theme TEXT");
}

export const db = drizzle(sqlite);

export type EventWithSchedule = Event & { distance?: number; schedule: ScheduleInfo };
const withSchedule = <T extends Event>(e: T, now: Date): T & { schedule: ScheduleInfo } =>
  ({ ...e, schedule: scheduleInfo(e as any, now) });

// Demo/synthetic feedback written by older seeds is never shown publicly.
const REAL_REACTION = notLike(reactions.sessionId, "sess_demo%");
const REAL_REVIEW = notLike(reviews.sessionId, "sess_demo%");

// Haversine distance in miles
function haversineDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8; // Earth's radius in miles
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export interface EventFilters {
  lat?: number; lng?: number; radius?: number;
  ageBands?: string[]; category?: string; day?: string;
  freeOnly?: boolean; search?: string; sort?: string; now?: Date;
}

export interface IStorage {
  getEvents(filters: EventFilters): Promise<EventWithSchedule[]>;
  getEvent(id: number, now?: Date): Promise<EventWithSchedule | undefined>;
  createEvent(event: InsertEvent): Promise<Event>;
  getPlaces(filters: {
    lat?: number; lng?: number; radius?: number;
    ageBands?: string[]; category?: string; search?: string;
  }): Promise<(Place & { distance?: number })[]>;
  getPlace(id: number): Promise<Place | undefined>;
  createPlace(place: InsertPlace): Promise<Place>;

  // Anonymous per-visitor preferences and saved lists
  getPrefs(visitorId: string): Promise<PublicPrefs>;
  updatePrefs(visitorId: string, data: Partial<PublicPrefs>): Promise<PublicPrefs>;
  getSaves(visitorId: string): Promise<{ id: number; eventId: number | null; placeId: number | null }[]>;
  addSave(visitorId: string, eventId?: number, placeId?: number): Promise<{ id: number; eventId: number | null; placeId: number | null }>;
  removeSave(visitorId: string, id: number): Promise<boolean>;

  getFeatured(lat: number, lng: number, ageBands?: string[], now?: Date): Promise<{ events: EventWithSchedule[]; places: (Place & { distance?: number })[] }>;
  getActiveSponsors(): Promise<Sponsor[]>;
  createSponsor(sponsor: InsertSponsor): Promise<Sponsor>;

  getReactionCounts(eventId: number): Promise<{ beenThere: number; recommend: number }>;
  addReaction(reaction: InsertReaction): Promise<Reaction>;
  hasReacted(eventId: number, sessionId: string, type: string): Promise<boolean>;
  getEventReactionCounts(eventIds: number[]): Promise<Record<number, { beenThere: number; recommend: number }>>;
  getReviews(eventId: number): Promise<Review[]>;
  addReview(review: InsertReview): Promise<Review>;
}

export class DatabaseStorage implements IStorage {
  async getEvents(filters: EventFilters): Promise<EventWithSchedule[]> {
    const now = filters.now ?? new Date();
    let list: EventWithSchedule[] = db.select().from(events).all().map(e => withSchedule(e, now));

    // Expired, finished and out-of-season sessions never appear in results.
    list = list.filter(e => e.schedule.state !== "ended" && e.schedule.state !== "out-of-season");

    if (filters.category) list = list.filter(e => e.category === filters.category);

    if (filters.ageBands && filters.ageBands.length > 0) {
      list = list.filter(e => {
        const bands: string[] = JSON.parse(e.ageBands);
        return filters.ageBands!.some(b => bands.includes(b));
      });
    }
    if (filters.freeOnly) list = list.filter(e => e.isFree);

    // Day filters only match sessions with a real (or clearly "usual") date in range.
    const range = filters.day ? dayRange(filters.day, now) : null;
    if (range) {
      const matched: EventWithSchedule[] = [];
      for (const e of list) {
        if (e.schedule.state !== "dated") continue;
        const ds = datesInRange(e as any, range.from, range.to, now);
        if (ds.length) matched.push({ ...e, schedule: { ...e.schedule, nextDate: ds[0], upcoming: ds.slice(0, 3) } });
      }
      list = matched;
    }

    if (filters.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(e =>
        e.title.toLowerCase().includes(q) || e.description.toLowerCase().includes(q) ||
        e.venueName.toLowerCase().includes(q) || e.city.toLowerCase().includes(q));
    }

    if (filters.lat !== undefined && filters.lng !== undefined) {
      const radius = filters.radius || 25;
      list = list
        .map(e => ({ ...e, distance: haversineDistance(filters.lat!, filters.lng!, e.latitude, e.longitude) }))
        .filter(e => e.distance <= radius);
    }

    const soonest = (a: EventWithSchedule, b: EventWithSchedule) => {
      // Dated sessions first by date/time; undated community groups after them.
      if (a.schedule.nextDate && b.schedule.nextDate) {
        return a.schedule.nextDate.localeCompare(b.schedule.nextDate) || a.startTime.localeCompare(b.startTime);
      }
      if (a.schedule.nextDate) return -1;
      if (b.schedule.nextDate) return 1;
      return (a.distance ?? 0) - (b.distance ?? 0);
    };
    if (filters.sort === "soonest") return list.sort(soonest);
    if (filters.lat !== undefined) return list.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    return list;
  }

  async getEvent(id: number, now: Date = new Date()): Promise<EventWithSchedule | undefined> {
    const e = db.select().from(events).where(eq(events.id, id)).get();
    return e ? withSchedule(e, now) : undefined;
  }

  async createEvent(event: InsertEvent): Promise<Event> {
    return db.insert(events).values(event).returning().get();
  }

  async getPlaces(filters: {
    lat?: number; lng?: number; radius?: number;
    ageBands?: string[]; category?: string; search?: string;
  }): Promise<(Place & { distance?: number })[]> {
    let allPlaces = db.select().from(places).all();

    if (filters.category) {
      allPlaces = allPlaces.filter(p => p.category === filters.category);
    }

    if (filters.ageBands && filters.ageBands.length > 0) {
      allPlaces = allPlaces.filter(p => {
        const bands: string[] = JSON.parse(p.ageBands);
        return filters.ageBands!.some(b => bands.includes(b));
      });
    }

    if (filters.search) {
      const s = filters.search.toLowerCase();
      allPlaces = allPlaces.filter(p =>
        p.name.toLowerCase().includes(s) ||
        p.description.toLowerCase().includes(s) ||
        p.city.toLowerCase().includes(s)
      );
    }

    if (filters.lat !== undefined && filters.lng !== undefined) {
      const radius = filters.radius || 25;
      const withDistance = allPlaces.map(p => ({
        ...p,
        distance: haversineDistance(filters.lat!, filters.lng!, p.latitude, p.longitude),
      }));
      return withDistance
        .filter(p => p.distance <= radius)
        .sort((a, b) => a.distance - b.distance);
    }

    return allPlaces;
  }

  async getPlace(id: number): Promise<Place | undefined> {
    return db.select().from(places).where(eq(places.id, id)).get();
  }

  async createPlace(place: InsertPlace): Promise<Place> {
    return db.insert(places).values(place).returning().get();
  }

  async getPrefs(visitorId: string): Promise<PublicPrefs> {
    const row = db.select().from(visitorPrefs).where(eq(visitorPrefs.visitorId, visitorId)).get();
    return toPublicPrefs(row);
  }

  async updatePrefs(visitorId: string, data: Partial<PublicPrefs>): Promise<PublicPrefs> {
    const existing = db.select().from(visitorPrefs).where(eq(visitorPrefs.visitorId, visitorId)).get();
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (data.locationCity !== undefined) patch.locationCity = data.locationCity;
    if (data.locationLat !== undefined) patch.locationLat = data.locationLat;
    if (data.locationLng !== undefined) patch.locationLng = data.locationLng;
    if (data.preferredCurrency !== undefined) patch.preferredCurrency = data.preferredCurrency;
    if (data.distanceRadius !== undefined) patch.distanceRadius = data.distanceRadius;
    if (data.ageBands !== undefined) patch.ageBands = JSON.stringify(data.ageBands);
    if (data.onboardingDone !== undefined) patch.onboardingDone = data.onboardingDone;
    if (data.theme !== undefined) patch.theme = data.theme;
    if (existing) {
      db.update(visitorPrefs).set(patch).where(eq(visitorPrefs.visitorId, visitorId)).run();
    } else {
      db.insert(visitorPrefs).values({ visitorId, updatedAt: patch.updatedAt as string, ...patch } as any).run();
    }
    return this.getPrefs(visitorId);
  }

  async getSaves(visitorId: string) {
    return db.select().from(visitorSaves).where(eq(visitorSaves.visitorId, visitorId)).all()
      .map(r => ({ id: r.id, eventId: r.eventId, placeId: r.placeId }));
  }

  async addSave(visitorId: string, eventId?: number, placeId?: number) {
    const existing = db.select().from(visitorSaves).where(and(
      eq(visitorSaves.visitorId, visitorId),
      eventId ? eq(visitorSaves.eventId, eventId) : eq(visitorSaves.placeId, placeId!),
    )).get();
    const row = existing ?? db.insert(visitorSaves).values({ visitorId, eventId: eventId ?? null, placeId: eventId ? null : placeId ?? null }).returning().get();
    return { id: row.id, eventId: row.eventId, placeId: row.placeId };
  }

  async removeSave(visitorId: string, id: number): Promise<boolean> {
    // Scoped to the visitor: one visitor can never delete another's saved item.
    const r = db.delete(visitorSaves).where(and(eq(visitorSaves.id, id), eq(visitorSaves.visitorId, visitorId))).run();
    return r.changes > 0;
  }

  async getFeatured(lat: number, lng: number, ageBands?: string[], now: Date = new Date()) {
    const today = londonNow(now).date;
    const twoWeeksOut = addDays(today, 14);
    const match = (bandsJson: string) => !ageBands?.length || ageBands.some(b => (JSON.parse(bandsJson) as string[]).includes(b));

    // Our Picks only shows sessions with a real upcoming date in the next 14 days.
    const evs = db.select().from(events).all()
      .filter(e => e.isFeatured && match(e.ageBands))
      .map(e => withSchedule(e, now))
      .filter(e => e.schedule.state === "dated" && e.schedule.nextDate! <= twoWeeksOut)
      .map(e => ({ ...e, distance: haversineDistance(lat, lng, e.latitude, e.longitude) }))
      .sort((a, b) => a.distance - b.distance).slice(0, 6);

    const pls = db.select().from(places).all()
      .filter(p => p.isFeatured && match(p.ageBands))
      .map(p => ({ ...p, distance: haversineDistance(lat, lng, p.latitude, p.longitude) }))
      .sort((a, b) => a.distance - b.distance).slice(0, 4);

    return { events: evs, places: pls };
  }

  async getActiveSponsors(): Promise<Sponsor[]> {
    return db.select().from(sponsors).where(eq(sponsors.isActive, true)).all();
  }

  async createSponsor(sponsor: InsertSponsor): Promise<Sponsor> {
    return db.insert(sponsors).values(sponsor).returning().get();
  }

  async getReactionCounts(eventId: number): Promise<{ beenThere: number; recommend: number }> {
    const all = db.select().from(reactions).where(and(eq(reactions.eventId, eventId), REAL_REACTION)).all();
    return {
      beenThere: all.filter(r => r.type === "been_there").length,
      recommend: all.filter(r => r.type === "recommend").length,
    };
  }

  async addReaction(reaction: InsertReaction): Promise<Reaction> {
    return db.insert(reactions).values(reaction).returning().get();
  }

  async hasReacted(eventId: number, sessionId: string, type: string): Promise<boolean> {
    const r = db.select().from(reactions)
      .where(and(eq(reactions.eventId, eventId), eq(reactions.sessionId, sessionId), eq(reactions.type, type))).get();
    return !!r;
  }

  async getEventReactionCounts(eventIds: number[]): Promise<Record<number, { beenThere: number; recommend: number }>> {
    if (eventIds.length === 0) return {};
    const all = db.select().from(reactions).where(REAL_REACTION).all();
    const result: Record<number, { beenThere: number; recommend: number }> = {};
    for (const id of eventIds) {
      const forEvent = all.filter(r => r.eventId === id);
      result[id] = {
        beenThere: forEvent.filter(r => r.type === "been_there").length,
        recommend: forEvent.filter(r => r.type === "recommend").length,
      };
    }
    return result;
  }

  async getReviews(eventId: number): Promise<Review[]> {
    return db.select().from(reviews).where(and(eq(reviews.eventId, eventId), REAL_REVIEW)).all();
  }

  async addReview(review: InsertReview): Promise<Review> {
    return db.insert(reviews).values(review).returning().get();
  }
}

function toPublicPrefs(row?: typeof visitorPrefs.$inferSelect): PublicPrefs {
  if (!row) {
    return { locationCity: "Belfast", locationLat: 54.5973, locationLng: -5.9301, preferredCurrency: "GBP",
      distanceRadius: 5, ageBands: [], onboardingDone: false, theme: null };
  }
  let bands: string[] = [];
  try { bands = JSON.parse(row.ageBands); } catch {}
  const theme = row.theme === "dark" || row.theme === "light" ? row.theme : null;
  return {
    locationCity: row.locationCity, locationLat: row.locationLat, locationLng: row.locationLng,
    preferredCurrency: row.preferredCurrency, distanceRadius: row.distanceRadius,
    ageBands: bands, onboardingDone: row.onboardingDone, theme,
  };
}

export const storage = new DatabaseStorage();
