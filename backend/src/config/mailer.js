const nodemailer = require("nodemailer");
const logger = require("./logger");
const { getMissingConfig, classifyMailError } = require("../utils/mailDiagnostics");

// Provider-agnostic: plain SMTP, so this works with Gmail (app password),
// Brevo, Resend (smtp.resend.com), Mailtrap, etc. — swap providers by
// changing env vars, no code change.
const isMailerConfigured = () => getMissingConfig().length === 0;

// nodemailer's defaults are 2 minutes to connect, 30 s for the greeting and
// 10 MINUTES of socket inactivity. On a host that silently drops SMTP traffic
// (e.g. Render's free tier) that means a failure is reported — if ever — two
// minutes later. Short limits make a blocked port fail fast and visibly.
const CONNECTION_TIMEOUT_MS = 10_000;
const GREETING_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 20_000;

let transporter = null;
const getTransporter = () => {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // 465 = implicit TLS, 587 / 2525 / 25 = STARTTLS
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: GREETING_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
  return transporter;
};

// Resolves { sent: true } on success, { sent: false, skipped } when email
// isn't configured (never an error — email is optional), and THROWS on a
// real delivery failure so callers can decide whether to surface it.
const sendEmail = async ({ to, subject, text, html }) => {
  if (!isMailerConfigured()) {
    logger.debug("Email skipped — SMTP is not configured", { to, subject });
    return { sent: false, skipped: "not_configured" };
  }
  const info = await getTransporter().sendMail({ from: process.env.EMAIL_FROM, to, subject, text, html });
  logger.info("Email sent", { to, subject, messageId: info.messageId });
  return { sent: true, messageId: info.messageId };
};

// Opens a real connection and authenticates, without sending anything.
// Resolves { ok: true } or { ok: false, kind, hint, message }.
const verifyMailer = async () => {
  if (!isMailerConfigured()) {
    return { ok: false, kind: "not_configured", hint: `Missing: ${getMissingConfig().join(", ")}`, message: "SMTP is not configured" };
  }
  try {
    await getTransporter().verify();
    return { ok: true };
  } catch (error) {
    return { ok: false, ...classifyMailError(error), message: error.message };
  }
};

// Test hook — lets tests/scripts rebuild the transport after changing env.
const resetTransporter = () => {
  transporter = null;
};

module.exports = { sendEmail, isMailerConfigured, verifyMailer, resetTransporter };