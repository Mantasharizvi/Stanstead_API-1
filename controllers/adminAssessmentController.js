import Assessment from "../models/Assessment.modal.js";
import Consultant from "../models/Consultant.modal.js";
import Task from "../models/Task.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId } from "../utils/helper.js";
import { syncAucwin } from "../utils/aucwinCrm.js";

const OUTCOMES = ["eligible", "review", "requirements", "unsuitable"];
const isAdmin = (req) => req.user.role === "admin";

const findAssessment = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const assessment = await Assessment.findById(id);
  if (!assessment) throw fail(404, "Not found");
  return assessment;
};

/* Consultants only see assessments assigned to them. */
const assertAccess = (req, assessment) => {
  if (!isAdmin(req) && String(assessment.assignedTo) !== req.user.id) throw fail(403, "Forbidden");
};

const buildFilters = (req) => {
  const f = isAdmin(req) ? {} : { assignedTo: req.user.id };
  for (const key of ["service", "outcome", "status", "assignedTo", "kind"]) {
    if (req.query[key] && !(key === "assignedTo" && !isAdmin(req))) f[key] = String(req.query[key]);
  }
  if (req.query.crmStatus) f["crm.status"] = String(req.query.crmStatus);
  if (f.kind === "service") { delete f.kind; f.kind = { $in: ["service", null] }; }
  if (req.query.rcicFlag !== undefined) f.rcicFlag = req.query.rcicFlag === "true";
  if (req.query.consultation !== undefined) f["consultation.requested"] = req.query.consultation === "true";
  if (req.query.from || req.query.to) {
    f.createdAt = {};
    if (req.query.from) f.createdAt.$gte = new Date(req.query.from);
    if (req.query.to) f.createdAt.$lte = new Date(req.query.to);
  }
  if (req.query.q) {
    const q = String(req.query.q).trim().slice(0, 200).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    f.$or = ["contact.fullName", "contact.email", "contact.phone", "reference"].map((k) => ({
      [k]: { $regex: q, $options: "i" },
    }));
  }
  return f;
};

// GET /api/admin/assessments/stats
export const getStats = asyncHandler(async (req, res) => {
  const items = await Assessment.find(buildFilters(req))
    .select("service outcome status consultation.requested rcicFlag createdAt")
    .lean();
  const countBy = (key) =>
    items.reduce((o, a) => ((o[a[key] || "unknown"] = (o[a[key] || "unknown"] || 0) + 1), o), {});

  res.json({
    total: items.length,
    byService: countBy("service"),
    byOutcome: countBy("outcome"),
    byStatus: countBy("status"),
    consultationRate: items.length
      ? (items.filter((x) => x.consultation?.requested).length / items.length) * 100
      : 0,
    rcicFlagged: items.filter((x) => x.rcicFlag).length,
    daily: Array.from({ length: 30 }, (_, i) => {
      const date = new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10);
      return { date, count: items.filter((a) => a.createdAt.toISOString().slice(0, 10) === date).length };
    }),
  });
});

// GET /api/admin/assessments/export.csv
export const exportCsv = asyncHandler(async (req, res) => {
  const rows = await Assessment.find(buildFilters(req)).select("reference createdAt kind serviceTitle contact service outcome override score status assignedTo consultation source crm answers").populate("assignedTo", "name").sort({createdAt:-1}).lean();
  const cols = [
    "reference", "createdAt", "kind", "serviceTitle", "fullName", "email", "phone", "service", "outcome",
    "score", "status", "assignedTo", "consultationRequested", "utm_source", "crmStatus", "dob", "nationality", "residence", "interestedService", "description",
  ];
  const csv = [
    cols.join(","),
    ...rows.map((a) =>
      [
        a.reference,
        a.createdAt?.toISOString(),
        a.kind || "service",
        a.serviceTitle,
        a.contact?.fullName,
        a.contact?.email,
        a.contact?.phone,
        a.service,
        a.override?.outcome || a.outcome,
        a.score,
        a.status,
        a.assignedTo?.name,
        a.consultation?.requested,
        a.source?.utm_source,
        a.crm?.status, a.answers?.dob, a.answers?.nationality, a.answers?.residence, a.answers?.scope, a.answers?.description,
      ]
        .map((x) => '"' + String(x ?? "").replace(/^[=+@\-\t\r]/, m => "\'" + m).replace(/"/g, '""') + '"')
        .join(",")
    ),
  ].join("\r\n");
  res
    .set({
      "Content-Type": "text/csv",
      "Content-Disposition": 'attachment; filename="assessments.csv"',
    })
    .send(csv);
});

// GET /api/admin/assessments
export const listAssessments = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
  const filters = buildFilters(req);
  const total = await Assessment.countDocuments(filters);
  const items = await Assessment.find(filters)
    .sort({ createdAt: req.query.sort === "asc" ? 1 : -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .select("reference kind service serviceTitle contact outcome override score status assignedTo consultation rcicFlag crm createdAt")
    .lean();
  res.json({ items, total, page, pages: Math.ceil(total / limit) });
});

// GET /api/admin/assessments/:id
export const getAssessment = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  assertAccess(req, assessment);
  res.json(assessment);
});

