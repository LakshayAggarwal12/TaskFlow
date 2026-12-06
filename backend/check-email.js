// Standalone email diagnostic. Run from the backend folder:
//
//     node check-email.js                       -> checks config + SMTP login
//     node check-email.js you@example.com       -> also sends a real test email
//
// It does not touch your app, routes or database. It tells you exactly which
// step fails and what to do about it. Passwords are never printed.

require("dotenv").config();
const nodemailer = require("nodemailer");
const { describeConfig, classifyMailError, REQUIRED_VARS } = require("./src/utils/mailDiagnostics");

const ok = (m) => console.log(`  \u2713 ${m}`);
const bad = (m) => console.log(`  \u2717 ${m}`);
const step = (m) => console.log(`\n${m}`);

(async () => {
  const to = process.argv[2];
  const cfg = describeConfig();

  step("1. Environment variables");
  for (const name of REQUIRED_VARS) (cfg.missing.includes(name) ? bad : ok)(`${name} ${cfg.missing.includes(name) ? "is MISSING or empty" : "is set"}`);
  if (!cfg.configured) {
    console.log("\nResult: email is DISABLED because of the missing variable(s) above.");
    console.log("Fix: add them to backend/.env (locally) or to your host's environment settings (e.g. Render -> Environment), then restart.");
    process.exit(1);
  }
  console.log(`  host=${cfg.host}  port=${cfg.port}  login=${cfg.user}  from=${cfg.from}`);
  if (/^["']|["']$/.test(process.env.SMTP_PASS || "") || /\s/.test(process.env.SMTP_PASS || "")) {
    bad("SMTP_PASS contains quotes or spaces. Gmail app passwords are shown as 4 groups with spaces; remove the spaces and any quotes.");
  }

  step("2. Connecting and logging in (up to 10 s)");
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: cfg.port, secure: cfg.port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  const started = Date.now();
  try {
    await transporter.verify();
    ok(`connected and authenticated in ${Date.now() - started} ms`);
  } catch (error) {
    const { hint } = classifyMailError(error);
    bad(`failed after ${Date.now() - started} ms: ${error.code || ""} ${error.message}`);
    console.log(`\nWhat it means: ${hint}`);
    process.exit(1);
  }

  if (to) {
    step(`3. Sending a test email to ${to}`);
    try {
      const info = await transporter.sendMail({
        from: process.env.EMAIL_FROM, to,
        subject: "TaskFlow email check", text: "If you can read this, TaskFlow can send email.",
      });
      ok(`accepted by the server (id ${info.messageId}). Check the inbox AND the spam folder.`);
    } catch (error) {
      bad(`${error.code || ""} ${error.message}`);
      console.log(`\nWhat it means: ${classifyMailError(error).hint}`);
      process.exit(1);
    }
  }

  console.log("\nSMTP works from this machine.");
  console.log("If notification emails still don't arrive, the cause is the notification rules, not SMTP:");
  console.log("  - Notifications are NEVER sent to the person who performed the action. Assign / comment as user A and check user B's inbox.");
  console.log("  - Comment emails are OFF by default (Account -> Notification preferences).");
  console.log("  - The recipient must still have the master email switch on.");
  console.log("  - If this works locally but not on the deployed app, the host is blocking SMTP (Render free tier blocks 25/465/587).");
})();