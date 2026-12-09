import mongoose from "mongoose";

const testimonialSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    review: { type: String, required: true },
    address: String,
    image: String,
    rating: { type: Number, default: 5, min: 1, max: 5 },
    order: { type: Number, default: 0 },
    published: { type: Boolean, default: true },
    legacyId: Number,
  },
  { timestamps: true }
);

export default mongoose.model("Testimonial", testimonialSchema);
