import crypto from "crypto";
import Assessment from "../models/Assessment.modal.js";
import Task from "../models/Task.modal.js";
import Booking from "../models/Booking.modal.js";
import { mail } from "./sendEmail.js";
import * as WA from "./whatsapp.js";
import { createCalendarEvent, deleteCalendarEvent } from "./googleMeet.js";
import { availableSlots, isBookable, pickSpread, fmtShort, fmtFull, tzName, pickAutoSlot, cfg } from "./slots.js";
import { clientTz } from "./clientTz.js";
import {
  wa, meetingUrl, getContact, METHOD_LABEL, autoDelayMinutes, flowMode, reminderMinutes, emailBookInvite, emailCancelled,
  emailInvite, emailScheduled, emailDeclined, emailTeamBooked, buildIcs, emailWelcome, emailReminder,
} from "./meetingMessages.js";

/*
 * Meeting flow (shared by email links and WhatsApp replies):
 *
 *   invited ──yes──▶ awaiting_method ──method──▶ awaiting_time ──slot──▶ scheduled
 *      └────no────▶ declined  (can change their mind: declined ──yes──▶ awaiting_method)
 *   scheduled ──reschedule──▶ awaiting_time
 *
 * `via` is "web" (email link) or "whatsapp".
 */
const TOKEN_RE = /^[a-f0-9]{32}$/;
const WINDOW_MS = 23 * 3600 * 1000; /* WhatsApp free-form messages allowed 24h after the user's last message */
const waOpen = (a) => a.meeting?.waLastInboundAt && Date.now() - +a.meeting.waLastInboundAt < WINDOW_MS;

export const findByToken = async (token) =>
  TOKEN_RE.test(String(token || "")) ? Assessment.findOne({ "meeting.token": String(token) }) : null;

/* Runs one delivery, records the outcome on the assessment (saved by the caller). */
const deliver = async (a, channel, kind, fn) => {
  const n = { channel, kind, at: new Date(), status: "sent" };
  try {
    const r = await fn();
    if (r?.skipped) { n.status = "skipped"; n.error = channel === "email" ? "SMTP not configured" : "not configured"; }
    else n.providerId = typeof r === "string" ? r : r?.messageId || "";
  } catch (e) {
    n.status = "failed";
    n.error = String(e.message).slice(0, 300);
    console.error(`[meeting] ${channel}/${kind} failed for ${a.reference}:`, n.error);
  }
  a.meeting.notices.push(n);
  return n;
};

const sendEmail = (a, kind, msg, extra = {}) =>
  deliver(a, "email", kind, () => mail(a.contact.email, msg.subject, msg.html, { full: msg.full, ...extra }));
const sendWa = (a, kind, fn) =>
  deliver(a, "whatsapp", kind, async () => {
    if (!a.meeting.waPhone) throw Error("No valid WhatsApp number");
    if (!WA.waConfigured()) return { skipped: true };
    return fn(a.meeting.waPhone);
  });

/* ---------- Flow settings (see flowMode in meetingMessages.js) ----------
 *   MEETING_FLOW                 "book" (default) | "auto" | "choice"
 *   MEETING_AUTO_DELAY_MINUTES   delay before the 2nd mail (default 1 in book mode, 2 in auto mode)
 *   MEET_REMINDERS               minutes before the meeting, default "1440,60,15,5" (1 day, 1 hour, 15 min, 5 min)
 */
export const meetingAuto = () => flowMode() !== "choice";
const autoDelayMs = () => autoDelayMinutes() * 60000;

/* Reminders whose time already passed when the meeting is booked are skipped (never sent late). */
const setReminders = (a, start, now = new Date()) => {
  a.meeting.reminders = reminderMinutes().map((min) => {
    const dueAt = new Date(+start - min * 60000);
    return { kind: `r${min}`, minutes: min, dueAt, status: dueAt <= now ? "skipped" : "pending" };
  });
};
/* nextActionAt = earliest thing the scheduler still has to do for this lead. */
const recomputeNext = (a) => {
  const times = [];
  if (["auto_pending", "book_pending"].includes(a.meeting.state) && a.meeting.scheduleDueAt) times.push(+a.meeting.scheduleDueAt);
  if (a.meeting.state === "scheduled") for (const r of a.meeting.reminders || []) if (r.status === "pending") times.push(+r.dueAt);
  a.meeting.nextActionAt = times.length ? new Date(Math.min(...times)) : undefined;
  a.markModified("meeting.nextActionAt");
};

