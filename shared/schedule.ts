/**
 * Central calendar logic for Tiny Outings (UK / Ireland).
 *
 * Used by BOTH the server (filtering, Our Picks, saved) and the client
 * (labels, calendar file, share text), so every screen agrees.
 *
 * Principles
 *  - All "today" maths is done in Europe/London civil time (same clock as Dublin),
 *    never UTC, so late-evening and midnight boundaries are right.
 *  - We never invent dates. A date is only produced from (a) a one-off date,
 *    (b) an explicit list of confirmed dates, or (c) an explicit single/multi
 *    weekday pattern such as "Every Thursday". Vague patterns ("Weekly (check
 *    website for day)", "Last Sunday of month", "4-week block") produce NO dates
 *    and the group stays discoverable as "check with organiser".
 *  - Projected dates are "unconfirmed" unless the row says an organiser confirmed it.
 *  - Expired / finished / ended / out-of-season sessions are excluded.
 */

export type ScheduleState = "dated" | "discovery" | "paused" | "ended" | "out-of-season";
export type DateStatus = "confirmed" | "unconfirmed";

export interface ScheduleEvent {
  date: string;                       // YYYY-MM-DD (one-off date, or anchor for recurring)
  startTime: string;                  // HH:MM
  endTime?: string | null;
  recurring: boolean;
  recurrencePattern?: string | null;
  title?: string;
  // Optional schedule columns (all nullable; absent on legacy rows)
  startDate?: string | null;
  endDate?: string | null;
  exceptions?: string | null;         // JSON string[] of cancelled / holiday dates
  pauses?: string | null;             // JSON {from,to,reason?}[]
  confirmedDates?: string | null;     // JSON string[] of organiser-confirmed dates
  scheduleConfirmed?: boolean | number | null;
}

export interface ScheduleInfo {
  state: ScheduleState;
  nextDate: string | null;
  upcoming: string[];                 // up to 3 upcoming dates (YYYY-MM-DD)
  status: DateStatus | null;
  label: string;                      // short human line, e.g. "Usually Thursdays"
  note: string | null;                // caution line, e.g. "Not confirmed with organiser"
  finishedToday?: boolean;
}

export const TIME_ZONE = "Europe/London";

// ───────────── civil date helpers (pure strings, no timezone surprises) ─────────────

export function londonNow(now: Date = new Date()): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const g = (t: string) => parts.find(p => p.type === t)!.value;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, minutes: parseInt(g("hour")) * 60 + parseInt(g("minute")) };
}

const toUTC = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return Date.UTC(y, m - 1, dd); };
const fromUTC = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromUTC(toUTC(d) + n * 86400000);
export const weekdayOf = (d: string) => new Date(toUTC(d)).getUTCDay(); // 0=Sun
export const diffDays = (a: string, b: string) => Math.round((toUTC(a) - toUTC(b)) / 86400000);
const isDateStr = (s: any): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { const v = JSON.parse(s); return v ?? fallback; } catch { return fallback; }
}
const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };

// ───────────── UK / Ireland holiday calendar ─────────────
// Approximate, deliberately conservative windows. Review each year; per-event
// `exceptions` / `pauses` always override with organiser-specific facts.

export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface Break { name: "Christmas" | "Easter" | "summer"; from: string; to: string }

/** School/term breaks that touch a given calendar year (inclusive ranges). */
export function breaksForYear(year: number): Break[] {
  const easter = easterSunday(year);
  return [
    { name: "Christmas", from: `${year - 1}-12-19`, to: `${year}-01-03` },
    { name: "Easter", from: addDays(easter, -7), to: addDays(easter, 7) },
    { name: "summer", from: `${year}-07-01`, to: `${year}-08-31` },
    { name: "Christmas", from: `${year}-12-19`, to: `${year + 1}-01-03` },
  ];
}

export function breakOn(d: string): Break | null {
  const y = parseInt(d.slice(0, 4));
  return breaksForYear(y).find(b => d >= b.from && d <= b.to) ?? null;
}

/** Days when unconfirmed, pattern-projected sessions are assumed not to run. */
export function isPublicHolidayClosure(d: string): boolean {
  const y = parseInt(d.slice(0, 4));
  const easter = easterSunday(y);
  return d === `${y}-12-25` || d === `${y}-12-26` || d === `${y}-01-01` || d === `${y}-03-17`
    || d === addDays(easter, -2) || d === addDays(easter, 1);
}

// ───────────── pattern parsing ─────────────

const DAY_RE: [string, number][] = [
  ["sunday", 0], ["monday", 1], ["tuesday", 2], ["wednesday", 3], ["thursday", 4], ["friday", 5], ["saturday", 6],
];

export interface ParsedPattern {
  kind: "weekly" | "vague";
  weekdays: number[];
  termOnly: boolean;
  season: "summer" | "easter" | "christmas" | null;
  block: boolean;
}

