import { esc } from "./emailLayout.js";

/*
 * Booking page (opened from the "Book a Meeting" mail). Server sends the free slots as UTC instants;
 * the browser shows them in the timezone the client picks, so no timezone maths is needed on the server.
 */

/* Runs in the browser. Plain ES5-style code, no template literals (it is embedded via toString()). */
function bookingClient() {
  var D = JSON.parse(document.getElementById("bk-data").textContent);
  var $ = function (id) { return document.getElementById(id); };
  var FALLBACK = ["UTC", "Africa/Cairo", "Africa/Lagos", "Africa/Johannesburg", "Africa/Nairobi", "America/New_York", "America/Toronto", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Vancouver", "America/Sao_Paulo", "America/Mexico_City", "Asia/Dubai", "Asia/Karachi", "Asia/Kolkata", "Asia/Dhaka", "Asia/Kathmandu", "Asia/Colombo", "Asia/Bangkok", "Asia/Singapore", "Asia/Manila", "Asia/Shanghai", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Istanbul", "Pacific/Auckland"];
  function ok(z) { try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return true; } catch (e) { return false; } }
  var zones;
  try { zones = Intl.supportedValuesOf("timeZone").slice(); } catch (e) { zones = FALLBACK.slice(); }
  /* Browsers still report some old names (Chrome: Asia/Calcutta); show the current ones people search for. */
  var ALIAS = { "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Saigon": "Asia/Ho_Chi_Minh", "Asia/Rangoon": "Asia/Yangon", "Asia/Dacca": "Asia/Dhaka", "Europe/Kiev": "Europe/Kyiv" };
  function canon(z) { return ALIAS[z] && ok(ALIAS[z]) ? ALIAS[z] : z; }
  zones = zones.map(canon).filter(function (z, i, arr) { return arr.indexOf(z) === i; });
  if (zones.indexOf("UTC") < 0) zones.unshift("UTC");
  var tz = D.defaultTz;
  try { var b = Intl.DateTimeFormat().resolvedOptions().timeZone; if (b && ok(b)) tz = b; } catch (e) {}
  tz = canon(tz);
  if (!ok(tz)) tz = "UTC";
  if (zones.indexOf(tz) < 0) zones.push(tz);

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function parts(ms, z) {
    var o = {};
    new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  function offsetMin(z, ms) {
    var p = parts(ms, z);
    return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60000);
  }
  function zoneLabel(z) {
    var o = offsetMin(z, Date.now());
    var sign = o < 0 ? "-" : "+";
    o = Math.abs(o);
    return z.replace(/_/g, " ") + " (GMT" + sign + pad(Math.floor(o / 60)) + ":" + pad(o % 60) + ")";
  }
  function dayKey(ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(ms)); }
  function dayLabel(ms) { return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric" }).format(new Date(ms)); }
  function dayLong(ms) { return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(ms)); }
  function timeLabel(ms) { return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(ms)).toLowerCase(); }
  function hour(ms) { return +parts(ms, tz).hour % 24; }

  var selDay = null, selTs = null;
  var elDate = $("bk-date"), elTimes = $("bk-times"), elSum = $("bk-sum"), elBtn = $("bk-submit");
  var elTzBtn = $("bk-tz-btn"), elTzPanel = $("bk-tz-panel"), elTzSearch = $("bk-tz-search"), elTzList = $("bk-tz-list");

  function days() {
    var map = {}, order = [];
    D.slots.forEach(function (s) {
      var k = dayKey(s * 1000);
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(s);
    });
    return { map: map, order: order };
  }

  function render() {
    var d = days();
    if (selTs !== null) selDay = dayKey(selTs * 1000);
    if (!selDay || !d.map[selDay]) selDay = d.order[0] || null;
    elTzBtn.textContent = zoneLabel(tz);
    elDate.innerHTML = "";
    d.order.forEach(function (k) {
      var o = document.createElement("option");
      o.value = k; o.textContent = dayLabel(d.map[k][0] * 1000);
      if (k === selDay) o.selected = true;
      elDate.appendChild(o);
    });
    elTimes.innerHTML = "";
    if (!selDay) { elTimes.innerHTML = '<p class="bk-empty">No free times are available right now. Please check back soon.</p>'; update(); return; }
    var groups = [["Morning", 0, 12], ["Afternoon", 12, 17], ["Evening", 17, 24]];
    groups.forEach(function (g) {
      var list = d.map[selDay].filter(function (s) { var h = hour(s * 1000); return h >= g[1] && h < g[2]; });
      if (!list.length) return;
      var wrap = document.createElement("div");
      wrap.className = "bk-group";
      wrap.innerHTML = '<div class="bk-gt"><span>' + g[0] + "</span></div>";
      var grid = document.createElement("div");
      grid.className = "bk-grid";
      list.forEach(function (s) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "bk-slot" + (s === selTs ? " on" : "");
        b.textContent = timeLabel(s * 1000);
        b.onclick = function () { selTs = s; render(); };
        grid.appendChild(b);
      });
      wrap.appendChild(grid);
      elTimes.appendChild(wrap);
    });
    update();
  }

  function update() {
    elBtn.disabled = selTs === null;
    $("bk-ts").value = selTs === null ? "" : selTs;
    $("bk-tz").value = tz;
    elSum.textContent = selTs === null ? "Select a date and a time to continue." : dayLong(selTs * 1000) + " at " + timeLabel(selTs * 1000) + " (" + tz.replace(/_/g, " ") + ")";
  }

  elDate.onchange = function () { selDay = elDate.value; selTs = null; render(); };

  function drawZones(q) {
    q = (q || "").toLowerCase();
    elTzList.innerHTML = "";
    var n = 0;
    for (var i = 0; i < zones.length && n < 400; i++) {
      var lbl = zoneLabel(zones[i]);
      if (q && lbl.toLowerCase().indexOf(q) < 0 && zones[i].toLowerCase().indexOf(q) < 0) continue;
      var li = document.createElement("li");
      li.textContent = lbl; li.setAttribute("role", "option");
      if (zones[i] === tz) li.className = "on";
      (function (z) { li.onclick = function () { tz = z; closeZones(); render(); }; })(zones[i]);
      elTzList.appendChild(li); n++;
    }
    if (!n) elTzList.innerHTML = '<li class="none">No timezone found</li>';
  }
  function openZones() { elTzPanel.hidden = false; elTzSearch.value = ""; drawZones(""); elTzSearch.focus(); var on = elTzList.querySelector(".on"); if (on && on.scrollIntoView) on.scrollIntoView({ block: "center" }); }
  function closeZones() { elTzPanel.hidden = true; }
  elTzBtn.onclick = function (e) { e.stopPropagation(); if (elTzPanel.hidden) openZones(); else closeZones(); };
  elTzSearch.oninput = function () { drawZones(elTzSearch.value); };
  elTzPanel.onclick = function (e) { e.stopPropagation(); };
  document.addEventListener("click", closeZones);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeZones(); });

  render();
}

