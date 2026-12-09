import { Router } from "express";
import { listBookings, getBooking, cancelBooking, setBookingStatus } from "../controllers/bookingAdminController.js";

const router = Router();
router.get("/", listBookings);
router.get("/:id", getBooking);
router.patch("/:id/cancel", cancelBooking);
router.patch("/:id/status", setBookingStatus);
export default router;
