import mongoose from "mongoose";

const ruleVersionSchema = new mongoose.Schema(
  {
    version: { type: String, required: true, unique: true, trim: true },
    effectiveDate: String,
    status: {
      type: String,
      enum: ["draft", "published", "archived"],
      default: "draft",
      index: true,
    },
    services: mongoose.Schema.Types.Mixed,
    changeLog: [
      {
        service: String,
        param: String,
        oldValue: mongoose.Schema.Types.Mixed,
        newValue: mongoose.Schema.Types.Mixed,
        sourceUrl: { type: String, required: true },
        note: String,
      },
    ],
    createdBy: String,
    publishedBy: String,
    publishedAt: Date,
  },
  { timestamps: true }
);

export default mongoose.model("RuleVersion", ruleVersionSchema);
