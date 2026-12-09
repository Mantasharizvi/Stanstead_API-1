import "dotenv/config";
import { pathToFileURL } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import connectDB from "./config/db.js";

import Admin from "./models/Admin.modal.js";

import { verifyJWT } from "./middlewares/authTypeMiddleware.js";
import { notFound, errorHandler } from "./middlewares/errorMiddleware.js";

import authRoutes from "./router/authRoutes.js";
import assessmentRoutes from "./router/assessmentRoutes.js";
import publicRoutes from "./router/publicRoutes.js";
import adminRoutes from "./router/adminRoutes.js";
import meetingRoutes from "./router/meetingRoutes.js";
import webhookRoutes from "./router/webhookRoutes.js";
import bookingApiRoutes from "./router/bookingApiRoutes.js";

import { startCrmRetry } from "./utils/aucwinCrm.js";
import { startMeetingScheduler } from "./utils/meetingFlow.js";
import { startRetentionJob } from "./utils/retention.js";

/* =====================================================
   CREATE EXPRESS APPLICATION
===================================================== */

const app = express();

app.disable("x-powered-by");

/* Required when running behind Render, Nginx or another reverse proxy. */
app.set("trust proxy", 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: true, credentials: true }));
/* rawBody is kept so WhatsApp webhook signatures can be verified. */
app.use(express.json({ limit: "2mb", verify: (req, _res, buf) => { req.rawBody = buf; } }));

/* =====================================================
   API ROUTES
===================================================== */

app.get("/api/health", (req, res) =>
  res.json({ ok: true, db: mongoose.connection.readyState === 1 })
);

app.use("/api/auth", authRoutes);

/* Meeting links opened from emails, and WhatsApp (Meta) webhooks */
app.use("/api/meeting", meetingRoutes);
app.use("/api/booking", bookingApiRoutes);
app.use("/api/webhooks", webhookRoutes);

/* Public: /api/assessment-rules and /api/assessments/... */
app.use("/api", assessmentRoutes);

/* Public website content: /api/settings, /api/blogs, /api/testimonials */
app.use("/api", publicRoutes);

/* Admin panel (administrators and consultants): /api/admin/... */
app.use("/api/admin", verifyJWT, adminRoutes);

/* =====================================================
   NOT FOUND + GLOBAL ERROR HANDLER
===================================================== */

app.use(notFound);
app.use(errorHandler);

/* =====================================================
   START SERVER
===================================================== */

async function start() {
  for (const key of ["MONGO_URI", "JWT_SECRET", "ADMIN_EMAIL", "ADMIN_PASSWORD"]) {
    if (!process.env[key]) throw Error("Missing " + key);
  }

  await connectDB();

  /* First start: create the administrator from the environment. */
  if (!(await Admin.countDocuments())) {
    await Admin.create({
      email: process.env.ADMIN_EMAIL,
      name: "Administrator",
      passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 10),
    });
  }

  startCrmRetry();
  startMeetingScheduler();
  /* Boot report: shows on Render logs which integrations are missing (values are never printed). */
  const on = (v) => (v ? "OK" : "MISSING");
  const e = process.env;
  console.log(
    `[config] Aucwin CRM key: ${on(e.AUCWIN_API_KEY)} | SMTP: ${on(e.SMTP_HOST)} | BACKEND_PUBLIC_URL: ${on(e.BACKEND_PUBLIC_URL || e.PUBLIC_URL)} | ` +
    `WhatsApp(${e.WHATSAPP_PROVIDER || (e.TECHRUSH_API_KEY ? "techrush" : "meta")}) key: ${on(e.TECHRUSH_API_KEY || e.WHATSAPP_TOKEN)} | ` +
    `template: ${on(e.WHATSAPP_TEMPLATE_NAME)} | webhook secret: ${on(e.WHATSAPP_WEBHOOK_SECRET || e.WHATSAPP_APP_SECRET)} | default country code: ${e.WHATSAPP_DEFAULT_COUNTRY_CODE || "none"}`
  );
  startRetentionJob();

  app.listen(Number(process.env.PORT) || 5000, () => console.log("Stanstead API listening"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

export default app;
