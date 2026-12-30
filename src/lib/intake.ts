/**
 * Website → CRM enquiry intake.
 *
 * When NEXT_PUBLIC_CRM_ENDPOINT is set at build time, every enquiry form
 * ALSO posts the lead to the Davis Operations CRM's public endpoint
 * (`/api/public/leads`) — fire-and-forget. The WhatsApp flow the site is
 * built around is untouched: WhatsApp still opens, and if the POST fails
 * (or the env var is unset) the visitor experience is exactly what it has
 * always been.
 *
 * Contract (CRM `app/api/public/leads/route.js`):
 *   name        string, required, ≤ 80 chars
 *   phone       string, required, 10–13 digits (country code optional)
 *   destination string, ≤ 80 chars
 *   trip_type   one of Group|Family|Honeymoon|Pilgrimage|Corporate|Solo|Custom
 *   travel_date YYYY-MM-DD or empty
 *   adults      1–60 (server default 2), children 0–60 (server default 0)
 *   budget      string, ≤ 80 chars
 *   notes       string, ≤ 1000 chars
 *   website     HONEYPOT — hidden field, must stay empty; filled = bot,
 *               silently dropped server-side.
 *
 * This module never throws and never blocks: sendIntake() is synchronous,
 * starts the fetch, and returns immediately.
 */

const RAW_ENDPOINT = process.env.NEXT_PUBLIC_CRM_ENDPOINT ?? "";

/** Normalised endpoint: accepts a bare origin, a base URL with a trailing
 *  slash, or a full /api/public/leads URL. Empty string = intake off. */
function endpointUrl(): string {
  const base = RAW_ENDPOINT.trim().replace(/\/+$/, "");
  if (!base) return "";
  return base.endsWith("/api/public/leads") ? base : `${base}/api/public/leads`;
}

/** Build-time constant — true only when NEXT_PUBLIC_CRM_ENDPOINT is set. */
export function intakeEnabled(): boolean {
  return endpointUrl() !== "";
}

export interface IntakePayload {
  name: string;
  phone: string;
  destination?: string;
  trip_type?: string;
  travel_date?: string;
  adults?: number;
  budget?: string;
  notes?: string;
  /** Honeypot value — pass the hidden field's state. */
  website?: string;
}

export type IntakeResult = "sent" | "off" | "failed";

/**
 * Fire-and-forget POST. Call it inside the submit handler (same tick as
 * window.open — no await). Returns the outcome so analytics can record it;
 * the outcome never changes what the visitor sees.
 */
export function sendIntake(payload: IntakePayload): IntakeResult {
  const url = endpointUrl();
  if (!url) return "off";
  try {
    fetch(url, {
      method: "POST",
      mode: "cors",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
    return "sent";
  } catch {
    return "failed";
  }
}

/* ------------------------------------------------------------------ */
/* Field mapping helpers — site form vocabulary → CRM vocabulary.      */
/* Only exact, unambiguous values are mapped; anything else is omitted */
/* and rides in notes, so the CRM never receives a guess.              */
/* ------------------------------------------------------------------ */

/** Group size → exact traveller count. Only sizes that pin down a number. */
export function adultsFromGroupSize(group: string): number | undefined {
  if (group === "Solo") return 1;
  if (group === "Couple / 2") return 2;
  return undefined;
}

/** Group size → CRM trip type. Ambiguous sizes (couple could be honeymoon
 *  or family) map to "" so the owner qualifies them in the CRM. */
export function tripTypeFromGroupSize(group: string): string {
  if (group === "Solo") return "Solo";
  if (group === "Family (3–5)") return "Family";
  if (group === "Group (6–15)" || group === "Large group (15+)") return "Group";
  return "";
}

/** Traveller type (customize form) → CRM trip type. */
export function tripTypeFromTravelerType(t: string): string {
  if (t === "Family") return "Family";
  if (t === "Honeymoon / Couple") return "Honeymoon";
  if (t === "Friends & Group") return "Group";
  if (t === "Pilgrimage") return "Pilgrimage";
  if (t === "Solo") return "Solo";
  return "";
}

/** `<input type="month">` yields "YYYY-MM"; the CRM date field wants a real
 *  calendar date. First of the month — the human-readable month is also kept
 *  in notes so nothing is lost or over-specified. Free-text months ("June
 *  2026", "flexible") return "" and live in notes only. */
export function monthToTravelDate(month: string): string {
  return /^\d{4}-\d{2}$/.test(month.trim()) ? `${month.trim()}-01` : "";
}

/** CRM hard caps — truncate client-side so a long note can never make the
 *  server reject an otherwise good lead (WhatsApp still gets the full text). */
export function capForCrm(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}
