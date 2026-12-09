import "dotenv/config";
import connectDB from "../config/db.js";
import RuleVersion from "../models/RuleVersion.modal.js";

try {
  await connectDB();
  await RuleVersion.updateOne(
    { version: "2026.11.1" },
    {
      $setOnInsert: {
        version: "2026.11.1",
        effectiveDate: "2026-11-01",
        status: "draft",
        services: {},
      },
    },
    { upsert: true }
  );
  console.log(
    "Created draft rules version 2026.11.1; enter verified official parameters before publishing"
  );
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