/* ---------- 1. Start: thank-you + "arrange a meeting?" on email and WhatsApp ---------- */
export const startMeetingFlow = (original) =>
  start(original).catch((e) => console.error("[meeting] could not start flow:", e.stack || e.message));

const start = async (original) => {
  const a = (await Assessment.findById(original._id)) || original; /* fresh copy: the CRM sync saves the same record */
  if (a.meeting?.state && a.meeting.state !== "none") return;
  if (!a.contact?.email || a.contact.fullName === "Anonymized") return;
  a.meeting = {
    token: crypto.randomBytes(16).toString("hex"),
    state: "invited",
    invitedAt: new Date(),
    waPhone: WA.normalizePhone(a.contact.phone) || undefined,
    notices: [],
  };
  if (meetingAuto()) {
    /* Confirmation + thank-you now; the "meeting scheduled" mail follows in ~2 minutes (see runScheduler). */
    a.meeting.state = flowMode() === "book" ? "book_pending" : "auto_pending";
    a.meeting.scheduleDueAt = new Date(Date.now() + autoDelayMs());
    a.meeting.nextActionAt = a.meeting.scheduleDueAt;
    await a.save();
    await sendEmail(a, "welcome", emailWelcome(a, await getContact()));
    await a.save();
    return;
  }
  await a.save();
  const t = a.meeting.token;
  const first = String(a.contact.fullName).trim().split(/\s+/)[0];
  await Promise.all([
    sendEmail(a, "invite", await emailInvite(a)),
    sendWa(a, "invite", (to) => {
      if (!process.env.WHATSAPP_TEMPLATE_NAME) throw Error("WHATSAPP_TEMPLATE_NAME not set");
      return WA.sendTemplate(to, process.env.WHATSAPP_TEMPLATE_NAME, [first, a.reference].slice(0, process.env.WHATSAPP_TEMPLATE_VARIABLES ? Number(process.env.WHATSAPP_TEMPLATE_VARIABLES) : 2), [`mtg:yes:${t}`, `mtg:no:${t}`]);
    }),
  ]);
  await a.save();
};

/* ---------- 2. Actions ---------- */
const touch = (a, via) => {
  a.meeting.respondedAt = new Date();
  a.meeting.respondedVia = via;
};
const note = (a, text) => a.notes.push({ text, by: "system", at: new Date() });

export const actYes = async (a, via) => {
  if (a.meeting.state === "scheduled") return { scheduled: true };
  a.meeting.state = "awaiting_method";
  touch(a, via);
  await a.save();
  return { ok: true };
};

export const actNo = async (a, via) => {
  if (a.meeting.state === "scheduled") return { scheduled: true };
  if (a.meeting.state === "declined") return { ok: true, already: true };
  a.meeting.state = "declined";
  touch(a, via);
  note(a, `Client declined the consultation meeting (via ${via === "whatsapp" ? "WhatsApp" : "email link"}).`);
  const c = await getContact();
  await Promise.all([
    via === "whatsapp"
      ? sendWa(a, "declined", (to) => WA.sendText(to, wa.declined(c)))
      : sendEmail(a, "declined", emailDeclined(a, c)),
  ]);
  await a.save();
  return { ok: true };
};

export const actMethod = async (a, method, via) => {
  if (!METHOD_LABEL[method]) return { error: "Invalid method" };
  if (a.meeting.state === "scheduled") return { scheduled: true };
  a.meeting.method = method;
  a.meeting.state = "awaiting_time";
  touch(a, via);
  await a.save();
  return { ok: true };
};

