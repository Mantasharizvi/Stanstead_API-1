import nodemailer from "nodemailer";

import fs from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { esc, shell, LOGO_CID } from "./emailLayout.js";

const LOGO_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "logo.png");
export { esc };

/* No-op when SMTP is not configured or there is no recipient. Returns { skipped } or nodemailer's info. */
export const mail = async (to, subject, body, extra = {}) => {
  if (!process.env.SMTP_HOST || !to) return { skipped: true };
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  /* extra.full = body is already a complete email document (meeting emails). */
  const { full, ...rest } = extra;
  const html = full ? body : shell({ preheader: subject, body: `<div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1F2937">${body}</div>` });
  /* The logo travels inside the email (cid) unless a public EMAIL_LOGO_URL is configured. */
  const attachments = [...(rest.attachments || [])];
  if (html.includes(`cid:${LOGO_CID}`) && fs.existsSync(LOGO_FILE)) attachments.push({ filename: "stanstead-logo.png", path: LOGO_FILE, cid: LOGO_CID, contentDisposition: "inline" });
  return transport.sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject,
    html,
    ...rest,
    attachments,
  });
};

export const sendSummary = (a) =>
  mail(
    a.contact.email,
    "Your Stanstead Immigration assessment " + a.reference,
    `<h2>Assessment ${esc(a.reference)}</h2><p>Outcome: ${esc(a.result?.outcomeLabel || a.outcome)}</p><p>Score: ${esc(a.score)}</p><p>Missing: ${esc((a.result?.missing || []).join(", "))}</p><p>Documents: ${esc((a.result?.documents || []).join(", "))}</p><p>Next steps: ${esc((a.result?.nextSteps || []).join(", "))}</p><a href="${process.env.SITE_URL}${a.service}#eligibility">View assessment</a>`
  );

export const sendTeam = (a) =>
  mail(
    process.env.MAIL_TEAM,
    "New assessment " + a.reference,
    `<h2>${esc(a.contact.fullName)}</h2><p>${esc(a.contact.email)} ${esc(a.contact.phone)}</p><p>${esc(a.service)} — ${esc(a.outcome)} — ${esc(a.score)}</p><p>RCIC: ${a.rcicFlag}; Consultation: ${!!a.consultation?.requested}</p><a href="${process.env.ADMIN_URL || ""}">Admin panel</a>`
  );

export const sendConsultationEmails = async (a) => {
  await Promise.allSettled([
    mail(
      process.env.MAIL_TEAM,
      "Consultation requested " + a.reference,
      `<p>${esc(a.contact.fullName)} requests a consultation.</p>`
    ),
    mail(
      a.contact.email,
      "Consultation request received",
      `<p>We have received your consultation request ${esc(a.reference)}.</p>`
    ),
  ]);
};
