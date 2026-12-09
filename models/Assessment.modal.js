import mongoose from "mongoose";

const { Schema } = mongoose;

const assessmentSchema = new Schema(
  {
    reference: { type: String, unique: true },
    service: String,
    serviceTitle: String,
    rulesVersion: String,
    rulesEffectiveDate: String,
    contact: {
      fullName: String,
      email: { type: String, lowercase: true, index: true },
      phone: String,
    },
    kind: { type: String, default: "service", index: true },
    answerLabels: Schema.Types.Mixed,
    answerDisplay: Schema.Types.Mixed,
    attachments: [{ name: String, mime: String, size: Number, data: { type: Buffer, select: false }, zohoId: String }],
    answers: Schema.Types.Mixed,
    result: Schema.Types.Mixed,
    outcome: {
      type: String,
      enum: ["eligible", "review", "requirements", "unsuitable"],
      index: true,
    },
    score: Number,
    override: {
      outcome: String,
      reason: String,
      by: { type: Schema.Types.ObjectId, ref: "Consultant" },
      at: Date,
    },
    consent: {
      privacy: Boolean,
      privacyVersion: String,
      acceptedAt: Date,
    },
    emailCopy: Boolean,
    consultation: {
      requested: Boolean,
      preferredTime: String,
      contactMethod: String,
      requestedAt: Date,
    },
    status: { type: String, default: "new", index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Consultant" },
    rcicFlag: { type: Boolean, default: false, index: true },
    tags: [String],
    notes: [{ text: String, by: String, at: Date }],
    history: [
      {
        field: String,
        from: Schema.Types.Mixed,
        to: Schema.Types.Mixed,
        by: String,
        at: Date,
      },
    ],
    aiMessages: [
      {
        question: String,
        answer: String,
        status: { type: String, enum: ["pending", "answered", "unavailable"] },
        sources: [{ title: String, url: String }],
        flagged: Boolean,
        reviewed: { type: Boolean, default: false },
        correction: String,
        at: Date,
      },
    ],
    crm: {
      provider: { type: String, default: "aucwin" },
      leadId: String,
      status: { type: String, default: "pending" },
      error: String,
      attempts: { type: Number, default: 0 },
      syncedAt: Date,
      response: String /* what Aucwin answered (first 400 chars) - for troubleshooting */,
    },
    /* Automated "arrange a meeting?" flow (email + WhatsApp). */
    meeting: {
      token: { type: String, index: true },
      state: {
        type: String,
        enum: ["none", "book_pending", "auto_pending", "invited", "awaiting_method", "awaiting_time", "scheduled", "declined"],
        default: "none",
      },
      method: { type: String, enum: ["google_meet", "whatsapp_call"] },
      slotStart: Date,
      offered: [Number],
      clientTz: String /* timezone the client picked on the booking page */,
      /* Automatic flow: when the "meeting scheduled" mail is due, and the reminder schedule. */
      scheduleDueAt: Date,
      nextActionAt: { type: Date, index: true },
      reminders: [{ kind: String, minutes: Number, dueAt: Date, status: String, sentAt: Date, error: String }],
      slotLabel: String,
      meetLink: String,
      eventId: String,
      invitedAt: Date,
      respondedAt: Date,
      respondedVia: String,
      waPhone: String,
      waLastInboundAt: Date,
      notices: [{ channel: String, kind: String, status: String, error: String, providerId: String, at: Date }],
    },
    source: Schema.Types.Mixed,
    ipHash: String,
    userAgent: String,
  },
  { timestamps: true }
);

assessmentSchema.index({ createdAt: -1 });
/* One consultation per time slot: a second booking of the same slot fails with E11000. */
assessmentSchema.index(
  { "meeting.slotStart": 1 },
  { unique: true, partialFilterExpression: { "meeting.slotStart": { $type: "date" } } }
);
assessmentSchema.index({ service: 1, outcome: 1 });
assessmentSchema.index({ status: 1, assignedTo: 1 });

export default mongoose.model("Assessment", assessmentSchema);
