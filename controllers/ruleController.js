import RuleVersion from "../models/RuleVersion.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId } from "../utils/helper.js";
import { pickDraftFields, validatePublishable, isNewerVersion } from "../utils/ruleValidation.js";

const findVersion = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const version = await RuleVersion.findById(id);
  if (!version) throw fail(404, "Not found");
  return version;
};

// GET /api/admin/rules
export const getRules = asyncHandler(async (req, res) => {
  res.json({
    published: await RuleVersion.findOne({ status: "published" }).sort({ publishedAt: -1 }),
    drafts: await RuleVersion.find({ status: "draft" }).sort({ createdAt: -1 }),
  });
});

// GET /api/admin/rules/versions
export const listVersions = asyncHandler(async (req, res) => {
  res.json(await RuleVersion.find().sort({ createdAt: -1 }));
});

// POST /api/admin/rules/versions
export const createVersion = asyncHandler(async (req, res) => {
  const fields = pickDraftFields(req.body, { requireVersion: true });
  const version = await RuleVersion.create({ ...fields, status: "draft", createdBy: req.user.id });
  res.status(201).json(version);
});

// PUT /api/admin/rules/versions/:id
export const updateVersion = asyncHandler(async (req, res) => {
  const version = await findVersion(req.params.id);
  if (version.status !== "draft") throw fail(400, "Only drafts can be edited");
  Object.assign(version, pickDraftFields(req.body, { requireVersion: false }));
  await version.save();
  res.json(version);
});

/*
 * Makes `version` the live rule set.
 * The new version is saved as published FIRST and the previous one archived
 * afterwards, so a failure can never leave the site with no published rules.
 */
const makeLive = async (req, res, { rollback }) => {
  const version = await findVersion(req.params.id);

  if (rollback) {
    if (version.status !== "archived") throw fail(400, "Only an archived version can be rolled back to");
  } else if (version.status !== "draft") {
    throw fail(400, "Draft required");
  }

  validatePublishable(version);

  if (!rollback) {
    const current = await RuleVersion.findOne({ status: "published" }).sort({ publishedAt: -1 });
    if (current && !isNewerVersion(version.version, current.version)) {
      throw fail(422, "Version must be newer");
    }
  }

  version.status = "published";
  version.publishedBy = req.user.id;
  version.publishedAt = new Date();
  await version.save();

  await RuleVersion.updateMany(
    { _id: { $ne: version._id }, status: "published" },
    { $set: { status: "archived" } }
  );
  res.json(version);
};

// POST /api/admin/rules/versions/:id/publish
export const publishVersion = asyncHandler((req, res) => makeLive(req, res, { rollback: false }));

// POST /api/admin/rules/versions/:id/rollback
export const rollbackVersion = asyncHandler((req, res) => makeLive(req, res, { rollback: true }));
