import Booking from "../models/Booking.modal.js";
import Assessment from "../models/Assessment.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId } from "../utils/helper.js";
import { actCancel } from "../utils/meetingFlow.js";

/* Admin panel: bookings made on the booking page. Admin sees all; a consultant only bookings of assigned assessments. */
const STATUSES = ["scheduled", "rescheduled", "cancelled", "completed", "no_show"];
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isAdmin = (req) => req.user?.role === "admin";

const scope = async (req, filter) => {
  if (isAdmin(req)) return filter;
  const ids = await Assessment.find({ assignedTo: req.user.id }).distinct("_id");
  return { ...filter, assessment: { $in: ids } };
};

const findBooking = async (req) => {
  if (!validId(req.params.id)) throw fail(404, "Booking not found");
  const b = await Booking.findById(req.params.id);
  if (!b) throw fail(404, "Booking not found");
  if (!isAdmin(req) && !(await Assessment.exists({ _id: b.assessment, assignedTo: req.user.id }))) throw fail(403, "Forbidden");
  return b;
};

// GET /api/admin/bookings?status=&from=&to=&q=&page=&limit=
export const listBookings = asyncHandler(async (req, res) => {
  const { status, from, to, q } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  let filter = {};
  if (status) {
    if (!STATUSES.includes(status)) throw fail(422, "Invalid status");
    filter.status = status;
  }
  const range = {};
  if (from) { const d = new Date(from); if (isNaN(d)) throw fail(422, "Invalid from date"); range.$gte = d; }
  if (to) { const d = new Date(to); if (isNaN(d)) throw fail(422, "Invalid to date"); range.$lte = d; }
  if (Object.keys(range).length) filter.startsAt = range;
  if (q) {
    const re = new RegExp(escapeRe(String(q).slice(0, 80)), "i");
    filter.$or = [{ "client.name": re }, { "client.email": re }, { "client.phone": re }, { reference: re }];
  }
  filter = await scope(req, filter);
  const [items, total] = await Promise.all([
    Booking.find(filter).sort({ startsAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Booking.countDocuments(filter),
  ]);
  res.json({ items, total, page, pages: Math.ceil(total / limit) || 1 });
});

// GET /api/admin/bookings/:id  (+ reminder progress and mail log from the assessment)
export const getBooking = asyncHandler(async (req, res) => {
  const b = await findBooking(req);
  const a = await Assessment.findById(b.assessment).select("meeting.reminders meeting.notices meeting.state reference").lean();
  res.json({ ...b.toObject(), reminders: a?.meeting?.reminders || [], mailLog: a?.meeting?.notices || [] });
});

// PATCH /api/admin/bookings/:id/cancel  { reason }
export const cancelBooking = asyncHandler(async (req, res) => {
  const b = await findBooking(req);
  if (b.status !== "scheduled") throw fail(409, "Only a scheduled booking can be cancelled");
  const a = await Assessment.findById(b.assessment);
  if (!a) throw fail(404, "Assessment not found");
  await actCancel(a, { by: req.user?.name || req.user?.email || "admin", reason: String(req.body?.reason || "").slice(0, 300) });
  res.json(await Booking.findById(b._id).lean());
});

// PATCH /api/admin/bookings/:id/status  { status: "completed" | "no_show" }
export const setBookingStatus = asyncHandler(async (req, res) => {
  const b = await findBooking(req);
  const status = req.body?.status;
  if (!["completed", "no_show"].includes(status)) throw fail(422, "Status must be completed or no_show");
  if (b.status !== "scheduled") throw fail(409, "Only a scheduled booking can be updated");
  b.status = status;
  b.history.push({ at: new Date(), action: status, note: `by ${req.user?.name || req.user?.email || "admin"}` });
  await b.save();
  res.json(b);
});
