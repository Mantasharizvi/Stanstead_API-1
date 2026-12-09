import { Router } from "express";
import {
  listBlogs,
  getBlog,
  createBlog,
  updateBlog,
  updateBlogStatus,
  deleteBlog,
} from "../controllers/blogController.js";
import upload from "../middlewares/upload.js";

const router = Router();

const blogFiles = upload.fields([
  { name: "image", maxCount: 1 },
  { name: "gallery", maxCount: 12 },
]);

router.get("/", listBlogs);
router.get("/:id", getBlog);
router.post("/", blogFiles, createBlog);
router.put("/:id", blogFiles, updateBlog);
router.patch("/:id/status", updateBlogStatus);
router.delete("/:id", deleteBlog);

export default router;
