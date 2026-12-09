import { Router } from "express";
import {
  getStats,
  downloadAttachment,
  exportCsv,
  listAssessments,
  getAssessment,
  updateAssessment,
  addNote,
  overrideOutcome,
  resendCrm,
  deleteAssessment,
} from "../controllers/adminAssessmentController.js";
import { authorizeRoles } from "../middlewares/authTypeMiddleware.js";

const router = Router();

/* Fixed paths first so they are not captured by "/:id". */
router.get("/stats", getStats);
router.get("/export.csv", exportCsv);
router.get("/", listAssessments);
router.get("/:id/attachments/:fileId", downloadAttachment);
router.get("/:id", getAssessment);
router.patch("/:id", updateAssessment);
router.post("/:id/notes", addNote);
router.put("/:id/override", overrideOutcome);
router.post("/:id/resend-crm", resendCrm);
router.delete("/:id", authorizeRoles("admin"), deleteAssessment);

export default router;
