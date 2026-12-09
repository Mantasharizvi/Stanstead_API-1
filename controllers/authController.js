import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Admin from "../models/Admin.modal.js";
import Consultant from "../models/Consultant.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/auth/login
export const login = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  let user = await Admin.findOne({ email });
  let type = "admin";
  if (!user) {
    user = await Consultant.findOne({ email, active: true });
    type = "consultant";
  }
  if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
    throw fail(401, "Email or password is incorrect");
  }
  res.json({
    token: jwt.sign(
      { id: user.id, type, role: type === "admin" ? "admin" : user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    ),
    admin: { id: user.id, name: user.name, email: user.email, type, role: type === "admin" ? "admin" : user.role },
  });
});

// GET /api/auth/me, GET /api/auth/profile
export const getProfile = (req, res) =>
  res.json({ id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role, type: req.user.type });

// PUT /api/auth/profile, PUT /api/auth/me
export const updateProfile = asyncHandler(async (req, res) => {
  if (req.user.type !== "admin") throw fail(403, "Admin access required");
  const { name, email } = req.body || {};
  if (name === undefined && email === undefined) {
    throw fail(400, "Provide name or email to update");
  }
  const updates = {};
  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
      throw fail(400, "Name must be between 1 and 120 characters");
    }
    updates.name = name.trim();
  }
  if (email !== undefined) {
    if (typeof email !== "string" || !EMAIL_RE.test(email.trim()) || email.trim().length > 254) {
      throw fail(400, "Valid email is required");
    }
    updates.email = email.trim().toLowerCase();
    if (await Consultant.exists({ email: updates.email })) {
      throw fail(409, "Email is already in use");
    }
  }
  const admin = await Admin.findByIdAndUpdate(
    req.user.id,
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!admin) throw fail(401, "Please log in");
  res.json({
    ok: true,
    message: "Profile updated successfully",
    admin: { id: admin.id, name: admin.name, email: admin.email },
  });
});

// DELETE /api/auth/profile, DELETE /api/auth/me
export const deleteProfile = asyncHandler(async (req, res) => {
  if (req.user.type !== "admin") throw fail(403, "Admin access required");
  const password = req.body && req.body.password;
  if (typeof password !== "string" || !password) {
    throw fail(400, "Password is required to delete your account");
  }
  const admin = await Admin.findById(req.user.id);
  if (!admin) throw fail(401, "Please log in");
  if (!(await bcrypt.compare(password, admin.passwordHash))) throw fail(401, "Incorrect password");
  if ((await Admin.countDocuments()) <= 1) throw fail(409, "Cannot delete the last admin account");
  await Admin.deleteOne({ _id: admin._id });
  res.json({ ok: true, message: "Admin profile deleted successfully. Please log out." });
});

// PUT /api/auth/password
export const changePassword = asyncHandler(async (req, res) => {
  const Model = req.user.type === "admin" ? Admin : Consultant;
  const user = await Model.findById(req.user.id);
  if (!user) throw fail(401, "Please log in");
  if (
    String(req.body.newPassword || "").length < 8 ||
    !(await bcrypt.compare(String(req.body.currentPassword || ""), user.passwordHash))
  ) {
    throw fail(400, "Invalid current password or new password too short");
  }
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 10);
  await user.save();
  res.json({ ok: true });
});
