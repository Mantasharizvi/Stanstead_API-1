import { fail } from "./apiError.js";
import { isPlainObject } from "./helper.js";

const FUNDS = ["fundsTable", "fundsExtraMember", "fundsEffective", "fswPassMark", "referenceCrs"];

/* Rule parameters that may be edited per service. Anything else is rejected. */
export const ALLOWED_PARAMS = {
  "/express-entry": FUNDS,
  "/permanentResidencyCanada": FUNDS,
  "/temporary-to-permanent-residence": FUNDS,
  "/studypermit-si": ["livingCost", "livingEffective", "quebecLivingCost"],
  "/family-sponsorship": ["pgpOpen", "pgpNote"],
  "/refugee-claims-appeals": ["oneYearRuleFrom", "irregularDays", "radNoticeDays"],
};

/* Every change-log row must cite an official source. */
export const validateChangeLog = (changeLog) => {
  if (changeLog === undefined || changeLog === null) return;
  if (!Array.isArray(changeLog)) throw fail(422, "changeLog must be an array");
  for (const row of changeLog) {
    if (!isPlainObject(row) || !String(row.sourceUrl || "").trim()) {
      throw fail(422, "Source URL required");
    }
  }
};

export const validateServicesShape = (services) => {
  if (services === undefined || services === null) return;
  if (!isPlainObject(services)) throw fail(422, "services must be an object");
  for (const [service, value] of Object.entries(services)) {
    if (!isPlainObject(value)) throw fail(422, `Invalid rules for ${service}`);
    if (value.params !== undefined && !isPlainObject(value.params)) {
      throw fail(422, `params for ${service} must be an object`);
    }
  }
};

/* Body of POST (create) and PUT (update) of a draft version. */
export const pickDraftFields = (body, { requireVersion }) => {
  const b = isPlainObject(body) ? body : {};
  const out = {};
  if (b.version !== undefined || requireVersion) {
    const version = String(b.version ?? "").trim();
    if (!version) throw fail(422, "Version is required");
    out.version = version;
  }
  if (b.effectiveDate !== undefined) out.effectiveDate = b.effectiveDate;
  if (b.services !== undefined) out.services = b.services;
  if (b.changeLog !== undefined) out.changeLog = b.changeLog === null ? [] : b.changeLog;
  validateChangeLog(out.changeLog);
  validateServicesShape(out.services);
  return out;
};

/* Full validation, run right before a version becomes the live rule set. */
export const validatePublishable = (v) => {
  const date = v.effectiveDate || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date))) {
    throw fail(422, "Invalid effective date");
  }
  validateServicesShape(v.services || {});
  for (const [service, s] of Object.entries(v.services || {})) {
    for (const [key, value] of Object.entries(s.params || {})) {
      if (!ALLOWED_PARAMS[service]?.includes(key)) {
        throw fail(422, "Unrecognized rule parameter " + key);
      }
      if (
        key === "fundsTable" &&
        (!Array.isArray(value) ||
          value.length !== 7 ||
          value.some((n) => typeof n !== "number" || !(n > 0)))
      ) {
        throw fail(422, "Invalid fundsTable");
      }
      if (typeof value === "number" && !(value > 0)) {
        throw fail(422, "Invalid numeric rule");
      }
    }
  }
};

/* True when `candidate` is a strictly newer version string than `current`. */
export const isNewerVersion = (candidate, current) =>
  String(candidate).localeCompare(String(current), undefined, { numeric: true }) > 0;
