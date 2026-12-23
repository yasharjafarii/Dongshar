import { test, expect } from "@playwright/test";
import fs from "node:fs";
const assets = JSON.parse(fs.readFileSync(new URL("../../public/build.json", import.meta.url)));

async function seed(page) {
  const email = `reliability-${crypto.randomUUID()}@test.com`;
  const registration = await page.request.post("/api/auth/register", {
    headers: { Origin: "http://127.0.0.1:8787" },
    data: { email, name: "آزمایش", password: "reliability-password-123" },
  });
  expect(registration.ok()).toBeTruthy();
  const groups = [];
  for (const name of ["گروه اول", "گروه دوم"]) {
    const r = await page.request.post("/api/groups", {
      headers: { Origin: "http://127.0.0.1:8787" }, data: { name, currency: "IRT" },
    });
    groups.push((await r.json()).id);
  }
  const people = [];
  for (const name of ["دوست اول", "دوست دوم"]) {
    const r = await page.request.post("/api/people", {
      headers: { Origin: "http://127.0.0.1:8787" },
      data: { requestId: crypto.randomUUID(), name, currency: "IRT" },
    });
    people.push((await r.json()).id);
  }
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  return { groups, people };
}

// Hold responses explicitly: correctness must not depend on localhost latency.
async function hold(page, pattern) {
  let release, started;
  const gate = new Promise(r => release = r), entered = new Promise(r => started = r);
  await page.route(pattern, async route => {
    started();
    await gate;
    await route.continue().catch(() => {});
  });
  return { entered, release };
}

test("slow group navigation never leaves the previous group's write controls active", async ({page}) => {
  const { groups } = await seed(page);
  await page.locator(`.groupnav[data-id="${groups[0]}"]`).click();
  await expect(page.locator("#content h1")).toHaveText("گروه اول");
  const request = await hold(page, `**/api/bootstrap?group=${groups[1]}`);
  try {
    await page.locator(`.groupnav[data-id="${groups[1]}"]`).click();
    await request.entered;
    await expect(page.locator("#content [data-action=new-expense]")).toHaveCount(0, {timeout:1000});
    await expect(page.locator("#content")).toContainText("دریافت");
  } finally { request.release(); }
  await expect(page.locator("#content h1")).toHaveText("گروه دوم");
});

test("leaving a slow group load does not resurrect its state on the home page", async ({page}) => {
  const { groups } = await seed(page);
  await page.locator(`.groupnav[data-id="${groups[0]}"]`).click();
  await expect(page.locator("#content h1")).toHaveText("گروه اول");
  const request = await hold(page, `**/api/bootstrap?group=${groups[1]}`);
  try {
    await page.locator(`.groupnav[data-id="${groups[1]}"]`).click();
    await request.entered;
    await page.locator('.nav [data-value="home"]').click();
  } finally { request.release(); }
  await expect(page.locator("#content h1")).not.toHaveText("گروه دوم");
  await page.locator('.nav [data-value="reports"]').click();
  await expect(page.locator("#content h1")).toHaveText("گروه دوم");
});

test("slow friend navigation replaces old transaction buttons immediately", async ({page}) => {
  const {people} = await seed(page);
  await page.locator('.nav [data-value="people"]').click();
  await page.locator(`[data-action=person-open][data-id="${people[0]}"]`).first().click();
  await expect(page.locator("#content h1")).toContainText("دوست اول");
  await page.locator('.nav [data-value="people"]').click();
  const request = await hold(page, `**/api/bootstrap?person=${people[1]}`);
  try {
    await page.locator(`[data-action=person-open][data-id="${people[1]}"]`).first().click();
    await request.entered;
    await expect(page.locator("#content")).toContainText("دریافت", {timeout:1000});
  } finally { request.release(); }
  await expect(page.locator("#content h1")).toContainText("دوست دوم");
});

test("expired sessions recover to login instead of leaving dead account controls", async ({page}) => {
  await seed(page);
  await page.route("**/api/bootstrap", route => route.fulfill({
    status:401, contentType:"application/json", body:JSON.stringify({error:"ابتدا وارد حساب شوید"}),
  }));
  await page.locator('[data-action=refresh]').click();
  await expect(page.locator("#auth-form")).toBeVisible({timeout:1500});
});

