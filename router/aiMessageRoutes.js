import { Router } from "express";
import { listAiMessages, reviewAiMessage } from "../controllers/aiMessageController.js";

const router = Router();

router.get("/", listAiMessages);
router.patch("/:assessmentId/:messageId", reviewAiMessage);

export default router;
