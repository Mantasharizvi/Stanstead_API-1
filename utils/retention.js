import Assessment from "../models/Assessment.modal.js";

/*
 * Data retention: lost / not-eligible assessments older than two years are
 * anonymised. Runs once a day.
 */
export const startRetentionJob = () =>
  setInterval(async () => {
    const cutoff = new Date(Date.now() - 730 * 86400000);
    await Assessment.updateMany(
      { status: { $in: ["closed_lost", "not_eligible"] }, createdAt: { $lt: cutoff } },
      {
        $set: {
          contact: { fullName: "Anonymized", email: "", phone: "" },
          answers: {},
          attachments: [],
          answerLabels: {},
          answerDisplay: {},
          source: {},
          ipHash: "",
          userAgent: "",
          aiMessages: [],
          notes: [],
        },
      }
    ).catch(() => {});
  }, 86400000);
