import crypto from "crypto";
import { cfg } from "./slots.js";

/*
 * Creates the calendar event (and a real Google Meet link) for a booking.
 *   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN   OAuth of the consultant's Google account
 *   GOOGLE_CALENDAR_ID        default "primary"
 *   GOOGLE_MEET_STATIC_LINK   optional fallback: a permanent Meet room used when the API is not configured
 */
let token;
let until = 0;
export const googleConfigured = () =>
  ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"].every((k) => !!process.env[k]);

const accessToken = async () => {
  if (token && Date.now() < until) return token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Error("Google auth failed: " + (j.error || r.status));
  token = j.access_token;
  until = Date.now() + ((j.expires_in || 3600) - 120) * 1000;
  return token;
};

/* Returns { meetLink, eventId }; either may be empty when Google is not configured. */
export const createCalendarEvent = async ({ a, start, method }) => {
  if (!googleConfigured()) {
    return { meetLink: method === "google_meet" ? process.env.GOOGLE_MEET_STATIC_LINK || "" : "", eventId: "" };
  }
  const { slot, tz } = cfg();
  const end = new Date(+start + slot * 60000);
  const isMeet = method === "google_meet";
  const body = {
    summary: `${isMeet ? "Google Meet" : "WhatsApp call"} consultation – ${a.contact.fullName} (${a.reference})`,
    description: [
      `Free consultation booked through the Stanstead Immigration website.`,
      `Client: ${a.contact.fullName}`, `Email: ${a.contact.email}`, `Phone / WhatsApp: ${a.contact.phone}`,
      `Service: ${a.serviceTitle || a.service}`, `Reference: ${a.reference}`,
      isMeet ? "" : "Call the client on WhatsApp at the scheduled time.",
    ].filter(Boolean).join("\n"),
    start: { dateTime: start.toISOString(), timeZone: tz },
    end: { dateTime: end.toISOString(), timeZone: tz },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 30 }, { method: "email", minutes: 60 }] },
    ...(isMeet
      ? {
          attendees: [{ email: a.contact.email, displayName: a.contact.fullName }],
          conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } },
        }
      : {}),
  };
  const cal = encodeURIComponent(process.env.GOOGLE_CALENDAR_ID || "primary");
  const r = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${cal}/events?conferenceDataVersion=1&sendUpdates=${isMeet ? "all" : "none"}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: "Bearer " + (await accessToken()), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(`Google Calendar ${r.status}: ${j.error?.message || "request failed"}`.slice(0, 300));
  return { meetLink: isMeet ? j.hangoutLink || process.env.GOOGLE_MEET_STATIC_LINK || "" : "", eventId: j.id || "" };
};

export const deleteCalendarEvent = async (eventId) => {
  if (!eventId || !googleConfigured()) return;
  const cal = encodeURIComponent(process.env.GOOGLE_CALENDAR_ID || "primary");
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, {
    method: "DELETE",
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + (await accessToken()) },
  }).catch(() => {});
};
