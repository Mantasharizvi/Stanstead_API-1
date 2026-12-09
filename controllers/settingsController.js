import Setting, { settingKeys } from "../models/Setting.modal.js";
import { asyncHandler } from "../utils/asynchandler.js";

const readSettings = async () => {
  const doc = (await Setting.findOne()) || (await Setting.create({}));
  return Object.fromEntries(settingKeys.map((k) => [k, doc[k] || ""]));
};

// GET /api/settings and GET /api/admin/settings
export const getSettings = asyncHandler(async (req, res) => {
  res.json(await readSettings());
});

// PUT /api/admin/settings
export const updateSettings = asyncHandler(async (req, res) => {
  const updates = {};
  for (const key of settingKeys) {
    if (Object.hasOwn(req.body, key)) updates[key] = String(req.body[key] ?? "").trim();
  }
  await Setting.findOneAndUpdate({}, { $set: updates }, { upsert: true });
  res.json(await readSettings());
});
