import Assessment from "../models/Assessment.modal.js";

/*
 * Aucwin CRM lead sync (replaces Zoho).
 *
 * Runs on the server so the X-Api-Key never reaches the visitor's browser.
 *   AUCWIN_API_URL  default https://aucwinapis.auctech.ca/api/webhooks/website-lead
 *   AUCWIN_API_KEY  the wk_live_... key
 */
const DEFAULT_URL = "https://aucwinapis.auctech.ca/api/webhooks/website-lead";
const running = new Set();
const configured = () => !!process.env.AUCWIN_API_KEY;

const line = (label, value) =>
  value === undefined || value === null || String(value).trim() === "" ? null : `${label}: ${String(value).trim()}`;

/* Builds the human readable "message" the CRM shows on the lead. */
export const buildMessage = (a) => {
  const labels = a.answerLabels || {};
  const display = a.answerDisplay || {};
  const answers = a.answers || {};
  const rows = Object.keys(answers)
    .filter((k) => !["firstName", "middleName", "lastName", "email", "phone"].includes(k))
    .map((k) => line(labels[k] || k, display[k] ?? (typeof answers[k] === "object" ? JSON.stringify(answers[k]) : answers[k])))
    .filter(Boolean);

  const head =
    a.kind === "query"
      ? [line("Type", "Website enquiry form"), line("Interested service", answers.scope), line("Enquiry", answers.description)]
      : [
          line("Type", "Website eligibility assessment"),
          line("Service", a.serviceTitle || a.service),
          line("Outcome", a.result?.outcomeLabel || a.outcome),
          line("Score", a.score),
          line("Missing", (a.result?.missing || []).join(", ")),
          line("RCIC review flagged", a.rcicFlag ? "Yes" : ""),
        ];

  return [
    ...head,
    line("Reference", a.reference),
    line("Consultation requested", a.consultation?.requested ? "Yes" : ""),
    ...(a.kind === "query" ? rows.filter((r) => !r.startsWith("Additional information")) : ["", "Answers:", ...rows]),
    line("Admin", process.env.ADMIN_URL),
  ]
    .filter((x) => x !== null)
    .join("\n")
    .slice(0, 9000);
};

export const buildPayload = (a) => ({
  name: a.contact.fullName,
  email: a.contact.email,
  phone: a.contact.phone,
  message: buildMessage(a),
  website_url: "" /* honeypot: must stay empty */,
  page: a.source?.url || a.source?.page || (process.env.SITE_URL ? process.env.SITE_URL + (a.service || "") : ""),
});

/*
 * Sends the assessment to Aucwin as a lead and records the outcome on it.
 * A lead is created once; later calls are skipped unless { force: true }
 * (admin "resend") so the CRM never receives duplicate leads.
 */
export const syncAucwin = async (original, { force = false } = {}) => {
  const id = String(original._id);
  if (running.has(id)) return;
  running.add(id);
  try {
    const a = await Assessment.findById(id);
    if (!a) return;
    const done = (status, error = "") => {
      a.crm.provider = "aucwin";
      a.crm.status = status;
      a.crm.error = error;
    };
    if (a.crm?.status === "synced" && !force) { original.crm = a.crm; return; }
    if (!configured()) {
      done("failed", "Aucwin API key not configured (AUCWIN_API_KEY)");
    } else if (!a.contact?.email || a.contact.fullName === "Anonymized") {
      done("failed", "No active contact to synchronize");
    } else {
      try {
        const r = await fetch(process.env.AUCWIN_API_URL || DEFAULT_URL, {
          method: "POST",
          signal: AbortSignal.timeout(30000),
          headers: { "Content-Type": "application/json", "X-Api-Key": process.env.AUCWIN_API_KEY },
          body: JSON.stringify(buildPayload(a)),
        });
        const text = await r.text().catch(() => "");
        let j = {};
        try { j = JSON.parse(text); } catch { /* non-JSON reply */ }
        a.crm.response = `${r.status} ${text}`.slice(0, 400);
        if (!r.ok) throw Error(`Aucwin rejected the lead (${r.status}): ${j.error || j.message || text.slice(0, 150) || "unknown error"}`);
        /* A 200 that still says "failed" must not be treated as a created lead. */
        if (j.success === false || j.ok === false || j.error || ["error", "failed", "rejected", "ignored"].includes(String(j.status || "").toLowerCase()))
          throw Error(`Aucwin did not create the lead: ${j.error || j.message || j.status || "see crm.response"}`);
        a.crm.leadId = String(j.id || j.leadId || j.lead_id || j.data?.id || j.data?.lead_id || a.crm.leadId || "") || undefined;
        done("synced");
        a.crm.syncedAt = new Date();
      } catch (e) {
        done("failed", String(e.message).slice(0, 400));
      }
    }
    a.crm.attempts = (a.crm.attempts || 0) + 1;
    await a.save();
    original.crm = a.crm;
  } finally {
    running.delete(id);
  }
};

/* Every 15 minutes, retries leads that failed to sync (max 5 attempts). */
export const startCrmRetry = () => {
  let busy = false;
  const retry = async () => {
    if (!configured() || busy) return;
    busy = true;
    try {
      const failed = await Assessment.find({
        "crm.status": { $in: ["failed", "pending"] },
        "crm.attempts": { $lt: 5 },
        "contact.email": { $nin: ["", null] },
      }).limit(50);
      for (const a of failed) await syncAucwin(a);
    } catch (e) {
      console.error("CRM retry failed:", e.message);
    } finally {
      busy = false;
    }
  };
  void retry();
  return setInterval(retry, 900000);
};
