import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import app from "../index.js";
import Assessment from "../models/Assessment.modal.js";
import Counter from "../models/Counter.modal.js";
import Task from "../models/Task.modal.js";
import Booking from "../models/Booking.modal.js";
import Setting from "../models/Setting.modal.js";

/* Real Express app + real flow code; only database, SMTP, WhatsApp and Google are mocked. */
test("lead -> email + WhatsApp invite -> yes -> method -> time -> scheduled / no", async (t) => {
  Object.assign(process.env, { MEETING_FLOW: "choice",
    SMTP_HOST: "smtp.test", MAIL_FROM: "Stanstead <no-reply@test>", MAIL_TEAM: "team@test",
    BACKEND_PUBLIC_URL: "https://api.test", WHATSAPP_TOKEN: "wa-token", WHATSAPP_PHONE_NUMBER_ID: "1234",
    WHATSAPP_TEMPLATE_NAME: "stanstead_lead_welcome", WHATSAPP_VERIFY_TOKEN: "verify-me", WHATSAPP_APP_SECRET: "app-secret",
    GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "g", GOOGLE_REFRESH_TOKEN: "g",
    MEET_TIMEZONE: "America/Toronto", MEET_DAYS: "0,1,2,3,4,5,6", MEET_HOURS: "09:00-17:00", MEET_MIN_NOTICE_HOURS: "0", MEET_LOOKAHEAD_DAYS: "7",
  });
  delete process.env.AUCWIN_API_KEY;

  const records = new Map(); const tasks = []; const mails = []; const wa = []; const gcal = []; let seq = 0;
  const persist = (doc) => { let chain = Promise.resolve(); doc.save = () => (chain = chain.then(async () => { await doc.validate(); records.set(String(doc._id), doc); return doc; })); return doc; };
  const pick = (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj);
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ seq: ++seq }));
  t.mock.method(Assessment, "create", async (o) => persist(new Assessment(o)).save());
  t.mock.method(Assessment, "findById", async (id) => records.get(String(id)) || null);
  t.mock.method(Assessment, "findOne", (f) => {
    const list = [...records.values()].filter((r) =>
      f["meeting.token"] ? pick(r, "meeting.token") === f["meeting.token"]
        : pick(r, "meeting.waPhone") === f["meeting.waPhone"] && f["meeting.state"].$in.includes(pick(r, "meeting.state")));
    const res = Promise.resolve(list.at(-1) || null); res.sort = () => res; return res;
  });
  t.mock.method(Assessment, "find", () => ({
    select() { return this; },
    lean: async () => [...records.values()].filter((r) => r.meeting?.slotStart).map((r) => ({ meeting: { slotStart: r.meeting.slotStart } })),
  }));
  t.mock.method(Booking, "create", async (o) => o);
  t.mock.method(Booking, "updateMany", async () => ({}));
  t.mock.method(Task, "create", async (o) => { tasks.push(o); return o; });
  t.mock.method(Setting, "findOne", () => ({ lean: async () => ({}) }));
  t.mock.method(nodemailer, "createTransport", () => ({ sendMail: async (m) => { mails.push(m); return { messageId: "m" + mails.length }; } }));

  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, o) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1")) return realFetch(url, o);
    if (u.includes("graph.facebook.com")) { wa.push(JSON.parse(o.body)); return Response.json({ messages: [{ id: "wamid." + wa.length }] }); }
    if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "gt", expires_in: 3600 });
    if (u.includes("googleapis.com/calendar")) { gcal.push(JSON.parse(o.body)); return Response.json({ id: "evt1", hangoutLink: "https://meet.google.com/abc-defg-hij" }); }
    throw Error("Unexpected upstream " + u);
  });

  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let ip = 10;
  const req = (path, { method = "GET", body, form, headers = {}, raw } = {}) => fetch(base + path, {
    method, redirect: "manual",
    headers: { "X-Forwarded-For": `203.0.113.${++ip}`, ...(body ? { "Content-Type": "application/json" } : {}), ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : form ? new URLSearchParams(form).toString() : undefined),
  });
  const until = async (fn, label) => {  for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail("timeout: " + label); };
  const signed = (payload) => { const raw = JSON.stringify(payload); return { raw, headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + crypto.createHmac("sha256", "app-secret").update(raw).digest("hex") } }; };
  let n = 0;
  const inbound = (from, payload, text = "title", kind = "button_reply") => signed({ entry: [{ changes: [{ value: { messages: [{ id: "in" + ++n, from, type: "interactive", interactive: { [kind]: { id: payload, title: text } } }] } }] }] });
  const typed = (from, text) => signed({ entry: [{ changes: [{ value: { messages: [{ id: "in" + ++n, from, type: "text", text: { body: text } }] } }] }] });
  const send = (s) => req("/webhooks/whatsapp", { method: "POST", raw: s.raw, headers: s.headers });
  const lead = async (name, email, phone) => {
    const res = await req("/assessments", { method: "POST", body: { service: "/studypermit-si", serviceTitle: "Study Permit", contact: { fullName: name, email, phone }, answers: { country: "India" }, result: { outcome: "eligible", outcomeLabel: "Likely eligible", score: { value: 70 } }, consent: { privacy: true } } });
    assert.equal(res.status, 201); return (await res.json()).id;
  };
  const lastWa = () => wa.at(-1);

  /* ---- webhook security ---- */
  await t.test("webhook handshake + signature check", async () => {
    assert.equal((await req("/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=777")).status, 200);
    assert.equal((await req("/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=777")).status, 403);
    assert.equal((await req("/webhooks/whatsapp", { method: "POST", body: { entry: [] }, headers: { "X-Hub-Signature-256": "sha256=bad" } })).status, 401);
  });

  /* ---- 1. lead creates the invite on both channels ---- */
  const id1 = await lead("Priya Sharma", "priya@example.test", "+91 98765 43210");
  await until(() => mails.length >= 1 && wa.length >= 1, "invite sent");
  const a1 = records.get(id1);
  const token1 = a1.meeting.token;
  await t.test("thank-you email has Yes/No links; WhatsApp template has quick-reply buttons", () => {
    const invite = mails.find((m) => /arrange your free consultation/.test(m.subject));
    assert.equal(invite.to, "priya@example.test");
    assert.match(invite.html, new RegExp(`https://api.test/api/meeting/${token1}/yes`));
    assert.match(invite.html, new RegExp(`https://api.test/api/meeting/${token1}/no`));
    assert.match(invite.html, /arranging a free consultation meeting/);
    /* time slots, each with both meeting modes, as one-click buttons */
    const slotLinks = [...invite.html.matchAll(new RegExp(`/api/meeting/${token1}/book\\?ts=(\\d+)&amp;m=(google_meet|whatsapp_call)`, "g"))];
    assert.ok(slotLinks.length >= 6, "slot buttons present"); assert.ok(slotLinks.some((x) => x[2] === "google_meet") && slotLinks.some((x) => x[2] === "whatsapp_call"));
    assert.match(invite.html, /Google Meet/); assert.match(invite.html, /WhatsApp Call/); assert.match(invite.html, /No, thank you/);
    assert.ok(!/preliminary information|not a legal opinion/i.test(invite.html), "no disclaimer");
    const m = wa[0];
    assert.equal(m.to, "919876543210"); assert.equal(m.type, "template"); assert.equal(m.template.name, "stanstead_lead_welcome");
    assert.deepEqual(m.template.components.filter((c) => c.type === "button").map((c) => c.parameters[0].payload), [`mtg:yes:${token1}`, `mtg:no:${token1}`]);
    assert.equal(a1.meeting.state, "invited");
  });

  /* ---- 2. WhatsApp: yes -> Google Meet / WhatsApp Call -> times -> scheduled ---- */
  await t.test("WhatsApp: yes -> method buttons", async () => {
    await send(inbound("919876543210", `mtg:yes:${token1}`, "Yes, arrange meeting"));
    await until(() => lastWa().type === "interactive", "method buttons");
    assert.equal(lastWa().interactive.type, "button");
    assert.deepEqual(lastWa().interactive.action.buttons.map((b) => b.reply.title), ["Google Meet", "WhatsApp Call"]);
    assert.equal(records.get(id1).meeting.state, "awaiting_method");
  });
  let rows;
  await t.test("WhatsApp: method -> list of preferred timings", async () => {
    await send(inbound("919876543210", `mtg:m:google_meet:${token1}`, "Google Meet"));
    await until(() => lastWa().interactive?.type === "list", "time list");
    rows = lastWa().interactive.action.sections[0].rows;
    assert.ok(rows.length >= 3 && rows.length <= 10);
    assert.ok(rows.every((r) => r.title.length <= 24 && r.id.startsWith("mtg:s:")));
    assert.equal(records.get(id1).meeting.state, "awaiting_time");
  });
  let bookedRow;
  await t.test("WhatsApp: time -> scheduled message, Google Meet link, calendar invite, team mail, task", async () => {
    bookedRow = rows[0];
    const before = wa.length;
    await send(inbound("919876543210", bookedRow.id, bookedRow.title, "list_reply"));
    await until(() => wa.length > before && mails.some((m) => /^Your meeting is scheduled/.test(m.subject)) && mails.some((m) => m.to === "team@test" && /Meeting scheduled –/.test(m.subject)), "confirmations");
    const a = records.get(id1);
    assert.equal(a.meeting.state, "scheduled"); assert.equal(a.meeting.method, "google_meet");
    assert.equal(a.meeting.meetLink, "https://meet.google.com/abc-defg-hij");
    assert.equal(lastWa().type, "text"); assert.match(lastWa().text.body, /Your meeting is scheduled/); assert.match(lastWa().text.body, /meet\.google\.com\/abc-defg-hij/);
    const confirm = mails.find((m) => m.to === "priya@example.test" && /^Your meeting is scheduled/.test(m.subject));
    assert.equal(confirm.to, "priya@example.test"); assert.match(confirm.icalEvent.content, /BEGIN:VEVENT/); assert.match(confirm.html, /meet\.google\.com/);
    assert.ok(mails.some((m) => m.to === "team@test" && /Meeting scheduled/.test(m.subject)));
    assert.equal(gcal[0].attendees[0].email, "priya@example.test"); assert.ok(gcal[0].conferenceData.createRequest);
    assert.ok(tasks.some((x) => /Google Meet video call with Priya/.test(x.title)));
    assert.equal(a.consultation.contactMethod, "video");
  });

  /* ---- 3. Same slot is not offered / cannot be double booked ---- */
  const id2 = await lead("Rahul Verma", "rahul@example.test", "9123456780");
  await until(() => records.get(id2)?.meeting?.notices?.length >= 2, "second invite");
  const token2 = records.get(id2).meeting.token;
  await t.test("number without country code is not guessed; second user cannot take the booked slot", async () => {
    assert.equal(records.get(id2).meeting.waPhone, undefined); /* no WHATSAPP_DEFAULT_COUNTRY_CODE set */
    assert.ok(records.get(id2).meeting.notices.some((x) => x.channel === "whatsapp" && x.status === "failed"));
    const bookedTs = Math.floor(+records.get(id1).meeting.slotStart / 1000);
    const view = await (await req(`/meeting/${token2}/yes`)).text();
    assert.match(view, /Google Meet/); assert.match(view, /WhatsApp Call/);
    assert.ok(!view.includes(`ts=${bookedTs}&amp;`), "booked slot hidden");
    const res = await req(`/meeting/${token2}/book`, { method: "POST", form: { ts: String(bookedTs), m: "whatsapp_call" } });
    assert.equal(res.status, 409);
    assert.notEqual(records.get(id2).meeting.state, "scheduled");
  });

  /* ---- 4. Web (email link) flow: pick -> confirm page (GET changes nothing) -> POST books ---- */
  await t.test("email link: GET never changes state; confirm POST schedules WhatsApp call", async () => {
    const before = records.get(id2).meeting.state;
    const html = await (await req(`/meeting/${token2}/yes`)).text();
    const ts = html.match(/book\?ts=(\d+)&amp;m=whatsapp_call/)[1];
    const confirmPage = await (await req(`/meeting/${token2}/book?ts=${ts}&m=whatsapp_call`)).text();
    assert.match(confirmPage, /Confirm your meeting/); assert.match(confirmPage, /WhatsApp call/);
    assert.equal(records.get(id2).meeting.state, before, "GET must not change anything");
    const no = await (await req(`/meeting/${token2}/no`)).text();
    assert.match(no, /Confirm – not now/); assert.equal(records.get(id2).meeting.state, before);
    const res = await req(`/meeting/${token2}/book`, { method: "POST", form: { ts, m: "whatsapp_call" } });
    const done = await res.text();
    assert.equal(res.status, 200); assert.match(done, /Your meeting is scheduled/); assert.match(done, /call you on WhatsApp/);
    assert.equal(records.get(id2).meeting.state, "scheduled"); assert.equal(records.get(id2).meeting.method, "whatsapp_call");
    assert.equal(gcal.length, 2); assert.equal(gcal[1].attendees, undefined); /* WhatsApp call: calendar block only, no Meet */
    await until(() => mails.some((m) => m.to === "rahul@example.test" && /^Your meeting is scheduled/.test(m.subject)), "web confirmation email");
    const mm = mails.find((m) => m.to === "rahul@example.test" && /^Your meeting is scheduled/.test(m.subject));
    assert.match(mm.html, /WhatsApp call/); assert.match(mm.html, /Add to calendar/); assert.ok(!/preliminary information/i.test(mm.html));
    assert.match((await (await req(`/meeting/${token2}/no`)).text()), /Your meeting is scheduled/); /* cannot be declined by a stray click */
    assert.match((await (await req(`/meeting/${token2}/book?ts=${ts}&m=google_meet`)).text()), /Your meeting is scheduled/);
    const re = await (await req(`/meeting/${token2}/reschedule`, { method: "POST", form: {} })).text();
    assert.match(re, /Select your preferred time/); assert.equal(records.get(id2).meeting.slotStart, undefined);
    const stale = await (await req(`/meeting/${token2}/book?ts=1000&m=google_meet`)).text();
    assert.match(stale, /no longer available/);
  });

  /* ---- 5. "No" -> respectful message on the channel used ---- */
  const id3 = await lead("Ali Khan", "ali@example.test", "+44 7700 900123");
  await until(() => records.get(id3)?.meeting?.token && wa.some((m) => m.to === "447700900123"), "third invite");
  const token3 = records.get(id3).meeting.token;
  await t.test("WhatsApp: no -> 'I respect your busy time' message", async () => {
    const before = wa.length;
    await send(inbound("447700900123", `mtg:no:${token3}`, "No, thank you"));
    await until(() => wa.length > before, "decline message");
    assert.equal(records.get(id3).meeting.state, "declined");
    assert.match(lastWa().text.body, /I respect your busy time/); assert.match(lastWa().text.body, /feel free to reach out/);
  });
  await t.test("WhatsApp: typed 'yes' later reopens the flow", async () => {
    const before = wa.length;
    await send(typed("447700900123", "Yes please"));
    await until(() => wa.length > before, "method prompt");
    assert.equal(records.get(id3).meeting.state, "awaiting_method"); assert.equal(lastWa().interactive.type, "button");
  });
  await t.test("email link 'no' sends the respectful email", async () => {
    const id4 = await lead("Mia Chen", "mia@example.test", "+1 514 555 0199");
    await until(() => records.get(id4)?.meeting?.token, "fourth invite");
    const tk = records.get(id4).meeting.token;
    const res = await req(`/meeting/${tk}/no`, { method: "POST", form: {} });
    assert.match(await res.text(), /I respect your busy time/);
    await until(() => mails.some((m) => m.to === "mia@example.test" && /we are here whenever/.test(m.subject)), "decline email");
    assert.match(mails.at(-1).html, /feel free to reach out/);
  });
  await t.test("invalid token is rejected", async () => { assert.equal((await req("/meeting/not-a-token")).status, 404); });
});
