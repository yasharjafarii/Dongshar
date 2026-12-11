// Provider credentials belong in Worker secrets, never in browser assets.
export function mailReady(env) {
  try {
    const u = new URL(env.APP_URL);
    const provider = env.EMAIL_PROVIDER || "resend";
    const ready =
      provider === "gmail"
        ? !!(
            env.GMAIL_CLIENT_ID &&
            env.GMAIL_CLIENT_SECRET &&
            env.GMAIL_REFRESH_TOKEN &&
            validAddress(env.GMAIL_SENDER)
          )
        : provider === "resend" && !!(env.RESEND_API_KEY && env.EMAIL_FROM);
    return (
      !!ready &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/"
    );
  } catch {
    return false;
  }
}
function validAddress(value) {
  return (
    typeof value === "string" &&
    value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(
      value,
    )
  );
}
function base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
function encodedHeader(text) {
  // Short encoded words keep Persian subjects within MIME header limits.
  const words = [];
  let part = "";
  for (const char of text) {
    if (new TextEncoder().encode(part + char).length > 42) {
      words.push("=?UTF-8?B?" + base64(part) + "?=");
      part = "";
    }
    part += char;
  }
  if (part) words.push("=?UTF-8?B?" + base64(part) + "?=");
  return words.join("\r\n ");
}
export async function send(env, to, subject, text) {
  if (!mailReady(env)) throw Error("EMAIL_NOT_CONFIGURED");
  const sender = env.MAILER ? env.MAILER.fetch.bind(env.MAILER) : fetch;
  if (env.EMAIL_PROVIDER === "gmail") {
    if (!validAddress(to) || /[\r\n]/.test(subject))
      throw Error("INVALID_EMAIL_HEADER");
    const auth = await sender("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GMAIL_CLIENT_ID,
        client_secret: env.GMAIL_CLIENT_SECRET,
        refresh_token: env.GMAIL_REFRESH_TOKEN,
        grant_type: "refresh_token",
      }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!auth.ok) throw Error("EMAIL_AUTH_FAILED");
    const token = await auth.json();
    if (typeof token.access_token !== "string" || !token.access_token)
      throw Error("EMAIL_AUTH_FAILED");
    const body =
      base64(text)
        .match(/.{1,76}/g)
        ?.join("\r\n") || "";
    const mime = [
      `From: Dongshar <${env.GMAIL_SENDER}>`,
      `To: ${to}`,
      `Subject: ${encodedHeader(subject)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      body,
    ].join("\r\n");
    const raw = base64(mime)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const response = await sender(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(10000),
      },
    );
    // Do not automatically retry sends: an ambiguous timeout can already have delivered mail.
    if (!response.ok) throw Error("EMAIL_DELIVERY_FAILED");
    return;
  }
  const response = await sender("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("EMAIL_DELIVERY_FAILED");
}