export const actSlot = async (a, epochSeconds, via, opts = {}) => {
  const start = new Date(Number(epochSeconds) * 1000);
  if (isNaN(start)) return { error: "Invalid time" };
  if (a.meeting.state === "scheduled" && +a.meeting.slotStart === +start) return { scheduled: true };
  if (a.meeting.state === "scheduled") return { scheduled: true };
  if (!a.meeting.method) return { needMethod: true };
  if (!(await isBookable(start))) return { taken: true };

  /* Reserve first (unique index blocks double booking), then create the calendar event. */
  const prevState = a.meeting.state;
  if (opts.tz) a.meeting.clientTz = opts.tz; /* mails are written in the timezone the client picked */
  a.meeting.slotStart = start;
  a.meeting.slotLabel = fmtFull(start);
  a.meeting.state = "scheduled";
  a.meeting.scheduleDueAt = undefined;
  setReminders(a, start);
  recomputeNext(a);
  touch(a, via);
  try {
    await a.save();
  } catch (e) {
    a.meeting.slotStart = undefined;
    a.meeting.state = prevState === "auto_pending" ? "awaiting_time" : "awaiting_time";
    a.meeting.reminders = [];
    a.meeting.nextActionAt = undefined;
    if (e?.code === 11000) return { taken: true };
    throw e;
  }

  try {
    const ev = await createCalendarEvent({ a, start, method: a.meeting.method });
    a.meeting.meetLink = ev.meetLink || undefined;
    a.meeting.eventId = ev.eventId || undefined;
  } catch (e) {
    console.error("[meeting] calendar event failed:", e.message);
    a.meeting.notices.push({ channel: "google", kind: "calendar", status: "failed", error: e.message.slice(0, 300), at: new Date() });
  }

  /* The admin's booking record (shown in the Bookings list). */
  await Booking.create({
    assessment: a._id, reference: a.reference,
    client: { name: a.contact.fullName, email: a.contact.email, phone: a.contact.phone },
    service: a.serviceTitle || a.service, startsAt: start, endsAt: new Date(+start + cfg().slot * 60000),
    clientTz: a.meeting.clientTz, consultantTz: cfg().tz, mode: a.meeting.method, meetLink: a.meeting.meetLink, calendarEventId: a.meeting.eventId,
    status: "scheduled", bookedVia: via, history: [{ action: "booked", note: `via ${via}` }],
  }).catch((e) => console.error("[meeting] booking record failed:", e.message));

  a.consultation = {
    requested: true,
    requestedAt: a.consultation?.requestedAt || new Date(),
    preferredTime: a.meeting.slotLabel,
    contactMethod: a.meeting.method === "google_meet" ? "video" : "whatsapp",
  };
  a.status = ["new", "consultation_requested"].includes(a.status) ? "consultation_requested" : a.status;
  note(a, `Meeting scheduled: ${a.meeting.slotLabel} – ${METHOD_LABEL[a.meeting.method]}${a.meeting.meetLink ? " – " + a.meeting.meetLink : ""}`);
  await Task.create({
    assessment: a._id,
    title: `${METHOD_LABEL[a.meeting.method]} with ${a.contact.fullName} (${a.reference})`,
    dueAt: start,
    assignedTo: a.assignedTo || undefined,
    createdBy: "system",
  }).catch((e) => console.error("[meeting] task failed:", e.message));
  await a.save();

  /* Confirmations: email always (with calendar invite), WhatsApp when the 24h window is open, team always. */
  const ics = { icalEvent: { method: "REQUEST", content: buildIcs(a) } };
  const contact = await getContact();
  await Promise.all([
    sendEmail(a, "scheduled", emailScheduled(a, contact), ics),
    via === "whatsapp" || waOpen(a) ? sendWa(a, "scheduled", (to) => WA.sendText(to, wa.scheduled(a))) : null,
    deliver(a, "team", "booked", () => {
      const m = emailTeamBooked(a);
      return mail(process.env.MAIL_TEAM, m.subject, m.html, { full: true });
    }),
  ]);
  await a.save();
  return { ok: true };
};

