# Stanstead Immigration Backend

Node.js 20+, Express, MongoDB, Cloudinary. The project uses ES modules and follows the reference project's folder conventions (one `*.modal.js` per model, controllers in `controllers/`, thin route files in `router/`).

## Project structure

```
index.js                     app setup, route mounting, startup
config/                      db.js, cloudinary.js
models/                      Admin, Assessment, Blog, Consultant, Counter, RuleVersion, Setting, Task, Testimonial (*.modal.js)
controllers/                 auth, assessment (public), adminAssessment, consultant, task, aiMessage, rule,
                             blog, testimonial, settings, upload, dashboard
router/                      authRoutes, assessmentRoutes, publicRoutes (public)
                             adminRoutes (aggregator) -> adminAssessment/consultant/task/aiMessage/rule/blog/
                             testimonials/settings/upload/dashboard routes (all behind verifyJWT)
middlewares/                 authTypeMiddleware (verifyJWT, authorizeRoles), upload, rateLimiter, errorMiddleware
utils/                       asynchandler, apiError, helper, images, serializers, sendEmail, aucwinCrm, meetingFlow, slots, whatsapp, googleMeet, meetingMessages,
                             retention, taskHelper, ruleValidation
scripts/                     seedRules.js
```

## Setup

```bash
npm install
cp .env.example .env
# Populate MONGO_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, and Cloudinary credentials
npm start
```

The first start creates an administrator from environment credentials. Cloudinary needs CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET. Upload images using multipart fields `image`, `gallery`, or `file` (editor). Saved image fields contain Cloudinary HTTPS URLs. Deleting/replacing images attempts to remove old Cloudinary assets.

## Authentication

`POST /api/auth/login` with `{ "email": "...", "password": "..." }`; set `Authorization: Bearer <token>` for admin routes. Consultant accounts can log in through the same endpoint.

## Endpoints

Public: GET `/api/health`, `/api/settings`, `/api/testimonials`, `/api/blogs?limit=10`, `/api/blogs/:slug`, `/api/assessment-rules`; POST `/api/assessments`, `/api/assessments/:id/consultation`, `/api/assessments/:id/ask`, `/api/assessments/:id/email`.

Auth: POST `/api/auth/login`; GET `/api/auth/me`; PUT `/api/auth/password`.

Admin: GET `/api/admin/stats`; CRUD `/api/admin/blogs`, `/api/admin/testimonials`; PATCH `/api/admin/blogs/:id/status`, `/api/admin/testimonials/:id/status`; GET/PUT `/api/admin/settings`; POST `/api/admin/upload`; GET `/api/admin/assessments/stats`, `/api/admin/assessments`, `/api/admin/assessments/export.csv`, `/api/admin/assessments/:id`; PATCH/DELETE `/api/admin/assessments/:id`; POST `/api/admin/assessments/:id/notes`, `/api/admin/assessments/:id/resend-crm`; PUT `/api/admin/assessments/:id/override`; CRUD `/api/admin/consultants`, `/api/admin/tasks`; GET `/api/admin/ai-messages`; PATCH `/api/admin/ai-messages/:assessmentId/:messageId`; GET `/api/admin/rules`, `/api/admin/rules/versions`; POST `/api/admin/rules/versions`; PUT `/api/admin/rules/versions/:id`; POST `/api/admin/rules/versions/:id/publish`, `/api/admin/rules/versions/:id/rollback`.

## Example requests

```bash
curl http://localhost:5000/api/health
curl -X POST http://localhost:5000/api/auth/login -H 'Content-Type: application/json' -d '{"email":"admin@example.com","password":"YOUR_PASSWORD"}'
curl -X POST http://localhost:5000/api/admin/upload -H 'Authorization: Bearer YOUR_TOKEN' -F 'file=@photo.png'
curl -X POST http://localhost:5000/api/admin/blogs -H 'Authorization: Bearer YOUR_TOKEN' -F 'title=Welcome' -F 'image=@photo.png'
```

## Aucwin CRM, email & WhatsApp meeting flow

Leads are sent server-side to Aucwin CRM (`AUCWIN_API_KEY`) and each lead gets a thank-you on email and WhatsApp with a
Yes/No "arrange a meeting?" question that leads to Google Meet / WhatsApp call and time selection.
See `MEETING_FLOW_SETUP.md` for setup, the WhatsApp template and all environment variables (`.env.example`).

## Rules

`npm run seed:rules` creates a draft `2026.11.1`. Enter and verify official immigration parameters and source URLs before publishing. No immigration thresholds are invented in this package.

## Notes

The API cannot be end-to-end tested against MongoDB, Cloudinary, Zoho, SMTP or AI until valid credentials and services are configured. Use `docs/postman_collection.json` for smoke testing. Do not commit `.env`.

## Fixes in this version (API paths, request and response fields are unchanged)

**Global**
- The error handler crashed on MongoDB duplicate-key errors (`err.code` is the number `11000`), so duplicates returned a raw 500. They now return `409 Duplicate value`.

**Tasks** (`/api/admin/tasks`)
- Consultants now see follow-up tasks of assessments assigned to them (automatic tasks were created with no assignee, so consultants never saw any).
- `title` is required (max 200 chars); `dueAt` must be a valid date; `assignedTo` must be an existing consultant (`""`/`null` clears it).
- Only admins can assign or reassign tasks; consultants can only work with their own.
- `completedAt` is set once when a task becomes `done` and cleared when it is reopened.
- `due=overdue` no longer returns finished tasks.
- Deleting a consultant unassigns their tasks and assessments.

**AI messages** (`/api/admin/ai-messages`, `/api/assessments/:id/ask`)
- The list only loads assessments that have messages (and only the fields it returns).
- `reviewed: "false"` is no longer treated as `true`.
- Invalid assessment/message ids return 404.
- `/ask` has a 25 s timeout, logs provider errors, and a database error is no longer reported as "Assistant unavailable".

**Rule engine** (`/api/admin/rules/...`)
- Publishing saves the new version first and archives the old one afterwards (before, a failed save left no published rules).
- Rollback only accepts archived versions; publish only accepts drafts.
- `version` is required; `changeLog` / `services` of the wrong type return 422 instead of crashing; clients can no longer set `status`, `publishedBy` or `publishedAt` through the body.
- The effective date must be a real date.