const css = `
.bk h1{margin:0 0 6px;font-size:28px}.bk .sub{color:#6B7280;margin:0 0 22px}
.bk-row{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:14px}
@media(max-width:720px){.bk-row{grid-template-columns:1fr}}
.bk-card{border:1px solid #E5E8EF;border-radius:8px;background:#fff;display:flex;align-items:stretch;min-height:64px;position:relative}
.bk-ic{width:54px;background:#F7F8FB;border-right:1px solid #E5E8EF;display:flex;align-items:center;justify-content:center;font-size:20px;border-radius:8px 0 0 8px}
.bk-tx{padding:10px 14px;flex:1;display:flex;flex-direction:column;justify-content:center;min-width:0}.bk-tx b{font-size:15px;color:#0F1C4D}.bk-tx small{color:#6B7280;font-size:12px}
.bk select{border:0;background:transparent;font:inherit;font-size:15px;font-weight:700;color:#0F1C4D;width:100%;padding:0;cursor:pointer}
.bk-tzb{border:0;background:transparent;font:inherit;font-size:14px;font-weight:700;color:#0F1C4D;text-align:left;cursor:pointer;padding:0;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-panel{position:absolute;left:-1px;top:calc(100% + 6px);z-index:20;width:min(420px,92vw);background:#fff;border:1px solid #D5D9E3;border-radius:8px;box-shadow:0 8px 28px rgba(15,28,77,.18)}
.bk-panel[hidden]{display:none}.bk-panel input{width:100%;border:0;border-bottom:1px solid #E5E8EF;padding:12px 14px;font:inherit;font-size:14px;outline:0;border-radius:8px 8px 0 0}
.bk-panel ul{list-style:none;margin:0;padding:0;max-height:260px;overflow:auto}.bk-panel li{padding:10px 14px;font-size:14px;cursor:pointer;color:#374151}.bk-panel li:hover{background:#F3F4F6}.bk-panel li.on{background:#EEF2FF;font-weight:700;color:#0F1C4D}.bk-panel li.none{color:#9CA3AF;cursor:default}
.bk-times{border:1px solid #E5E8EF;border-radius:8px;padding:16px 18px;min-height:150px}
.bk-gt{display:flex;align-items:center;gap:12px;color:#6B7280;font-size:13px;margin:6px 0 10px}.bk-gt:before,.bk-gt:after{content:"";flex:1;border-top:1px solid #E5E8EF}
.bk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px;margin-bottom:12px}
.bk-slot{border:1px solid #2BB59A;background:#fff;color:#4B5563;border-radius:4px;padding:9px 6px;font:inherit;font-size:13px;cursor:pointer}.bk-slot:hover{background:#ECFBF7}.bk-slot.on{background:#0F1C4D;border-color:#0F1C4D;color:#fff;font-weight:700}
.bk-span{grid-column:span 2}@media(max-width:720px){.bk-span{grid-column:auto}}
.bk-empty{color:#6B7280;text-align:center;margin:40px 0}
.bk-foot{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:18px}.bk-sum{font-size:14px;color:#374151;flex:1;min-width:220px}
.bk-go{border:0;border-radius:6px;background:#D62828;color:#fff;font:inherit;font-size:16px;font-weight:700;padding:14px 34px;cursor:pointer}.bk-go:disabled{background:#C9CDD6;cursor:not-allowed}
.bk-note{background:#FFF7E6;border:1px solid #F5D78E;border-radius:8px;padding:10px 14px;font-size:14px;margin:0 0 16px}
`;

