import { asyncHandler } from "../utils/asynchandler.js";
import { availableSlots, cfg, validTz, fmtFullIn } from "../utils/slots.js";
import { findByToken, actMethod, actSlot } from "../utils/meetingFlow.js";
import { viewTz } from "../utils/meetingMessages.js";

/*
 * Public JSON API for a booking page hosted elsewhere (e.g. inside the admin app, see ADMIN_BOOKING_URL).
 * The secret token from the email link is the only credential.
 */
const summary = (a) => a.meeting.state === "scheduled" && a.meeting.slotStart
  ? { startsAt: a.meeting.slotStart, startsAtText: fmtFullIn(new Date(a.meeting.slotStart), viewTz(a)), meetLink: a.meeting.meetLink || "", mode: a.meeting.method, timezone: viewTz(a) }
  : null;

// GET /api/booking/:token
export const getBookingPage = asyncHandler(async (req, res) => {
  const a = await findByToken(req.params.token);
  if (!a) return res.status(404).json({ error: "This booking link is not valid." });
  const scheduled = summary(a);
  const slots = scheduled ? [] : (await availableSlots()).map((d) => Math.floor(+d / 1000));
  res.json({ name: a.contact.fullName, reference: a.reference, scheduled, slots, defaultTimezone: viewTz(a), consultantTimezone: cfg().tz, minutes: cfg().slot, mode: "google_meet" });
});

// POST /api/booking/:token   { ts: <epoch seconds>, tz: "Asia/Kolkata" }
export const createBooking = asyncHandler(async (req, res) => {
  const a = await findByToken(req.params.token);
  if (!a) return res.status(404).json({ error: "This booking link is not valid." });
  if (a.meeting.state === "scheduled") return res.status(409).json({ error: "A meeting is already scheduled.", scheduled: summary(a) });
  const ts = Number(req.body?.ts);
  if (!ts) return res.status(422).json({ error: "Please select a date and time." });
  await actMethod(a, "google_meet", "web");
  const r = await actSlot(a, ts, "web", { tz: validTz(req.body?.tz) ? req.body.tz : undefined });
  if (r.taken) return res.status(409).json({ error: "Sorry, that time is no longer available. Please choose another." });
  if (r.error || r.needMethod) return res.status(422).json({ error: "Please choose a valid date and time." });
  res.status(201).json({ ok: true, scheduled: summary(a) });
});
