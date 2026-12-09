# Aucwin CRM + Email/WhatsApp meeting flow

## What happens when someone submits an assessment (or the enquiry form)
1. The lead is saved in MongoDB (as before) and **sent to Aucwin CRM** (`AUCWIN_API_KEY`) – no longer to Zoho.
   Failed syncs are retried automatically every 15 min (max 5) and can be re-sent from the admin panel.
2. The visitor immediately receives a **thank-you on email AND WhatsApp** asking
   *"Are you interested in arranging a meeting?"* with **Yes / No** buttons.
3. **Yes** → choose **Google Meet** or **WhatsApp call** → choose a **preferred time** → *"Meeting scheduled"* message
   (email with calendar invite + WhatsApp message). A real Google Meet link is created in your Google Calendar.
4. **No** → *"I respect your busy time. When you are free, feel free to reach out to us."* + your contact details.
   They can change their mind later (reply "yes" on WhatsApp, or use the link in the email).
5. Your team gets an email + a Task (due at the meeting time) in the admin panel; the assessment shows the meeting
   in its notes/consultation fields. Time slots are never double-booked.

The visitor can answer on either channel. If they pick a time in WhatsApp, the email link shows the same status.

## Booking flow (default: `MEETING_FLOW=book`) - replaces Zoho Bookings
1. **Instantly** - one thank-you / confirmation mail (nothing about a meeting yet).
2. **After 1 minute** - the **"Book a Meeting"** mail (red button).
3. The button opens **our own booking page** (`/api/meeting/<token>/schedule`): free consultation, date selector, searchable
   **timezone** list (starts with the client's own timezone) and **Morning / Afternoon / Evening** time slots shown in that
   timezone, then **Book Appointment**.
4. **Meeting scheduled mail** - date and time in the **client's timezone** (consultant time shown too), **Google Meet link**,
   Join / Add-to-calendar buttons and a calendar invite.
5. **Reminders** - 1 day, 1 hour, 15 minutes and 5 minutes before (`MEET_REMINDERS`), written in the client's timezone.
6. The client can reschedule from any mail; reminders then follow the new time.

### Booking data in the admin (MongoDB collection `bookings`)
Every booking is stored (client, time, client timezone, Meet link, status, history). Admin API (same login as the rest of the
admin panel; admins see all bookings, consultants only their assigned clients):
* `GET /api/admin/bookings?status=&from=&to=&q=&page=&limit=` - list / filter / search
* `GET /api/admin/bookings/:id` - details + reminder progress + mail log
* `PATCH /api/admin/bookings/:id/cancel` `{ "reason": "..." }` - cancels: frees the slot, deletes the calendar event, stops reminders, emails the client a "book a new time" link
* `PATCH /api/admin/bookings/:id/status` `{ "status": "completed" | "no_show" }`
Status values: `scheduled`, `rescheduled`, `cancelled`, `completed`, `no_show`.
The admin front-end screen that shows this list is part of your admin app (not in this repository).

### Booking page inside your admin app (optional)
Set `ADMIN_BOOKING_URL=https://admin.yourdomain.com/book/{token}`; the email button then redirects there. That page talks to
`GET /api/booking/:token` (name, free slots as UTC epoch seconds, default timezone, or the existing booking) and
`POST /api/booking/:token` with `{ "ts": <epoch seconds>, "tz": "Asia/Kolkata" }` (201 booked, 409 slot taken / already booked, 422 invalid).

## Automatic flow (`MEETING_FLOW=auto`)
1. **Instantly** – ONE email: assessment confirmation + thank-you (reference, service, result, summary, what happens next).
2. **After 2 minutes** (`MEETING_AUTO_DELAY_MINUTES`) – "Your free consultation is scheduled": date, time, Google Meet link,
   Join / Add-to-calendar buttons and a calendar invite. The meeting is set for the **next day**: the first free slot inside
   your working hours (`MEET_*`). If the client's country has one timezone (e.g. India) a time that is sensible for them is
   preferred and their local time is shown too.
3. **Reminders** – 1 hour, 15 minutes and 5 minutes before (`MEET_REMINDERS`). Late reminders are never sent after the
   time has passed; if the server was down only the latest one is sent.
4. The client can pick another time via the "Choose a different time" link; reminders then follow the new time.
5. No free slot? The client gets the "choose your time" email instead and your team gets a task.
Set `MEETING_FLOW=choice` for the previous behaviour (client chooses time and mode).

**Important – the server must stay running.** The 2-minute mail and the reminders are sent by a scheduler inside the backend
(checks every 30 s; everything is stored in MongoDB so restarts lose nothing). A sleeping server (Render free plan) cannot send
them on time – use an always-on plan or ping `/api/health` every few minutes.
**Google Meet link:** set the `GOOGLE_*` variables (real link per meeting) or `GOOGLE_MEET_STATIC_LINK` (one fixed room).
**Logo:** the website logo (`assets/logo.png`) is embedded in every email; set `EMAIL_LOGO_URL` to use a hosted image instead.

## The emails (choice mode)
1. **Thank-you + meeting offer** – one email with the question "Are you interested in arranging a free consultation meeting?",
   a list of available time slots (next days), and next to every time two buttons: **Google Meet** / **WhatsApp Call**,
   plus a **No, thank you** button and a "See all available times" link.
2. Clicking a time + mode opens a **Confirm your meeting** page (nothing is booked until "Confirm meeting" is pressed, so
   email security scanners can never book or decline by accident).
3. **Meeting scheduled** email – date, time, mode, Google Meet link (or "we will call you on WhatsApp"), Join / Add to calendar
   buttons and a calendar invite attachment.
4. **No** – "I respect your busy time. When you are free, feel free to reach out to us." + your phone, WhatsApp and email.
The old legal disclaimer paragraph is removed from every email. All emails share one layout (`utils/emailLayout.js`).

**Meeting link:** a real, unique Google Meet link is created when `GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN` are set.
Simpler alternative: create one permanent Meet room (meet.google.com → New meeting → "Create a meeting for later")
and set `GOOGLE_MEET_STATIC_LINK` – every booking then shows that link. With neither, the email says the link will be sent later.

## Setup checklist
| Step | What to do |
|---|---|
| Aucwin | Put the key in `AUCWIN_API_KEY` (server env only). Because the key was shared in plain text, ask Aucwin to **rotate it** and use the new one. |
| Email | Fill `SMTP_*`, `MAIL_FROM`, `MAIL_TEAM`, and set `BACKEND_PUBLIC_URL` (email buttons link to `BACKEND_PUBLIC_URL/api/meeting/...`). |
| WhatsApp (TechRush panel) | Panel → Settings → Developer API: generate a key → `TECHRUSH_API_KEY`; copy the webhook secret → `WHATSAPP_WEBHOOK_SECRET`. (Direct Meta API is also supported: `WHATSAPP_PROVIDER=meta`, see `.env.example`.) |
| Webhook | Panel → Developer API → Webhooks: URL `https://<backend>/api/webhooks/whatsapp`, tick **Enable Webhook Events**, **Save Webhook**. |
| Template | Create & get approved (below). Name must equal `WHATSAPP_TEMPLATE_NAME`. |
| Google Meet | Google Cloud → enable Calendar API → OAuth client → refresh token for the consultant account (scope `https://www.googleapis.com/auth/calendar.events`). Fill `GOOGLE_*`. Without it, `GOOGLE_MEET_STATIC_LINK` (a fixed Meet room) is used, or the team is told to send the link. |
| Availability | Set `MEET_TIMEZONE`, `MEET_DAYS`, `MEET_HOURS` to when your consultants are really available. |

## WhatsApp template (create it in your panel's template section, then wait for approval)
* **Name:** `stanstead_lead_welcome`  **Language:** the code you pick (e.g. `en_US`) = `WHATSAPP_TEMPLATE_LANG`
* **Body** (2 variables):
  `Hello {{1}}, thank you for contacting Stanstead Immigration Services (Ref: {{2}}). We have received your details and our team will review them shortly.`
  `Are you interested in arranging a free consultation meeting with our licensed team? Reply *YES* to arrange a meeting or *NO* if you are not interested.`
* Optional: add two quick-reply buttons `Yes, arrange meeting` / `No, thank you` – the text replies work with or without buttons.

After the customer replies, the 24-hour window opens and the rest are plain text messages:
`Reply 1 = Google Meet, 2 = WhatsApp Call` → `Reply with the number of your preferred time (1-10)` → "Your meeting is scheduled".
The panel API has no interactive buttons/lists, so choices are numbered. With direct Meta mode they are real buttons and lists.

## Phone numbers
WhatsApp needs the country code. Numbers entered with `+` or `00` are used as-is. A number without a country code is
**not guessed** (to avoid messaging a stranger) unless you set `WHATSAPP_DEFAULT_COUNTRY_CODE`. Email always works.
The consent text on the forms tells people they will be contacted on email and WhatsApp.

## Troubleshooting
Every send is logged in `assessment.meeting.notices` (channel, kind, status `sent/failed/skipped`, error).
Run `npm test` – 29 tests cover the CRM payload, webhook security, the whole Yes/No/method/time flow and double-booking.
