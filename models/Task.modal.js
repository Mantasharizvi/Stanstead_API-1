import mongoose from "mongoose";

const taskSchema = new mongoose.Schema(
  {
    assessment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Assessment",
      index: true,
    },
    title: String,
    dueAt: Date,
    status: { type: String, enum: ["open", "done"], default: "open" },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Consultant",
      index: true,
    },
    createdBy: String,
    completedAt: Date,
  },
  { timestamps: true }
);

export default mongoose.model("Task", taskSchema);
