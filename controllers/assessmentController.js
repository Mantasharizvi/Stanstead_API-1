import crypto from "crypto";
import Assessment from "../models/Assessment.modal.js";
import Counter from "../models/Counter.modal.js";
import RuleVersion from "../models/RuleVersion.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId } from "../utils/helper.js";
import { createFollowUpTask } from "../utils/taskHelper.js";
import { syncAucwin } from "../utils/aucwinCrm.js";
import { startMeetingFlow, meetingAuto } from "../utils/meetingFlow.js";
import { sendSummary, sendTeam, sendConsultationEmails } from "../utils/sendEmail.js";

const SERVICES = [
  "/permanentResidencyCanada",
  "/express-entry",
  "/provincial-nominee-program",
  "/rural-streams",
  "/temporary-to-permanent-residence",
  "/family-sponsorship",
  "/studypermit-si",
  "/workPermit",
  "/visitvisa",
  "/businessvisa",
  "/trp",
  "/temporary-resident-pathway",
  "/refugee-claims-appeals",
  "/detention-reviews",
];
const OUTCOMES = ["eligible", "review", "requirements", "unsuitable"];
const CONTACT_METHODS = ["phone", "whatsapp", "email", "video"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DISCLAIMER = "This is general information, not legal advice.";
const SENSITIVE_RE = /criminal|inadmissib|misrepresent|refusal|refused|refugee|removal|detention/i;
const AI_TIMEOUT_MS = 25000;

const findAssessment = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const assessment = await Assessment.findById(id);
  if (!assessment) throw fail(404, "Not found");
  return assessment;
};

const latestPublishedRules = () =>
  RuleVersion.findOne({ status: "published" }).sort({ publishedAt: -1 });

// GET /api/assessment-rules
export const getAssessmentRules = asyncHandler(async (req, res) => {
  const v = await latestPublishedRules().lean();
  res.set("Cache-Control", "public, max-age=300");
  res.json(v ? { version: v.version, services: v.services || {} } : { version: null, services: {} });
});

// POST /api/assessments
export const createAssessment = asyncHandler(async (req, res) => {
  const b = req.body || {};

  /* Honeypot: bots fill the hidden "website" field. Pretend it worked. */
  if (b.website) {
    return res.status(201).json({
      id: crypto.randomBytes(12).toString("hex"),
      reference: "SIS-0000-00000",
    });
  }

  if (b.consent?.privacy !== true) throw fail(422, "Privacy consent is required");
  if (!SERVICES.includes(b.service)) throw fail(422, "Invalid service");
  const fullName = String(b.contact?.fullName || "");
  if (fullName.trim().length < 2 || fullName.length > 120) throw fail(422, "Invalid full name");
  if (!EMAIL_RE.test(String(b.contact?.email || ""))) throw fail(422, "Invalid email");
  const phone = String(b.contact?.phone || "").trim();
  if (!/^[+0-9() .-]{7,40}$/.test(phone) || phone.replace(/\D/g, "").length < 7) throw fail(422,"Invalid phone");
  for (const key of ["answers","answerLabels","answerDisplay"]) if (b[key] !== undefined && (!b[key] || typeof b[key] !== "object" || Array.isArray(b[key]))) throw fail(422, `Invalid ${key}`);
  if (!OUTCOMES.includes(b.result?.outcome)) throw fail(422, "Invalid outcome");

  const year = new Date().getUTCFullYear();
  const counter = await Counter.findOneAndUpdate(
    { _id: "assessment-" + year },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );

  const rawScore = b.result.score?.value;
  const score =
    rawScore !== undefined && rawScore !== null && rawScore !== "" && Number.isFinite(Number(rawScore))
      ? Number(rawScore)
      : null;

  const assessment = await Assessment.create({
    reference: `SIS-${year}-${String(counter.seq).padStart(5, "0")}`,
    service: b.service,
    serviceTitle: b.serviceTitle,
    rulesVersion: b.rulesVersion,
    rulesEffectiveDate: b.rulesEffectiveDate,
    contact: {fullName:fullName.trim(),email:String(b.contact.email).trim().toLowerCase(),phone},
    answers: b.answers || {},
    answerLabels: b.answerLabels || {},
    answerDisplay: b.answerDisplay || {},
    result: b.result,
    outcome: b.result.outcome,
    score,
    consent: b.consent,
    emailCopy: !!b.emailCopy,
    consultation: {
      requested: !!b.consultationRequested,
      requestedAt: b.consultationRequested ? new Date() : undefined,
    },
    status: b.consultationRequested ? "consultation_requested" : "new",
    rcicFlag: !!b.result.flaggedForRcic || b.result.outcome === "review",
    source: b.source || {},
    ipHash: crypto
      .createHash("sha256")
      .update(String(req.ip) + String(process.env.IP_SALT || ""))
      .digest("hex"),
    userAgent: req.get("user-agent") || "",
  });

  await Promise.allSettled([createFollowUpTask(assessment, "Contact new lead", 2), ...(assessment.rcicFlag ? [createFollowUpTask(assessment, "RCIC review", 24)] : [])]);

  res.status(201).json({ id: assessment.id, reference: assessment.reference });

  /* CRM + emails run after the response so the visitor never waits on them. */
  setImmediate(() => {
    Promise.allSettled([
      syncAucwin(assessment),
      /* The "New assessment" mail to the team is off by default; set NOTIFY_TEAM_NEW_LEAD=true to receive it again. */
      ...(process.env.NOTIFY_TEAM_NEW_LEAD === "true" ? [sendTeam(assessment)] : []),
      ...(assessment.emailCopy && !meetingAuto() ? [sendSummary(assessment)] : []) /* auto flow: the summary is inside the confirmation mail */,
      /* thank-you + "arrange a meeting?" on email and WhatsApp */
      startMeetingFlow(assessment),
    ]).catch(() => {});
  });
});