export const actReschedule = async (a, via) => {
  if (a.meeting.state !== "scheduled") return { ok: true };
  const was = a.meeting.slotLabel;
  await deleteCalendarEvent(a.meeting.eventId);
  a.meeting.slotStart = undefined;
  a.meeting.slotLabel = undefined;
  a.meeting.eventId = undefined;
  a.meeting.meetLink = undefined;
  a.meeting.state = "awaiting_time";
  a.meeting.reminders = [];
  a.meeting.nextActionAt = undefined;
  await Booking.updateMany({ assessment: a._id, status: "scheduled" }, { $set: { status: "rescheduled" }, $push: { history: { at: new Date(), action: "rescheduled", note: `by client (${via})` } } }).catch(() => {});
  touch(a, via);
  note(a, `Client is rescheduling (previous slot: ${was}).`);
  await a.save();
  return { ok: true };
};

/* Admin cancels a booking: frees the slot, deletes the calendar event, stops reminders, tells the client. */
export const actCancel = async (a, { by = "admin", reason = "" } = {}) => {
  if (a.meeting?.state !== "scheduled") return { ok: true, already: true };
  const was = a.meeting.slotLabel;
  const wasStart = a.meeting.slotStart;
  await deleteCalendarEvent(a.meeting.eventId);
  a.meeting.slotStart = undefined;
  a.meeting.slotLabel = undefined;
  a.meeting.eventId = undefined;
  a.meeting.meetLink = undefined;
  a.meeting.state = "invited"; /* the client can book a new time from the same link */
  a.meeting.reminders = [];
  a.meeting.nextActionAt = undefined;
  note(a, `Meeting cancelled by ${by}${reason ? ": " + reason : ""} (was ${was}).`);
  await Booking.updateMany({ assessment: a._id, status: "scheduled" }, { $set: { status: "cancelled", cancelledAt: new Date(), cancelReason: reason, cancelledBy: by }, $push: { history: { at: new Date(), action: "cancelled", note: `by ${by}${reason ? ": " + reason : ""}` } } }).catch(() => {});
  await sendEmail(a, "cancelled", emailCancelled(a, await getContact(), reason, wasStart));
  await a.save();
  return { ok: true };
};

/* ---------- 3. WhatsApp: send the prompt that matches the current state ---------- */
export const promptWhatsApp = async (a) => {
  const t = a.meeting.token;
  const to = a.meeting.waPhone;
  if (!to) return;
  switch (a.meeting.state) {
    case "invited":
      await sendWa(a, "prompt-invite", () => WA.sendButtons(to, wa.invite(a), [
        { id: `mtg:yes:${t}`, title: "Yes, arrange" }, { id: `mtg:no:${t}`, title: "No, thank you" },
      ]));
      break;
    case "awaiting_method":
      await sendWa(a, "prompt-method", () => WA.sendButtons(to, wa.method(), [
        { id: `mtg:m:google_meet:${t}`, title: "Google Meet" }, { id: `mtg:m:whatsapp_call:${t}`, title: "WhatsApp Call" },
      ]));
      break;
    case "awaiting_time": {
      const slots = pickSpread(await availableSlots(), 10);
      a.meeting.offered = slots.map((x) => Math.floor(+x / 1000)); /* so a typed "3" maps to the 3rd time */
      if (!slots.length) {
        a.meeting.state = "invited"; /* keep flow open; team is told via the lead/task */
        note(a, "Client wants a meeting but no free slots are available – please contact them.");
        await Task.create({ assessment: a._id, title: `Arrange meeting manually – ${a.contact.fullName}`, dueAt: new Date(Date.now() + 3600000), assignedTo: a.assignedTo || undefined, createdBy: "system" }).catch(() => {});
        await sendWa(a, "prompt-noslots", () => WA.sendText(to, wa.noSlots()));
        break;
      }
      await sendWa(a, "prompt-time", () => WA.sendList(
        to, wa.time(), "Choose time",
        slots.map((s) => ({ id: `mtg:s:${Math.floor(+s / 1000)}:${t}`, title: fmtShort(s), description: `${tzName()} · ${a.meeting.method === "google_meet" ? "Google Meet" : "WhatsApp call"}` })),
        "Available times"
      ));
      break;
    }
    case "scheduled":
      await sendWa(a, "prompt-scheduled", () => WA.sendText(to, wa.scheduled(a)));
      break;
    case "declined": {
      const c = await getContact();
      await sendWa(a, "prompt-declined", () => WA.sendText(to, wa.declined(c)));
      break;
    }
  }
  await a.save();
};

