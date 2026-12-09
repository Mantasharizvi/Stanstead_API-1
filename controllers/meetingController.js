import { asyncHandler } from "../utils/asynchandler.js";
import { esc } from "../utils/emailLayout.js";
import { availableSlots, isBookable, groupByDay, fmtTime, fmtFull, tzName, tzLong, cfg, validTz, fmtFullIn } from "../utils/slots.js";
import { bookingHtml } from "../utils/bookingPage.js";
import { findByToken, actYes, actNo, actMethod, actSlot, actReschedule } from "../utils/meetingFlow.js";
import { METHOD_LABEL, getContact, meetingUrl, bookUrl, flowMode, viewTz } from "../utils/meetingMessages.js";

/* Paths relative to the host, so links work behind any proxy/domain. */
const rel = (u) => u.replace(/^https?:\/\/[^/]+/, "");
const MODES = ["google_meet", "whatsapp_call"];

/* ---------- HTML shell (same look as the emails) ---------- */
const page = (res, status, title, body, wide = false) => {
  res.status(status);
  res.set({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
    /* Overrides helmet's default for these pages only: inline styles/script, forms to ourselves. */
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} – Stanstead Immigration Services</title><style>
*{box-sizing:border-box}body{margin:0;background:#EEF1F6;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1F2937}
.top{background:#fff;padding:12px 24px;border-bottom:5px solid #0F1C4D;text-align:center}.top img{display:inline-block;height:70px;width:auto}
.w{max-width:620px;margin:0 auto;padding:22px 14px 40px}.c{background:#fff;border-radius:10px;padding:28px 24px;box-shadow:0 2px 14px rgba(15,28,77,.08)}
h1{font-size:23px;margin:0 0 10px;color:#0F1C4D}h2{font-size:15px;margin:22px 0 8px;color:#0F1C4D}p{line-height:1.6;margin:8px 0}.m{color:#6B7280;font-size:13px}
.b{display:inline-block;border:0;border-radius:7px;padding:12px 22px;font-size:15px;font-weight:700;color:#fff;background:#0F1C4D;text-decoration:none;cursor:pointer;margin:4px 8px 4px 0}
.b.s{padding:8px 13px;font-size:13px;margin:2px 4px 2px 0}.g{background:#1A73E8}.wa{background:#128C7E}.x{background:#6B7280}.ok{background:#1F7A4D}
form{display:inline;margin:0}.day{border:1px solid #E5E8EF;border-radius:8px;margin:0 0 12px;overflow:hidden}.day h3{margin:0;padding:9px 14px;background:#F7F8FB;font-size:13px;color:#0F1C4D;border-bottom:1px solid #E5E8EF}
.slot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:8px 14px;border-top:1px solid #E5E8EF}.slot:first-of-type{border-top:0}.slot strong{min-width:84px}
.sum{background:#F7F8FB;border:1px solid #E5E8EF;border-radius:8px;padding:6px 16px;margin:14px 0}.sum div{display:flex;gap:12px;padding:10px 0;border-top:1px solid #E5E8EF}.sum div:first-child{border-top:0}.sum span{width:110px;color:#6B7280;font-size:13px}.sum strong{flex:1}
.n{background:#FFF7E6;border:1px solid #F5D78E;border-radius:8px;padding:10px 14px;font-size:14px}.ft{text-align:center;color:#6B7280;font-size:12px;margin-top:14px}</style></head><body>
<div class="top"><img src="/api/meeting/logo.png" alt="Stanstead Immigration" height="70"></div><div class="w"${wide ? ' style="max-width:980px"' : ""}><div class="c">${body}</div><p class="ft">Stanstead Immigration Services</p></div></body></html>`);
};

const post = (token, path, fields, label, cls = "b") =>
  `<form method="post" action="${esc(rel(meetingUrl(token, path)))}">${Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("")}<button class="${cls}">${label}</button></form>`;

const localTimeScript = `<script>try{document.querySelectorAll("[data-ts]").forEach(function(e){var d=new Date(+e.dataset.ts*1000);e.textContent="Your local time: "+d.toLocaleString([],{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZoneName:"short"})})}catch(e){}</script>`;

const views = {
  notFound: (res) => page(res, 404, "Link not found", `<h1>This link is not valid</h1><p>The link may be incomplete or expired. Please contact us and we will be happy to help.</p>`),

  choice: (res, a) => page(res, 200, "Arrange a meeting",
    `<h1>Would you like to arrange a free consultation meeting?</h1><p>Our licensed team is happy to speak with you about your options.</p>` +
    `<a class="b ok" href="${esc(rel(meetingUrl(a.meeting.token, "/yes")))}">Yes, arrange a meeting</a><a class="b x" href="${esc(rel(meetingUrl(a.meeting.token, "/no")))}">No, thank you</a>`),

  /* Time + meeting mode in one list. Every button only opens the confirm page; nothing is booked by a click here. */
  pick: async (res, a, notice = "", status = 200) => {
    const slots = await availableSlots();
    const t = a.meeting.token;
    const list = slots.length
      ? groupByDay(slots).map(([day, items]) => `<div class="day"><h3>${esc(day)}</h3>${items.map((s) => {
          const ts = Math.floor(+s / 1000);
          return `<div class="slot"><strong>${esc(fmtTime(s))}</strong><span>` +
            `<a class="b s g" href="${esc(rel(bookUrl(t, ts, "google_meet")))}">Google Meet</a>` +
            `<a class="b s wa" href="${esc(rel(bookUrl(t, ts, "whatsapp_call")))}">WhatsApp Call</a></span></div>`;
        }).join("")}</div>`).join("")
      : `<p>There are no free slots in the coming days. Our team will contact you to arrange a time that suits you.</p>`;
    page(res, status, "Choose a time",
      `<h1>Select your preferred time and meeting mode</h1>${notice ? `<p class="n">${esc(notice)}</p>` : ""}` +
      `<p>Pick a time, then choose <b>Google Meet</b> (video) or a <b>WhatsApp call</b>. Times are shown in <b>${esc(tzLong())}</b>.</p>${list}${localTimeScript}`);
  },

  /* Confirm step: shows the selection and books only when "Confirm meeting" is pressed (POST). */
  confirm: (res, a, ts, method) => {
    const when = new Date(ts * 1000);
    page(res, 200, "Confirm meeting",
      `<h1>Confirm your meeting</h1><p>Please check your selection and press <b>Confirm meeting</b>.</p>` +
      `<div class="sum"><div><span>Date &amp; time</span><strong>${esc(fmtFull(when))}</strong></div>` +
      `<div><span>Meeting mode</span><strong>${esc(METHOD_LABEL[method])}</strong></div>` +
      `<div><span>Your time</span><strong data-ts="${ts}"></strong></div></div>` +
      post(a.meeting.token, "/book", { ts, m: method }, "Confirm meeting", "b ok") +
      `<a class="b x" href="${esc(rel(meetingUrl(a.meeting.token, "/yes")))}">Choose a different time</a>${localTimeScript}`);
  },

  /* Zoho-style booking page opened from the "Book a Meeting" mail. */
  schedule: async (res, a, notice = "", status = 200) => {
    const slots = (await availableSlots()).map((d) => Math.floor(+d / 1000));
    page(res, status, "Book your meeting", bookingHtml({
      postPath: rel(meetingUrl(a.meeting.token, "/schedule")), slots, defaultTz: viewTz(a), minutes: cfg().slot, notice, name: a.contact.fullName,
    }), true);
  },

  scheduled: (res, a) => page(res, 200, "Meeting scheduled",
    `<div style="font-size:44px">✅</div><h1>Your meeting is scheduled</h1>` +
    `<div class="sum"><div><span>Date &amp; time</span><strong>${esc(fmtFullIn(new Date(a.meeting.slotStart), viewTz(a)))}</strong></div>` +
    `<div><span>Meeting mode</span><strong>${esc(METHOD_LABEL[a.meeting.method])}</strong></div>` +
    `<div><span>${a.meeting.method === "google_meet" ? "Meeting link" : "How it works"}</span><strong>${a.meeting.method === "google_meet"
      ? (a.meeting.meetLink ? `<a href="${esc(a.meeting.meetLink)}">${esc(a.meeting.meetLink)}</a>` : "We will email your Google Meet link before the meeting.")
      : `Our consultant will call you on WhatsApp (${esc(a.contact.phone)}).`}</strong></div>` +
    `</div><p class="m">A confirmation has been sent to ${esc(a.contact.email)}.</p>` +
    (a.meeting.method === "google_meet" && a.meeting.meetLink ? `<a class="b g" href="${esc(a.meeting.meetLink)}">Join Google Meet</a>` : "") +
    post(a.meeting.token, "/reschedule", {}, "Change meeting time", "b x")),

  declined: async (res, a) => {
    const c = await getContact();
    page(res, 200, "Thank you",
      `<h1>I respect your busy time.</h1><p>When you are free, feel free to reach out to us.</p>` +
      `<div class="sum">${c.phone ? `<div><span>Phone</span><strong>${esc(c.phone)}</strong></div>` : ""}${c.whatsappUrl ? `<div><span>WhatsApp</span><strong><a href="${esc(c.whatsappUrl)}">Chat with us</a></strong></div>` : ""}${c.email ? `<div><span>Email</span><strong>${esc(c.email)}</strong></div>` : ""}</div>` +
      `<p class="m">Changed your mind?</p>` + post(a.meeting.token, "/yes", {}, "Yes, arrange a meeting", "b ok"));
  },

  /* GET /no never changes anything (mail scanners open links); the page confirms by itself. */
  confirmNo: (res, a) => page(res, 200, "Not now",
    `<h1>No problem</h1><p>Confirm below and we will not contact you about a meeting.</p>` +
    `<form id="f" method="post" action="${esc(rel(meetingUrl(a.meeting.token, "/no")))}"><button class="b x">Confirm – not now</button></form>` +
    `<noscript><p class="m">Please press the button to confirm.</p></noscript><script>setTimeout(function(){document.getElementById("f").submit()},600)</script>`),
};

/* The page that matches the current state. */
const render = async (res, a, notice) => {
  switch (a.meeting.state) {
    case "scheduled": return views.scheduled(res, a);
    case "declined": return views.declined(res, a);
    case "book_pending":
    case "auto_pending":
    case "awaiting_time":
    case "awaiting_method": return flowMode() === "book" ? views.schedule(res, a, notice) : views.pick(res, a, notice);
    default: return flowMode() === "book" ? views.schedule(res, a, notice) : views.choice(res, a); /* "invited": no answer yet */
  }
};

const load = async (req, res) => {
  const a = await findByToken(req.params.token);
  if (!a) { views.notFound(res); return null; }
  return a;
};

/* ---------- GET (read-only) ---------- */
export const showState = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  return render(res, a);
});
/* The page behind the "Book a Meeting" button. */
export const showSchedule = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  /* Booking page hosted in the admin app? e.g. ADMIN_BOOKING_URL=https://admin.example.com/book/{token} */
  if (process.env.ADMIN_BOOKING_URL) return res.redirect(302, String(process.env.ADMIN_BOOKING_URL).replace("{token}", a.meeting.token));
  return a.meeting.state === "scheduled" ? views.scheduled(res, a) : views.schedule(res, a);
});
export const showYes = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  return a.meeting.state === "scheduled" ? views.scheduled(res, a) : views.pick(res, a);
});
export const showNo = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  return a.meeting.state === "scheduled" ? views.scheduled(res, a) : views.confirmNo(res, a);
});
/* Opened from a slot button in the email: shows the confirm page (or the live list if the time is gone). */
export const showBook = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  if (a.meeting.state === "scheduled") return views.scheduled(res, a);
  const ts = Number(req.query.ts);
  const method = String(req.query.m || "");
  if (!ts || !MODES.includes(method)) return views.pick(res, a);
  if (!(await isBookable(new Date(ts * 1000)))) return views.pick(res, a, "Sorry, that time is no longer available. Please choose another time.");
  return views.confirm(res, a, ts, method);
});

/* ---------- POST (changes state) ---------- */
export const postYes = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  await actYes(a, "web");
  return render(res, a);
});
export const postNo = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  await actNo(a, "web");
  return render(res, a);
});
export const postBook = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const method = String(req.body.m || "");
  if (!MODES.includes(method)) return views.pick(res, a, "Please choose a meeting mode.");
  if (a.meeting.state !== "scheduled") {
    const m = await actMethod(a, method, "web");
    if (m.error) return views.pick(res, a, "Please choose a meeting mode.");
  }
  const r = await actSlot(a, req.body.ts, "web");
  if (r.taken) return views.pick(res, a, "Sorry, someone just booked that time. Please choose another.", 409);
  if (r.error || r.needMethod) return views.pick(res, a, "Please choose a time and meeting mode.");
  return render(res, a);
});
/* "Book Appointment": the client's chosen instant + timezone -> Google Meet booking. */
export const postSchedule = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  if (a.meeting.state === "scheduled") return views.scheduled(res, a);
  const ts = Number(req.body.ts);
  if (!ts) return views.schedule(res, a, "Please select a date and time.", 422);
  const m = await actMethod(a, "google_meet", "web");
  if (m.error) return views.schedule(res, a, "Something went wrong. Please try again.", 422);
  const r = await actSlot(a, ts, "web", { tz: validTz(req.body.tz) ? req.body.tz : undefined });
  if (r.taken) return views.schedule(res, a, "Sorry, that time is no longer available. Please choose another time.", 409);
  if (r.error || r.needMethod) return views.schedule(res, a, "Please choose a date and time.", 422);
  return render(res, a);
});
export const postReschedule = asyncHandler(async (req, res) => {
  const a = await load(req, res); if (!a) return;
  await actReschedule(a, "web");
  return render(res, a);
});
