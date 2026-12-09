import bcrypt from "bcryptjs";
import Admin from "../models/Admin.modal.js";
import Assessment from "../models/Assessment.modal.js";
import Consultant from "../models/Consultant.modal.js";
import Task from "../models/Task.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId } from "../utils/helper.js";

const safe = (c) => ({
  id: c.id,
  _id: c.id,
  name: c.name,
  email: c.email,
  role: c.role,
  rcicNumber: c.rcicNumber,
  active: c.active,
});

const findConsultant = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const consultant = await Consultant.findById(id);
  if (!consultant) throw fail(404, "Not found");
  return consultant;
};

// GET /api/admin/consultants
export const listConsultants = asyncHandler(async (req, res) => {
  res.json((await Consultant.find()).map(safe));
});

// POST /api/admin/consultants
export const createConsultant = asyncHandler(async (req, res) => {
  const password = String(req.body.password || "");
  const email = String(req.body.email || "").trim().toLowerCase();
  if (!String(req.body.name || "").trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(422,"Valid name and email required");
  if (await Admin.exists({email})) throw fail(409,"Email already in use");
  if (!req.body.email || password.length < 8) {
    throw fail(422, "Email and password (8+ chars) required");
  }
  const consultant = await Consultant.create({
    name: req.body.name,
    email,
    role: req.body.role || "consultant",
    rcicNumber: req.body.rcicNumber,
    active: req.body.active !== false,
    passwordHash: await bcrypt.hash(password, 10),
  });
  res.status(201).json(safe(consultant));
});

// PUT /api/admin/consultants/:id
export const updateConsultant = asyncHandler(async (req, res) => {
  const consultant = await findConsultant(req.params.id);
  if (req.body.email !== undefined) {
    req.body.email = String(req.body.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email)) throw fail(422,"Invalid email");
    if (await Admin.exists({email:req.body.email})) throw fail(409,"Email already in use");
  }
  if (req.body.name !== undefined && !String(req.body.name).trim()) throw fail(422,"Name is required");
  for (const key of ["name", "email", "role", "rcicNumber", "active"]) {
    if (req.body[key] !== undefined) consultant[key] = req.body[key];
  }
  if (req.body.password) {
    if (String(req.body.password).length < 8) throw fail(422, "Password too short");
    consultant.passwordHash = await bcrypt.hash(String(req.body.password), 10);
  }
  await consultant.save();
  res.json(safe(consultant));
});

// DELETE /api/admin/consultants/:id
export const deleteConsultant = asyncHandler(async (req, res) => {
  const consultant = await findConsultant(req.params.id);
  await consultant.deleteOne();
  /* Do not leave work assigned to an account that no longer exists. */
  await Assessment.updateMany({ assignedTo: consultant._id }, { $unset: { assignedTo: 1 } });
  await Task.updateMany({ assignedTo: consultant._id }, { $unset: { assignedTo: 1 } });
  res.json({ ok: true });
});
