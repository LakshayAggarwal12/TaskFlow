// Pure helpers for diagnosing email problems — no network, no logging.
// They exist because the most common failure ("it just doesn't send") used to
// be silent: a missing variable was only logged at debug level, and a blocked
// port made nodemailer wait two minutes before saying anything.

const REQUIRED_VARS = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"];

// Names only — values (especially SMTP_PASS) are never returned or logged.
const getMissingConfig = (env = process.env) => REQUIRED_VARS.filter((name) => !String(env[name] || "").trim());

const maskEmail = (value = "") => {
  const [local, domain] = String(value).split("@");
  if (!domain) return local ? `${local.slice(0, 2)}***` : "";
  return `${local.slice(0, 2)}***@${domain}`;
};

const describeConfig = (env = process.env) => {
  const missing = getMissingConfig(env);
  return {
    configured: missing.length === 0,
    missing,
    host: env.SMTP_HOST || null,
    port: Number(env.SMTP_PORT) || 587,
    user: maskEmail(env.SMTP_USER),
    from: env.EMAIL_FROM || null,
  };
};

const RENDER_NOTE =
  "If this server runs on Render's free tier, outbound SMTP ports 25, 465 and 587 are blocked (since 26 Sep 2025). " +
  "Use a provider that offers port 2525 (e.g. Brevo, set SMTP_PORT=2525) or upgrade the instance. " +
  "Running locally? Check a VPN, firewall or antivirus that may block outbound mail.";

// Turns a nodemailer error into { kind, hint } with a plain-English next step.
const classifyMailError = (error) => {
  const code = String(error?.code || "");
  const response = Number(error?.responseCode) || 0;
  const text = String(error?.message || "").toLowerCase();

  if (code === "EAUTH" || response === 535 || response === 534 || /invalid login|username and password not accepted|authentication/.test(text)) {
    return {
      kind: "auth",
      hint: "The SMTP server rejected the login. For Gmail you must use a 16-character App Password (requires 2-Step Verification), not your normal password. For Brevo use the SMTP key, not the API key. Re-check SMTP_USER and SMTP_PASS for stray spaces or quotes.",
    };
  }
  // nodemailer wraps low-level network failures: a refused connection arrives as
  // code "ESOCKET" with "ECONNREFUSED" only in the message, and DNS failures as
  // code "EDNS". So the message text has to be checked as well as the code.
  if (["ENOTFOUND", "EAI_AGAIN", "EDNS"].includes(code) || /enotfound|eai_again|getaddrinfo/.test(text)) {
    return { kind: "dns", hint: "SMTP_HOST could not be resolved. Check the spelling (e.g. smtp.gmail.com) and that the server has internet access." };
  }
  if (code === "ECONNREFUSED" || /econnrefused/.test(text)) {
    return { kind: "refused", hint: `The connection was refused. Check SMTP_PORT (587 or 2525 for STARTTLS, 465 for SSL). ${RENDER_NOTE}` };
  }
  if (code === "ETIMEDOUT" || /timeout|timed out|greeting never received/.test(text)) {
    return { kind: "timeout", hint: `Could not reach the SMTP server in time. ${RENDER_NOTE}` };
  }
  if (code === "ECONNRESET" || /econnreset|socket hang up|closed unexpectedly|connection closed/.test(text)) {
    return {
      kind: "reset",
      hint: "The connection was dropped by the other side. This usually means the wrong port/TLS mode (465 = SSL, 587 / 2525 = STARTTLS) or a firewall interfering.",
    };
  }
  if (/wrong version number|ssl routines|tls|certificate/.test(text)) {
    return { kind: "tls", hint: "TLS mismatch. Use port 465 for SSL, or 587 / 2525 for STARTTLS (the app picks the mode from the port number)." };
  }
  if (code === "EENVELOPE" || [550, 551, 553, 554].includes(response)) {
    return { kind: "rejected", hint: "The server rejected the sender or recipient. EMAIL_FROM must be an address you're allowed to send from (for Gmail: the same account as SMTP_USER; for Brevo/Resend: a verified sender)." };
  }
  return { kind: "unknown", hint: "Unexpected SMTP error. See the message for details." };
};

module.exports = { REQUIRED_VARS, getMissingConfig, maskEmail, describeConfig, classifyMailError, RENDER_NOTE };