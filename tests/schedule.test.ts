import test from "node:test";
import assert from "node:assert/strict";
import { scheduleInfo, occursOn, dayRange, londonNow, easterSunday, datesInRange, parsePattern, type ScheduleEvent } from "../shared/schedule";

const at = (iso: string) => new Date(iso);
const base: ScheduleEvent = { date: "2026-03-26", startTime: "10:00", endTime: "11:00", recurring: false };
const weekly = (pattern: string, extra: Partial<ScheduleEvent> = {}): ScheduleEvent =>
  ({ ...base, recurring: true, recurrencePattern: pattern, ...extra });

test("London civil time: UTC 23:30 in summer is already tomorrow", () => {
  assert.equal(londonNow(at("2026-07-14T23:30:00Z")).date, "2026-07-15");
  assert.equal(londonNow(at("2026-12-12T23:30:00Z")).date, "2026-12-12"); // GMT in winter
});

test("one-off in the past is ended; today before/after finish; future is dated", () => {
  const e = { ...base, date: "2026-12-12" };
  assert.equal(scheduleInfo(e, at("2026-12-12T09:00:00Z")).state, "dated");
  assert.equal(scheduleInfo(e, at("2026-12-12T10:59:00Z")).state, "dated");   // 10:59 GMT, still on
  assert.equal(scheduleInfo(e, at("2026-12-12T11:00:00Z")).state, "ended");   // finished at 11:00
  assert.equal(scheduleInfo({ ...base, date: "2026-12-11" }, at("2026-12-12T09:00:00Z")).state, "ended");
  assert.equal(scheduleInfo({ ...base, date: "2026-12-13" }, at("2026-12-12T09:00:00Z")).state, "dated");
});

test("July 2026 one-off never appears in December", () => {
  const july = { ...base, date: "2026-07-14" };
  assert.equal(scheduleInfo(july, at("2026-12-12T09:00:00Z")).state, "ended");
  assert.equal(scheduleInfo(july, at("2026-07-14T08:00:00Z")).state, "dated");
});

test("summer-only class does not recur in December, resumes in July", () => {
  const e = weekly("Every Tuesday (summer only)", { date: "2026-07-07" });
  assert.equal(scheduleInfo(e, at("2026-12-12T09:00:00Z")).state, "out-of-season");
  assert.equal(scheduleInfo({ ...weekly("Every Tuesday", { title: "Summer Splash Club", date: "2026-07-07" }) }, at("2026-12-12T09:00:00Z")).state, "out-of-season");
  const july = scheduleInfo(e, at("2026-07-08T09:00:00Z"));
  assert.equal(july.state, "dated");
  assert.equal(july.nextDate, "2026-07-14");
});

test("plain weekly: unconfirmed, next Thursday from Saturday 12 Dec 2026", () => {
  const i = scheduleInfo(weekly("Every Thursday"), at("2026-12-12T09:00:00Z"));
  assert.equal(i.state, "dated");
  assert.equal(i.nextDate, "2026-12-17");
  assert.equal(i.status, "unconfirmed");
  assert.match(i.note!, /Not confirmed/);
});

test("weekly confirmed when organiser confirmed", () => {
  const i = scheduleInfo(weekly("Every Thursday", { scheduleConfirmed: true }), at("2026-12-12T09:00:00Z"));
  assert.equal(i.status, "confirmed");
  assert.equal(i.note, null);
});

test("Christmas Day / Boxing Day / New Year skipped for projected sessions", () => {
  const thu = weekly("Every Thursday");
  assert.equal(occursOn(thu, "2026-12-24", at("2026-12-12T09:00:00Z")), true);  // Thursday 24th
  const fri = weekly("Every Friday");
  assert.equal(occursOn(fri, "2026-12-25", at("2026-12-12T09:00:00Z")), false);
  assert.equal(occursOn(fri, "2027-01-01", at("2026-12-12T09:00:00Z")), false);
  const sat = weekly("Every Saturday");
  assert.equal(occursOn(sat, "2026-12-26", at("2026-12-12T09:00:00Z")), false);
});

test("term-time group pauses over Christmas, Easter and summer; runs in term", () => {
  const t = weekly("Every Wednesday (term time)", { date: "2026-03-25" });
  assert.equal(scheduleInfo(t, at("2026-12-12T09:00:00Z")).nextDate, "2026-12-16");   // last week before break
  assert.equal(scheduleInfo(t, at("2026-12-20T09:00:00Z")).state, "paused");           // Christmas
  assert.equal(scheduleInfo(t, at("2027-01-02T09:00:00Z")).state, "paused");
  assert.equal(scheduleInfo(t, at("2027-01-05T09:00:00Z")).state, "dated");
  const easter = easterSunday(2027);
  assert.equal(easter, "2027-03-28");
  assert.equal(scheduleInfo(t, at("2027-03-30T09:00:00Z")).state, "paused");           // Easter
  assert.equal(scheduleInfo(t, at("2026-07-15T09:00:00Z")).state, "paused");           // summer
  // a non-term weekly group is not paused by school breaks
  assert.equal(scheduleInfo(weekly("Every Wednesday"), at("2026-07-15T09:00:00Z")).state, "dated");
});

