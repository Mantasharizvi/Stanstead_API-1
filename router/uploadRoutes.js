import { Router } from "express";
import { uploadImage } from "../controllers/uploadController.js";
import upload from "../middlewares/upload.js";

const router = Router();

router.post("/", upload.single("file"), uploadImage);

export default router;
