import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import nodemailer from "nodemailer";
import app from "../index.js";
import Assessment from "../models/Assessment.modal.js";
import Counter from "../models/Counter.modal.js";
import Task from "../models/Task.modal.js";
import Booking from "../models/Booking.modal.js";
import Setting from "../models/Setting.modal.js";
import { runScheduler } from "../utils/meetingFlow.js";

/* Automatic flow: confirmation mail -> +2 min meeting-scheduled mail (next day, Google Meet) -> reminders 60/15/5 min before. */
test("auto flow: welcome mail, scheduled mail after 2 min, reminders", async (t) => {
  Object.assign(process.env, {
    SMTP_HOST: "smtp.test", MAIL_FROM: "x@test", MAIL_TEAM: "team@test", BACKEND_PUBLIC_URL: "https://api.test", SITE_URL: "https://site.test",
    GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "g", GOOGLE_REFRESH_TOKEN: "g",
    MEET_TIMEZONE: "America/Toronto", MEET_DAYS: "0,1,2,3,4,5,6", MEET_HOURS: "09:00-17:00", MEET_MIN_NOTICE_HOURS: "0", MEET_LOOKAHEAD_DAYS: "7",
  });
  Object.assign(process.env, { MEETING_FLOW: "auto", MEET_REMINDERS: "60,15,5" });
  for (const k of ["WHATSAPP_PROVIDER", "TECHRUSH_API_KEY", "WHATSAPP_TOKEN", "AUCWIN_API_KEY", "MEETING_AUTO_DELAY_MINUTES", "EMAIL_LOGO_URL"]) delete process.env[k];

  const records = new Map(); const mails = []; const tasks = []; const gcal = []; let seq = 0;
  const persist = (d) => { let c = Promise.resolve(); d.save = () => (c = c.then(async () => { await d.validate(); records.set(String(d._id), d); return d; })); return d; };
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ seq: ++seq }));
  t.mock.method(Assessment, "create", async (o) => persist(new Assessment(o)).save());
  t.mock.method(Assessment, "findById", async (id) => records.get(String(id)) || null);
  t.mock.method(Assessment, "findOne", (f) => { const p = Promise.resolve([...records.values()].find((r) => r.meeting?.token === f["meeting.token"]) || null); p.sort = () => p; return p; });
  t.mock.method(Assessment, "find", (f) => {
    if (f["meeting.slotStart"]) return { select() { return this; }, lean: async () => [...records.values()].filter((r) => r.meeting?.slotStart).map((r) => ({ meeting: { slotStart: r.meeting.slotStart } })) };
    const p = Promise.resolve([...records.values()].filter((r) => f["meeting.state"].$in.includes(r.meeting?.state) && r.meeting.nextActionAt && r.meeting.nextActionAt <= f["meeting.nextActionAt"].$lte));
    p.limit = () => p; return p;
  });
  /* compare-and-set lease, like MongoDB does it */
  t.mock.method(Assessment, "updateOne", async (f, u) => {
    const r = records.get(String(f._id));
    if (!r || +r.meeting.nextActionAt !== +f["meeting.nextActionAt"]) return { modifiedCount: 0 };
    r.meeting.nextActionAt = u.$set["meeting.nextActionAt"]; return { modifiedCount: 1 };
  });
  t.mock.method(Booking, "create", async (o) => o);
  t.mock.method(Booking, "updateMany", async () => ({}));
  t.mock.method(Task, "create", async (o) => { tasks.push(o); return o; });
  t.mock.method(Setting, "findOne", () => ({ lean: async () => ({ phone1: "+1 514 555 0123", email: "info@site.test", whatsapp: "+15145550123" }) }));
  t.mock.method(nodemailer, "createTransport", () => ({ sendMail: async (m) => { mails.push(m); return { messageId: "m" + mails.length }; } }));
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, o) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1")) return real(url, o);
    if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "gt", expires_in: 3600 });
    if (u.includes("googleapis.com/calendar")) { gcal.push(JSON.parse(o.body)); return Response.json({ id: "evt" + gcal.length, hangoutLink: "https://meet.google.com/abc-defg-hij" }); }
    throw Error("Unexpected " + u);
  });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let ip = 80;
  const req = (path, { method = "GET", body, form } = {}) => fetch(base + path, { method, headers: { "X-Forwarded-For": `192.0.2.${++ip}`, ...(body ? { "Content-Type": "application/json" } : {}), ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: body ? JSON.stringify(body) : form ? new URLSearchParams(form).toString() : undefined });
  const until = async (fn, l) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail("timeout " + l); };
  const lead = async (name, phone = "+91 98765 43210") => {
    const res = await req("/assessments", { method: "POST", body: { service: "/studypermit-si", serviceTitle: "Study Permit", emailCopy: true, contact: { fullName: name, email: name.split(" ")[0].toLowerCase() + "@example.test", phone }, answers: { country: "India" }, result: { outcome: "eligible", outcomeLabel: "Likely eligible", missing: ["Proof of funds"], documents: ["Passport"], nextSteps: ["Book a consultation"] }, score: 72, consent: { privacy: true } } });
    assert.equal(res.status, 201); return (await res.json()).id;
  };
  const min = (n) => 60000 * n;
  const to = (email, re) => mails.filter((m) => m.to === email && re.test(m.subject));
  const day = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);

  /* ---------- 1. confirmation + thank-you: ONE mail, nothing else yet ---------- */
  const id = await lead("Priya Sharma");
  await until(() => to("priya@example.test", /confirmed/).length === 1, "welcome mail");
  const a = records.get(id);
  await t.test("welcome mail: single confirmation + thank-you with logo, summary and next steps; no disclaimer", () => {
    const m = to("priya@example.test", /confirmed/)[0];
    assert.match(m.subject, new RegExp(a.reference));
    for (const re of [/Thank you, Priya/, /Assessment confirmed/, /Study Permit/, /Likely eligible/, /Proof of funds/, /Passport/, /What happens next/, /2 minutes/, /1 hour, 15 minutes and 5 minutes/]) assert.match(m.html, re);
    assert.ok(!/preliminary information|not a legal opinion/i.test(m.html));
    assert.match(m.html, /src="cid:stanstead-logo"/); assert.equal(m.attachments.find((x) => x.cid === "stanstead-logo").filename, "stanstead-logo.png");
    assert.equal(mails.filter((x) => x.to === "priya@example.test").length, 1, "no separate summary mail");
    assert.equal(a.meeting.state, "auto_pending");
    const wait = +a.meeting.scheduleDueAt - +a.meeting.invitedAt; assert.ok(Math.abs(wait - min(2)) < 2000, "due 2 minutes later");
  });

  /* ---------- 2. 2 minutes later: meeting scheduled for the next day with Meet link ---------- */
  await t.test("nothing is sent before 2 minutes", async () => {
    await runScheduler(new Date(+a.meeting.invitedAt + min(1)));
    assert.equal(to("priya@example.test", /scheduled/).length, 0); assert.equal(a.meeting.state, "auto_pending");
  });
  await t.test("after 2 minutes: meeting scheduled next day on Google Meet, mail has date, time, link", async () => {
    await runScheduler(new Date(+a.meeting.invitedAt + min(2) + 1000));
    await until(() => to("priya@example.test", /Your meeting is scheduled/).length === 1, "scheduled mail");
    assert.equal(a.meeting.state, "scheduled"); assert.equal(a.meeting.method, "google_meet"); assert.equal(a.meeting.meetLink, "https://meet.google.com/abc-defg-hij");
    const next = new Date(+a.meeting.invitedAt + 86400000);
    assert.equal(day(a.meeting.slotStart), day(next), "meeting is on the day after the thank-you mail");
    const hourIst = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(a.meeting.slotStart));
    assert.ok(hourIst >= 8 && hourIst <= 21, "suitable hour for an Indian client, got " + hourIst);
    const m = to("priya@example.test", /Your meeting is scheduled/)[0];
    assert.match(m.html, /meet\.google\.com\/abc-defg-hij/); assert.match(m.html, /Join Google Meet/); assert.match(m.html, /Consultant time/); assert.match(m.html, /India Standard Time/); assert.match(m.html, /Add to calendar/);
    assert.match(m.html, /1 hour, 15 minutes and 5 minutes before/); assert.match(m.icalEvent.content, /BEGIN:VEVENT/);
    assert.ok(mails.some((x) => x.to === "team@test" && /Meeting scheduled –/.test(x.subject))); assert.ok(tasks.length >= 1);
    assert.deepEqual(a.meeting.reminders.map((r) => [r.minutes, r.status]), [[60, "pending"], [15, "pending"], [5, "pending"]]);
    assert.equal(+a.meeting.nextActionAt, +a.meeting.slotStart - min(60));
    assert.equal(gcal.length, 1); assert.equal(gcal[0].attendees[0].email, "priya@example.test");
  });
  await t.test("running the scheduler again does not send the meeting mail twice", async () => {
    await runScheduler(new Date(+a.meeting.invitedAt + min(5)));
    assert.equal(to("priya@example.test", /Your meeting is scheduled/).length, 1);
  });

  /* ---------- 3. reminders 1 hour / 15 min / 5 min before, each exactly once ---------- */
  const S = +a.meeting.slotStart;
  await t.test("1 hour reminder", async () => {
    await runScheduler(new Date(S - min(61))); assert.equal(to("priya@example.test", /Reminder/).length, 0);
    await runScheduler(new Date(S - min(60)));
    const r = to("priya@example.test", /Reminder/); assert.equal(r.length, 1);
    assert.match(r[0].subject, /starts in 1 hour/); assert.match(r[0].html, /Starts in 1 hour/); assert.match(r[0].html, /meet\.google\.com\/abc-defg-hij/); assert.match(r[0].html, /Reschedule your meeting/);
    await runScheduler(new Date(S - min(59))); assert.equal(to("priya@example.test", /Reminder/).length, 1, "no duplicate");
  });
  await t.test("15 and 5 minute reminders", async () => {
    await runScheduler(new Date(S - min(15)));
    await runScheduler(new Date(S - min(5)));
    const r = to("priya@example.test", /Reminder/);
    assert.deepEqual(r.map((m) => m.subject.match(/in (\d+ \w+)/)[1]), ["1 hour", "15 minutes", "5 minutes"]);
    assert.match(r[2].html, /Join now/); assert.ok(!/Reschedule your meeting/.test(r[2].html), "no reschedule link in the last reminder");
    assert.deepEqual(a.meeting.reminders.map((x) => x.status), ["sent", "sent", "sent"]); assert.equal(a.meeting.nextActionAt, undefined);
    await runScheduler(new Date(S + min(30))); assert.equal(to("priya@example.test", /Reminder/).length, 3);
  });

  /* ---------- 4. catch-up: server was down, only the latest reminder is sent; after the meeting nothing ---------- */
  const id2 = await lead("Ali Khan", "+44 7700 900123");
  await until(() => to("ali@example.test", /confirmed/).length === 1, "welcome 2");
  const b = records.get(id2);
  await runScheduler(new Date(+b.meeting.invitedAt + min(3)));
  await until(() => b.meeting.state === "scheduled", "b scheduled");
  await t.test("late scheduler: sends only the most recent reminder, skips the stale ones", async () => {
    await runScheduler(new Date(+b.meeting.slotStart - min(3)));
    const r = to("ali@example.test", /Reminder/); assert.equal(r.length, 1); assert.match(r[0].subject, /5 minutes/);
    assert.deepEqual(b.meeting.reminders.map((x) => x.status), ["skipped", "skipped", "sent"]);
  });

  /* ---------- 5. client changes the time: reminders reset to the new time ---------- */
  await t.test("rescheduling cancels old reminders and creates new ones", async () => {
    const tk = a.meeting.token;
    const re = await (await req(`/meeting/${tk}/reschedule`, { method: "POST", form: {} })).text();
    assert.match(re, /Select your preferred time/); assert.deepEqual(a.meeting.reminders.length, 0); assert.equal(a.meeting.nextActionAt, undefined);
    const html = await (await req(`/meeting/${tk}/yes`)).text();
    const ts = html.match(/book\?ts=(\d+)&amp;m=google_meet/)[1];
    const res = await req(`/meeting/${tk}/book`, { method: "POST", form: { ts, m: "google_meet" } });
    assert.match(await res.text(), /scheduled/);
    await until(() => to("priya@example.test", /Your meeting is scheduled/).length === 2, "new scheduled mail");
    assert.equal(+a.meeting.slotStart, Number(ts) * 1000);
    assert.ok(a.meeting.reminders.length === 3 && a.meeting.reminders.every((x) => x.status === "pending" || x.status === "skipped"));
  });

  /* ---------- 6. no free slot: falls back to the choose-a-time mail ---------- */
  await t.test("no free slot -> choose-a-time email + manual task", async () => {
    process.env.MEET_DAYS = "9"; /* no working day */
    const id3 = await lead("Mia Chen", "+1 514 555 0199");
    await until(() => to("mia@example.test", /confirmed/).length === 1, "welcome 3");
    const c = records.get(id3);
    await runScheduler(new Date(+c.meeting.invitedAt + min(3)));
    await until(() => to("mia@example.test", /arrange your free consultation/).length === 1, "fallback mail");
    assert.equal(c.meeting.state, "invited"); assert.ok(tasks.some((x) => /Arrange meeting manually/.test(x.title)));
    process.env.MEET_DAYS = "0,1,2,3,4,5,6";
  });
});