test("successful HTTP responses with invalid JSON show an error instead of crashing state", async ({page}) => {
  await page.route("**/api/bootstrap", route => route.fulfill({
    status:200, contentType:"text/html", body:"<html>temporary proxy page</html>",
  }));
  await page.goto("/");
  await expect(page.locator("#app")).toContainText("پاسخ سرور نامعتبر است");
});

test("a failed app download exposes retry and the retry starts a working app", async ({page}) => {
  let calls = 0;
  await page.route("**/assets/app-*.js*", route => {
    calls++;
    return calls === 1 ? route.abort("connectionreset") : route.continue();
  });
  await page.goto("/");
  await expect(page.locator("#boot-retry")).toBeVisible();
  await page.locator("#boot-retry").click();
  await expect(page.locator("#auth-form")).toBeVisible();
  expect(calls).toBe(2);
});

test("a stalled stylesheet cannot block startup or the login controls", async ({page}) => {
  const request = await hold(page, "**" + assets.css);
  try {
    await page.goto("/", {waitUntil:"commit"});
    await request.entered;
    await expect(page.locator("#auth-form")).toBeVisible({timeout:2000});
  } finally { request.release(); }
});

test("a background refresh finishing during an edit preserves the form and its draft", async ({page}) => {
  const { people } = await seed(page);
  await page.locator('.nav [data-value="people"]').click();
  await page.locator(`[data-action=person-open][data-id="${people[0]}"]`).first().click();
  await expect(page.locator("#content h1")).toContainText("دوست اول");
  const request = await hold(page, "**/api/bootstrap?person=" + people[0]);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await request.entered;
    await page.locator("[data-action=person-entry]").click();
    await page.locator("#personal-entry-form [name=title]").fill("متن ذخیره‌نشده");
  } finally { request.release(); }
  await expect(page.locator("#personal-entry-form [name=title]")).toHaveValue("متن ذخیره‌نشده");
});

test("a failed save preserves the draft and can be retried without duplicate entries", async ({page}) => {
  const { people } = await seed(page);
  await page.locator('.nav [data-value="people"]').click();
  await page.locator(`[data-action=person-open][data-id="${people[0]}"]`).first().click();
  await page.locator("[data-action=person-lend]").click();
  await page.locator("#personal-entry-form [name=title]").fill("ثبت آزمایشی");
  await page.getByLabel("مبلغ کل", {exact:true}).fill("1000");
  let saves = 0;
  await page.route(`**/api/people/${people[0]}/entries`, route => {
    saves++;
    return saves === 1 ? route.fulfill({
      status:503, contentType:"application/json", body:JSON.stringify({error:"سرور موقتاً در دسترس نیست"}),
    }) : route.continue();
  });
  await page.locator("#personal-entry-form [type=submit]").click();
  await expect(page.locator("#personal-entry-form .error")).toContainText("سرور");
  await expect(page.locator("#personal-entry-form [name=title]")).toHaveValue("ثبت آزمایشی");
  expect(saves).toBe(1);
  await page.locator("#personal-entry-form [type=submit]").click();
  await expect(page.locator("#person-entries .expense-row")).toHaveCount(1);
  expect(saves).toBe(2);
});

test("repeated delete clicks during a delayed response send only one deletion", async ({page}) => {
  const {people} = await seed(page);
  await page.locator('.nav [data-value="people"]').click();
  await page.locator(`[data-action=person-open][data-id="${people[0]}"]`).first().click();
  await page.locator("[data-action=person-delete]").click();
  let calls = 0, release;
  const gate = new Promise(r => release = r);
  await page.route(`**/api/people/${people[0]}`, async route => {
    calls++;
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page.locator("[data-action=person-confirm-delete-friend]").evaluate(el => {
      el.click();
      el.click();
    });
    await expect.poll(() => calls).toBe(1);
  } finally { release(); }
  await expect(page.locator("#content h1")).toHaveText("دوستان و حساب‌های فردی");
  expect(calls).toBe(1);
});
