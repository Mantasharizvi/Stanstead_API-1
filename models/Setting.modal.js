import mongoose from "mongoose";

export const settingDefaults = {
  phone1: "+1-514-574-8595",
  phone2: "+1-514-812-5787",
  email: "info@stansteadimmigration.com",
  address: "2001 Boul. Robert Bourassa Suite #17114, Montreal, QC H3A 2A6",
  whatsapp: "15148125787",
  topbarText: "Free immigration assessment — talk to a licensed RCIC today",
  statSuccessRate: "95",
  statStudyPermit: "100",
  statClients: "5000",
  statYears: "10",
};

/* Every field the settings API reads or writes. */
export const settingKeys = [
  ...Object.keys(settingDefaults),
  "facebook",
  "x",
  "linkedin",
  "instagram",
  "youtube",
  "tiktok",
  "telegram",
];

const settingSchema = new mongoose.Schema(
  Object.fromEntries(
    settingKeys.map((key) => [
      key,
      { type: String, default: settingDefaults[key] || "" },
    ])
  ),
  { timestamps: true }
);

export default mongoose.model("Setting", settingSchema);
