import mongoose from "mongoose";

/*
 * One row per booked consultation (the admin panel's "Bookings"). Created when a client books on the booking page;
 * a reschedule marks the old row "rescheduled" and creates a new one, a cancel marks it "cancelled".
 */
const bookingSchema = new mongoose.Schema(
  {
    assessment: { type: mongoose.Schema.Types.ObjectId, ref: "Assessment", index: true },
    reference: { type: String, index: true },
    client: { name: String, email: String, phone: String },
    service: String,
    startsAt: { type: Date, required: true, index: true },
    endsAt: Date,
    clientTz: String /* timezone the client picked (mails are written in it) */,
    consultantTz: String,
    mode: { type: String, default: "google_meet" },
    meetLink: String,
    calendarEventId: String,
    status: { type: String, enum: ["scheduled", "rescheduled", "cancelled", "completed", "no_show"], default: "scheduled", index: true },
    bookedVia: String,
    cancelledAt: Date,
    cancelReason: String,
    cancelledBy: String,
    history: [{ at: { type: Date, default: Date.now }, action: String, note: String }],
  },
  { timestamps: true }
);

export default mongoose.model("Booking", bookingSchema);
