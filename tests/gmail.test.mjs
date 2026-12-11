import test from "node:test";
import assert from "node:assert/strict";
import { mailReady, send } from "../src/mail.js";
import { environment, client, register } from "./support/database.mjs";
function settings() {
  return {
    EMAIL_PROVIDER: "gmail",
    APP_URL: "https://dong.test",
    GMAIL_SENDER: "sender@gmail.com",
    GMAIL_CLIENT_ID: "test-client",
    GMAIL_CLIENT_SECRET: "test-secret",
    GMAIL_REFRESH_TOKEN: "test-refresh",
  };
}
function transport(env) {
  const mails = [],
    calls = [];
  env.MAILER = {
    async fetch(url, opts) {
      calls.push(url);
      if (url === "https://oauth2.googleapis.com/token") {
        const form = new URLSearchParams(opts.body);
        assert.equal(form.get("grant_type"), "refresh_token");
        assert.equal(form.get("refresh_token"), "test-refresh");
        return Response.json({ access_token: "test-access" });
      }
      assert.equal(
        url,
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      );
      assert.equal(opts.headers.Authorization, "Bearer test-access");
      const mime = Buffer.from(JSON.parse(opts.body).raw, "base64url").toString(
        "utf8",
      );
      const [headers, body] = mime.split("\r\n\r\n");
      mails.push({
        headers,
        text: Buffer.from(body.replace(/\s/g, ""), "base64").toString("utf8"),
      });
      return Response.json({ id: "sent" });
    },
  };
  return { mails, calls };
}
test("Gmail provider sends Persian MIME and blocks malformed headers and incomplete configuration", async () => {
  const env = settings(),
    { mails } = transport(env);
  assert.equal(mailReady(env), true);
  await send(
    env,
    "friend@example.com",
    "بازیابی رمز عبور دنگشار",
    "سلام؛ لینک بازیابی\nhttps://dong.test/#reset=example",
  );
  assert.ok(mails[0].headers.includes("From: Dongshar <sender@gmail.com>"));
  assert.ok(mails[0].headers.includes("Subject: =?UTF-8?B?"));
  assert.equal(
    mails[0].text,
    "سلام؛ لینک بازیابی\nhttps://dong.test/#reset=example",
  );
  await assert.rejects(
    send(env, "a@example.com\r\nBcc: evil@example.com", "Reset", "text"),
  );
  await assert.rejects(
    send(env, "a@example.com", "Reset\r\nBcc: evil@example.com", "text"),
  );
  for (const key of [
    "GMAIL_CLIENT_ID",
    "GMAIL_CLIENT_SECRET",
    "GMAIL_REFRESH_TOKEN",
    "GMAIL_SENDER",
  ])
    assert.equal(mailReady({ ...env, [key]: "" }), false);
  assert.equal(mailReady({ ...env, EMAIL_PROVIDER: "invalid" }), false);
});
test("Gmail reset links retain one-time use and revoke sessions; auth failures do not send mail", async () => {
  const env = Object.assign(environment(), settings()),
    { mails } = transport(env),
    a = client(env, "gmail-a");
  await register(a, "a@test.com", "کاربر");
  const anon = client(env, "gmail-anon");
  assert.equal(
    (await anon("/auth/forgot-password", "POST", { email: "a@test.com" }))
      .status,
    200,
  );
  const token = mails.at(-1).text.match(/#reset=([a-f0-9]{64})/)[1];
  assert.equal(
    (
      await anon("/auth/reset-password", "POST", {
        token,
        password: "new-password-123",
      })
    ).status,
    200,
  );
  assert.equal((await a("/me")).status, 401);
  assert.equal(
    (
      await anon("/auth/reset-password", "POST", {
        token,
        password: "new-password-456",
      })
    ).status,
    400,
  );
  let calls = 0;
  env.MAILER = {
    async fetch() {
      calls++;
      return new Response("{}", { status: 400 });
    },
  };
  await assert.rejects(
    send(env, "a@test.com", "Reset", "text"),
    /EMAIL_AUTH_FAILED/,
  );
  assert.equal(calls, 1);
  const before = env.db.prepare("SELECT COUNT(*) n FROM email_tokens").get().n;
  await anon("/auth/forgot-password", "POST", { email: "a@test.com" });
  assert.equal(
    env.db.prepare("SELECT COUNT(*) n FROM email_tokens").get().n,
    before,
  );
});
