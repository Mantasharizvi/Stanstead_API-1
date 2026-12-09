import { Router } from "express";
import { getBookingPage, createBooking } from "../controllers/bookingApiController.js";
import { meetingLimiter } from "../middlewares/rateLimiter.js";

const router = Router();
router.use(meetingLimiter);
router.get("/:token", getBookingPage);
router.post("/:token", createBooking);
export default router;
