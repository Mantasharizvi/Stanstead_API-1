import mongoose from "mongoose";
import sanitize from "sanitize-html";

export const validId = (id) => mongoose.isValidObjectId(id);

export const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/* Accepts a real array, a JSON array string, or a comma separated string. */
export const list = (v) => {
  try {
    const a = Array.isArray(v) ? v : JSON.parse(v);
    if (Array.isArray(a)) return [...new Set(a.map(String))];
  } catch {
    /* fall through to comma separated parsing */
  }
  return String(v || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
};

export const bool = (v) => v === true || v === "true" || v === "1";

/*
 * Query-string boolean filter: "true"/"1" -> true, any other value -> false,
 * missing/empty -> undefined (meaning "do not filter").
 */
export const boolQuery = (v) => {
  if (v === undefined || v === null || v === "") return undefined;
  return v === "true" || v === "1";
};

export const isPlainObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export const clean = (s) =>
  sanitize(String(s || ""), {
    allowedTags: [
      ...sanitize.defaults.allowedTags,
      "img", "h1", "h2", "span", "figure", "figcaption", "u", "s", "sub", "sup",
      "iframe", "video", "source",
    ],
    allowedAttributes: {
      "*": ["class", "style", "id", "align"],
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt", "title", "width", "height", "loading"],
      iframe: ["src", "width", "height", "allow", "allowfullscreen", "frameborder"],
      video: ["src", "controls", "width", "height", "poster"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
    },
    allowedIframeHostnames: [
      "www.youtube.com",
      "youtube.com",
      "www.youtube-nocookie.com",
      "youtube-nocookie.com",
      "player.vimeo.com",
    ],
  });
