import crypto from "crypto";

/*
 * WhatsApp Business Cloud API (Meta) client.
 *   WHATSAPP_TOKEN             permanent system-user access token
 *   WHATSAPP_PHONE_NUMBER_ID   sender phone number id
 *   WHATSAPP_VERIFY_TOKEN      any string; same value you type in Meta's webhook setup
 *   WHATSAPP_APP_SECRET        app secret, used to verify webhook signatures
 *   WHATSAPP_TEMPLATE_NAME     approved template with 2 quick-reply buttons (see README)
 *   WHATSAPP_TEMPLATE_LANG     template language code            (default en)
 *   WHATSAPP_DEFAULT_COUNTRY_CODE  e.g. 1 or 91, used when a number has no country code
 *   WHATSAPP_API_VERSION       default v21.0
 */
/*
 * Two providers are supported:
 *   techrush (default when TECHRUSH_API_KEY is set) - REST panel "official.techrush.in"
 *       TECHRUSH_API_KEY, TECHRUSH_API_URL (default https://official.techrush.in/api/v1),
 *       TECHRUSH_SENDER_PHONE (optional), WHATSAPP_WEBHOOK_SECRET (panel's HMAC secret)
 *       Only templates + plain text exist, so choices are sent as numbered text menus.
 *   meta - direct WhatsApp Cloud API (variables above)
 */
export const provider = () => process.env.WHATSAPP_PROVIDER || (process.env.TECHRUSH_API_KEY ? "techrush" : "meta");
const isTr = () => provider() === "techrush";
export const waConfigured = () =>
  isTr() ? !!process.env.TECHRUSH_API_KEY : !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

const trCall = async (path, body) => {
  const base = String(process.env.TECHRUSH_API_URL || "https://official.techrush.in/api/v1").replace(/\/+$/, "");
  const r = await fetch(`${base}/messages/${path}/`, {
    method: "POST",
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + process.env.TECHRUSH_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ ...(process.env.TECHRUSH_SENDER_PHONE ? { sender_phone: process.env.TECHRUSH_SENDER_PHONE } : {}), ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw Error(`WhatsApp panel ${r.status}: ${j.error || j.message || "request failed"}`.slice(0, 300));
  return String(j.wa_message_id || j.message_id || "");
};

/* Interactive messages become numbered text because the panel API has no buttons/lists. */
const numbered = (body, items, hint) =>
  `${body}\n\n${items.map((t, i) => `*${i + 1}.* ${t}`).join("\n")}\n\n${hint}`;

/*
 * "+91 98765-43210" -> "919876543210"; null when the country cannot be determined.
 * A number without "+" / "00" is only used if WHATSAPP_DEFAULT_COUNTRY_CODE is set or it is
 * long enough (11+ digits) to already contain a country code - we never guess, so a message
 * can't reach a stranger.
 */
export const normalizePhone = (raw) => {
  const s = String(raw || "").trim();
  let d = s.replace(/\D/g, "");
  if (!d) return null;
  if (s.startsWith("+")) { /* already international */ }
  else if (d.startsWith("00")) d = d.slice(2);
  else if (process.env.WHATSAPP_DEFAULT_COUNTRY_CODE && d.length <= 10) {
    d = String(process.env.WHATSAPP_DEFAULT_COUNTRY_CODE).replace(/\D/g, "") + d.replace(/^0+/, "");
  } else if (d.length < 11) return null;
  return d.length >= 8 && d.length <= 15 ? d : null;
};

const send = async (body) => {
  if (!waConfigured()) throw Error("WhatsApp is not configured");
  const r = await fetch(
    `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || "v21.0"}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: "Bearer " + process.env.WHATSAPP_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
    }
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(`WhatsApp API ${r.status}: ${j.error?.message || "request failed"}`.slice(0, 300));
  return j.messages?.[0]?.id || "";
};

export const sendText = (to, text) => isTr() ? trCall("send-text", { recipient_phone: to, text: text.slice(0, 4000) }) : send({ to, type: "text", text: { body: text.slice(0, 4000), preview_url: true } });

/* Business-initiated first message: must be an approved template. */
export const sendTemplate = (to, name, params, payloads = []) =>
  isTr()
    ? trCall("send-template", {
        recipient_phone: to, template_name: name,
        language: process.env.WHATSAPP_TEMPLATE_LANG || "en_US", variables: params.map(String),
      })
    : send({
    to,
    type: "template",
    template: {
      name,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
      components: [
        { type: "body", parameters: params.map((text) => ({ type: "text", text: String(text).slice(0, 200) })) },
        ...payloads.map((payload, index) => ({
          type: "button", sub_type: "quick_reply", index: String(index),
          parameters: [{ type: "payload", payload }],
        })),
      ],
    },
  });

/* Up to 3 reply buttons (title <= 20 chars). Free-form: only inside the 24h window. */
export const sendButtons = (to, body, buttons) =>
  isTr()
    ? sendText(to, numbered(body, buttons.map((b) => b.title), "Reply with the number of your choice."))
    : send({
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  });

/* List of up to 10 rows (title <= 24, description <= 72). */
export const sendList = (to, body, buttonText, rows, sectionTitle = "Available times") =>
  isTr()
    ? sendText(to, numbered(body, rows.map((r) => r.title), "Reply with the number of your preferred time."))
    : send({
    to,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: body.slice(0, 1024) },
      action: {
        button: buttonText.slice(0, 20),
        sections: [{
          title: sectionTitle.slice(0, 24),
          rows: rows.slice(0, 10).map((r) => ({ id: r.id, title: r.title.slice(0, 24), description: (r.description || "").slice(0, 72) })),
        }],
      },
    },
  });

/* X-Hub-Signature-256 check over the raw request body (Meta app secret, or the panel's webhook secret). */
export const verifySignature = (raw, header) => {
  const secret = isTr() ? process.env.WHATSAPP_WEBHOOK_SECRET : process.env.WHATSAPP_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production"; /* refuse unsigned webhooks in production */
  if (!raw || !header) return false;
  const hex = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const got = String(header).trim().replace(/^sha256=/i, "").toLowerCase();
  const a = Buffer.from(hex);
  const b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/* Flattens a webhook body into [{ id, from, kind, payload, text }]. */
export const parseInbound = (body) => {
  const out = [];
  /* Panel format: { event: "message_received", message: { id, from, type, text } } */
  if (body?.event) {
    const m = body.message;
    if (body.event === "message_received" && m) {
      const text = String(m.text?.body ?? m.text ?? m.button?.text ?? m.button_text ?? m.title ?? "").trim();
      const payload = String(m.payload ?? m.button?.payload ?? m.id_payload ?? "");
      out.push({ id: String(m.id ?? m.wa_message_id ?? ""), from: String(m.from || "").replace(/\D/g, ""), kind: m.type || "text", payload: payload.startsWith("mtg:") ? payload : "", text });
    }
    return out;
  }
  for (const entry of body?.entry || [])
    for (const change of entry.changes || [])
      for (const m of change.value?.messages || []) {
        let payload = "";
        let text = "";
        if (m.type === "interactive") {
          payload = m.interactive?.button_reply?.id || m.interactive?.list_reply?.id || "";
          text = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || "";
        } else if (m.type === "button") {
          payload = m.button?.payload || "";
          text = m.button?.text || "";
        } else if (m.type === "text") text = m.text?.body || "";
        out.push({ id: m.id, from: m.from, kind: m.type, payload, text: String(text).trim() });
      }
  return out;
};
