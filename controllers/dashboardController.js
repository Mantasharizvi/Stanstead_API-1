import Blog from "../models/Blog.modal.js";
import Testimonial from "../models/Testimonial.modal.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { blog as serializeBlog } from "../utils/serializers.js";

// GET /api/admin/stats
export const getDashboardStats = asyncHandler(async (req, res) => {
  res.json({
    blogs: await Blog.countDocuments({ published: true }),
    drafts: await Blog.countDocuments({ published: false }),
    testimonials: await Testimonial.countDocuments(),
    latestBlogs: (await Blog.find().sort({ date: -1 }).limit(5)).map((b) => serializeBlog(b)),
  });
});
