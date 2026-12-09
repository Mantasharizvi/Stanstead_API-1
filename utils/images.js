import { Readable } from "stream";
import cloudinary from "../config/cloudinary.js";

export const upload = async (file, folder) => {
  if (!file) return "";
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "stanstead/" + folder, resource_type: "image" },
      (error, result) => (error ? reject(error) : resolve(result.secure_url))
    );
    Readable.from(file.buffer).pipe(stream);
  });
};

export const remove = async (url) => {
  if (!url || !url.includes("res.cloudinary.com/")) return;
  const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[^.]+$/);
  if (match) {
    await cloudinary.uploader.destroy(decodeURIComponent(match[1])).catch(() => {});
  }
};
