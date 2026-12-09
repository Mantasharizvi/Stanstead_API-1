export const notFound = (req, res) => res.status(404).json({ error: "Not found" });

/* Keep all four arguments: Express recognises error handlers by arity. */
export const errorHandler = (err, req, res, next) => {
  /* err.code is a number for MongoDB errors (11000) and a string for Multer. */
  const code = err.code;

  if (code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: req.path === "/api/query-form" ? "Document is too large (max 2 MB)" : "Image is too large (max 5 MB)" });
  }
  if (typeof code === "string" && code.startsWith("LIMIT_")) {
    return res.status(400).json({ error: "Upload limit exceeded" });
  }
  if (code === 11000) {
    return res.status(409).json({ error: "Duplicate value" });
  }
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(422).json({ error: err.message });
  }

  const status = err.status || 500;
  if (status >= 500) console.error("Server error:", err);
  res.status(status).json({
    error: err.status ? err.message : "Internal server error",
  });
};
