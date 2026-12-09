import mongoose from "mongoose";

/* Atomic sequence counters, e.g. _id "assessment-2026" -> SIS-2026-00001 */
const counterSchema = new mongoose.Schema(
  {
    _id: String,
    seq: Number,
  },
  { timestamps: false }
);

export default mongoose.model("Counter", counterSchema);
