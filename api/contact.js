// POST /api/contact — sends the message through Resend (https://resend.com).
import { validate } from "../lib/validate.js";

const WINDOW = 10 * 60 * 1000, LIMIT = 5;
const hits = new Map(); // best-effort: per warm instance

export function limited(ip, now = Date.now()) {
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW);
  if (recent.length >= LIMIT) return true;
  hits.set(ip, [...recent, now]);
  if (hits.size > 5000) hits.clear();
  return false;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const fail = (status, error) => res.status(status).json({ error });
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return fail(405, "Method not allowed."); }
  if (!String(req.headers["content-type"]).includes("application/json")) return fail(415, "Send JSON.");
  const origin = req.headers.origin;
  if (origin && URL.parse(origin)?.host !== req.headers.host) return fail(403, "Request blocked.");

  let body;
  try { body = typeof req.body === "string" ? JSON.parse(req.body) : req.body; } catch { return fail(400, "Invalid request."); }
  if (!body || typeof body !== "object") return fail(400, "Invalid request.");

  // Bots fill hidden fields. Pretend success so they learn nothing.
  if (body.company) return res.status(200).json({ ok: true });
  if (!(body.elapsed >= 3000)) return fail(400, "That was very quick. Please wait a moment and send again.");
  if (Object.keys(validate(body)).length) return fail(422, "Please check the highlighted fields.");

  const { RESEND_API_KEY: key, CONTACT_TO_EMAIL: to, CONTACT_FROM_EMAIL: from = "Portfolio <onboarding@resend.dev>" } = process.env;
  if (!key || !to) return fail(503, "The contact form is not connected to email yet.");

  const ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (limited(ip)) return fail(429, "Too many messages. Please try again in a few minutes.");

  const line = (s) => s.replace(/[\r\n]+/g, " ").trim();
  try {
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], reply_to: body.email.trim(), subject: `[Portfolio] ${line(body.subject)}`, text: `From: ${line(body.name)} <${body.email.trim()}>\n\n${body.message.trim()}` }),
    });
    if (!sent.ok) { console.error("resend:", sent.status, await sent.text()); return fail(502, "The email service rejected the message."); }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("resend:", e.message);
    return fail(502, "The email service could not be reached.");
  }
}
