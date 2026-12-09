import jwt from "jsonwebtoken";
import Admin from "../models/Admin.modal.js";
import Consultant from "../models/Consultant.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";

/*
 * Verifies the Bearer token and loads the Admin or Consultant it belongs to.
 * Sets req.user = { id, role, type, name, email }.
 */
export const verifyJWT = asyncHandler(async (req, res, next) => {
  let payload;
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer /, "");
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw fail(401, "Please log in");
  }

  const user =
    payload.type === "consultant"
      ? await Consultant.findById(payload.id)
      : await Admin.findById(payload.id);

  if (!user || (payload.type === "consultant" && !user.active)) {
    throw fail(401, "Please log in");
  }

  req.user = {
    id: String(user._id),
    role: payload.type === "admin" ? "admin" : user.role,
    type: payload.type,
    name: user.name,
    email: user.email,
  };
  next();
});

/* Allows only the given roles, e.g. authorizeRoles("admin"). */
export const authorizeRoles =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) return next(fail(401, "Please log in"));
    if (!roles.includes(req.user.role)) return next(fail(403, "Admin only"));
    next();
  };
