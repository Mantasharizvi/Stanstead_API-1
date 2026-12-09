import Assessment from "../models/Assessment.modal.js";

/*
 * Consultation slot generator (no external libraries).
 *   MEET_TIMEZONE            IANA zone of the consultants        (default America/Toronto)
 *   MEET_DAYS                working days, 0=Sun..6=Sat           (default 1,2,3,4,5)
 *   MEET_HOURS               daily window "HH:MM-HH:MM"           (default 10:00-17:00)
 *   MEET_SLOT_MINUTES        length of one consultation           (default 30)
 *   MEET_MIN_NOTICE_HOURS    earliest bookable time from now      (default 3)
 *   MEET_LOOKAHEAD_DAYS      how far ahead people can book        (default 7)
 */
export const cfg = () => {
  const [from = "10:00", to = "17:00"] = (process.env.MEET_HOURS || "10:00-17:00").split("-");
  const mins = (t) => { const [h, m = 0] = t.trim().split(":").map(Number); return h * 60 + m; };
  return {
    tz: process.env.MEET_TIMEZONE || "America/Toronto",
    days: (process.env.MEET_DAYS || "1,2,3,4,5").split(",").map((x) => Number(x.trim())),
    from: mins(from),
    to: mins(to),
    slot: Math.max(10, Number(process.env.MEET_SLOT_MINUTES) || 30),
    notice: Number(process.env.MEET_MIN_NOTICE_HOURS ?? 3),
    ahead: Math.min(30, Number(process.env.MEET_LOOKAHEAD_DAYS) || 7),
  };
};

const parts = (ts, tz) => {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric", weekday: "short",
  });
  return Object.fromEntries(f.formatToParts(new Date(ts)).map((p) => [p.type, p.value]));
};

/* Offset (ms) of `tz` from UTC at instant `ts`. */
const offset = (ts, tz) => {
  const p = parts(ts, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ts / 1000) * 1000;
};

/* Wall-clock time in `tz` -> UTC milliseconds (handles DST). */
export const zonedToUtc = (y, mo, d, h, mi, tz) => {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ts = guess - offset(guess, tz);
  ts = guess - offset(ts, tz);
  return ts;
};

const DAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/* All candidate slots (Date[]) in the booking window, taken ones removed. */
export const availableSlots = async (now = new Date()) => {
  const c = cfg();
  const taken = new Set(
    (await Assessment.find({ "meeting.slotStart": { $gte: now } }).select("meeting.slotStart").lean().catch(() => []))
      .map((x) => +new Date(x.meeting.slotStart))
  );
  const earliest = +now + c.notice * 3600000;
  const out = [];
  for (let i = 0; i <= c.ahead + 2 && out.length < 400; i++) {
    const day = parts(+now + i * 86400000, c.tz);
    if (!c.days.includes(DAYS[day.weekday])) continue;
    for (let m = c.from; m + c.slot <= c.to; m += c.slot) {
      const ts = zonedToUtc(+day.year, +day.month, +day.day, Math.floor(m / 60), m % 60, c.tz);
      if (ts >= earliest && ts <= +now + c.ahead * 86400000 && !taken.has(ts)) out.push(new Date(ts));
    }
  }
  return out;
};

/* Is this exact instant a valid, still free slot? */
export const isBookable = async (ts, now = new Date()) =>
  (await availableSlots(now)).some((d) => +d === +ts);

/* Up to `max` slots spread over the next days (for WhatsApp's 10-row list). */
export const pickSpread = (slots, max = 10) => {
  const byDay = new Map();
  const c = cfg();
  for (const s of slots) {
    const p = parts(+s, c.tz);
    const k = `${p.year}-${p.month}-${p.day}`;
    byDay.set(k, [...(byDay.get(k) || []), s]);
  }
  const days = [...byDay.values()];
  const out = [];
  const per = days.length >= 4 ? 3 : days.length === 3 ? 4 : days.length === 2 ? 5 : max;
  for (const list of days) {
    const n = Math.min(per, list.length);
    for (let i = 0; i < n; i++) out.push(list[n === 1 ? 0 : Math.round((i * (list.length - 1)) / (n - 1))]);
  }
  return [...new Set(out)].slice(0, max);
};

export const groupByDay = (slots) => {
  const c = cfg();
  const map = new Map();
  for (const s of slots) {
    const label = new Intl.DateTimeFormat("en-GB", { timeZone: c.tz, weekday: "long", day: "numeric", month: "long" }).format(s);
    map.set(label, [...(map.get(label) || []), s]);
  }
  return [...map.entries()];
};

export const tzName = () => {
  const c = cfg();
  const short = new Intl.DateTimeFormat("en-US", { timeZone: c.tz, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
  return short || c.tz;
};

export const fmtTime = (d) =>
  new Intl.DateTimeFormat("en-US", { timeZone: cfg().tz, hour: "numeric", minute: "2-digit" }).format(d);
export const fmtDay = (d) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: cfg().tz, weekday: "short", day: "numeric", month: "short" }).format(d);
export const fmtFull = (d) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: cfg().tz, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d) +
  " at " + fmtTime(d) + " " + tzName();
/* e.g. "Wed 3 Dec, 10:00 AM" (<= 24 chars: WhatsApp list row title limit) */
export const fmtShort = (d) => `${fmtDay(d)}, ${fmtTime(d)}`;

/* e.g. "Eastern Standard Time" */
export const tzLong = () =>
  new Intl.DateTimeFormat("en-US", { timeZone: cfg().tz, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value || cfg().tz;

/* ---------- automatic "next day" slot ---------- */
const dateKey = (ts) => { const p = parts(ts, cfg().tz); return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`; };

/* Calendar date (in the consultants' timezone) of the day after `from`. */
export const nextDayKey = (from) => {
  const p = parts(+from, cfg().tz);
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day + 1)).toISOString().slice(0, 10);
};

/*
 * First free slot on the day after `from` (or the next working day with a free slot).
 * When the client's timezone is known we prefer a slot that is between 08:00 and 21:00 for them.
 */
export const pickAutoSlot = (slots, from = new Date(), clientZone = null) => {
  const target = nextDayKey(from);
  const later = slots.filter((s) => dateKey(+s) >= target);
  const friendly = (s) => { if (!clientZone) return true; const p = parts(+s, clientZone); const m = Number(p.hour) * 60 + Number(p.minute); return m >= 480 && m <= 1260; };
  return later.find(friendly) || later[0] || null;
};

/* A slot shown in another timezone, e.g. "Sat 5 Dec, 8:30 PM India Standard Time". */
export const fmtLocal = (d, zone) => {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short" }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(d);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "long" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value || zone;
  return `${day}, ${time} ${name}`;
};


/* ---------- formatting in ANY timezone (the client's own) ---------- */
export const validTz = (z) => {
  if (typeof z !== "string" || !z || z.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return true; } catch { return false; }
};
export const zoneLong = (d, zone) =>
  new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "long" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value || zone;
export const fmtDateIn = (d, zone) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d);
export const fmtTimeIn = (d, zone) =>
  new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(d);
export const fmtFullIn = (d, zone) => `${fmtDateIn(d, zone)} at ${fmtTimeIn(d, zone)} ${zoneLong(d, zone)}`;
