import { Router } from "express";
import dashboardRoutes from "./dashboardRoutes.js";
import settingsRoutes from "./settingsRoutes.js";
import uploadRoutes from "./uploadRoutes.js";
import blogRoutes from "./blogRoutes.js";
import testimonialsRoutes from "./testimonialsRoutes.js";
import adminAssessmentRoutes from "./adminAssessmentRoutes.js";
import consultantRoutes from "./consultantRoutes.js";
import taskRoutes from "./taskRoutes.js";
import aiMessageRoutes from "./aiMessageRoutes.js";
import ruleRoutes from "./ruleRoutes.js";
import bookingAdminRoutes from "./bookingAdminRoutes.js";

/* Mounted at /api/admin behind verifyJWT (see index.js). */
import { authorizeRoles } from "../middlewares/authTypeMiddleware.js";
const router = Router();
const adminOnly = authorizeRoles("admin");

router.use("/stats", dashboardRoutes);
router.use("/settings", adminOnly, settingsRoutes);
router.use("/upload", adminOnly, uploadRoutes);
router.use("/blogs", adminOnly, blogRoutes);
router.use("/testimonials", adminOnly, testimonialsRoutes);
router.use("/assessments", adminAssessmentRoutes);
router.use("/consultants", consultantRoutes);
router.use("/tasks", taskRoutes);
router.use("/bookings", bookingAdminRoutes);
router.use("/ai-messages", aiMessageRoutes);
router.use("/rules", ruleRoutes);

export default router;