test("vague patterns never produce invented dates but stay discoverable", () => {
  for (const p of ["Weekly (check website for day)", "Last Sunday of month", "Every Wednesday (4-week block)", "Every Thursday (5-week block)", "Monthly", "Every other Friday"]) {
    const i = scheduleInfo(weekly(p), at("2026-12-12T09:00:00Z"));
    assert.equal(i.state, "discovery", p);
    assert.equal(i.nextDate, null, p);
    assert.deepEqual(i.upcoming, [], p);
  }
});

test("block with real start/end dates is honoured and finishes", () => {
  const b = weekly("Every Wednesday (4-week block)", { date: "2026-11-04", startDate: "2026-11-04", endDate: "2026-11-25" });
  assert.deepEqual(datesInRange(b, "2026-11-01", "2026-12-31", at("2026-11-01T09:00:00Z")), ["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"]);
  assert.equal(scheduleInfo(b, at("2026-12-12T09:00:00Z")).state, "ended");
});

test("start/end dates, cancellations and explicit pauses are honoured", () => {
  const e = weekly("Every Thursday", {
    startDate: "2026-12-17", endDate: "2027-01-14",
    exceptions: JSON.stringify(["2026-12-24"]),
    pauses: JSON.stringify([{ from: "2026-12-28", to: "2027-01-04", reason: "Christmas" }]),
  });
  const now = at("2026-12-12T09:00:00Z");
  assert.deepEqual(datesInRange(e, "2026-12-01", "2027-02-01", now), ["2026-12-17", "2027-01-07", "2027-01-14"]);
  assert.equal(scheduleInfo(e, at("2027-01-15T09:00:00Z")).state, "ended");
  assert.equal(scheduleInfo(e, at("2026-12-30T09:00:00Z")).state, "paused");
});

test("confirmed dates are used exactly, minus exceptions, and are confirmed", () => {
  const e = weekly("Every Thursday", { confirmedDates: JSON.stringify(["2026-12-17", "2026-12-24", "2027-01-07"]), exceptions: JSON.stringify(["2026-12-24"]) });
  const i = scheduleInfo(e, at("2026-12-12T09:00:00Z"));
  assert.deepEqual(i.upcoming, ["2026-12-17", "2027-01-07"]);
  assert.equal(i.status, "confirmed");
});

test("weekly session finishes today after its end time, next one is a week later", () => {
  const sat = weekly("Every Saturday");
  assert.equal(scheduleInfo(sat, at("2026-12-12T10:30:00Z")).nextDate, "2026-12-12");
  assert.equal(scheduleInfo(sat, at("2026-12-12T11:00:00Z")).nextDate, "2026-12-19");
});

test("day ranges: weekend on Saturday, Sunday and Monday; this week is 7 days", () => {
  assert.deepEqual(dayRange("weekend", at("2026-12-12T09:00:00Z")), { from: "2026-12-12", to: "2026-12-13" });
  assert.deepEqual(dayRange("weekend", at("2026-12-13T09:00:00Z")), { from: "2026-12-13", to: "2026-12-13" });
  assert.deepEqual(dayRange("weekend", at("2026-12-14T09:00:00Z")), { from: "2026-12-19", to: "2026-12-20" });
  assert.deepEqual(dayRange("this-week", at("2026-12-12T09:00:00Z")), { from: "2026-12-12", to: "2026-12-18" });
  assert.deepEqual(dayRange("tomorrow", at("2026-12-31T23:30:00Z")), { from: "2027-01-01", to: "2027-01-01" });
});

test("pattern parser", () => {
  assert.deepEqual(parsePattern("Every Wednesday and Friday").weekdays, [3, 5]);
  assert.deepEqual(parsePattern("Every weekday").weekdays, [1, 2, 3, 4, 5]);
  assert.equal(parsePattern("Every Monday (term time)").termOnly, true);
});

test("legacy March 2026 seed rows project forward but unconfirmed; March one-offs are gone", () => {
  assert.equal(scheduleInfo({ ...base, date: "2026-04-04" }, at("2026-12-12T09:00:00Z")).state, "ended");
  const w = scheduleInfo(weekly("Every Thursday", { date: "2026-03-26" }), at("2026-12-12T09:00:00Z"));
  assert.equal(w.status, "unconfirmed");
});
