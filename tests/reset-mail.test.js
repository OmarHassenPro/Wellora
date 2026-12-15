import assert from "node:assert/strict";
import test from "node:test";
import { resetMailer } from "../backend/services/accounts/reset-mail.js";

test("hosted recovery sends the code and link using the verified sender over HTTPS", async () => {
  const env = {
    RESET_FROM: "Wellora <sender@example.com>",
    BREVO_API_KEY: "test-only",
  };
  const message = {
    to: "recipient@example.com",
    subject: "Reset your password",
    text: "Recovery link and code",
  };
  const send = resetMailer(env, async (url, request) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(request.method, "POST");
    assert.equal(request.headers["api-key"], env.BREVO_API_KEY);
    assert.deepEqual(JSON.parse(request.body), {
      sender: { name: "Wellora", email: "sender@example.com" },
      to: [{ email: message.to }],
      subject: message.subject,
      textContent: message.text,
    });
    return new Response("{}", { status: 201 });
  });
  await send(message);
  const rejected = resetMailer(
    env,
    async () => new Response(null, { status: 401 }),
  );
  await assert.rejects(rejected(message), /401/);
  assert.equal(resetMailer({ BREVO_API_KEY: "test-only" }), null);
});
