import Setting, { settingDefaults } from "../models/Setting.modal.js";
import { esc, shell, h1, h2, p, card, button, divider, spacer, C } from "./emailLayout.js";
import { fmtFull, fmtTime, tzName, tzLong, cfg, availableSlots, pickSpread, groupByDay, fmtLocal, fmtDateIn, fmtTimeIn, fmtFullIn, zoneLong } from "./slots.js";
import { clientTz } from "./clientTz.js";

export const baseUrl = () =>
  String(process.env.BACKEND_PUBLIC_URL || process.env.PUBLIC_URL || "").replace(/\/+$/, "");
export const meetingUrl = (token, path = "") => `${baseUrl()}/api/meeting/${token}${path}`;

/*
 * MEETING_FLOW:
 *   book   (default) thank-you mail -> 1 min -> "Book a Meeting" mail -> client picks date/time on the booking page
 *                    -> "meeting scheduled" mail with Google Meet link -> reminders
 *   auto             thank-you mail -> 2 min -> meeting auto-booked for the next day -> reminders
 *   choice           client picks time + mode from the email buttons / WhatsApp
 */
export const flowMode = () => (["auto", "choice"].includes(process.env.MEETING_FLOW) ? process.env.MEETING_FLOW : "book");
export const autoDelayMinutes = () => {
  const v = process.env.MEETING_AUTO_DELAY_MINUTES;
  return v !== undefined && v !== "" && Number(v) >= 0 ? Number(v) : flowMode() === "book" ? 1 : 2;
};
/* minutes before the meeting; default: 1 day, 1 hour, 15 minutes, 5 minutes */
export const reminderMinutes = () => (process.env.MEET_REMINDERS || "1440,60,15,5").split(",").map((x) => Number(x.trim())).filter((n) => n > 0).sort((x, y) => y - x);
/* The timezone a mail is written in: the one the client chose, else a safe guess from the phone, else the consultants'. */
export const viewTz = (a) => a.meeting?.clientTz || clientTz(a.contact?.phone) || cfg().tz;
export const METHOD_LABEL = { google_meet: "Google Meet video call", whatsapp_call: "WhatsApp call" };

export const getContact = async () => {
  let s = {};
  try { s = (await Setting.findOne().lean()) || {}; } catch { /* use defaults */ }
  const v = (k) => s[k] || settingDefaults[k] || "";
  const wa = String(v("whatsapp")).replace(/\D/g, "");
  return { phone: v("phone1"), email: v("email"), whatsappUrl: wa ? `https://wa.me/${wa}` : "" };
};

const firstName = (a) => String(a.contact.fullName || "there").trim().split(/\s+/)[0];

/* ---------------- WhatsApp texts ---------------- */
export const wa = {
  /* Free-form copy of the invite (used when the user messages us first / re-prompts). */
  invite: (a) =>
    `Hello ${firstName(a)}, thank you for contacting Stanstead Immigration Services (Ref: ${a.reference}). ` +
    `We have received your details and our team will review them shortly.\n\n` +
    `Are you interested in arranging a free consultation meeting with our licensed team?`,
  method: () => "Great! 🎉 How would you like to meet?",
  time: () => `Please select your preferred time. Times are shown in ${tzName()} (${cfg().tz}).`,
  noSlots: () =>
    "Thank you! We have no free time slots in the next few days, so our team will contact you shortly to arrange a time that suits you.",
  scheduled: (a) =>
    `✅ Your meeting is scheduled!\n\n🗓 ${fmtFull(new Date(a.meeting.slotStart))}\n📌 ${METHOD_LABEL[a.meeting.method]}` +
    (a.meeting.method === "google_meet"
      ? a.meeting.meetLink
        ? `\n🔗 ${a.meeting.meetLink}`
        : `\n🔗 We will send your Google Meet link before the meeting.`
      : `\n📞 Our consultant will call you on this WhatsApp number at the scheduled time.`) +
    `\n\nReference: ${a.reference}\nThank you for choosing Stanstead Immigration Services.`,
  declined: (c) =>
    `I respect your busy time. 🙏 When you are free, feel free to reach out to us.\n\n` +
    [c.phone && `📞 ${c.phone}`, c.whatsappUrl && `💬 ${c.whatsappUrl}`, c.email && `✉️ ${c.email}`].filter(Boolean).join("\n"),
  slotTaken: () => "Sorry, that time was just booked by someone else. Please choose another time.",
};

/* ---------------- Email ---------------- */
export const bookUrl = (token, ts, method) => `${meetingUrl(token, "/book")}?ts=${ts}&m=${method}`;

