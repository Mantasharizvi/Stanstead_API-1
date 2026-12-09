import Task from "../models/Task.modal.js";

/*
 * Creates a follow-up task for an assessment. The task inherits the
 * assessment's consultant (if any) so it shows up in their task list.
 */
export const createFollowUpTask = (assessment, title, hours) =>
  Task.create({
    assessment: assessment._id,
    title,
    dueAt: new Date(Date.now() + hours * 3600000),
    assignedTo: assessment.assignedTo || undefined,
  });

/*
 * MongoDB range for the tasks `due` filter.
 *   overdue -> before now
 *   week    -> start of today until end of day + 7 days
 *   other   -> today (start to end of day)
 */
export const dueRange = (due, now = new Date()) => {
  if (due === "overdue") return { $lt: now };
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setHours(23, 59, 59, 999);
  if (due === "week") end.setDate(end.getDate() + 7);
  return { $gte: start, $lte: end };
};
