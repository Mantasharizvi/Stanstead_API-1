import { Router } from "express";
import multer from "multer";
import { createQuery } from "../controllers/queryFormController.js";
import {
  getAssessmentRules,
  createAssessment,
  requestConsultation,
  emailSummary,
  askAssistant,
} from "../controllers/assessmentController.js";
import {
  assessmentLimiter,
  consultationLimiter,
  emailLimiter,
  askLimiter,
} from "../middlewares/rateLimiter.js";

const router = Router();

router.post("/query-form", assessmentLimiter, multer({storage:multer.memoryStorage(), limits:{files:3,fileSize:2097152,fields:1,fieldSize:16384}}).array("documents",3), createQuery);
router.get("/assessment-rules", getAssessmentRules);
router.post("/assessments", assessmentLimiter, createAssessment);
router.post("/assessments/:id/consultation", consultationLimiter, requestConsultation);
router.post("/assessments/:id/email", emailLimiter, emailSummary);
router.post("/assessments/:id/ask", askLimiter, askAssistant);

export default router;
