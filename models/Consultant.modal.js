import mongoose from "mongoose";

const consultantSchema = new mongoose.Schema(
  {
    name: String,
    email: { type: String, unique: true, lowercase: true },
    role: { type: String, enum: ["admin", "consultant"], default: "consultant" },
    rcicNumber: String,
    active: { type: Boolean, default: true },
    passwordHash: String,
  },
  { timestamps: true }
);

export default mongoose.model("Consultant", consultantSchema);
