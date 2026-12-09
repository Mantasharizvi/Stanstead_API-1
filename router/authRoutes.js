import { Router } from "express";
import {
  login,
  getProfile,
  updateProfile,
  deleteProfile,
  changePassword,
} from "../controllers/authController.js";
import { verifyJWT } from "../middlewares/authTypeMiddleware.js";
import { loginLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

router.post("/login", loginLimiter, login);

router.get("/me", verifyJWT, getProfile);
router.get("/profile", verifyJWT, getProfile);

router.put("/profile", verifyJWT, updateProfile);
router.put("/me", verifyJWT, updateProfile);

router.delete("/profile", verifyJWT, deleteProfile);
router.delete("/me", verifyJWT, deleteProfile);

router.put("/password", verifyJWT, changePassword);

export default router;
