/*
 * Best-effort client timezone from the phone's country code. Only countries with ONE timezone are listed,
 * so the guess is safe (the US/Canada, Russia, Australia, Brazil... are ambiguous and left out).
 */
const MAP = {
  91: "Asia/Kolkata", 92: "Asia/Karachi", 880: "Asia/Dhaka", 94: "Asia/Colombo", 977: "Asia/Kathmandu", 971: "Asia/Dubai",
  966: "Asia/Riyadh", 974: "Asia/Qatar", 965: "Asia/Kuwait", 968: "Asia/Muscat", 44: "Europe/London", 353: "Europe/Dublin",
  33: "Europe/Paris", 49: "Europe/Berlin", 39: "Europe/Rome", 34: "Europe/Madrid", 31: "Europe/Amsterdam", 90: "Europe/Istanbul",
  234: "Africa/Lagos", 233: "Africa/Accra", 254: "Africa/Nairobi", 27: "Africa/Johannesburg", 20: "Africa/Cairo",
  63: "Asia/Manila", 65: "Asia/Singapore", 60: "Asia/Kuala_Lumpur", 66: "Asia/Bangkok", 84: "Asia/Ho_Chi_Minh",
  81: "Asia/Tokyo", 82: "Asia/Seoul", 86: "Asia/Shanghai", 98: "Asia/Tehran", 972: "Asia/Jerusalem", 961: "Asia/Beirut",
};

/* phone must be international ("+91...", "00..." or 11+ digits), otherwise null. */
export const clientTz = (phone) => {
  const raw = String(phone || "").trim();
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) { /* ok */ } else if (d.startsWith("00")) d = d.slice(2); else if (d.length < 11) return null;
  for (const n of [3, 2]) if (MAP[d.slice(0, n)]) return MAP[d.slice(0, n)];
  return null;
};