/* ---------- 4. WhatsApp: one inbound message ---------- */
const YES = /^\s*(yes|y|yeah|yep|yup|sure|ok|okay|haan|han|ha|1)\b/i;
const YES_STRICT = /\b(yes|yeah|yep|sure|haan|arrange|meeting)\b/i; /* after a "no", only a clear yes reopens the flow */
const NO = /^\s*(no|n|nope|nah|not now|nahi|nahin|2)\b/i;

export const handleInbound = async (msg) => {
  let a = null;
  let action = "";
  let arg = "";

  if (msg.payload?.startsWith("mtg:")) {
    const bits = msg.payload.split(":");
    action = bits[1];
    arg = bits.length > 3 ? bits[2] : "";
    a = await findByToken(bits[bits.length - 1]);
  } else if (msg.text) {
    /* Plain typed reply: attach it to this number's most recent open flow. */
    a = await Assessment.findOne({
      "meeting.waPhone": msg.from,
      "meeting.state": { $in: ["invited", "awaiting_method", "awaiting_time", "declined", "scheduled"] },
    }).sort({ createdAt: -1 });
    if (a) {
      const s = a.meeting.state;
      if (s === "invited") action = YES.test(msg.text) ? "yes" : NO.test(msg.text) ? "no" : "";
      else if (s === "declined") action = YES_STRICT.test(msg.text) && !NO.test(msg.text) ? "yes" : "";
      else if (s === "awaiting_method") {
        if (/^\s*1\b|meet|google|video/i.test(msg.text)) { action = "m"; arg = "google_meet"; }
        else if (/^\s*2\b|whatsapp|call|phone/i.test(msg.text)) { action = "m"; arg = "whatsapp_call"; }
      } else if (s === "awaiting_time") {
        const pick = msg.text.match(/^\s*(\d{1,2})\b/);
        const ts = pick && a.meeting.offered?.[Number(pick[1]) - 1];
        if (ts) { action = "s"; arg = String(ts); }
      }
    }
  }
  if (!a?.meeting?.token) return; /* not part of this flow: leave it for the human team */

  a.meeting.waLastInboundAt = new Date();
  a.meeting.waPhone = msg.from;

  /* Unrecognised text after a final answer: stay quiet (a person may be chatting with the client). */
  if (!action && ["declined", "scheduled"].includes(a.meeting.state) && !msg.payload) { await a.save(); return; }

  let r = {};
  if (action === "yes") r = await actYes(a, "whatsapp");
  else if (action === "no") r = await actNo(a, "whatsapp");
  else if (action === "m") r = await actMethod(a, arg, "whatsapp");
  else if (action === "s") r = await actSlot(a, arg, "whatsapp");
  else await a.save();

  if (r.taken) await sendWa(a, "slot-taken", (to) => WA.sendText(to, wa.slotTaken()));
  /* Decline/schedule messages are sent by the action itself; everything else gets the next prompt. */
  const finalSent = (action === "no" && !r.scheduled && !r.already) || (action === "s" && r.ok);
  if (!finalSent) await promptWhatsApp(a);
};


/* ---------- Automatic scheduling + reminders ---------- */

