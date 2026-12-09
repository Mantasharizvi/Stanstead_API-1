import { verifySignature, parseInbound } from "../utils/whatsapp.js";
import { handleInbound } from "../utils/meetingFlow.js";

/* Meta retries deliveries; remember recent message ids so a reply is never handled twice. */
const seen = new Map();
const remember = (id) => {
  if (!id || seen.has(id)) return false;
  seen.set(id, Date.now());
  if (seen.size > 2000) for (const k of [...seen.keys()].slice(0, 500)) seen.delete(k);
  return true;
};

// GET /api/webhooks/whatsapp  – Meta's one-time verification handshake
export const verifyWebhook = (req, res) => {
  const ok =
    req.query["hub.mode"] === "subscribe" &&
    process.env.WHATSAPP_VERIFY_TOKEN &&
    req.query["hub.verify_token"] === process.env.WHATSAPP_VERIFY_TOKEN;
  return ok ? res.status(200).send(String(req.query["hub.challenge"] || "")) : res.sendStatus(403);
};

// POST /api/webhooks/whatsapp  – incoming replies (button taps, list picks, typed text)
export const receiveWebhook = (req, res) => {
  if (!verifySignature(req.rawBody, req.get("x-hub-signature-256"))) return res.sendStatus(401);
  res.sendStatus(200); /* acknowledge immediately; Meta expects a fast 200 */
  setImmediate(async () => {
    for (const msg of parseInbound(req.body)) {
      if (!remember(msg.id)) continue;
      try {
        await handleInbound(msg);
      } catch (e) {
        console.error("[whatsapp] inbound handling failed:", e.message);
      }
    }
  });
};