export function parsePattern(pattern: string | null | undefined, title?: string): ParsedPattern {
  const p = (pattern || "").toLowerCase();
  const t = (title || "").toLowerCase();
  const termOnly = /term[\s-]?time|school terms?|during term/.test(p);
  const season: ParsedPattern["season"] =
    /summer/.test(p) || /\bsummer\b/.test(t) ? "summer"
    : /easter/.test(p) || /\beaster\b/.test(t) ? "easter"
    : /christmas|xmas/.test(p) || /\b(christmas|xmas|santa)\b/.test(t) ? "christmas" : null;
  const block = /\bblock\b|\d+[\s-]*week(s)?\s+(course|programme|program)/.test(p);
  const vague = /check|varies|various|monthly|fortnight|every other|alternate|\b(first|second|third|fourth|last|1st|2nd|3rd|4th)\b|irregular|tbc|ad hoc/.test(p);
  let weekdays: number[] = [];
  if (/every day|daily/.test(p)) weekdays = [0, 1, 2, 3, 4, 5, 6];
  else if (/weekday/.test(p)) weekdays = [1, 2, 3, 4, 5];
  else weekdays = DAY_RE.filter(([n]) => p.includes(n)).map(([, i]) => i);
  const weekly = !vague && weekdays.length > 0 && /every|each|weekly|daily|weekday|^\s*(mon|tue|wed|thu|fri|sat|sun)/.test(p);
  return { kind: weekly ? "weekly" : "vague", weekdays: weekly ? weekdays : [], termOnly, season, block };
}

function seasonWindow(season: "summer" | "easter" | "christmas", d: string): boolean {
  const b = breakOn(d);
  return !!b && b.name === season;
}

// ───────────── core: does this event run on date d? ─────────────

interface Resolved {
  exceptions: Set<string>;
  pauses: { from: string; to: string; reason?: string }[];
  confirmed: string[] | null;
  startDate: string;
  endDate: string | null;
  scheduleConfirmed: boolean;
  parsed: ParsedPattern | null;     // null for one-offs
  oneOff: boolean;
}

function resolve(e: ScheduleEvent): Resolved {
  const exceptions = new Set(parseJson<string[]>(e.exceptions, []).filter(isDateStr));
  const pauses = parseJson<{ from: string; to: string; reason?: string }[]>(e.pauses, [])
    .filter(p => p && isDateStr(p.from) && isDateStr(p.to));
  const cd = parseJson<string[]>(e.confirmedDates, []).filter(isDateStr);
  const hasPattern = !!(e.recurring && e.recurrencePattern);
  return {
    exceptions, pauses,
    confirmed: cd.length ? cd.sort() : null,
    startDate: isDateStr(e.startDate) ? e.startDate! : e.date,
    endDate: isDateStr(e.endDate) ? e.endDate! : null,
    scheduleConfirmed: !!e.scheduleConfirmed || cd.length > 0,
    parsed: hasPattern ? parsePattern(e.recurrencePattern, e.title) : null,
    oneOff: !hasPattern && cd.length === 0,
  };
}

function runsOn(r: Resolved, d: string): boolean {
  if (r.exceptions.has(d)) return false;
  if (r.pauses.some(p => d >= p.from && d <= p.to)) return false;
  if (d < r.startDate) return false;
  if (r.endDate && d > r.endDate) return false;
  if (r.confirmed) return r.confirmed.includes(d);
  if (r.oneOff) return d === r.startDate;
  const p = r.parsed!;
  if (p.kind !== "weekly") return false;
  if (!p.weekdays.includes(weekdayOf(d))) return false;
  if (p.block && !(r.endDate)) return false;         // blocks need real start+end
  if (p.season && !seasonWindow(p.season, d)) return false;
  if (p.termOnly && breakOn(d)) return false;
  if (isPublicHolidayClosure(d)) return false;
  return true;
}

function isFinishedToday(e: ScheduleEvent, nowMin: number): boolean {
  const end = e.endTime ? mins(e.endTime) : mins(e.startTime) + 120;
  return nowMin >= end;
}

/** Does the event have a (still-bookable) session on date d at the given "now"? */
export function occursOn(e: ScheduleEvent, d: string, now: Date = new Date()): boolean {
  const n = londonNow(now);
  if (d < n.date) return false;
  if (!runsOn(resolve(e), d)) return false;
  if (d === n.date && isFinishedToday(e, n.minutes)) return false;
  return true;
}

export function datesInRange(e: ScheduleEvent, from: string, to: string, now: Date = new Date()): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (occursOn(e, d, now)) out.push(d);
  return out;
}

const LOOKAHEAD_DAYS = 120;
const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