/* Inner HTML of the booking page. `slots` = UTC epoch seconds. */
export const bookingHtml = ({ postPath, slots, defaultTz, minutes, notice = "", name = "" }) => {
  const data = JSON.stringify({ slots, defaultTz }).replace(/</g, "\\u003c");
  return `<style>${css}</style><div class="bk">
<h1>Welcome${name ? ", " + esc(name.split(/\s+/)[0]) : ""}!</h1>
<p class="sub">Book your free consultation in a few simple steps: pick your date and time, and confirm. Your Google Meet link arrives by email straight away.</p>
${notice ? `<p class="bk-note">${esc(notice)}</p>` : ""}
<div class="bk-row">
  <div class="bk-card"><div class="bk-ic">💼</div><div class="bk-tx"><b>Free Consultation</b><small>( ${esc(minutes)} mins · Google Meet )</small></div></div>
  <div class="bk-card"><div class="bk-ic">👥</div><div class="bk-tx"><b>Stanstead Immigration Services</b></div></div>
  <div class="bk-card"><div class="bk-ic">📅</div><div class="bk-tx"><select id="bk-date" aria-label="Date"></select></div></div>
</div>
<div class="bk-row">
  <div class="bk-card"><div class="bk-ic">🌐</div><div class="bk-tx"><button type="button" class="bk-tzb" id="bk-tz-btn" aria-label="Time zone"></button></div>
    <div class="bk-panel" id="bk-tz-panel" hidden><input id="bk-tz-search" type="text" placeholder="Time zone" autocomplete="off"><ul id="bk-tz-list" role="listbox"></ul></div></div>
  <div class="bk-span"><div class="bk-times" id="bk-times"></div></div>
</div>
<form method="post" action="${esc(postPath)}" class="bk-foot">
  <input type="hidden" name="ts" id="bk-ts"><input type="hidden" name="tz" id="bk-tz">
  <div class="bk-sum" id="bk-sum"></div>
  <button class="bk-go" id="bk-submit" disabled>Book Appointment</button>
</form>
<noscript><p class="bk-note">Please enable JavaScript to choose a time.</p></noscript>
<script type="application/json" id="bk-data">${data}</script>
<script>(${bookingClient.toString()})();</script>
</div>`;
};
