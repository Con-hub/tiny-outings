export const AGE_BANDS = [
  { id: "baby", label: "Baby", subtitle: "0\u201312 months" },
  { id: "toddler", label: "Toddler", subtitle: "1\u20133 years" },
  { id: "preschooler", label: "Pre-schooler", subtitle: "3\u20135 years" },
] as const;

export const CATEGORIES = [
  { id: "community", label: "Community & Groups", icon: "Users" },
  { id: "classes", label: "Classes & Courses", icon: "GraduationCap" },
  { id: "social", label: "Social & Support", icon: "HeartHandshake" },
  { id: "outdoor", label: "Outdoor & Nature", icon: "TreePine" },
  { id: "storytime", label: "Story Time & Learning", icon: "BookOpen" },
  { id: "arts", label: "Arts & Creative", icon: "Palette" },
  { id: "wellness", label: "Wellness & Fitness", icon: "Dumbbell" },
  { id: "music", label: "Music & Performing", icon: "Music" },
  { id: "daysout", label: "Days Out & Venues", icon: "Ticket" },
  { id: "seasonal", label: "Seasonal & Special", icon: "Star" },
] as const;

export const PLACE_CATEGORIES = [
  { id: "daysout", label: "Days Out", icon: "Ticket" },
  { id: "parks", label: "Parks & Playgrounds", icon: "TreePine" },
  { id: "indoor", label: "Indoor Play", icon: "Blocks" },
  { id: "cafes", label: "Child-Friendly Cafes", icon: "Coffee" },
] as const;

export const CATEGORY_ICON_MAP: Record<string, string> = {
  community: "Users",
  classes: "GraduationCap",
  social: "HeartHandshake",
  outdoor: "TreePine",
  storytime: "BookOpen",
  arts: "Palette",
  wellness: "Dumbbell",
  music: "Music",
  daysout: "Ticket",
  seasonal: "Star",
  parks: "TreePine",
  indoor: "Blocks",
  cafes: "Coffee",
};

export const DAY_FILTERS = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "this-week", label: "This Week" },
  { id: "weekend", label: "Weekend" },
] as const;

export const DISTANCE_OPTIONS = [1, 3, 5, 10, 25, 50] as const;

export const CHILD_FEATURES: Record<string, { label: string }> = {
  "buggy-friendly": { label: "Buggy friendly" },
  "baby-changing": { label: "Baby changing" },
  "breastfeeding-welcome": { label: "Breastfeeding welcome" },
  "parking": { label: "Parking" },
  "highchairs": { label: "Highchairs" },
};

export function getAgeBandInfo(id: string) {
  return AGE_BANDS.find(b => b.id === id);
}

export function getCategoryLabel(id: string) {
  return [...CATEGORIES, ...PLACE_CATEGORIES].find(c => c.id === id)?.label || id;
}

