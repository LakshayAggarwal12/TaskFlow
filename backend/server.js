const dotenv = require("dotenv");
dotenv.config();

const http = require("http");
const connectDB = require("./src/config/db");
const app = require("./src/app");
const initSocket = require("./src/socket");
const logger = require("./src/config/logger");
const { startReminderCron } = require("./src/jobs/reminderJob");
const { verifyMailer } = require("./src/config/mailer");
const { describeConfig } = require("./src/utils/mailDiagnostics");

connectDB();

// Socket.io needs the raw HTTP server (not the Express app) so it can
// upgrade connections to WebSockets on the same port.
const httpServer = http.createServer(app);
initSocket(httpServer);

const PORT = process.env.PORT || 5000;

httpServer.listen(PORT, () => {
  logger.info(`Server running in ${process.env.NODE_ENV || "development"} mode on port ${PORT}`);
  startReminderCron();

  // Startup self-check: previously a missing variable or a blocked SMTP port
  // meant email silently never sent. Now the real reason is in the first lines
  // of the log. (Never logs the password.)
  const email = describeConfig();
  if (!email.configured) {
    logger.warn(`Email notifications DISABLED — missing: ${email.missing.join(", ")}. In-app and live notifications still work.`);
  } else {
    logger.info(`Email notifications: configured (${email.host}:${email.port}, login ${email.user}) — checking connection...`);
    verifyMailer().then((result) => {
      if (result.ok) logger.info("Email notifications: SMTP connection and login verified");
      else logger.error("Email notifications: SMTP check FAILED — emails will not be delivered", { reason: result.message, hint: result.hint });
    });
  }
});