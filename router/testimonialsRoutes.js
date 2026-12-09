import { Router } from "express";
import {
  listTestimonials,
  getTestimonial,
  createTestimonial,
  updateTestimonial,
  updateTestimonialStatus,
  deleteTestimonial,
} from "../controllers/testimonialController.js";
import upload from "../middlewares/upload.js";

const router = Router();

router.get("/", listTestimonials);
router.get("/:id", getTestimonial);
router.post("/", upload.single("image"), createTestimonial);
router.put("/:id", upload.single("image"), updateTestimonial);
router.patch("/:id/status", updateTestimonialStatus);
router.delete("/:id", deleteTestimonial);

export default router;