const modeButtons = (a, s, small = true) =>
  button(bookUrl(a.meeting.token, Math.floor(+s / 1000), "google_meet"), "Google Meet", { bg: C.meet, small }) +
  button(bookUrl(a.meeting.token, Math.floor(+s / 1000), "whatsapp_call"), "WhatsApp Call", { bg: C.wa, small });

/* Thank-you + "arrange a meeting?" with clickable time slots (each in both meeting modes). */
export const emailInvite = async (a) => {
  const c = await getContact();
  const picked = pickSpread(await availableSlots(), 9);
  const days = groupByDay(picked);
  const slotTable = days.length
    ? days.map(([day, list]) =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;border:1px solid ${C.line};border-radius:8px">` +
        `<tr><td colspan="2" style="padding:9px 14px;background:${C.soft};font-family:Segoe UI,Arial,sans-serif;font-size:13px;font-weight:700;color:${C.navy};border-bottom:1px solid ${C.line}">${esc(day)}</td></tr>` +
        list.map((s, i) =>
          `<tr><td style="padding:8px 14px;font-family:Segoe UI,Arial,sans-serif;font-size:15px;font-weight:700;color:${C.ink};white-space:nowrap;${i ? `border-top:1px solid ${C.line}` : ""}">${esc(fmtTime(s))}</td>` +
          `<td align="right" style="padding:4px 10px;${i ? `border-top:1px solid ${C.line}` : ""}">${modeButtons(a, s)}</td></tr>`).join("") +
        `</table>`).join("")
    : p("There are no free time slots in the next few days. Press <b>See all available times</b> below, or reply to this email and our team will arrange a time with you.");
  const body =
    h1(`Thank you, ${esc(firstName(a))}!`) +
    p(`We have received your details and our licensed team will review them shortly.`) +
    card([["Reference", esc(a.reference)], ["Service", esc(a.serviceTitle || a.service || "Immigration enquiry")]]) +
    h2("Are you interested in arranging a free consultation meeting?") +
    p("It takes one click. Choose the time that suits you and how you would like to meet &ndash; <b>Google Meet</b> (video) or a <b>WhatsApp call</b> &ndash; and you will get a confirmation email straight away.") +
    slotTable +
    p(`All times are shown in <b>${esc(tzLong())}</b>. Need a different time? ${`<a href="${esc(meetingUrl(a.meeting.token, "/yes"))}" style="color:${C.meet};font-weight:700">See all available times</a>`}`, { size: 13, color: C.muted }) +
    spacer(6) + divider + spacer(18) +
    p(`<b>Not interested right now?</b>`, { size: 14 }) +
    button(meetingUrl(a.meeting.token, "/no"), "No, thank you", { bg: C.gray });
  return { subject: `Thank you, ${firstName(a)} – arrange your free consultation (${a.reference})`, html: shell({ preheader: "Pick a time and a meeting mode (Google Meet or WhatsApp call) in one click.", body, contact: c }), full: true };
};

const gcalLink = (a) => {
  const start = new Date(a.meeting.slotStart);
  const end = new Date(+start + cfg().slot * 60000);
  const z = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: "Consultation – Stanstead Immigration Services", dates: `${z(start)}/${z(end)}`,
    details: `${METHOD_LABEL[a.meeting.method]}\nReference ${a.reference}${a.meeting.meetLink ? "\n" + a.meeting.meetLink : ""}`,
    location: a.meeting.meetLink || "",
  }).toString();
};

/* Rows in the CLIENT's timezone (the one they picked), plus the consultant's time when it differs. */
const whenRows = (a, when, withDate = true) => {
  const z = viewTz(a);
  return [
    ...(withDate ? [["Date", esc(fmtDateIn(when, z))]] : []),
    ["Time", `${esc(fmtTimeIn(when, z))} <span style="font-weight:400;color:${C.muted}">${esc(zoneLong(when, z))}</span>`],
    ...(z !== cfg().tz ? [["Consultant time", `<span style="font-weight:400">${esc(fmtTimeIn(when, cfg().tz))} ${esc(zoneLong(when, cfg().tz))}</span>`]] : []),
  ];
};

const joinBlock = (a) => a.meeting.method === "google_meet"
  ? [["Meeting link", a.meeting.meetLink ? `<a href="${esc(a.meeting.meetLink)}" style="color:${C.meet}">${esc(a.meeting.meetLink)}</a>` : "We will email your Google Meet link before the meeting."]]
  : [["How it works", `Our consultant will call you on WhatsApp at <b>${esc(a.contact.phone)}</b> at the scheduled time.`]];

