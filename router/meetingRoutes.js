import { Router, urlencoded } from "express";
import {
  showState, showYes, showNo, showBook, showSchedule,
  postYes, postNo, postBook, postSchedule, postReschedule,
} from "../controllers/meetingController.js";
import { meetingLimiter } from "../middlewares/rateLimiter.js";
import path from "path";
import { fileURLToPath } from "url";

const router = Router();
router.use(meetingLimiter, urlencoded({ extended: false, limit: "10kb" }));

/* Logo for the web pages (must stay above "/:token") */
router.get("/logo.png", (_req, res) =>
  res.set("Cache-Control", "public, max-age=86400").sendFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "logo.png"))
);

/* Opened from the email buttons. GET never changes anything; POST does. */
router.get("/:token", showState);
router.get("/:token/yes", showYes);
router.get("/:token/no", showNo);
router.get("/:token/book", showBook);
router.get("/:token/schedule", showSchedule);
router.post("/:token/yes", postYes);
router.post("/:token/no", postNo);
router.post("/:token/book", postBook);
router.post("/:token/schedule", postSchedule);
router.post("/:token/reschedule", postReschedule);

export default router;
