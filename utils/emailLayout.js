/*
 * Shared, email-client-safe layout (tables + inline styles, 600px, works in Gmail / Outlook / Apple Mail / mobile).
 * No disclaimer text is added here by design.
 */
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const C = { navy: "#0F1C4D", pink: "#F2D3D8", ink: "#1F2937", muted: "#6B7280", line: "#E5E8EF", bg: "#EEF1F6", soft: "#F7F8FB", green: "#1F7A4D", meet: "#1A73E8", wa: "#128C7E", gray: "#6B7280" };
/* Logo: EMAIL_LOGO_URL (public https image, best deliverability) or the bundled assets/logo.png sent inline (cid). */
export const LOGO_CID = "stanstead-logo";
export const logoSrc = () => process.env.EMAIL_LOGO_URL || `cid:${LOGO_CID}`;
const FONT = "font-family:Segoe UI,Helvetica,Arial,sans-serif;";

export const h1 = (t) => `<h1 style="${FONT}margin:0 0 12px;font-size:24px;line-height:1.3;color:${C.navy};font-weight:700">${t}</h1>`;
export const h2 = (t) => `<h2 style="${FONT}margin:28px 0 8px;font-size:18px;line-height:1.35;color:${C.navy};font-weight:700">${t}</h2>`;
export const p = (t, o = {}) => `<p style="${FONT}margin:0 0 14px;font-size:${o.size || 15}px;line-height:1.6;color:${o.color || C.ink}">${t}</p>`;
export const divider = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${C.line};font-size:0;line-height:0;height:1px;padding:0">&nbsp;</td></tr></table>`;
export const spacer = (h = 16) => `<div style="height:${h}px;line-height:${h}px;font-size:0">&nbsp;</div>`;

/* Bulletproof button (a coloured table cell, so it renders in Outlook too). */
export const button = (href, label, { bg = C.navy, color = "#ffffff", small = false, block = false } = {}) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;${block ? "width:100%;" : ""}margin:${small ? "2px 4px 2px 0" : "4px 8px 4px 0"}"><tr>` +
  `<td align="center" bgcolor="${bg}" style="border-radius:6px;background:${bg}">` +
  `<a href="${esc(href)}" target="_blank" style="${FONT}display:inline-block;padding:${small ? "9px 14px" : "13px 26px"};font-size:${small ? 13 : 15}px;font-weight:700;color:${color};text-decoration:none;border-radius:6px">${esc(label)}</a>` +
  `</td></tr></table>`;

/* Label / value summary card. rows: [[label, htmlValue], ...] */
export const card = (rows) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.soft};border:1px solid ${C.line};border-radius:8px;margin:6px 0 18px"><tr><td style="padding:6px 18px">` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
  rows.map(([k, v], i) =>
    `<tr><td style="${FONT}padding:11px 12px 11px 0;font-size:13px;color:${C.muted};width:110px;vertical-align:top;${i ? `border-top:1px solid ${C.line}` : ""}">${k}</td>` +
    `<td style="${FONT}padding:11px 0;font-size:15px;color:${C.ink};font-weight:600;vertical-align:top;${i ? `border-top:1px solid ${C.line}` : ""}">${v}</td></tr>`).join("") +
  `</table></td></tr></table>`;

const contactFooter = (c = {}) => {
  const site = process.env.SITE_URL ? String(process.env.SITE_URL).replace(/\/+$/, "") : "";
  const lines = [
    c.phone && `📞 ${esc(c.phone)}`,
    c.whatsappUrl && `💬 <a href="${esc(c.whatsappUrl)}" style="color:${C.navy};text-decoration:none">Chat on WhatsApp</a>`,
    c.email && `✉️ <a href="mailto:${esc(c.email)}" style="color:${C.navy};text-decoration:none">${esc(c.email)}</a>`,
    site && `🌐 <a href="${esc(site)}" style="color:${C.navy};text-decoration:none">${esc(site.replace(/^https?:\/\//, ""))}</a>`,
  ].filter(Boolean);
  return lines.length ? `<p style="${FONT}margin:0 0 10px;font-size:13px;line-height:1.9;color:${C.ink}">${lines.join("<br>")}</p>` : "";
};

/* Full HTML document. */
export const shell = ({ preheader = "", body, contact }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Stanstead Immigration Services</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};font-size:1px;line-height:1px">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:#ffffff;padding:16px 32px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="left" valign="middle"><a href="${esc(process.env.SITE_URL || "#")}" target="_blank"><img src="${esc(logoSrc())}" alt="Stanstead Immigration" height="88" style="display:block;border:0;height:88px;width:auto"></a></td>
<td align="right" valign="middle" style="${FONT}font-size:12px;line-height:1.6;color:${C.muted}">${process.env.SITE_URL ? esc(String(process.env.SITE_URL).replace(/^https?:\/\//, "").replace(/\/+$/, "")) : ""}<br><span style="color:${C.navy};font-weight:700;letter-spacing:.5px">Canadian Immigration Services</span></td>
</tr></table></td></tr>
<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="72%" style="height:5px;line-height:5px;font-size:0;background:${C.navy}">&nbsp;</td><td style="height:5px;line-height:5px;font-size:0;background:${C.pink}">&nbsp;</td></tr></table></td></tr>
<tr><td style="padding:32px 32px 20px">${body}</td></tr>
<tr><td style="background:${C.soft};border-top:1px solid ${C.line};padding:22px 32px 16px">
<p style="${FONT}margin:0 0 8px;font-size:13px;font-weight:700;color:${C.navy}">Stanstead Immigration Services</p>${contactFooter(contact)}
</td></tr></table>
<p style="${FONT}margin:16px 0 0;font-size:12px;line-height:1.5;color:${C.muted};max-width:560px">You are receiving this email because you submitted a request on our website.</p>
</td></tr></table></body></html>`;
