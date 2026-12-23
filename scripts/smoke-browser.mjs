import { chromium, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";

const origin = process.argv[2] || "http://127.0.0.1:8787";
const recordPath = process.argv[3];
const email = `smoke-${crypto.randomUUID()}@example.com`;
const password = crypto.randomUUID() + "-test";
const browser = await chromium.launch({channel:"msedge"});
const timings = [], errors = [];
let account;
async function step(name, work) {
  const start = Date.now();
  await work();
  timings.push({ name, ms: Date.now()-start });
}
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(e.message));
  await step("desktop cold start", async () => {
    await page.goto(origin, {waitUntil:"domcontentloaded",timeout:25000});
    await expect(page.locator("#auth-form")).toBeVisible({timeout:20000});
  });
  await step("registration", async () => {
    await page.getByRole("button",{name:"ساخت حساب",exact:true}).click();
    await page.getByLabel("نام شما").fill("آزمایش موقت");
    await page.getByLabel("ایمیل",{exact:true}).fill(email);
    await page.getByLabel("رمز عبور",{exact:true}).fill(password);
    const response = page.waitForResponse(r=>r.url().endsWith("/api/auth/register"));
    await page.locator("#auth-form [type=submit]").click();
    const result = await (await response).json();
    account = { id:result.user?.id, email };
    if (recordPath) writeFileSync(recordPath, JSON.stringify(account));
    if (!account.id) throw Error(result.error || "Registration failed");
    await page.getByRole("button",{name:"کلید را ذخیره کردم"}).click();
  });
  await step("create group", async () => {
    await page.getByRole("button",{name:"ساخت اولین گروه"}).click();
    await page.getByLabel("اسم گروه").fill("گروه آزمایش موقت");
    await page.locator("#group-form [type=submit]").click();
    await expect(page.locator("#content h1")).toHaveText("گروه آزمایش موقت");
    await page.getByRole("button",{name:"بستن",exact:true}).click();
  });
  await step("save expense", async () => {
    await page.locator('[data-action=new-expense]').first().click();
    await page.getByLabel("بابت چی هزینه کردید؟").fill("هزینه آزمایشی");
    await page.getByLabel("مبلغ کل",{exact:true}).fill("1000");
    await page.locator("#expense-form [type=submit]").click();
    await expect(page.locator("#modal")).not.toBeVisible();
    await expect(page.locator("#content")).toContainText("هزینه آزمایشی");
  });
  await step("delete test group", async () => {
    await page.getByRole("button",{name:"حذف گروه",exact:true}).click();
    await page.getByRole("button",{name:"بله، انجام بده"}).click();
    await expect(page.locator("#content h1")).toHaveText("گروه‌های من");
  });
  await context.close();
  const mobile = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const phone = await mobile.newPage();
  phone.on("pageerror", e => errors.push(e.message));
  await step("mobile cold start", async () => {
    await phone.goto(origin,{waitUntil:"domcontentloaded",timeout:25000});
    await expect(phone.locator("#auth-form")).toBeVisible({timeout:20000});
  });
  await step("mobile login", async () => {
    await phone.getByLabel("ایمیل",{exact:true}).fill(email);
    await phone.getByLabel("رمز عبور",{exact:true}).fill(password);
    await phone.locator("#auth-form [type=submit]").click();
    await expect(phone.locator(".nav")).toBeVisible();
  });
  await step("create friend", async () => {
    await phone.getByRole("button",{name:"افزودن اولین دوست"}).click();
    await phone.getByLabel("نام دوست",{exact:true}).fill("دوست آزمایشی");
    await phone.locator("#personal-new-form [type=submit]").click();
    await expect(phone.locator("#content h1")).toHaveText("حساب با دوست آزمایشی");
  });
  await step("save personal entry", async () => {
    await phone.locator("[data-action=person-lend]").click();
    await phone.getByLabel("مبلغ کل",{exact:true}).fill("1000");
    await phone.locator("#personal-entry-form [type=submit]").click();
    await expect(phone.locator("#person-entries .expense-row")).toHaveCount(1);
  });
  await step("delete personal entry", async () => {
    await phone.locator("#person-entries .expense-row").first().click();
    await phone.getByRole("button",{name:"حذف تراکنش",exact:true}).click();
    await phone.getByRole("button",{name:"تأیید حذف",exact:true}).click();
    await expect(phone.locator("#person-entries .expense-row")).toHaveCount(0);
  });
  await step("delete test friend", async () => {
    await phone.getByRole("button",{name:"حذف دوست",exact:true}).click();
    await phone.getByRole("button",{name:"تأیید حذف",exact:true}).click();
    await expect(phone.locator("#content h1")).toHaveText("دوستان و حساب‌های فردی");
  });
  await step("installed mobile relaunch", async () => {
    await phone.evaluate(()=>navigator.serviceWorker.ready.then(()=>undefined));
    await phone.reload();
    await expect(phone.locator(".nav")).toBeVisible();
  });
  expect(errors).toEqual([]);
} catch (error) {
  errors.push(error.message);
  process.exitCode = 1;
} finally {
  console.log(JSON.stringify({origin,account,timings,errors},null,2));
  await browser.close();
}