/* Books tomorrow's first suitable free slot on Google Meet and sends the "meeting scheduled" mail. */
const autoSchedule = async (a, now) => {
  const zone = clientTz(a.contact.phone);
  const tried = new Set();
  for (let i = 0; i < 6; i++) {
    const slot = pickAutoSlot((await availableSlots(now)).filter((s) => !tried.has(+s)), a.meeting.invitedAt || now, zone);
    if (!slot) break;
    await actMethod(a, "google_meet", "auto");
    const r = await actSlot(a, Math.floor(+slot / 1000), "auto");
    if (r.ok || r.scheduled) return;
    tried.add(+slot); /* taken or invalid: try the next one */
  }
  /* No free slot: fall back to the "choose your time" email so the client is never left without a meeting offer. */
  a.meeting.state = "invited";
  a.meeting.scheduleDueAt = undefined;
  a.meeting.nextActionAt = undefined;
  note(a, "Automatic scheduling found no free slot – the client was sent the choose-a-time email.");
  await Task.create({ assessment: a._id, title: `Arrange meeting manually – ${a.contact.fullName}`, dueAt: new Date(Date.now() + 3600000), assignedTo: a.assignedTo || undefined, createdBy: "system" }).catch(() => {});
  await sendEmail(a, "invite", await emailInvite(a));
  await a.save();
};

const sendDueReminders = async (a, now) => {
  const due = (a.meeting.reminders || []).filter((r) => r.status === "pending" && r.dueAt <= now).sort((x, y) => +x.dueAt - +y.dueAt);
  if (!due.length) return;
  const last = due[due.length - 1];
  for (const r of due) if (r !== last) r.status = "skipped"; /* e.g. server was down: only the most recent one matters */
  if (now >= new Date(a.meeting.slotStart)) last.status = "skipped"; /* meeting already started */
  else {
    const n = await sendEmail(a, `reminder-${last.minutes}`, emailReminder(a, last.minutes, await getContact()));
    last.status = n.status === "sent" ? "sent" : n.status === "skipped" ? "skipped" : "failed";
    last.sentAt = new Date();
    if (n.error) last.error = n.error;
  }
};

/* Mail 2: the "Book a Meeting" link. A failed send is retried (max 3 times, 2 minutes apart). */
const sendBookInvite = async (a, now) => {
  const n = await sendEmail(a, "book-invite", emailBookInvite(a, await getContact()));
  const failures = a.meeting.notices.filter((x) => x.kind === "book-invite" && x.status === "failed").length;
  if (n.status === "failed" && failures < 3) a.meeting.scheduleDueAt = new Date(+now + 2 * 60000);
  else { a.meeting.state = "invited"; a.meeting.scheduleDueAt = undefined; }
  recomputeNext(a);
  await a.save();
};

const processDue = async (a, now) => {
  if (a.meeting.state === "book_pending") return sendBookInvite(a, now);
  if (a.meeting.state === "auto_pending") return autoSchedule(a, now);
  if (a.meeting.state === "scheduled") await sendDueReminders(a, now);
  recomputeNext(a);
  await a.save();
};

/* One scheduler pass. Safe to run on several servers: a lease on nextActionAt makes each action run once. */
export const runScheduler = async (now = new Date()) => {
  const due = await Assessment.find({
    "meeting.state": { $in: ["book_pending", "auto_pending", "scheduled"] },
    "meeting.nextActionAt": { $lte: now },
  }).limit(25);
  for (const a of due) {
    const claim = await Assessment.updateOne(
      { _id: a._id, "meeting.nextActionAt": a.meeting.nextActionAt },
      { $set: { "meeting.nextActionAt": new Date(+now + 5 * 60000) } } /* 5-minute lease: retried if this server dies */
    );
    if (!(claim?.modifiedCount ?? claim?.nModified)) continue;
    try {
      await processDue(a, now);
    } catch (e) {
      console.error(`[meeting] scheduler failed for ${a.reference}:`, e.stack || e.message);
    }
  }
};

/* Polls every 30 s; all state lives in MongoDB, so a restart never loses a scheduled mail or reminder. */
export const startMeetingScheduler = () => {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await runScheduler(); } catch (e) { console.error("[meeting] scheduler tick failed:", e.message); } finally { busy = false; }
  };
  void tick();
  return setInterval(tick, 30000);
};