// POST /api/assessments/:id/consultation
export const requestConsultation = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  if (
    String(req.body.preferredTime || "").length > 120 ||
    !CONTACT_METHODS.includes(req.body.contactMethod)
  ) {
    throw fail(422, "Invalid consultation details");
  }
  assessment.consultation = {
    requested: true,
    preferredTime: req.body.preferredTime,
    contactMethod: req.body.contactMethod,
    requestedAt: new Date(),
  };
  assessment.status = "consultation_requested";
  await assessment.save();
  await createFollowUpTask(assessment, "Consultation requested", 2);
  res.json({ ok: true });

  setImmediate(() => {
    Promise.allSettled([sendConsultationEmails(assessment)]);
  });
});

// POST /api/assessments/:id/email
export const emailSummary = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  if (!process.env.SMTP_HOST || !process.env.MAIL_FROM) throw fail(503, "Email service is not configured");
  await sendSummary(assessment);
  res.json({ ok: true });
});

const buildSystemPrompt = (assessment, rules) =>
  `You are a Canadian immigration information assistant. Use ONLY the supplied assessment, its result, published rules and verified official government of Canada, provincial or IRB sources. Do not invent cutoffs, fees, processing times, approval chances or promise approval. If unsure say a licensed RCIC will confirm in the free consultation. End exactly with: ${DISCLAIMER}\nAssessment: ${JSON.stringify({
    answers: assessment.answers,
    result: assessment.result,
    service: assessment.service,
  }).slice(0, 12000)}\nPublished rules: ${JSON.stringify(rules?.services?.[assessment.service] || {}).slice(0, 6000)}`;

/* ---- AI provider -------------------------------------------------------
   Works with OpenAI (default), Anthropic (Claude) and Google Gemini.
   Provider is chosen by AI_PROVIDER, or detected from the key prefix:
     sk-ant-...  -> anthropic     AIza... / AQ. -> gemini     anything else -> openai
   AI_BASE_URL can point to any OpenAI-compatible API (OpenRouter, Groq, ...). */
const aiProvider = () => {
  const forced = String(process.env.AI_PROVIDER || "").toLowerCase();
  if (["openai", "anthropic", "gemini"].includes(forced)) return forced;
  const key = String(process.env.AI_API_KEY || "").trim();
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("AIza") || key.startsWith("AQ.")) return "gemini";
  return "openai";
};

const DEFAULT_MODELS = { openai: "gpt-4.1-mini", anthropic: "claude-sonnet-4-5", gemini: "gemini-3.8-flash" };

/* Chat history from the website: accept {role,text}, {role,content} or {sender,message}. */
const normalizeHistory = (history) =>
  (Array.isArray(history) ? history : [])
    .map((x) => {
      const role = String(x?.role || x?.sender || "").toLowerCase();
      const text = String(x?.text ?? x?.content ?? x?.message ?? "").trim().slice(0, 500);
      return { role: ["ai", "assistant", "bot", "model"].includes(role) ? "assistant" : "user", text };
    })
    .filter((x) => x.text)
    .slice(-8);

