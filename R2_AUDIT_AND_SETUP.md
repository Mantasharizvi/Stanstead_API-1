# Stanstead integration — second audit (R2)

## Installation and rollout
Use Node.js 22.13+ and keep your existing MongoDB database. Back up the database and existing deployments before replacing code. Deploy the backend first, then rebuild and deploy the website and admin. Copy your existing private `.env` files into the corresponding roots (the ZIPs contain `.env.example`, not live credentials). Run `npm ci` and `npm run dev` in each project. In production, run `npm ci` followed by `npm run build` in both frontends; serve their `dist` directories with an SPA history fallback. Run `npm start` on the backend. No database reset or reseed is required for this release; newly added optional fields coexist with old documents.

Backend `.env`: retain MONGO_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, Cloudinary, SMTP and Zoho settings. Website `.env`: `VITE_API_URL=http://localhost:5000`. Admin `.env`: `VITE_API_BASE_URL=http://localhost:5000/api/`. The new base URL helpers tolerate a trailing `/api` or slash. For production, use the actual HTTPS backend address and rebuild both frontends. The existing wide-origin CORS policy is retained; production operators should restrict allowed origins if their deployment does not require open access.

## Changes
- `/query-form` now saves a local enquiry and documents before asynchronous CRM synchronization. Consent, dates, contact fields and PDF/JPEG validation are enforced. Query records use kind `query`; all 14 service paths use kind `service`. New service submissions retain raw answers, exact question labels and readable answer values. Historical records without these optional fields use the original answer rendering fallback.
- Zoho custom field API names can be configured via `ZOHO_FIELD_*` settings in `.env.example`. Default values are inherited from the original web-form field identifiers and may need replacement with the actual Zoho Leads API names. The CRM REST payload uses ISO dates; failed records can be retried from the admin. CRM synchronization is guarded against duplicate in-process runs and previously successful attachment uploads are skipped. Pending/failed records are retried on server start and every 15 minutes (up to five automatic attempts). Multiple server replicas still need a distributed CRM job lock for strict concurrency guarantees. Existing Zoho-only records are not backfilled.
- Blog edit uses multipart PUT, SEO/media tabs are mounted, existing images can be previewed/removed, new gallery uploads are capped in the admin, and a sandboxed preview supports both published and draft blogs. Old cloud images are deleted after successful database writes. Testimonial PUT remains aligned.
- Assessment list supports submission-type and CRM status filters, punctuation-safe search, date reset and server-side sorting; avoids stale search responses and excludes bulky answer payloads from list response. Detail supports readable results, AI question/answer pairs, task creation linked by `assessmentId`, notes/history and document download. Export includes enquiry information and sync status.
- Task title update now persists. Admin-only CMS/settings permissions enforced server-side, consultant UI navigation restricted accordingly, and last-administrator deletion protection retained. Admin profile deletion UI uses password confirmation. Admin table styles standardized using original color palette. Public website assets and layout are preserved.
- Postman collection updated with query form, download and profile routes.

## Verification in this environment
- Node 22.16.0, actual Express application imported successfully.
- `npm test` in backend: 12 integration scenarios plus parent test, 13 pass / 0 fail. Tests use real HTTP routes and Express middleware, mocked persistence and mocked Zoho responses. No real database or external service is contacted.
- 14/14 service evaluator modules executed on representative synthetic answers, with outcome and display-value checks. This is not a full immigration-rule accuracy audit or exhaustive conditional-branch test.
- 55 backend JS files, 43 admin JS/JSX files, 42 website JS/JSX files checked with TypeScript parser/local import check: zero parse/missing local import errors. Backend JS also passed `node --check`.
- Both frontend `npm ci --offline` attempts failed due to missing cached packages. The production Vite builds and browser UI interaction remain unverified. Run `npm ci && npm run build` on an internet-enabled development machine before deployment. Live MongoDB, Zoho OAuth/custom field permissions, SMTP, Cloudinary uploads and AI provider credentials must be verified with your own accounts. No real production database migration or deployment was performed.

## Acceptance checklist
1. Start backend, check `/api/health` and admin login.
2. Submit `/query-form` once without documents and once with a valid test PDF. Confirm new references and complete answers in admin, and download the file. Confirm Zoho status and record; correct custom field names and retry if necessary.
3. Submit service assessment and compare all displayed question/answer pairs with the website. Verify result, notes, task association, consultant assignment, search by email/phone, filters and CSV.
4. Edit existing blog content, SEO and image gallery, then save. Network should show `PUT /api/admin/blogs/:id` and 200. Reopen to verify persistence, preview draft/published, and test status toggles and testimonial edit.
5. Verify consultant account cannot change CMS/settings or read unassigned assessments; verify allowed operations on assigned records.
6. Build both frontends, deploy on staging, and run these browser smoke tests before production.
