import multer from "multer";

const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

export default multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 13 },
  fileFilter: (req, file, cb) =>
    cb(
      allowed.includes(file.mimetype)
        ? null
        : new Error("Only JPG, PNG, WEBP, GIF or AVIF images are allowed"),
      allowed.includes(file.mimetype)
    ),
});