export function formatDistance(miles: number): string {
  if (miles < 0.1) return "Nearby";
  if (miles < 1) return `${(miles).toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function formatCost(cost: number, currency: string, isFree: boolean, preferredCurrency?: string): string {
  if (isFree) return "Free";
  const fmt = (val: number, cur: string) => {
    const sym = cur === "EUR" ? "\u20ac" : "\u00a3";
    return `${sym}${val.toFixed(val % 1 === 0 ? 0 : 2)}`;
  };
  const base = fmt(cost, currency);
  if (preferredCurrency && preferredCurrency !== currency && (preferredCurrency === "GBP" || preferredCurrency === "EUR")) {
    const rate = currency === "GBP" && preferredCurrency === "EUR" ? 1.18 : 0.85;
    const approx = Math.round(cost * rate * 2) / 2;
    return `${base} (~${fmt(approx, preferredCurrency)})`;
  }
  return base;
}

// ── Dates ──────────────────────────────────────────────────────────────────
// All date logic lives in @shared/schedule (UK/Ireland civil time) and is computed
// on the server; the client only formats what it is given.
import { friendlyDate, formatDateUK, addDays, londonNow, type ScheduleInfo } from "@shared/schedule";

export const formatFriendlyDate = (d: string) => friendlyDate(d);
export const formatGroupDate = (d: string) => {
  const t = londonNow().date;
  if (d === t) return "Today";
  if (d === addDays(t, 1)) return "Tomorrow";
  return formatDateUK(d, "long");
};

/** Short line for cards/detail: the date, or an honest "check with organiser". */
export function scheduleSummary(s: ScheduleInfo): { primary: string; secondary: string | null; warn: boolean } {
  if (s.state === "dated" && s.nextDate) {
    return {
      primary: formatFriendlyDate(s.nextDate),
      secondary: s.status === "confirmed" ? "Confirmed" : s.label.startsWith("Usually") ? s.label + " · not confirmed" : "Date not confirmed",
      warn: s.status !== "confirmed",
    };
  }
  if (s.state === "paused") return { primary: "On a break", secondary: s.note, warn: true };
  if (s.state === "ended") return { primary: "Finished", secondary: null, warn: false };
  return { primary: "Dates not listed", secondary: "Check with the organiser", warn: true };
}

/** Generate an .ics file for ONE real upcoming date (never a guessed one). */
export function generateICS(event: { id: number; title: string; description: string; startTime: string; endTime?: string | null; venueName: string; address: string }, date: string, unconfirmed: boolean): string {
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, m => "\\" + m);
  const hm = (t: string) => t.replace(":", "").padEnd(4, "0") + "00";
  const startMin = Number(event.startTime.slice(0, 2)) * 60 + Number(event.startTime.slice(3, 5));
  const endStr = event.endTime ?? `${String(Math.floor((startMin + 60) / 60) % 24).padStart(2, "0")}:${String((startMin + 60) % 60).padStart(2, "0")}`;
  const day = date.replace(/-/g, "");
  const note = unconfirmed ? " Date not confirmed with the organiser. Please check before you go." : "";
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tiny Outings//EN", "BEGIN:VEVENT",
    `UID:tiny-outings-${event.id}-${day}@tinyoutings.app`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;TZID=Europe/London:${day}T${hm(event.startTime)}`,
    `DTEND;TZID=Europe/London:${day}T${hm(endStr)}`,
    `SUMMARY:${esc(event.title)}`,
    `DESCRIPTION:${esc(event.description.slice(0, 160) + note)}`,
    `LOCATION:${esc(`${event.venueName}, ${event.address}`)}`,
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

/** Download a string as a file */
export function downloadFile(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Pick the single best badge for an event card ("Free" is shown in the price slot). */
export function pickCardBadge(event: { isFree: boolean; category: string; childFeatures: string }): { label: string; className: string } | null {
  const features: string[] = JSON.parse(event.childFeatures);
  const indoorCats = ["classes", "community", "arts", "music", "storytime", "indoor"];
  if (indoorCats.includes(event.category)) return { label: "Indoor", className: "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300" };
  if (features.includes("buggy-friendly")) return { label: "Buggy friendly", className: "bg-accent text-accent-foreground" };
  if (features.includes("baby-changing")) return { label: "Baby-friendly", className: "bg-accent text-accent-foreground" };
  return null;
}

/** Helper sentence for event context */
export function getHelperSentence(event: { category: string; isFree: boolean; childFeatures: string; recurring: boolean }): string {
  const features: string[] = JSON.parse(event.childFeatures);
  const indoor = ["classes", "community", "arts", "music", "storytime", "indoor"].includes(event.category);
  const hasBuggy = features.includes("buggy-friendly");
  const hasBreastfeeding = features.includes("breastfeeding-welcome");
  
  if (indoor && hasBuggy) return "Great for a rainy day. Buggy friendly.";
  if (indoor && hasBreastfeeding) return "Indoor session. Breastfeeding welcome.";
  if (indoor) return "Indoor event — good for any weather.";
  if (event.category === "outdoor" && hasBuggy) return "Good with a pram. Outdoor activity.";
  if (event.category === "outdoor") return "Outdoor activity — dress for the weather.";
  if (event.category === "wellness") return "A little time for you, too.";
  if (event.recurring) return "Runs regularly — a great one to get into.";
  if (event.isFree) return "Free to attend. No booking needed.";
  return "";
}
