import { Router } from "express";
import {
  listConsultants,
  createConsultant,
  updateConsultant,
  deleteConsultant,
} from "../controllers/consultantController.js";
import { authorizeRoles } from "../middlewares/authTypeMiddleware.js";

const router = Router();

router.use(authorizeRoles("admin"));

router.get("/", listConsultants);
router.post("/", createConsultant);
router.put("/:id", updateConsultant);
router.delete("/:id", deleteConsultant);

export default router;
