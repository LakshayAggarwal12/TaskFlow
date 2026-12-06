const { getMissingConfig, describeConfig, maskEmail, classifyMailError, RENDER_NOTE } = require("../mailDiagnostics");

const FULL = { SMTP_HOST: "smtp.gmail.com", SMTP_USER: "me@gmail.com", SMTP_PASS: "abcd efgh ijkl mnop", EMAIL_FROM: "TaskFlow <me@gmail.com>" };

describe("getMissingConfig / describeConfig", () => {
  test("all four variables are required — each missing one is reported by name", () => {
    expect(getMissingConfig({})).toEqual(["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"]);
    expect(getMissingConfig({ ...FULL, EMAIL_FROM: "" })).toEqual(["EMAIL_FROM"]);
    expect(getMissingConfig({ ...FULL, SMTP_PASS: "   " })).toEqual(["SMTP_PASS"]);
    expect(getMissingConfig(FULL)).toEqual([]);
  });

  test("describeConfig never exposes the password and masks the login", () => {
    const d = describeConfig(FULL);
    expect(d.configured).toBe(true);
    expect(d.user).toBe("me***@gmail.com");
    expect(JSON.stringify(d)).not.toContain("abcd");
    expect(JSON.stringify(d)).not.toContain("SMTP_PASS");
  });

  test("port defaults to 587", () => {
    expect(describeConfig(FULL).port).toBe(587);
    expect(describeConfig({ ...FULL, SMTP_PORT: "2525" }).port).toBe(2525);
  });

  test("maskEmail handles odd input", () => {
    expect(maskEmail("")).toBe("");
    expect(maskEmail("plainstring")).toBe("pl***");
  });
});

describe("classifyMailError", () => {
  test.each([
    [{ code: "EAUTH", message: "Invalid login: 535" }, "auth", /App Password/],
    [{ responseCode: 535, message: "x" }, "auth", /App Password/],
    [{ message: "Username and Password not accepted" }, "auth", /App Password/],
    [{ code: "ETIMEDOUT", message: "Connection timeout" }, "timeout", /Render/],
    [{ message: "Greeting never received" }, "timeout", /2525/],
    [{ code: "ECONNREFUSED", message: "connect ECONNREFUSED" }, "refused", /SMTP_PORT/],
    // The shapes nodemailer ACTUALLY produces (captured from real failures):
    [{ code: "ESOCKET", message: "connect ECONNREFUSED 127.0.0.1:1" }, "refused", /SMTP_PORT/],
    [{ code: "EDNS", message: "getaddrinfo ENOTFOUND smtp.gmial.invalid" }, "dns", /spelling/],
    [{ code: "ECONNRESET", message: "read ECONNRESET" }, "reset", /wrong port/],
    [{ code: "ESOCKET", message: "Client network socket disconnected before secure TLS connection" }, "tls", /465/],
    [{ code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND smtp.gmial.com" }, "dns", /spelling/],
    [{ code: "EAI_AGAIN", message: "x" }, "dns", /resolved/],
    [{ code: "ESOCKET", message: "wrong version number" }, "tls", /465/],
    [{ code: "EENVELOPE", message: "x" }, "rejected", /EMAIL_FROM/],
    [{ responseCode: 550, message: "x" }, "rejected", /sender or recipient/],
    [{ message: "something odd" }, "unknown", /Unexpected/],
  ])("%j -> %s", (error, kind, hintPattern) => {
    const result = classifyMailError(error);
    expect(result.kind).toBe(kind);
    expect(result.hint).toMatch(hintPattern);
  });

  test("the timeout hint names the Render free-tier SMTP block", () => {
    expect(RENDER_NOTE).toMatch(/25, 465 and 587/);
  });

  test("tolerates null/undefined", () => {
    expect(classifyMailError(undefined).kind).toBe("unknown");
    expect(classifyMailError(null).kind).toBe("unknown");
  });
});