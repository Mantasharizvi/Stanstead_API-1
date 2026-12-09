import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import nodemailer from "nodemailer";
import app from "../index.js";
import Assessment from "../models/Assessment.modal.js";
import Counter from "../models/Counter.modal.js";
import Task from "../models/Task.modal.js";
import Booking from "../models/Booking.modal.js";
import { listBookings, getBooking, cancelBooking, setBookingStatus } from "../controllers/bookingAdminController.js";
import Setting from "../models/Setting.modal.js";
import { runScheduler } from "../utils/meetingFlow.js";

/* Default flow: thank-you -> +1 min "Book a Meeting" mail -> booking page -> scheduled mail (client's timezone, Meet link) -> reminders 1 day/1 h/15 min/5 min. */
test("book flow: thank-you, book-a-meeting mail, booking page, scheduled mail, reminders", async (t) => {
  Object.assign(process.env, {
    SMTP_HOST: "smtp.test", MAIL_FROM: "x@test", MAIL_TEAM: "team@test", BACKEND_PUBLIC_URL: "https://api.test", SITE_URL: "https://site.test",
    GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "g", GOOGLE_REFRESH_TOKEN: "g",
    MEET_TIMEZONE: "America/Toronto", MEET_DAYS: "0,1,2,3,4,5,6", MEET_HOURS: "09:00-17:00", MEET_MIN_NOTICE_HOURS: "0", MEET_LOOKAHEAD_DAYS: "7",
  });
  for (const k of ["MEETING_FLOW", "MEET_REMINDERS", "MEETING_AUTO_DELAY_MINUTES", "WHATSAPP_PROVIDER", "TECHRUSH_API_KEY", "WHATSAPP_TOKEN", "AUCWIN_API_KEY", "EMAIL_LOGO_URL"]) delete process.env[k];

  const records = new Map(); const mails = []; const gcal = []; const bookings = []; let seq = 0;
  const persist = (d) => { let c = Promise.resolve(); d.save = () => (c = c.then(async () => { await d.validate(); records.set(String(d._id), d); return d; })); return d; };
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ seq: ++seq }));
  t.mock.method(Assessment, "create", async (o) => persist(new Assessment(o)).save());
  t.mock.method(Assessment, "findById", (id) => { const p = Promise.resolve(records.get(String(id)) || null); p.select = () => p; p.lean = () => p.then((d) => d && d.toObject()); return p; });
  t.mock.method(Booking, "create", async (o) => { const b = new Booking(o); b.save = async () => b; bookings.push(b); return b; });
  t.mock.method(Booking, "updateMany", async (f, u) => { for (const b of bookings) if (String(b.assessment) === String(f.assessment) && b.status === f.status) { Object.assign(b, u.$set); b.history.push(u.$push.history); } return {}; });
  t.mock.method(Booking, "findById", (id) => { const p = Promise.resolve(bookings.find((b) => String(b._id) === String(id)) || null); p.lean = () => p.then((b) => b && b.toObject()); return p; });
  t.mock.method(Booking, "countDocuments", async (f) => bookings.filter((b) => !f.status || b.status === f.status).length);
  t.mock.method(Booking, "find", (f) => { let l = bookings.filter((b) => (!f.status || b.status === f.status) && (!f.$or || f.$or.some((c) => Object.values(c).some((re) => re.test(b.client.name) || re.test(b.client.email))))); const q = { sort() { return q; }, skip() { return q; }, limit() { return q; }, lean: async () => l.map((b) => b.toObject()) }; return q; });
  t.mock.method(Assessment, "findOne", (f) => { const p = Promise.resolve([...records.values()].find((r) => r.meeting?.token === f["meeting.token"]) || null); p.sort = () => p; return p; });
  t.mock.method(Assessment, "find", (f) => {
    if (f["meeting.slotStart"]) return { select() { return this; }, lean: async () => [...records.values()].filter((r) => r.meeting?.slotStart).map((r) => ({ meeting: { slotStart: r.meeting.slotStart } })) };
    const p = Promise.resolve([...records.values()].filter((r) => f["meeting.state"].$in.includes(r.meeting?.state) && r.meeting.nextActionAt && r.meeting.nextActionAt <= f["meeting.nextActionAt"].$lte));
    p.limit = () => p; return p;
  });
  t.mock.method(Assessment, "updateOne", async (f, u) => {
    const r = records.get(String(f._id));
    if (!r || +r.meeting.nextActionAt !== +f["meeting.nextActionAt"]) return { modifiedCount: 0 };
    r.meeting.nextActionAt = u.$set["meeting.nextActionAt"]; return { modifiedCount: 1 };
  });
  t.mock.method(Task, "create", async (o) => o);
  t.mock.method(Setting, "findOne", () => ({ lean: async () => ({ phone1: "+1 514 555 0123", email: "info@site.test", whatsapp: "+15145550123" }) }));
  t.mock.method(nodemailer, "createTransport", () => ({ sendMail: async (m) => { mails.push(m); return { messageId: "m" + mails.length }; } }));
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, o) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1")) return real(url, o);
    if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "gt", expires_in: 3600 });
    if (u.includes("googleapis.com/calendar") && o?.method === "DELETE") { gcal.push({ deleted: u }); return new Response(null, { status: 204 }); }
    if (u.includes("googleapis.com/calendar")) { gcal.push(JSON.parse(o.body)); return Response.json({ id: "evt" + gcal.length, hangoutLink: "https://meet.google.com/abc-defg-hij" }); }
    throw Error("Unexpected " + u);
  });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let ip = 120;
  const req = (path, { method = "GET", body, form } = {}) => fetch(base + path, { method, headers: { "X-Forwarded-For": `203.0.113.${++ip}`, ...(body ? { "Content-Type": "application/json" } : {}), ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: body ? JSON.stringify(body) : form ? new URLSearchParams(form).toString() : undefined });
  const until = async (fn, l) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail("timeout " + l); };
  const min = (n) => 60000 * n;
  const to = (email, re) => mails.filter((m) => m.to === email && re.test(m.subject));
  const slotsOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="bk-data">(.*?)<\/script>/s)[1]);

  const res0 = await req("/assessments", { method: "POST", body: { service: "/studypermit-si", serviceTitle: "Study Permit", emailCopy: true, contact: { fullName: "Mohammed Khan", email: "mo@example.test", phone: "+91 98765 43210" }, answers: {}, result: { outcome: "eligible", outcomeLabel: "Likely eligible" }, consent: { privacy: true } } });
  assert.equal(res0.status, 201); const id = (await res0.json()).id;
  await until(() => to("mo@example.test", /confirmed/).length === 1, "thank-you mail");
  const a = records.get(id);
  const tk = a.meeting.token;

  await t.test("first only the thank-you mail: no consultation/meeting details", () => {
    const m = to("mo@example.test", /confirmed/)[0];
    assert.match(m.html, /Book a Meeting/); assert.match(m.html, /1 minute/); assert.match(m.html, /1 day, 1 hour, 15 minutes and 5 minutes/);
    assert.ok(!/meet\.google\.com|Join Google Meet/.test(m.html)); assert.equal(mails.filter((x) => x.to === "mo@example.test").length, 1);
    assert.equal(a.meeting.state, "book_pending"); assert.ok(Math.abs(+a.meeting.scheduleDueAt - +a.meeting.invitedAt - min(1)) < 2000);
  });

  await t.test("after 1 minute: 'Book a Meeting' mail with the button link", async () => {
    await runScheduler(new Date(+a.meeting.invitedAt + 30000));
    assert.equal(mails.filter((x) => x.to === "mo@example.test").length, 1, "not before 1 minute");
    await runScheduler(new Date(+a.meeting.invitedAt + min(1) + 1000));
    await until(() => to("mo@example.test", /Book your free consultation/).length === 1, "book mail");
    const m = to("mo@example.test", /Book your free consultation/)[0];
    for (const re of [/<b>Dear Mohammed Khan<\/b>/, /warm welcome/, /esteemed clientele/, /schedule a meeting by using the link below/, /Book a Meeting/, /looking forward|look forward to meeting/, /choosing Stanstead Immigration Services/]) assert.match(m.html, re);
    assert.ok(m.html.includes(`https://api.test/api/meeting/${tk}/schedule`)); assert.match(m.html, /cid:stanstead-logo/);
    assert.equal(a.meeting.state, "invited"); assert.equal(a.meeting.nextActionAt, undefined);
    await runScheduler(new Date(+a.meeting.invitedAt + min(10))); assert.equal(to("mo@example.test", /Book your free consultation/).length, 1, "sent once");
    assert.equal(to("mo@example.test", /scheduled/).length, 0);
  });

  let slots;
  await t.test("booking page: Zoho-style, slots as UTC instants, nothing booked by opening it", async () => {
    const res = await req(`/meeting/${tk}/schedule`); const html = await res.text();
    assert.equal(res.status, 200);
    for (const re of [/Free Consultation/, /Stanstead Immigration Services/, /id="bk-date"/, /id="bk-tz-search"/, /placeholder="Time zone"/, /Book Appointment/, /Morning/, /Afternoon/, /Evening/]) assert.match(html, re);
    assert.match(html, /Intl\.supportedValuesOf/); assert.match(res.headers.get("content-security-policy"), /script-src 'unsafe-inline'/);
    const d = slotsOf(html); slots = d.slots; assert.ok(slots.length > 20); assert.equal(d.defaultTz, "Asia/Kolkata");
    assert.equal(a.meeting.state, "invited");
  });

  const pick = () => slots.find((s) => s * 1000 > Date.now() + 3 * 86400000);
  let S;
  await t.test("Book Appointment: scheduled mail in the client's timezone with Google Meet link", async () => {
    const ts = pick(); S = ts * 1000;
    const res = await req(`/meeting/${tk}/schedule`, { method: "POST", form: { ts: String(ts), tz: "Asia/Kolkata" } });
    const page = await res.text();
    assert.equal(res.status, 200); assert.match(page, /Your meeting is scheduled/); assert.match(page, /India Standard Time/); assert.match(page, /meet\.google\.com\/abc-defg-hij/);
    await until(() => to("mo@example.test", /Your meeting is scheduled/).length === 1, "scheduled mail");
    const m = to("mo@example.test", /Your meeting is scheduled/)[0];
    assert.match(m.subject, /India Standard Time/); assert.match(m.html, /India Standard Time/); assert.match(m.html, /Consultant time/); assert.match(m.html, /Join Google Meet/); assert.match(m.html, /meet\.google\.com\/abc-defg-hij/);
    const ist = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(S));
    assert.ok(m.html.includes(ist), "client's local time in the mail: " + ist);
    assert.match(m.html, /1 day, 1 hour, 15 minutes and 5 minutes/); assert.match(m.icalEvent.content, /BEGIN:VEVENT/);
    assert.equal(a.meeting.state, "scheduled"); assert.equal(a.meeting.clientTz, "Asia/Kolkata"); assert.equal(+a.meeting.slotStart, S);
    assert.equal(gcal[0].attendees[0].email, "mo@example.test"); assert.ok(mails.some((x) => x.to === "team@test" && /Meeting scheduled –/.test(x.subject)));
    assert.deepEqual(a.meeting.reminders.map((r) => [r.minutes, r.status]), [[1440, "pending"], [60, "pending"], [15, "pending"], [5, "pending"]]);
    assert.equal(+a.meeting.nextActionAt, S - min(1440));
    /* stored for the admin panel */
    assert.equal(bookings.length, 1); const bk = bookings[0];
    assert.equal(bk.status, "scheduled"); assert.equal(bk.client.name, "Mohammed Khan"); assert.equal(bk.client.email, "mo@example.test"); assert.equal(+bk.startsAt, S);
    assert.equal(bk.clientTz, "Asia/Kolkata"); assert.equal(bk.consultantTz, "America/Toronto"); assert.equal(bk.meetLink, "https://meet.google.com/abc-defg-hij"); assert.equal(bk.calendarEventId, "evt1"); assert.equal(bk.reference, a.reference);
  });

  await t.test("reminders: 1 day, 1 hour, 15 minutes, 5 minutes - each once, in the client's timezone", async () => {
    await runScheduler(new Date(S - min(1441))); assert.equal(to("mo@example.test", /Reminder/).length, 0);
    for (const m of [1440, 1439, 60, 15, 5]) await runScheduler(new Date(S - min(m)));
    const r = to("mo@example.test", /Reminder/);
    assert.deepEqual(r.map((x) => x.subject.match(/in (\d+ \w+)/)[1]), ["1 day", "1 hour", "15 minutes", "5 minutes"]);
    assert.match(r[0].html, /Starts in 1 day/); assert.match(r[0].html, /India Standard Time/); assert.match(r[0].html, /Add to calendar/); assert.match(r[3].html, /Join now/);
    assert.deepEqual(a.meeting.reminders.map((x) => x.status), ["sent", "sent", "sent", "sent"]); assert.equal(a.meeting.nextActionAt, undefined);
    await runScheduler(new Date(S + min(30))); assert.equal(to("mo@example.test", /Reminder/).length, 4);
  });

  await t.test("invalid timezone is ignored; taken or stale slots are refused; opened scheduled link shows the booking", async () => {
    assert.match(await (await req(`/meeting/${tk}/schedule`)).text(), /Your meeting is scheduled/);
    const res1 = await req("/assessments", { method: "POST", body: { service: "/visitvisa", serviceTitle: "Visitor Visa", contact: { fullName: "Sara Lee", email: "sara@example.test", phone: "+1 514 555 0188" }, answers: {}, result: { outcome: "eligible" }, consent: { privacy: true } } });
    const id2 = (await res1.json()).id;
    await until(() => records.get(id2)?.meeting?.state === "book_pending", "lead 2");
    const b = records.get(id2);
    await runScheduler(new Date(+b.meeting.invitedAt + min(2))); await until(() => b.meeting.state === "invited", "invited");
    const taken = await req(`/meeting/${b.meeting.token}/schedule`, { method: "POST", form: { ts: String(S / 1000), tz: "Asia/Kolkata" } });
    assert.equal(taken.status, 409); assert.match(await taken.text(), /no longer available/);
    const stale = await req(`/meeting/${b.meeting.token}/schedule`, { method: "POST", form: { ts: "1000", tz: "Asia/Kolkata" } });
    assert.equal(stale.status, 409);
    assert.equal((await req(`/meeting/${b.meeting.token}/schedule`, { method: "POST", form: { tz: "Asia/Kolkata" } })).status, 422);
    const free = slots.filter((s) => s * 1000 !== S).find((s) => s * 1000 > Date.now() + 3 * 86400000);
    const ok = await req(`/meeting/${b.meeting.token}/schedule`, { method: "POST", form: { ts: String(free), tz: "Not/AZone" } });
    assert.equal(ok.status, 200); assert.equal(b.meeting.clientTz, undefined, "bad timezone not stored");
    const mm = to("sara@example.test", /Your meeting is scheduled/); await until(() => to("sara@example.test", /Your meeting is scheduled/).length === 1, "sara mail");
    assert.match(to("sara@example.test", /Your meeting is scheduled/)[0].html, /Consultant time|Eastern/);
  });

  await t.test("Reschedule returns to the booking page; new time resets the reminders", async () => {
    const re = await (await req(`/meeting/${tk}/reschedule`, { method: "POST", form: {} })).text();
    assert.match(re, /id="bk-date"/); assert.equal(a.meeting.reminders.length, 0);
    const free = slots.filter((s) => s * 1000 !== S).reverse().find((s) => s * 1000 > Date.now() + 3 * 86400000);
    const res = await req(`/meeting/${tk}/schedule`, { method: "POST", form: { ts: String(free), tz: "Europe/London" } });
    assert.match(await res.text(), /Your meeting is scheduled/);
    await until(() => to("mo@example.test", /Your meeting is scheduled/).length === 2, "second scheduled mail");
    assert.equal(+a.meeting.slotStart, free * 1000); assert.equal(a.meeting.clientTz, "Europe/London");
    assert.equal(a.meeting.reminders.length, 4); assert.match(to("mo@example.test", /Your meeting is scheduled/)[1].html, /Greenwich Mean Time/);
    const mine = bookings.filter((b) => b.reference === a.reference);
    assert.deepEqual(mine.map((b) => b.status), ["rescheduled", "scheduled"]); assert.equal(mine[1].clientTz, "Europe/London");
  });

  /* ---- public booking API (for a booking page hosted in the admin app) ---- */
  await t.test("public booking API: GET slots, POST books, duplicate and taken slot refused", async () => {
    const r1 = await req("/assessments", { method: "POST", body: { service: "/visitvisa", serviceTitle: "Visitor Visa", contact: { fullName: "Noor Ali", email: "noor@example.test", phone: "+971 50 123 4567" }, answers: {}, result: { outcome: "eligible" }, consent: { privacy: true } } });
    const id3 = (await r1.json()).id; await until(() => records.get(id3)?.meeting?.state === "book_pending", "lead 3");
    const c = records.get(id3); const tk3 = c.meeting.token;
    assert.equal((await req("/booking/" + "0".repeat(32))).status, 404);
    const info = await (await req(`/booking/${tk3}`)).json();
    assert.equal(info.name, "Noor Ali"); assert.equal(info.defaultTimezone, "Asia/Dubai"); assert.equal(info.consultantTimezone, "America/Toronto"); assert.ok(info.slots.length > 20); assert.equal(info.scheduled, null);
    const taken = await req(`/booking/${tk3}`, { method: "POST", body: { ts: Number(a.meeting.slotStart) / 1000, tz: "Asia/Dubai" } });
    assert.equal(taken.status, 409);
    assert.equal((await req(`/booking/${tk3}`, { method: "POST", body: {} })).status, 422);
    const ts = info.slots.find((x) => x * 1000 > Date.now() + 4 * 86400000 && x * 1000 !== Number(a.meeting.slotStart));
    const ok = await req(`/booking/${tk3}`, { method: "POST", body: { ts, tz: "Asia/Dubai" } });
    const j = await ok.json(); assert.equal(ok.status, 201); assert.equal(j.scheduled.timezone, "Asia/Dubai"); assert.match(j.scheduled.startsAtText, /Gulf Standard Time/); assert.equal(j.scheduled.meetLink, "https://meet.google.com/abc-defg-hij");
    assert.equal((await req(`/booking/${tk3}`, { method: "POST", body: { ts, tz: "Asia/Dubai" } })).status, 409, "already scheduled");
    assert.equal((await (await req(`/booking/${tk3}`)).json()).scheduled.timezone, "Asia/Dubai");
    await until(() => to("noor@example.test", /Your meeting is scheduled/).length === 1, "noor mail"); assert.match(to("noor@example.test", /Your meeting is scheduled/)[0].html, /Gulf Standard Time/);
  });

  /* ---- ADMIN API (handlers called directly: JWT middleware is covered by the existing suite) ---- */
  const call = async (h, reqx) => { const res = { code: 200, body: undefined, status(c) { this.code = c; return this; }, json(v) { this.body = v; return this; } }; let err; await h({ query: {}, params: {}, body: {}, user: { role: "admin", id: "u1", name: "Admin" }, ...reqx }, res, (e) => { err = e; }); return { res, err }; };
  await t.test("admin: list / filter / search / view bookings", async () => {
    const all = (await call(listBookings, {})).res.body; assert.equal(all.total, bookings.length); assert.ok(all.items.every((x) => x.client && x.startsAt));
    const sched = (await call(listBookings, { query: { status: "scheduled" } })).res.body; assert.ok(sched.items.length >= 2 && sched.items.every((x) => x.status === "scheduled"));
    assert.equal((await call(listBookings, { query: { status: "scheduled", q: "noor" } })).res.body.items.length, 1);
    assert.equal((await call(listBookings, { query: { status: "bogus" } })).err.status, 422);
    const one = (await call(getBooking, { params: { id: String(bookings[0]._id) } })).res.body;
    assert.equal(one.client.email, "mo@example.test"); assert.ok(Array.isArray(one.reminders)); assert.ok(one.mailLog.some((n) => n.kind === "scheduled"));
    assert.equal((await call(getBooking, { params: { id: "nope" } })).err.status, 404);
  });
  await t.test("admin: mark completed; cancel frees the slot, stops reminders, emails the client, client can rebook", async () => {
    const noor = bookings.find((b) => b.client.email === "noor@example.test" && b.status === "scheduled");
    const done = (await call(setBookingStatus, { params: { id: String(noor._id) }, body: { status: "completed" } })).res.body; assert.equal(done.status, "completed");
    assert.equal((await call(cancelBooking, { params: { id: String(noor._id) } })).err.status, 409, "only scheduled can be cancelled");
    assert.equal((await call(setBookingStatus, { params: { id: String(noor._id) }, body: { status: "weird" } })).err.status, 422);
    const mine = bookings.find((b) => b.reference === a.reference && b.status === "scheduled");
    const slot = +mine.startsAt;
    const { res, err } = await call(cancelBooking, { params: { id: String(mine._id) }, body: { reason: "Consultant unavailable" } });
    assert.equal(err, undefined); assert.equal(res.body.status, "cancelled"); assert.equal(res.body.cancelReason, "Consultant unavailable");
    assert.equal(a.meeting.state, "invited"); assert.equal(a.meeting.slotStart, undefined); assert.equal(a.meeting.reminders.length, 0); assert.equal(a.meeting.nextActionAt, undefined);
    assert.ok(gcal.some((x) => x.deleted && x.deleted.includes("evt")), "calendar event deleted");
    await until(() => to("mo@example.test", /cancelled/).length === 1, "cancel mail");
    const m = to("mo@example.test", /cancelled/)[0]; assert.match(m.html, /Consultant unavailable/); assert.ok(m.html.includes(`/api/meeting/${tk}/schedule`)); assert.match(m.html, /Book a new time/);
    await runScheduler(new Date(slot - min(10))); assert.equal(to("mo@example.test", /Reminder/).length, 4, "no reminders after cancellation");
    const page = await (await req(`/meeting/${tk}/schedule`)).text(); assert.match(page, /id="bk-date"/);
    assert.ok(slotsOf(page).slots.includes(slot / 1000), "cancelled slot is free again");
  });
  await t.test("ADMIN_BOOKING_URL redirects the email link to an admin-hosted page", async () => {
    process.env.ADMIN_BOOKING_URL = "https://admin.test/book/{token}";
    const r = await fetch(`${base}/meeting/${tk}/schedule`, { redirect: "manual", headers: { "X-Forwarded-For": "203.0.113.250" } });
    assert.equal(r.status, 302); assert.equal(r.headers.get("location"), `https://admin.test/book/${tk}`);
    delete process.env.ADMIN_BOOKING_URL;
  });
});
