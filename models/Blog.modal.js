import mongoose from "mongoose";

const blogSchema = new mongoose.Schema(
  {
    slug: { type: String, unique: true },
    title: { type: String, required: true },
    seoTitle: String,
    metaDescription: String,
    keywords: String,
    excerpt: String,
    content: String,
    contentBlocks: { type: [{ _id: false, type: { type: String }, title: String, body: String, items: String, html: String }], default: undefined },
    image: String,
    imageAlt: String,
    gallery: [String],
    tags: [String],
    date: { type: Date, default: Date.now, index: true },
    published: { type: Boolean, default: true },
    legacyId: Number,
  },
  { timestamps: true }
);

export default mongoose.model("Blog", blogSchema);
