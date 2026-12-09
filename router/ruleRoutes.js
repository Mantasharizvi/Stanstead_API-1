import { Router } from "express";
import {
  getRules,
  listVersions,
  createVersion,
  updateVersion,
  publishVersion,
  rollbackVersion,
} from "../controllers/ruleController.js";
import { authorizeRoles } from "../middlewares/authTypeMiddleware.js";

const router = Router();

router.use(authorizeRoles("admin"));

router.get("/", getRules);
router.get("/versions", listVersions);
router.post("/versions", createVersion);
router.put("/versions/:id", updateVersion);
router.post("/versions/:id/publish", publishVersion);
router.post("/versions/:id/rollback", rollbackVersion);

export default router;
