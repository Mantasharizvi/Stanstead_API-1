import Blog from "../models/Blog.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId, list, bool, slug, clean } from "../utils/helper.js";
import { blog as serializeBlog } from "../utils/serializers.js";
import * as images from "../utils/images.js";

import { normalizeBlocks, renderBlocks } from "../utils/blogContent.js";

const findBlog = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const blog = await Blog.findById(id);
  if (!blog) throw fail(404, "Not found");
  return blog;
};

/* ------------------------------ public ------------------------------ */

// GET /api/blogs?limit=10
export const getPublicBlogs = asyncHandler(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const blogs = await Blog.find({ published: true }).sort({ date: -1 }).limit(limit);
  res.json(blogs.map((b) => serializeBlog(b)));
});

// GET /api/blogs/:slug
export const getPublicBlog = asyncHandler(async (req, res) => {
  const blog = await Blog.findOne({ slug: req.params.slug, published: true });
  if (!blog) throw fail(404, "Not found");
  res.json(serializeBlog(blog, true));
});

/* ------------------------------- admin ------------------------------ */

// GET /api/admin/blogs?q=
export const listBlogs = asyncHandler(async (req, res) => {
  const q = String(req.query.q || "").replace(/[^a-zA-Z0-9 ]/g, "");
  const filter = q
    ? { $or: ["title", "slug", "seoTitle"].map((k) => ({ [k]: { $regex: q, $options: "i" } })) }
    : {};
  const blogs = await Blog.find(filter).sort({ date: -1 });
  res.json(blogs.map((b) => serializeBlog(b)));
});

// GET /api/admin/blogs/:id
export const getBlog = asyncHandler(async (req, res) => {
  const blog = await findBlog(req.params.id);
  res.json({ ...serializeBlog(blog, true), galleryPaths: blog.gallery });
});

async function saveBlog(req, res, existing) {
  const blog = existing || new Blog();
  if ((!existing || req.body.title !== undefined) && !String(req.body.title || "").trim()) throw fail(422, "Title is required");

  for (const key of ["title", "seoTitle", "metaDescription", "keywords", "excerpt", "imageAlt", "content"]) {
    if (req.body[key] !== undefined) {
      blog[key] = key === "content" ? clean(req.body[key]) : String(req.body[key]);
    }
  }
  if (req.body.contentBlocks !== undefined) {
    let blocks;
    try { blocks = normalizeBlocks(req.body.contentBlocks); } catch (e) { throw fail(422, e.message); }
    blocks = blocks.map(b => ({ ...b, html: clean(b.html) }));
    blog.contentBlocks = blocks;
    blog.content = clean(renderBlocks(blocks));
  } else if (req.body.content !== undefined) blog.contentBlocks = undefined;
  if ((!existing || req.body.content !== undefined || req.body.contentBlocks !== undefined) && !String(blog.content || '').trim()) throw fail(422, 'Blog content is required');
  if (req.body.tags !== undefined) blog.tags = list(req.body.tags).slice(0, 30);
  if (req.body.date) blog.date = new Date(req.body.date);
  if (req.body.published !== undefined) blog.published = bool(req.body.published);

  if (req.body.slug !== undefined || !existing) {
    const base = slug(req.body.slug || blog.title) || "blog";
    let candidate = base;
    let i = 2;
    while (await Blog.exists({ slug: candidate, _id: { $ne: blog._id } })) candidate = base + "-" + i++;
    blog.slug = candidate;
  }

  const oldImage = blog.image;
  if (req.files?.image?.[0]) blog.image = await images.upload(req.files.image[0], "blogs");
  else if (req.body.imageUrl) blog.image = req.body.imageUrl;
  else if (bool(req.body.removeImage)) blog.image = "";
  const removed = [];
  if (oldImage && oldImage !== blog.image) removed.push(oldImage);

  let gallery = blog.gallery || [];
  if (req.body.keepGallery !== undefined) {
    const keep = list(req.body.keepGallery);
    for (const url of gallery) if (!keep.includes(url)) removed.push(url);
    gallery = gallery.filter((x) => keep.includes(x));
  }
  if (req.body.galleryUrls !== undefined) gallery.push(...list(req.body.galleryUrls));
  for (const file of req.files?.gallery || []) gallery.push(await images.upload(file, "blogs"));
  blog.gallery = gallery;

  await blog.save();
  await Promise.allSettled(removed.filter(url => url !== blog.image && !blog.gallery.includes(url)).map(images.remove));
  res.status(existing ? 200 : 201).json(serializeBlog(blog, true));
}

// POST /api/admin/blogs
export const createBlog = asyncHandler((req, res) => saveBlog(req, res));

// PUT /api/admin/blogs/:id
export const updateBlog = asyncHandler(async (req, res) =>
  saveBlog(req, res, await findBlog(req.params.id))
);

// PATCH /api/admin/blogs/:id/status
export const updateBlogStatus = asyncHandler(async (req, res) => {
  const blog = await findBlog(req.params.id);
  blog.published = bool(req.body.published);
  await blog.save();
  res.json(serializeBlog(blog));
});

// DELETE /api/admin/blogs/:id
export const deleteBlog = asyncHandler(async (req, res) => {
  const blog = await findBlog(req.params.id);
  await blog.deleteOne();
  await Promise.allSettled([blog.image, ...blog.gallery].map(images.remove));
  res.json({ ok: true });
});