/* Providers need alternating roles that start with "user"; merge neighbours and drop a leading assistant turn. */
const alternate = (turns) => {
  const out = [];
  for (const t of turns) {
    if (out.length && out[out.length - 1].role === t.role) out[out.length - 1].text += "\n" + t.text;
    else out.push({ ...t });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
};

const readError = async (response) => (await response.text().catch(() => "")).slice(0, 400);

const callProvider = async (provider, systemPrompt, turns, signal, modelName) => {
  const key = String(process.env.AI_API_KEY || "").trim();
  const model = modelName || process.env.AI_MODEL || DEFAULT_MODELS[provider];

  if (provider === "anthropic") {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        system: systemPrompt,
        messages: turns.map((t) => ({ role: t.role, content: t.text })),
      }),
      signal,
    });
    if (!r.ok) throw new Error(`Anthropic ${r.status}: ${await readError(r)}`);
    const d = await r.json();
    return (d?.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  }

  if (provider === "gemini") {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
          generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
        }),
        signal,
      }
    );
    if (!r.ok) throw new Error(`Gemini ${r.status}: ${await readError(r)}`);
    const d = await r.json();
    return (d?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  }

  /* OpenAI or any OpenAI-compatible API */
  const base = String(process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const body = {
    model,
    messages: [{ role: "system", content: systemPrompt }, ...turns.map((t) => ({ role: t.role, content: t.text }))],
  };
  /* gpt-5 / o-series models reject a custom temperature. */
  if (!/^(gpt-5|o\d)/i.test(model)) body.temperature = 0.1;
  const r = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${await readError(r)}`);
  const d = await r.json();
  return String(d?.choices?.[0]?.message?.content || "").trim();
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isBusy = (e) => /\b(429|500|502|503|504)\b/.test(String(e?.message || "")) || e?.name === "TimeoutError";

/* Calls the AI provider. A busy model (503/429) is retried once, then the optional AI_FALLBACK_MODEL is tried.
   Any failure is logged (with the provider's reason) and surfaced as 503. */
const askModel = async (systemPrompt, history, question) => {
  const provider = aiProvider();
  const turns = alternate([...normalizeHistory(history), { role: "user", text: question }]);
  const models = [process.env.AI_MODEL || DEFAULT_MODELS[provider], process.env.AI_FALLBACK_MODEL].filter(Boolean);
  let answer = "";
  let lastError;
  for (const model of [...new Set(models)]) {
    for (let attempt = 1; attempt <= 2 && !answer; attempt++) {
      try {
        answer = await callProvider(provider, systemPrompt, turns, AbortSignal.timeout(AI_TIMEOUT_MS), model);
        if (!answer) throw new Error("empty answer");
      } catch (error) {
        lastError = error;
        console.error(`AI request failed (${provider}, ${model}, try ${attempt}):`, error.message);
        if (!isBusy(error)) break; /* bad key / wrong model: retrying will not help */
        if (attempt < 2) await sleep(1500);
      }
    }
    if (answer) break;
  }
  if (!answer) {
    console.error(`AI gave no answer (${provider}):`, lastError?.message);
    throw fail(503, "Assistant unavailable");
  }
  return answer.endsWith(DISCLAIMER) ? answer : answer + "\n" + DISCLAIMER;
};

// POST /api/assessments/:id/ask
export const askAssistant = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  const question = String(req.body.question || "").trim();
  const history = req.body.history ?? [];

  /* Long chats are trimmed to the last 8 turns instead of being rejected. */
  if (question.length < 1 || question.length > 500 || !Array.isArray(history)) {
    throw fail(422, "Invalid question");
  }
  const flagged = SENSITIVE_RE.test(question);
  const fallback = "Your question has been saved for a licensed consultant to review. The assistant is currently unavailable.";
  assessment.aiMessages.push({ question, answer: "", status: "pending", sources: [], flagged, reviewed: false, at: new Date() });
  const message = assessment.aiMessages[assessment.aiMessages.length - 1];
  if (flagged) assessment.rcicFlag = true;
  await assessment.save();

  let answer;
  let status = "answered";
  try {
    if (!process.env.AI_API_KEY) throw fail(503, "Assistant unavailable");
    const rules = await latestPublishedRules().lean();
    answer = await askModel(buildSystemPrompt(assessment, rules), history, question);
  } catch (error) {
    console.error("Assessment assistant unavailable:", error.message);
    answer = fallback;
    status = "unavailable";
  }
  const needsReview = flagged || status === "unavailable";
  await Assessment.updateOne({ _id: assessment._id, "aiMessages._id": message._id }, {
    $set: { "aiMessages.$.answer": answer, "aiMessages.$.status": status, "aiMessages.$.flagged": needsReview, ...(needsReview ? { rcicFlag: true } : {}) }
  });
  res.json({ answer, sources: [], flaggedForReview: needsReview, status, messageId: message.id });
});