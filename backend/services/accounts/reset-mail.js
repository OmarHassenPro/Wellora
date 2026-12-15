import nodemailer from "nodemailer";
import { z } from "zod";

export function resetMailer(env = process.env, sendRequest = fetch) {
  const from = env.RESET_FROM?.trim();
  if (!from) return null;
  // Prefer HTTPS on hosts that restrict outgoing SMTP.
  if (env.BREVO_API_KEY?.trim()) {
    const named = /^([^<>]+)\s*<([^<>]+)>$/.exec(from);
    const email = (named?.[2] ?? from).trim();
    if (!z.email().safeParse(email).success) return null;
    const sender = { email, name: named?.[1].trim() || "Wellora" };
    return async ({ to, subject, text }) => {
      const response = await sendRequest(
        "https://api.brevo.com/v3/smtp/email",
        {
          method: "POST",
          headers: {
            "api-key": env.BREVO_API_KEY.trim(),
            "content-type": "application/json",
          },
          body: JSON.stringify({
            sender,
            to: [{ email: to }],
            subject,
            textContent: text,
          }),
          signal: AbortSignal.timeout(8000),
          redirect: "error",
        },
      );
      if (!response.ok) {
        const error = new Error(`Brevo returned HTTP ${response.status}`);
        error.code = `BREVO_HTTP_${response.status}`;
        throw error;
      }
    };
  }
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD } = env;
  if (!SMTP_HOST || Boolean(SMTP_USER) !== Boolean(SMTP_PASSWORD)) return null;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === "true",
    // Require STARTTLS for remote SMTP without implicit TLS.
    requireTLS:
      SMTP_SECURE !== "true" &&
      !["localhost", "127.0.0.1", "::1"].includes(SMTP_HOST),
    ...(SMTP_USER ? { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } } : {}),
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
  });
  return (message) => transport.sendMail({ ...message, from });
}
