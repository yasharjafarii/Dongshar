import { chromium } from "@playwright/test";

const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const start = Date.now(), requests = [], errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("requestfailed", r => requests.push({ path: new URL(r.url()).pathname, error: r.failure()?.errorText }));
  page.on("requestfinished", r => requests.push({
    path: new URL(r.url()).pathname, ms: Math.round(r.timing().responseEnd),
  }));
  try {
    await page.goto(process.argv[2] || "https://dongshar.yasharjafari.ir:8443", { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.locator("#auth-form, .sidebar, [data-action=retry]").first().waitFor({ timeout: 20000 });
  } catch (e) { errors.push(e.message); }
  const readyMs = Date.now() - start;
  console.log(JSON.stringify({ elapsed: readyMs, text: (await page.locator("body").innerText({timeout:2000}).catch(()=>"No body")).slice(0,350), requests, errors }, null, 2));
} finally {
  await browser.close();
}