export const reminderLabel = (m) =>
  m >= 1440 && m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? "" : "s"}` : m >= 60 && m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${m} minutes`;
const reminderList = () => reminderMinutes().map(reminderLabel).join(", ").replace(/, ([^,]*)$/, " and $1");

export const emailScheduled = (a, c = {}) => {
  const isMeet = a.meeting.method === "google_meet";
  const when = new Date(a.meeting.slotStart);
  const z = viewTz(a);
  const body =
    `<h1 style="font-family:Segoe UI,Arial,sans-serif;margin:0 0 6px;font-size:24px;color:${C.navy};text-align:center">Your meeting is scheduled</h1>` +
    `<p style="font-family:Segoe UI,Arial,sans-serif;margin:0 0 20px;font-size:15px;color:${C.muted};text-align:center">Hello ${esc(firstName(a))}, your free consultation is confirmed for the time you selected.</p>` +
    card([
      ...whenRows(a, when),
      ["Meeting mode", esc(METHOD_LABEL[a.meeting.method])],
      ...joinBlock(a),
      ["Reference", esc(a.reference)],
    ]) +
    `<div style="text-align:center;margin:6px 0 4px">` +
    (isMeet && a.meeting.meetLink ? button(a.meeting.meetLink, "Join Google Meet", { bg: C.meet }) : "") +
    button(gcalLink(a), "Add to calendar", { bg: C.navy }) + `</div>` +
    p(`<b>What to expect:</b> a short, free conversation about your goals and options. Please keep your passport and any relevant documents handy.`, { size: 14 }) +
    p(`We will send you reminders ${esc(reminderList())} before the meeting. A calendar invite is attached to this email.`, { size: 13, color: C.muted }) +
    p(`Need another time? <a href="${esc(meetingUrl(a.meeting.token, "/schedule"))}" style="color:${C.meet};font-weight:700">Reschedule your meeting</a>`, { size: 13 });
  return { subject: `Your meeting is scheduled – ${fmtFullIn(when, z)}`, html: shell({ preheader: `${METHOD_LABEL[a.meeting.method]} on ${fmtFullIn(when, z)}`, body, contact: c }), full: true };
};

/* Reminder mail: minutes = 1440 / 60 / 15 / 5 ... before the meeting. */
export const emailReminder = (a, minutes, c = {}) => {
  const isMeet = a.meeting.method === "google_meet";
  const when = new Date(a.meeting.slotStart);
  const z = viewTz(a);
  const soon = minutes <= 15;
  const accent = minutes <= 5 ? "#C0392B" : soon ? "#D97706" : C.navy;
  const label = reminderLabel(minutes);
  const body =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px"><tr><td style="background:${accent};border-radius:8px;padding:18px 20px;text-align:center">` +
    `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#ffffff;opacity:.9">Meeting reminder</div>` +
    `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:24px;font-weight:700;color:#ffffff;margin-top:4px">⏰ Starts in ${esc(label)}</div></td></tr></table>` +
    p(`Hello ${esc(firstName(a))}, this is a friendly reminder of your free consultation with Stanstead Immigration Services.`) +
    card([...whenRows(a, when), ["Meeting mode", esc(METHOD_LABEL[a.meeting.method])], ...joinBlock(a)]) +
    `<div style="text-align:center;margin:6px 0 10px">${isMeet && a.meeting.meetLink ? button(a.meeting.meetLink, soon ? "Join now" : "Join Google Meet", { bg: C.meet }) : ""}${minutes >= 1440 ? button(gcalLink(a), "Add to calendar", { bg: C.navy }) : ""}</div>` +
    p(isMeet ? "Tip: join from a quiet place with a stable internet connection and check your camera and microphone." : "Tip: please keep your phone nearby with WhatsApp open &ndash; we will call you at the scheduled time.", { size: 13, color: C.muted }) +
    (minutes >= 15 ? p(`Can&rsquo;t make it? <a href="${esc(meetingUrl(a.meeting.token, "/schedule"))}" style="color:${C.meet};font-weight:700">Reschedule your meeting</a>`, { size: 13 }) : "");
  return { subject: `Reminder: your meeting starts in ${label} (${fmtTimeIn(when, z)})`, html: shell({ preheader: `Your ${METHOD_LABEL[a.meeting.method]} starts in ${label}.`, body, contact: c }), full: true };
};

