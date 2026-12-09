import { Router } from "express";
import { getSettings } from "../controllers/settingsController.js";
import { getPublicBlogs, getPublicBlog } from "../controllers/blogController.js";
import { getPublicTestimonials } from "../controllers/testimonialController.js";

const router = Router();

router.get("/settings", getSettings);
router.get("/blogs", getPublicBlogs);
router.get("/blogs/:slug", getPublicBlog);
router.get("/testimonials", getPublicTestimonials);

export default router;
