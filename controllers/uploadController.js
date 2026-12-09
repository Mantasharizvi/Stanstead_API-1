import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import * as images from "../utils/images.js";

// POST /api/admin/upload   (multipart field "file")
export const uploadImage = asyncHandler(async (req, res) => {
  if (!req.file) throw fail(400, "File required");
  res.json({ url: await images.upload(req.file, "content") });
});