/* Mail 2 ("Book a Meeting"), sent ~1 minute after the thank-you mail. */
export const emailBookInvite = (a, c = {}) => {
  const link = meetingUrl(a.meeting.token, "/schedule");
  const body =
    `<p style="font-family:Segoe UI,Arial,sans-serif;margin:0 0 16px;font-size:16px;color:${C.navy}"><b>Dear ${esc(a.contact.fullName)}</b>,</p>` +
    p("Thank you for reaching out to Stanstead Immigration Services. It brings us great pleasure to extend a warm welcome to you as part of our esteemed clientele.") +
    p("We acknowledge the receipt of your information and appreciate your trust in our services.") +
    p("Should you wish to move forward with your application, we kindly request you to schedule a meeting by using the link below.") +
    spacer(6) + `<div style="text-align:center">${button(link, "Book a Meeting", { bg: "#D62828" })}</div>` + spacer(6) +
    p("We look forward to meeting with you and discussing your requirements in detail.") +
    p("Thank you once again for choosing Stanstead Immigration Services.") +
    p(`If the button does not work, copy this link into your browser:<br><a href="${esc(link)}" style="color:${C.meet};word-break:break-all">${esc(link)}</a>`, { size: 12, color: C.muted });
  return { subject: "Book your free consultation – Stanstead Immigration Services", html: shell({ preheader: "Choose a date and time for your free consultation.", body, contact: c }), full: true };
};

/* Confirmation + thank-you in ONE mail, sent the moment the form is submitted. */
const list = (items) => items.length ? `<ul style="font-family:Segoe UI,Arial,sans-serif;margin:4px 0 14px 18px;padding:0;font-size:14px;line-height:1.7;color:${C.ink}">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
export const emailWelcome = (a, c = {}) => {
  const isQuery = a.kind === "query";
  const r = a.result || {};
  const showSummary = a.emailCopy && !isQuery && (r.outcomeLabel || a.outcome || a.score != null);
  const site = String(process.env.SITE_URL || "").replace(/\/+$/, "");
  const mins = autoDelayMinutes();
  const wait = mins === 1 ? "1 minute" : `${mins} minutes`;
  const book = flowMode() === "book";
  const step = (n, t) => `<tr><td valign="top" style="padding:6px 12px 6px 0"><div style="width:26px;height:26px;border-radius:13px;background:${C.navy};color:#fff;font:700 13px/26px Segoe UI,Arial,sans-serif;text-align:center">${n}</div></td><td style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.6;color:${C.ink};padding:6px 0">${t}</td></tr>`;
  const body =
    `<div style="display:inline-block;background:#E8F5EE;color:${C.green};font:700 12px Segoe UI,Arial,sans-serif;letter-spacing:.8px;text-transform:uppercase;padding:6px 12px;border-radius:20px;margin-bottom:14px">✓ ${isQuery ? "Enquiry received" : "Assessment confirmed"}</div>` +
    h1(`Thank you, ${esc(firstName(a))}!`) +
    p(`We have received your ${isQuery ? "enquiry" : "immigration assessment"} and our licensed team will review it shortly. Here is your confirmation:`) +
    card([
      ["Reference", esc(a.reference)],
      ["Service", esc(a.serviceTitle || a.service || "Immigration enquiry")],
      ...(!isQuery && (r.outcomeLabel || a.outcome) ? [["Result", esc(r.outcomeLabel || a.outcome)]] : []),
      ["Submitted", esc(new Intl.DateTimeFormat("en-GB", { timeZone: cfg().tz, day: "numeric", month: "long", year: "numeric" }).format(new Date()))],
    ]) +
    (showSummary
      ? h2("Your assessment summary") +
        (a.score != null ? p(`Score: <b>${esc(a.score)}</b>`, { size: 14 }) : "") +
        ((r.missing || []).length ? p("<b>Still needed</b>", { size: 14 }) + list(r.missing) : "") +
        ((r.documents || []).length ? p("<b>Documents to prepare</b>", { size: 14 }) + list(r.documents) : "") +
        ((r.nextSteps || []).length ? p("<b>Recommended next steps</b>", { size: 14 }) + list(r.nextSteps) : "") +
        (site && a.service ? button(`${site}${a.service}#eligibility`, "View your assessment", { bg: C.navy }) : "")
      : "") +
    h2("What happens next") +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">` +
    (book
      ? step(1, `In about <b>${wait}</b> you will receive an email with a <b>Book a Meeting</b> link for your free consultation.`) +
        step(2, "Choose a <b>date and time</b> in your own timezone. You will then receive your confirmation with the <b>Google Meet link</b>.") +
        step(3, `We will send you reminders <b>${esc(reminderList())}</b> before the meeting.`)
      : step(1, `In about <b>${wait}</b> you will receive an email with your <b>free consultation</b> details, including the date, time and Google Meet link.`) +
        step(2, "The meeting is set for the <b>next day</b>. You can choose another time from that email if it does not suit you.") +
        step(3, `We will send you reminders <b>${esc(reminderList())}</b> before the meeting.`)) +
    `</table>`;
  return { subject: `Thank you, ${firstName(a)} – your ${isQuery ? "enquiry" : "assessment"} is confirmed (${a.reference})`, html: shell({ preheader: `We have received your details. ${book ? "A link to book your free consultation" : "Your free consultation invite"} arrives in about ${wait}.`, body, contact: c }), full: true };
};