export const downloadAttachment = asyncHandler(async (req,res) => {
  if (!validId(req.params.id) || !validId(req.params.fileId)) throw fail(404,"Document not found");
  const a = await Assessment.findById(req.params.id).select("+attachments.data");
  if (!a) throw fail(404,"Not found");
  assertAccess(req,a);
  const f = a.attachments.id(req.params.fileId);
  if (!f?.data) throw fail(404,"Document not found");
  res.set("Cache-Control","no-store").attachment(f.name).type(f.mime).send(f.data);
});

// PATCH /api/admin/assessments/:id
export const updateAssessment = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  assertAccess(req, assessment);
  for (const key of ["status", "assignedTo", "rcicFlag", "tags"]) {
    if (!Object.hasOwn(req.body, key)) continue;
    if (key === "assignedTo" && !isAdmin(req)) throw fail(403, "Admin only");
    let value = req.body[key];
    if (key === "assignedTo" && !value) value = null;
    if (key === "assignedTo" && value && (!validId(value) || !(await Consultant.exists({_id:value,active:true})))) throw fail(422,"Active consultant not found");
    if (key === "status" && !["new","consultation_requested","contacted","in-progress","closed","closed_lost","not_eligible"].includes(value)) throw fail(422,"Invalid status");
    if (key === "rcicFlag" && typeof value !== "boolean") throw fail(422,"Invalid RCIC flag");
    if (key === "tags" && (!Array.isArray(value) || value.length > 30 || value.some(x => typeof x !== "string" || x.length > 100))) throw fail(422,"Invalid tags");
    assessment.history.push({ field: key, from: assessment[key], to: value, by: req.user.id, at: new Date() });
    assessment[key] = value;
  }
  await assessment.save();
  res.json(assessment);
});

// POST /api/admin/assessments/:id/notes
export const addNote = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  assertAccess(req, assessment);
  if (!req.body.text) throw fail(422, "Text required");
  assessment.notes.push({ text: String(req.body.text), by: req.user.id, at: new Date() });
  await assessment.save();
  res.json(assessment);
});

// PUT /api/admin/assessments/:id/override
export const overrideOutcome = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  assertAccess(req, assessment);
  if (!OUTCOMES.includes(req.body.outcome) || !req.body.reason) {
    throw fail(422, "Outcome and reason required");
  }
  assessment.override = { outcome: req.body.outcome, reason: req.body.reason, at: new Date() };
  assessment.history.push({
    field: "override",
    from: assessment.outcome,
    to: req.body.outcome,
    by: req.user.id,
    at: new Date(),
  });
  await assessment.save();
  res.json(assessment);
});

// POST /api/admin/assessments/:id/resend-crm
export const resendCrm = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  assertAccess(req, assessment);
  await syncAucwin(assessment, { force: true });
  res.json({ ok: assessment.crm.status === "synced", crm: assessment.crm });
});

// DELETE /api/admin/assessments/:id   (admin only, enforced in the router)
export const deleteAssessment = asyncHandler(async (req, res) => {
  const assessment = await findAssessment(req.params.id);
  await Task.deleteMany({ assessment: assessment._id });
  await assessment.deleteOne();
  res.json({ ok: true });
});

