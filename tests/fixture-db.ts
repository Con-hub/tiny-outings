// Builds a LEGACY-schema database (no schedule columns, shared profile/favourites,
// demo + real feedback, and "production-only" extra events) to prove safe migration.
import Database from "better-sqlite3";

export function buildLegacyDb(path: string) {
  const db = new Database(path);
  db.exec(`
    CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT, venue_name TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL, country TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL, cost REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'GBP', is_free INTEGER NOT NULL DEFAULT 1, age_bands TEXT NOT NULL, recurring INTEGER NOT NULL DEFAULT 0, recurrence_pattern TEXT, child_features TEXT NOT NULL DEFAULT '[]', external_url TEXT, is_featured INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE places (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL, country TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL, age_bands TEXT NOT NULL, child_features TEXT NOT NULL DEFAULT '[]', opening_hours TEXT, website TEXT, is_featured INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE user_profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, location_city TEXT NOT NULL DEFAULT 'Belfast', location_lat REAL NOT NULL DEFAULT 54.5973, location_lng REAL NOT NULL DEFAULT -5.9301, child_name TEXT, child_dob TEXT, preferred_currency TEXT NOT NULL DEFAULT 'GBP', distance_radius INTEGER NOT NULL DEFAULT 5);
    CREATE TABLE sponsors (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, tagline TEXT NOT NULL, category TEXT NOT NULL, city TEXT NOT NULL, website TEXT, logo_emoji TEXT NOT NULL DEFAULT 'x', is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE reactions (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id INTEGER NOT NULL, type TEXT NOT NULL, session_id TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id INTEGER NOT NULL, display_name TEXT NOT NULL, text TEXT NOT NULL, session_id TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE favourites (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, event_id INTEGER, place_id INTEGER);
  `);
  const ins = db.prepare(`INSERT INTO events (title,description,category,date,start_time,end_time,venue_name,address,city,country,latitude,longitude,cost,currency,is_free,age_bands,recurring,recurrence_pattern,child_features,is_featured) VALUES (?,?,?,?,?,?,?,?,?,?,54.5973,-5.9301,0,'GBP',1,?,?,?,'[]',?)`);
  const ev = (title: string, date: string, start: string, end: string | null, recurring: number, pattern: string | null, featured = 0, bands = '["baby","toddler"]') =>
    ins.run(title, "desc", "classes", date, start, end, "Venue", "1 Street", "Belfast", "UK", bands, recurring, pattern, featured);
  ev("Weekly Thursday Class", "2026-03-26", "10:00", "11:00", 1, "Every Thursday", 1);                 // 1
  ev("July One-off Fair", "2026-07-14", "10:00", "12:00", 0, null, 1);                                 // 2 (production-only)
  ev("Summer Tuesday Splash", "2026-07-07", "10:00", "11:00", 1, "Every Tuesday (summer only)", 1);    // 3 (production-only)
  ev("Term Time Wednesday Tots", "2026-03-25", "10:00", "11:30", 1, "Every Wednesday (term time)", 1); // 4
  ev("Church Baby Group", "2026-03-25", "10:00", "11:30", 1, "Weekly (check website for day)");        // 5
  ev("Christmas Fair Sunday", "2026-12-13", "11:00", "14:00", 0, null, 1);                             // 6 (future one-off)
  ev("Preschool Saturday Dance", "2026-03-28", "09:00", "09:45", 1, "Every Saturday", 0, '["preschooler"]'); // 7
  ev("Last Sunday Brunch", "2026-03-29", "11:00", "13:00", 1, "Last Sunday of month");                 // 8
  ev("Yesterday Fair", "2026-12-11", "10:00", "12:00", 0, null, 1);                                    // 9
  db.prepare("INSERT INTO user_profiles (child_name, child_dob, location_city) VALUES ('Baby Real Name','2026-01-01','Cork')").run();
  db.prepare("INSERT INTO favourites (user_id,event_id) VALUES (1,1)").run();
  db.prepare("INSERT INTO reactions (event_id,type,session_id,created_at) VALUES (1,'been_there','sess_demo_anna_1','2026-01-01')").run();
  db.prepare("INSERT INTO reactions (event_id,type,session_id,created_at) VALUES (1,'been_there','real-visitor-abc','2026-01-01')").run();
  db.prepare("INSERT INTO reviews (event_id,display_name,text,session_id,created_at) VALUES (1,'Sarah, mum of 2','Demo text','sess_demo_review_1_0','2026-01-01')").run();
  db.prepare("INSERT INTO reviews (event_id,display_name,text,session_id,created_at) VALUES (1,'Real Parent','Genuinely lovely','real-visitor-abc','2026-01-01')").run();
  db.close();
}
