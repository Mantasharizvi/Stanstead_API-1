import Assessment from "../models/Assessment.modal.js";
import Consultant from "../models/Consultant.modal.js";
import Task from "../models/Task.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId } from "../utils/helper.js";
import { dueRange } from "../utils/taskHelper.js";

const STATUSES = ["open", "done"];
const isAdmin = (req) => req.user.role === "admin";

const findTask = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const task = await Task.findById(id);
  if (!task) throw fail(404, "Not found");
  return task;
};

const findAssessment = async (id) => {
  if (!validId(id)) throw fail(404, "Assessment not found");
  const assessment = await Assessment.findById(id);
  if (!assessment) throw fail(404, "Assessment not found");
  return assessment;
};

/*
 * A consultant may work with a task that is assigned to them directly, or
 * that belongs to an assessment assigned to them (automatic follow-up tasks
 * are created before anyone is assigned).
 */
const assertTaskAccess = async (req, task) => {
  if (isAdmin(req)) return;
  if (String(task.assignedTo) === req.user.id) return;
  if (task.assessment && (await Assessment.exists({ _id: task.assessment, assignedTo: req.user.id }))) return;
  throw fail(403, "Forbidden");
};

/* "" / null clears the value; anything else must be an existing consultant. */
const parseAssignee = async (value) => {
  if (value === "" || value === null) return null;
  if (!validId(value)) throw fail(422, "Invalid assignedTo");
  if (!(await Consultant.exists({ _id: value }))) throw fail(422, "Consultant not found");
  return value;
};

const parseDueAt = (value) => {
  if (value === "" || value === null) return null;
  const date = new Date(value);
  if (isNaN(date)) throw fail(422, "Invalid dueAt");
  return date;
};

// GET /api/admin/tasks?status=&due=overdue|today|week&assignedTo=
export const listTasks = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = String(req.query.status);

  if (isAdmin(req)) {
    if (req.query.assignedTo) filter.assignedTo = String(req.query.assignedTo);
  } else {
    const mine = await Assessment.find({ assignedTo: req.user.id }).distinct("_id");
    filter.$or = [{ assignedTo: req.user.id }, { assessment: { $in: mine } }];
  }

  if (req.query.due) {
    filter.dueAt = dueRange(String(req.query.due));
    /* A finished task is never overdue. */
    if (req.query.due === "overdue" && !filter.status) filter.status = "open";
  }

  res.json(await Task.find(filter).sort({ dueAt: 1 }));
});

// POST /api/admin/tasks
/*
 * A task may belong to an assessment (assessmentId) or stand alone.
 * Standalone tasks are created from the admin panel "Tasks" page.
 */
export const createTask = asyncHandler(async (req, res) => {
  const title = String(req.body.title || "").trim();
  if (!title) throw fail(422, "Title is required");
  if (title.length > 200) throw fail(422, "Title is too long (max 200 characters)");

  const assessmentId = req.body.assessmentId;
  const assessment = assessmentId ? await findAssessment(assessmentId) : null;

  if (!isAdmin(req)) {
    if (assessment && String(assessment.assignedTo) !== req.user.id) throw fail(403, "Forbidden");
    if (req.body.assignedTo && String(req.body.assignedTo) !== req.user.id) {
      throw fail(403, "Admin only");
    }
  }

  const status = req.body.status === undefined ? "open" : req.body.status;
  if (!STATUSES.includes(status)) throw fail(422, "Status must be open or done");

  const dueAt = req.body.dueAt === undefined ? undefined : parseDueAt(req.body.dueAt);
  let assignedTo =
    req.body.assignedTo === undefined ? undefined : await parseAssignee(req.body.assignedTo);
  if (assignedTo === undefined) {
    assignedTo = assessment?.assignedTo || (isAdmin(req) ? undefined : req.user.id);
  }

  const task = await Task.create({
    assessment: assessment?._id,
    title,
    status,
    completedAt: status === "done" ? new Date() : undefined,
    dueAt: dueAt || undefined,
    assignedTo: assignedTo || undefined,
    createdBy: req.user.id,
  });
  res.status(201).json(task);
});

// PATCH /api/admin/tasks/:id
export const updateTask = asyncHandler(async (req, res) => {
  const task = await findTask(req.params.id);
  await assertTaskAccess(req, task);

  if (req.body.title !== undefined) {
    const title = String(req.body.title || "").trim();
    if (!title || title.length > 200) throw fail(422, "Title must be 1–200 characters");
    task.title = title;
  }
  if (req.body.status !== undefined) {
    if (!STATUSES.includes(req.body.status)) throw fail(422, "Status must be open or done");
    if (req.body.status === "done" && task.status !== "done") task.completedAt = new Date();
    if (req.body.status === "open") task.completedAt = undefined;
    task.status = req.body.status;
  }
  if (req.body.dueAt !== undefined) task.dueAt = parseDueAt(req.body.dueAt);
  if (req.body.assignedTo !== undefined) {
    if (!isAdmin(req)) throw fail(403, "Admin only");
    task.assignedTo = await parseAssignee(req.body.assignedTo);
  }

  await task.save();
  res.json(task);
});

// DELETE /api/admin/tasks/:id
export const deleteTask = asyncHandler(async (req, res) => {
  const task = await findTask(req.params.id);
  await assertTaskAccess(req, task);
  await task.deleteOne();
  res.json({ ok: true });
});