export const emailCancelled = (a, c = {}, reason = "", wasStart = null) => {
  const body =
    h1("Your meeting has been cancelled") +
    p(`Hello ${esc(firstName(a))}, we are sorry to let you know that your consultation scheduled for <b>${esc(fmtFullIn(new Date(wasStart || Date.now()), viewTz(a)))}</b> has been cancelled.`) +
    (reason ? card([["Reason", esc(reason)]]) : "") +
    p("You are welcome to choose a new time that suits you:") +
    `<div style="text-align:center">${button(meetingUrl(a.meeting.token, "/schedule"), "Book a new time", { bg: "#D62828" })}</div>` +
    p("If you have any questions, simply reply to this email or contact us using the details below.", { size: 13, color: C.muted });
  return { subject: "Your consultation has been cancelled", html: shell({ preheader: "You can book a new time at any moment.", body, contact: c }), full: true };
};

export const emailDeclined = (a, c = {}) => {
  const body =
    h1("Thank you, " + esc(firstName(a))) +
    p("<b>I respect your busy time.</b> When you are free, feel free to reach out to us.", { size: 17 }) +
    p("We are happy to help whenever you are ready:") +
    card([["Phone", esc(c.phone || "–")], ["WhatsApp", c.whatsappUrl ? `<a href="${esc(c.whatsappUrl)}" style="color:${C.wa}">Chat with us</a>` : "–"], ["Email", esc(c.email || "–")]]) +
    p(`Changed your mind? <a href="${esc(meetingUrl(a.meeting.token, "/yes"))}" style="color:${C.meet};font-weight:700">Arrange a meeting</a>`, { size: 13 });
  return { subject: "Thank you – we are here whenever you need us", html: shell({ preheader: "I respect your busy time. Reach out whenever you are free.", body, contact: c }), full: true };
};

export const emailTeamBooked = (a) => {
  const body =
    h1("Consultation scheduled") +
    card([
      ["Client", esc(a.contact.fullName)], ["Email", esc(a.contact.email)], ["Phone", esc(a.contact.phone)],
      ["When (your time)", esc(fmtFull(new Date(a.meeting.slotStart)))], ["Client time", esc(fmtFullIn(new Date(a.meeting.slotStart), viewTz(a)))], ["Mode", esc(METHOD_LABEL[a.meeting.method])],
      ["Link", a.meeting.meetLink ? esc(a.meeting.meetLink) : "–"], ["Service", esc(a.serviceTitle || a.service)], ["Reference", esc(a.reference)],
    ]) + (a.meeting.method === "whatsapp_call" ? p("<b>Please call the client on WhatsApp at the time above.</b>") : "");
  return { subject: `Meeting scheduled – ${a.contact.fullName} (${a.reference})`, html: shell({ preheader: "A client booked a consultation", body }), full: true };
};

/* iCalendar invite attached to the confirmation email. */
export const buildIcs = (a) => {
  const start = new Date(a.meeting.slotStart);
  const end = new Date(+start + cfg().slot * 60000);
  const z = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const t = (s) => String(s).replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stanstead Immigration//Consultation//EN", "METHOD:REQUEST", "BEGIN:VEVENT",
    `UID:${a.reference}-${+start}@stansteadimmigration`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`,
    `SUMMARY:${t("Consultation – Stanstead Immigration Services")}`,
    `DESCRIPTION:${t(`${METHOD_LABEL[a.meeting.method]}${a.meeting.meetLink ? "\n" + a.meeting.meetLink : ""}\nReference ${a.reference}`)}`,
    ...(a.meeting.meetLink ? [`LOCATION:${t(a.meeting.meetLink)}`] : []),
    "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
};