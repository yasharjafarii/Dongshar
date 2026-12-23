// Self-hosted entry point: runs the real Worker (`src/worker.js`) behind a
// plain Node HTTP server, with SQLite replacing D1 and `public/` served
// in place of Workers Static Assets. Used by the Dockerfile for Coolify.
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { gzip, brotliCompress, constants as zlibConstants } from "node:zlib";
import { promisify } from "node:util";
import { openDatabase } from "./database.mjs";
import { assetHandler } from "./assets.mjs";
import worker, { scheduled } from "../src/worker.js";

const gzipAsync = promisify(gzip),
  brotliAsync = promisify(brotliCompress),
  compressible =
    /^(?:text\/|application\/(?:json|javascript|manifest\+json|xml)|image\/svg\+xml)/i;

const port = Number(process.env.PORT || 3000);
const dbFile = process.env.DB_PATH || "data/dong.db";
const { env, close } = openDatabase(dbFile);
Object.assign(env, {
  ASSETS: { fetch: assetHandler },
  APP_URL: process.env.APP_URL,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
  GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET,
  GMAIL_REFRESH_TOKEN: process.env.GMAIL_REFRESH_TOKEN,
  GMAIL_SENDER: process.env.GMAIL_SENDER,
});

const first = (v) => (Array.isArray(v) ? v[0] : v || "").split(",")[0].trim();
const skip = new Set([
  "host",
  "connection",
  "keep-alive",
  "content-length",
  "transfer-encoding",
  "upgrade",
]);

function scheme(req, host) {
  const forwarded = first(req.headers["x-forwarded-proto"]);
  if (forwarded) return forwarded;
  // The proxy normally supplies the scheme; fall back to APP_URL when the
  // request reaches this container on plain HTTP behind TLS termination.
  try {
    const publicUrl = new URL(process.env.APP_URL);
    if (publicUrl.host === host && publicUrl.protocol === "https:")
      return "https";
  } catch {
    /* APP_URL is optional and only used for email links */
  }
  return "http";
}

function clientIp(req) {
  return (
    first(req.headers["x-forwarded-for"]) ||
    req.socket.remoteAddress ||
    "0.0.0.0"
  );
}

function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function send(res, response, method, acceptEncoding = "") {
  res.statusCode = response.status;
  const cookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  response.headers.forEach((value, key) => {
    if (key !== "set-cookie") res.setHeader(key, value);
  });
  for (const cookie of cookies) res.appendHeader("set-cookie", cookie);
  // HEAD must not send a body: the Content-Length header already describes
  // the file the equivalent GET would return.
  if (method === "HEAD" || [204, 304].includes(response.status))
    return res.end();
  let body = Buffer.from(await response.arrayBuffer());
  const contentType = String(response.headers.get("content-type") || "");
  if (
    response.status === 200 &&
    body.length >= 1024 &&
    !response.headers.get("content-encoding") &&
    compressible.test(contentType)
  ) {
    // Compress at the origin so the tunnel and slow mobile links transfer a
    // fraction of the bytes for JSON and application modules.
    if (/\bbr\b/i.test(acceptEncoding)) {
      body = await brotliAsync(body, {
        params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 },
      });
      res.setHeader("Content-Encoding", "br");
    } else if (/\bgzip\b/i.test(acceptEncoding)) {
      body = await gzipAsync(body, { level: 6 });
      res.setHeader("Content-Encoding", "gzip");
    } else {
      return res.end(body);
    }
    res.setHeader("Content-Length", String(body.length));
    const vary = res.getHeader("Vary");
    if (!vary) res.setHeader("Vary", "Accept-Encoding");
    else if (!String(vary).includes("Accept-Encoding"))
      res.setHeader("Vary", `${vary}, Accept-Encoding`);
  }
  res.end(body);
}

const OLD_HOSTS = new Set(["dong.yasharjafari.ir", "app.yasharjafari.ir"]);
const PUBLIC_URL = "https://dongshar.yasharjafari.ir:8443";

async function handle(req, res, secure = false) {
  try {
    const forwardedHost = secure ? "" : first(req.headers["x-forwarded-host"]);
    const host = forwardedHost || req.headers.host || "localhost";
    const proto = secure ? "https" : scheme(req, host);
    if (
      (req.url === "/api/health" || req.url === "/healthz") &&
      (req.method === "GET" || req.method === "HEAD")
    ) {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify({ status: "ok" }));
    }
    // The old tunnel hostname is unreliable from some networks; send page
    // loads to the direct HTTPS origin while leaving API calls untouched.
    const hostname = host.replace(/:\d+$/, "");
    if (
      OLD_HOSTS.has(hostname) &&
      req.method === "GET" &&
      /\btext\/html\b/i.test(String(req.headers.accept || ""))
    ) {
      res.writeHead(302, {
        Location: PUBLIC_URL + (req.url || "/"),
        "Cache-Control": "no-store",
      });
      return res.end();
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined || skip.has(key)) continue;
      if (secure && (key === "x-forwarded-proto" || key === "x-forwarded-for" || key === "x-forwarded-host" || key === "cf-connecting-ip"))
        continue;
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    if (secure) {
      headers.set("x-forwarded-proto", "https");
      headers.set("CF-Connecting-IP", req.socket.remoteAddress || "0.0.0.0");
    } else {
      headers.set("CF-Connecting-IP", clientIp(req));
    }
    const payload = ["GET", "HEAD"].includes(req.method)
      ? undefined
      : await body(req);
    const request = new Request(
      `${proto}://${host}${req.url || "/"}`,
      {
        method: req.method,
        headers,
        body: payload && payload.length ? payload : undefined,
      },
    );
    const handlerStart = performance.now();
    const response = await worker.fetch(request, env);
    res.setHeader("Server-Timing", `app;dur=${(performance.now() - handlerStart).toFixed(1)}`);
    await send(
      res,
      response,
      req.method,
      String(req.headers["accept-encoding"] || ""),
    );
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "خطای سرور؛ دوباره تلاش کنید" }));
    } else res.end();
  }
}

const server = http.createServer((req, res) => handle(req, res, false));
const servers = [server];
if (process.env.TLS_CERT && process.env.TLS_KEY) {
  const httpsPort = Number(process.env.HTTPS_PORT || 8443);
  const httpsServer = https.createServer(
    {
      cert: readFileSync(process.env.TLS_CERT),
      key: readFileSync(process.env.TLS_KEY),
    },
    (req, res) => handle(req, res, true),
  );
  servers.push(httpsServer);
  httpsServer.listen(httpsPort, process.env.HTTPS_HOST || "0.0.0.0", () => {
    console.log(`Dongshar listening on https://0.0.0.0:${httpsPort}`);
  });
}

function scheduleDaily() {
  const next = new Date();
  next.setUTCHours(3, 0, 0, 0);
  if (next <= new Date()) next.setUTCDate(next.getUTCDate() + 1);
  const run = async () => {
    try {
      await scheduled(env, new Date());
      console.log("[cron] recurring expenses and cleanup processed");
    } catch (error) {
      console.error("[cron] failed:", error);
    }
  };
  setTimeout(() => {
    run();
    setInterval(run, 24 * 60 * 60 * 1000);
  }, next - Date.now());
}

server.listen(port, process.env.HOST || "0.0.0.0", () => {
  console.log(`Dongshar listening on http://0.0.0.0:${port}`);
  console.log(`Database: ${dbFile}`);
  scheduleDaily();
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    let remaining = servers.length;
    const done = () => {
      if (--remaining === 0) {
        close();
        process.exit(0);
      }
    };
    for (const s of servers) s.close(done);
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
