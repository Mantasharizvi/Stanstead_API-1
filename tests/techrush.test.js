import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";
import nodemailer from "nodemailer";
import app from "../index.js";
import Assessment from "../models/Assessment.modal.js";
import Counter from "../models/Counter.modal.js";
import Task from "../models/Task.modal.js";
import Booking from "../models/Booking.modal.js";
import Setting from "../models/Setting.modal.js";

/* WhatsApp via the TechRush panel API: templates + plain text only, numbered replies. */
test("TechRush panel: template -> yes -> 1 -> time number -> scheduled; and no", async (t) => {
  Object.assign(process.env, { MEETING_FLOW: "choice",
    SMTP_HOST: "smtp.test", MAIL_FROM: "x@test", MAIL_TEAM: "team@test", BACKEND_PUBLIC_URL: "https://api.test",
    TECHRUSH_API_KEY: "UIk0-test", WHATSAPP_WEBHOOK_SECRET: "panel-secret", WHATSAPP_TEMPLATE_NAME: "stanstead_lead_welcome", WHATSAPP_TEMPLATE_LANG: "en_US",
    MEET_TIMEZONE: "America/Toronto", MEET_DAYS: "0,1,2,3,4,5,6", MEET_HOURS: "09:00-17:00", MEET_MIN_NOTICE_HOURS: "0",
  });
  for (const k of ["AUCWIN_API_KEY", "GOOGLE_CLIENT_ID", "WHATSAPP_PROVIDER", "GOOGLE_MEET_STATIC_LINK"]) delete process.env[k];
  const records = new Map(); const mails = []; const calls = []; let seq = 0;
  const persist = (d) => { let c = Promise.resolve(); d.save = () => (c = c.then(async () => { await d.validate(); records.set(String(d._id), d); return d; })); return d; };
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ seq: ++seq }));
  t.mock.method(Assessment, "create", async (o) => persist(new Assessment(o)).save());
  t.mock.method(Assessment, "findById", async (id) => records.get(String(id)) || null);
  t.mock.method(Assessment, "findOne", (f) => {
    const l = [...records.values()].filter((r) => f["meeting.token"] ? r.meeting?.token === f["meeting.token"] : r.meeting?.waPhone === f["meeting.waPhone"] && f["meeting.state"].$in.includes(r.meeting.state));
    const p = Promise.resolve(l.at(-1) || null); p.sort = () => p; return p;
  });
  t.mock.method(Assessment, "find", () => ({ select() { return this; }, lean: async () => [...records.values()].filter((r) => r.meeting?.slotStart).map((r) => ({ meeting: { slotStart: r.meeting.slotStart } })) }));
  t.mock.method(Booking, "create", async (o) => o);
  t.mock.method(Booking, "updateMany", async () => ({}));
  t.mock.method(Task, "create", async (o) => o);
  t.mock.method(Setting, "findOne", () => ({ lean: async () => ({}) }));
  t.mock.method(nodemailer, "createTransport", () => ({ sendMail: async (m) => { mails.push(m); return { messageId: "m" }; } }));
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, o) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1")) return real(url, o);
    if (u.startsWith("https://official.techrush.in/api/v1/messages/")) {
      assert.equal(o.headers.Authorization, "Bearer UIk0-test");
      calls.push({ path: u.split("/messages/")[1], body: JSON.parse(o.body) });
      return Response.json({ success: true, message_id: calls.length, wa_message_id: "wamid." + calls.length, status: "sent" });
    }
    throw Error("Unexpected " + u);
  });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let ip = 50;
  const post = (path, body, headers = {}) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": `198.18.0.${++ip}`, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const until = async (fn, l) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail("timeout " + l); };
  let n = 0;
  const reply = (from, text, secret = "panel-secret") => {
    const raw = JSON.stringify({ event: "message_received", message: { id: 400 + ++n, from, type: "text", text, timestamp: new Date().toISOString() } });
    return post("/webhooks/whatsapp", raw, { "X-Hub-Signature-256": crypto.createHmac("sha256", secret).update(raw).digest("hex") });
  };
  const last = () => calls.at(-1);
  const lead = async (name, phone) => (await (await post("/assessments", { service: "/visitvisa", serviceTitle: "Visitor Visa", contact: { fullName: name, email: name.split(" ")[0].toLowerCase() + "@example.test", phone }, answers: {}, result: { outcome: "eligible" }, consent: { privacy: true } })).json()).id;

  const id = await lead("Priya Sharma", "+91 98765 43210");
  await until(() => calls.length >= 1, "template");
  await t.test("thank-you template goes to the panel API", () => {
    assert.equal(calls[0].path, "send-template/");
    assert.deepEqual(calls[0].body, { recipient_phone: "919876543210", template_name: "stanstead_lead_welcome", language: "en_US", variables: ["Priya", records.get(id).reference] });
    assert.ok(mails.some((m) => m.to === "priya@example.test" && /arrange your free consultation/.test(m.subject)));
  });
  await t.test("webhook rejects a bad signature", async () => { assert.equal((await reply("919876543210", "yes", "wrong")).status, 401); });
  await t.test("'yes' -> numbered method menu; '1' -> numbered times", async () => {
    await reply("919876543210", "Yes, arrange meeting"); await until(() => calls.length === 2, "method menu");
    assert.equal(last().path, "send-text/"); assert.match(last().body.text, /\*1\.\* Google Meet[\s\S]*\*2\.\* WhatsApp Call/);
    await reply("919876543210", "1"); await until(() => calls.length === 3, "times");
    assert.match(last().body.text, /\*1\.\* \w{3} \d+ \w{3}, [\d:]+ [AP]M/); assert.equal(records.get(id).meeting.method, "google_meet");
    assert.ok(records.get(id).meeting.offered.length >= 3);
  });
  await t.test("time number books it and confirms on WhatsApp and email", async () => {
    await reply("919876543210", "2"); await until(() => calls.length === 4 && mails.some((m) => /scheduled/.test(m.subject)), "confirm");
    assert.equal(records.get(id).meeting.state, "scheduled");
    assert.equal(+records.get(id).meeting.slotStart, records.get(id).meeting.offered[1] * 1000);
    assert.match(last().body.text, /Your meeting is scheduled/);
  });
  await t.test("chatter after booking is ignored (no auto-reply loop)", async () => {
    await reply("919876543210", "thanks!"); await new Promise((r) => setTimeout(r, 150)); assert.equal(calls.length, 4);
  });
  await t.test("'no' -> respectful message; 'thanks' afterwards is ignored; 'yes' reopens", async () => {
    const id2 = await lead("Ali Khan", "+44 7700 900123"); await until(() => calls.length === 5, "invite2");
    await reply("447700900123", "No"); await until(() => calls.length === 6, "decline");
    assert.match(last().body.text, /I respect your busy time[\s\S]*feel free to reach out/); assert.equal(records.get(id2).meeting.state, "declined");
    await reply("447700900123", "ok thanks"); await new Promise((r) => setTimeout(r, 150)); assert.equal(calls.length, 6);
    await reply("447700900123", "yes please arrange"); await until(() => calls.length === 7, "reopen"); assert.match(last().body.text, /Google Meet/);
  });
});
