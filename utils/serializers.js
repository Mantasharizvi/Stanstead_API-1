const url = (s) => s || "";

export const blog = (b, full = false) => {
  const o = {
    id: String(b.id),
    slug: b.slug,
    title: b.title,
    seoTitle: b.seoTitle || b.title,
    metaDescription: b.metaDescription || "",
    keywords: b.keywords || "",
    excerpt:
      b.excerpt || String(b.content || "").replace(/<[^>]*>/g, "").slice(0, 180),
    excerptRaw: b.excerpt || "",
    image: url(b.image),
    imageAlt: b.imageAlt || b.title,
    tags: b.tags || [],
    date: b.date?.toISOString(),
    published: b.published,
  };
  if (full) Object.assign(o, { content: b.content || "", contentBlocks: b.contentBlocks || [], gallery: (b.gallery || []).map(url) });
  return o;
};

export const testimonial = (t) => ({
  id: String(t.id),
  name: t.name,
  review: t.review,
  address: t.address || "",
  image: url(t.image),
  rating: t.rating,
  order: t.order,
  published: t.published,
});
