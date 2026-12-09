import rateLimit from "express-rate-limit";

const createLimiter = (limit, windowMs) =>
  rateLimit({ windowMs, limit, standardHeaders: "draft-7", legacyHeaders: false });

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const loginLimiter = createLimiter(10, 15 * MINUTE);
export const assessmentLimiter = createLimiter(5, 10 * MINUTE);
export const consultationLimiter = createLimiter(3, HOUR);
export const emailLimiter = createLimiter(3, DAY);
export const askLimiter = createLimiter(20, DAY);
export const meetingLimiter = createLimiter(120, 15 * MINUTE);