function weekdayLabel(days: number[]): string {
  if (days.length === 7) return "Usually every day";
  if (days.length === 5 && !days.includes(0) && !days.includes(6)) return "Usually weekdays";
  return "Usually " + days.map(d => DAY_NAMES[d]).join(" and ");
}

/** Full schedule view for one event. */
export function scheduleInfo(e: ScheduleEvent, now: Date = new Date()): ScheduleInfo {
  const n = londonNow(now);
  const r = resolve(e);
  const status: DateStatus = r.scheduleConfirmed ? "confirmed" : "unconfirmed";
  const unconfirmedNote = "Not confirmed with the organiser. Check before you go.";
  const none = (state: ScheduleState, label: string, note: string | null): ScheduleInfo =>
    ({ state, nextDate: null, upcoming: [], status: null, label, note });

  // Ended?
  if (r.endDate && r.endDate < n.date) return none("ended", "Finished", null);

  const upcoming: string[] = [];
  const horizonEnd = addDays(n.date, LOOKAHEAD_DAYS);
  for (let d = n.date; d <= horizonEnd && upcoming.length < 3; d = addDays(d, 1)) {
    if (occursOn(e, d, now)) upcoming.push(d);
  }

  if (r.oneOff) {
    if (upcoming.length) {
      return { state: "dated", nextDate: upcoming[0], upcoming, status,
        label: status === "confirmed" ? "Date confirmed" : "Date not confirmed",
        note: status === "confirmed" ? null : unconfirmedNote };
    }
    const wasToday = e.date === n.date;
    return { ...none("ended", "Finished", null), finishedToday: wasToday };
  }

  if (r.confirmed) {
    if (upcoming.length) return { state: "dated", nextDate: upcoming[0], upcoming, status: "confirmed", label: "Dates confirmed", note: null };
    return none("ended", "Finished", null);
  }

  const p = r.parsed!;
  if (p.kind !== "weekly" || (p.block && !r.endDate)) {
    return none("discovery", "Regular group", "This group does not publish fixed dates here. Check with the organiser before you go.");
  }

  // Explicit pause covering today, or term-only group during a break.
  const activePause = r.pauses.find(x => n.date >= x.from && n.date <= x.to);
  const brk = p.termOnly ? breakOn(n.date) : null;
  if (activePause || brk) {
    const why = activePause?.reason || (brk ? `${brk.name} break` : "break");
    return none("paused", "On a break", `Paused for ${why}. Check with the organiser for the restart date.`);
  }

  if (p.season && !seasonWindow(p.season, n.date) && upcoming.length === 0) {
    return none("out-of-season", `${p.season[0].toUpperCase()}${p.season.slice(1)} only`, null);
  }

  if (!upcoming.length) {
    // Weekly pattern but nothing within the lookahead window (e.g. long season gap)
    return none(p.season ? "out-of-season" : "discovery", "Regular group", "No upcoming dates found. Check with the organiser.");
  }

  const base = weekdayLabel(p.weekdays) + (p.termOnly ? " in term time" : "");
  return {
    state: "dated", nextDate: upcoming[0], upcoming, status,
    label: status === "confirmed" ? base : base,
    note: status === "confirmed" ? null : unconfirmedNote,
  };
}

// ───────────── day filters ─────────────

export type DayFilter = "today" | "tomorrow" | "this-week" | "thisweek" | "weekend";

export function dayRange(filter: string, now: Date = new Date()): { from: string; to: string } | null {
  const t = londonNow(now).date;
  const dow = weekdayOf(t);
  switch (filter) {
    case "today": return { from: t, to: t };
    case "tomorrow": return { from: addDays(t, 1), to: addDays(t, 1) };
    case "this-week": case "thisweek": return { from: t, to: addDays(t, 6) };
    case "weekend": {
      if (dow === 0) return { from: t, to: t };                 // Sunday: only today is left
      const sat = addDays(t, 6 - dow);
      return { from: sat, to: addDays(sat, 1) };
    }
    default: return null;
  }
}

// ───────────── presentation helpers (shared) ─────────────

export function formatDateUK(d: string, opts: "short" | "long" = "short"): string {
  const dt = new Date(toUTC(d));
  return dt.toLocaleDateString("en-GB", opts === "long"
    ? { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }
    : { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export function friendlyDate(d: string, now: Date = new Date()): string {
  const t = londonNow(now).date;
  if (d === t) return "Today";
  if (d === addDays(t, 1)) return "Tomorrow";
  const diff = diffDays(d, t);
  if (diff > 1 && diff < 7) return new Date(toUTC(d)).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return formatDateUK(d);
}

export function isHappeningNow(e: ScheduleEvent, d: string, now: Date = new Date()): boolean {
  const n = londonNow(now);
  if (d !== n.date) return false;
  const s = mins(e.startTime), end = e.endTime ? mins(e.endTime) : s + 120;
  return n.minutes >= s && n.minutes < end;
}
