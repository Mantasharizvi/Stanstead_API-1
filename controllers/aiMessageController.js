import Assessment from "../models/Assessment.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId, bool, boolQuery } from "../utils/helper.js";

const isAdmin = (req) => req.user.role === "admin";

// GET /api/admin/ai-messages?flagged=true|false&reviewed=true|false
export const listAiMessages = asyncHandler(async (req, res) => {
  /* Only load assessments that have messages, and only the fields we return. */
  const filter = { "aiMessages.0": { $exists: true } };
  if (!isAdmin(req)) filter.assignedTo = req.user.id;
  const assessments = await Assessment.find(filter).select("reference aiMessages");

  const flagged = boolQuery(req.query.flagged);
  const reviewed = boolQuery(req.query.reviewed);

  let rows = assessments.flatMap((a) =>
    a.aiMessages.map((m) => ({ assessmentId: a.id, reference: a.reference, ...m.toObject() }))
  );
  if (flagged !== undefined) rows = rows.filter((x) => !!x.flagged === flagged);
  if (reviewed !== undefined) rows = rows.filter((x) => !!x.reviewed === reviewed);

  res.json(rows.sort((a, b) => new Date(b.at) - new Date(a.at)));
});

// PATCH /api/admin/ai-messages/:assessmentId/:messageId
export const reviewAiMessage = asyncHandler(async (req, res) => {
  const { assessmentId, messageId } = req.params;
  if (!validId(assessmentId) || !validId(messageId)) throw fail(404, "Not found");

  const assessment = await Assessment.findById(assessmentId);
  if (!assessment) throw fail(404, "Not found");
  if (!isAdmin(req) && String(assessment.assignedTo) !== req.user.id) throw fail(403, "Forbidden");

  const message = assessment.aiMessages.id(messageId);
  if (!message) throw fail(404, "Not found");

  /* bool() so the string "false" (form posts) is not treated as true. */
  if (req.body.reviewed !== undefined) message.reviewed = bool(req.body.reviewed);
  if (req.body.correction !== undefined) message.correction = String(req.body.correction ?? "");

  await assessment.save();
  res.json(message);
});
