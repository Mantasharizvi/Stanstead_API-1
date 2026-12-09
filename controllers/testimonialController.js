import Testimonial from "../models/Testimonial.modal.js";
import { fail } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asynchandler.js";
import { validId, bool } from "../utils/helper.js";
import { testimonial as serialize } from "../utils/serializers.js";
import * as images from "../utils/images.js";

const findTestimonial = async (id) => {
  if (!validId(id)) throw fail(404, "Not found");
  const testimonial = await Testimonial.findById(id);
  if (!testimonial) throw fail(404, "Not found");
  return testimonial;
};

// GET /api/testimonials
export const getPublicTestimonials = asyncHandler(async (req, res) => {
  const items = await Testimonial.find({ published: true }).sort({ order: 1, createdAt: 1 });
  res.json(items.map(serialize));
});

// GET /api/admin/testimonials
export const listTestimonials = asyncHandler(async (req, res) => {
  res.json((await Testimonial.find().sort({ order: 1 })).map(serialize));
});

// GET /api/admin/testimonials/:id
export const getTestimonial = asyncHandler(async (req, res) => {
  res.json(serialize(await findTestimonial(req.params.id)));
});

async function saveTestimonial(req, res, existing) {
  if (!existing && (!req.body.name?.trim() || !req.body.review?.trim())) {
    throw fail(400, "Name and review are required");
  }
  const testimonial = existing || new Testimonial();

  for (const key of ["name", "review", "address"]) {
    if (req.body[key] !== undefined) testimonial[key] = String(req.body[key]);
  }
  for (const key of ["rating", "order"]) {
    if (req.body[key] !== undefined) testimonial[key] = Number(req.body[key]);
  }
  if (req.body.published !== undefined) testimonial.published = bool(req.body.published);

  const oldImage = testimonial.image;
  if (req.file) testimonial.image = await images.upload(req.file, "testimonials");
  else if (req.body.imageUrl) testimonial.image = req.body.imageUrl;
  else if (bool(req.body.removeImage)) testimonial.image = "";
  await testimonial.save();
  if (oldImage !== testimonial.image) await images.remove(oldImage);
  res.status(req.method === "POST" ? 201 : 200).json(serialize(testimonial));
}

// POST /api/admin/testimonials
export const createTestimonial = asyncHandler((req, res) => saveTestimonial(req, res));

// PUT /api/admin/testimonials/:id
export const updateTestimonial = asyncHandler(async (req, res) =>
  saveTestimonial(req, res, await findTestimonial(req.params.id))
);

// PATCH /api/admin/testimonials/:id/status
export const updateTestimonialStatus = asyncHandler(async (req, res) => {
  const testimonial = await findTestimonial(req.params.id);
  testimonial.published = bool(req.body.published);
  await testimonial.save();
  res.json(serialize(testimonial));
});

// DELETE /api/admin/testimonials/:id
export const deleteTestimonial = asyncHandler(async (req, res) => {
  const testimonial = await findTestimonial(req.params.id);
  await testimonial.deleteOne();
  await images.remove(testimonial.image);
  res.json({ ok: true });
});
