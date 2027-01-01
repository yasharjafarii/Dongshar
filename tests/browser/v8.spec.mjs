import { test, expect } from "@playwright/test";

async function seed(page, name, titles) {
  async function post(path, data) {
    const r = await page.request.post("/api" + path, {
      headers: { Origin: "http://127.0.0.1:8787" },
      data,
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  const reg = await post("/auth/register", {
    email: `v8${Date.now()}-${Math.random().toString(16).slice(2)}@test.com`,
    name,
    password: "correct-password-123",
  });
  const people = [];
  for (const friend of titles) {
    const person = await post("/people", {
      requestId: crypto.randomUUID(),
      name: friend,
      currency: "IRT",
    });
    people.push(person);
  }
  const group = await post("/groups", { name: "سفر آزمایشی", currency: "IRT" });
  const members = [];
  for (const person of people) {
    const m = await post("/groups/" + group.id + "/members", {
      account_id: person.id,
    });
    members.push(m);
  }
  return {
    post,
    owner: reg.user,
    group,
    people,
    members,
    async detail() {
      const r = await page.request.get("/api/groups/" + group.id);
      expect(r.ok()).toBe(true);
      return r.json();
    },
  };
}

test("The group plan updates after an expense and a partial payment and can be turned off", async ({
  page,
}) => {
  const { detail } = await seed(page, "یاشار", ["مهسا"]);
  const groupButton = page
    .locator(".groupnav")
    .filter({ hasText: "سفر آزمایشی" });
  const settings = page.locator('.nav [data-value="settings"]');
  const toggle = page.getByRole("checkbox", { name: "ساده‌سازی بدهی‌ها" });
  const save = page.getByRole("button", { name: "ذخیرهٔ گروه" });
  const plan = page.getByRole("region", { name: "پیشنهاد تسویهٔ گروه" });
  await page.goto("/");
  await groupButton.click();
  await expect(plan).toHaveCount(0);
  await settings.click();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await save.click();
  await expect.poll(async () => (await detail()).group.simplify_debts).toBe(1);
  await groupButton.click();
  await expect(plan).toContainText("حسابی باز نمانده");
  await page.getByRole("button", { name: "هزینهٔ جدید" }).click();
  await page.locator("#expense-title").fill("شام");
  await page.locator("#amount").fill("300000");
  await page.locator("#expense-form button[type=submit]").click();
  await expect(plan).toContainText("مهسا به یاشار");
  await expect(plan).toContainText("۱۵۰٬۰۰۰");
  await plan.getByRole("button", { name: "ثبت", exact: true }).click();
  await page.locator("#settle-amount").fill("50000");
  await page.locator("#settle-form button[type=submit]").click();
  await expect(plan).toContainText("۱۰۰٬۰۰۰");
  expect((await detail()).settlements).toHaveLength(1);
  await page.reload();
  await groupButton.click();
  await expect(plan).toContainText("۱۰۰٬۰۰۰");
  await settings.click();
  await toggle.uncheck();
  await save.click();
  await expect.poll(async () => (await detail()).group.simplify_debts).toBe(0);
  await groupButton.click();
  await expect(plan).toHaveCount(0);
  await expect(page.getByRole("button", { name: /بالانس حساب/ })).toBeVisible();
});

test("An open group plan picks up a different member's expense without reloading", async ({
  page,
  request,
}) => {
  const { group, owner, detail } = await seed(page, "یاشار", []);
  const path = "/api/groups/" + group.id;
  const headers = { Origin: "http://127.0.0.1:8787" };
  const registration = await request.post("/api/auth/register", {
    headers,
    data: {
      name: "مهسا",
      email: `${crypto.randomUUID()}@test.com`,
      password: "correct-password-123",
    },
  });
  expect(registration.ok()).toBe(true);
  const member = (await registration.json()).user;
  const { name, invite } = (await detail()).group;
  expect(
    (await request.post("/api/join", { headers, data: { invite } })).ok(),
  ).toBe(true);
  expect(
    (
      await page.request.put(path, {
        headers,
        data: { name, archived: false, simplify_debts: true },
      })
    ).ok(),
  ).toBe(true);
  await page.clock.install();
  await page.goto("/");
  await page.locator(".groupnav").filter({ hasText: name }).click();
  const plan = page.getByRole("region", { name: "پیشنهاد تسویهٔ گروه" });
  await expect(plan).toContainText("حسابی باز نمانده");
  expect(
    (
      await request.post(path + "/expenses", {
        headers,
        data: {
          title: "شام",
          amount: 80000,
          currency: "IRT",
          date: "2026-10-02",
          category: "food",
          mode: "equal",
          entries: [
            { id: owner.id, value: 1 },
            { id: member.id, value: 1 },
          ],
          payers: [{ id: member.id, value: 80000 }],
        },
      })
    ).ok(),
  ).toBe(true);
  await page.clock.fastForward(65000);
  await expect(plan).toContainText("یاشار به مهسا");
  await expect(plan).toContainText("۴۰٬۰۰۰");
});

test("Editing an expense to add participants redistributes shares automatically", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { post, group, members, detail } = await seed(page, "یاشار", [
    "مهسا",
    "سارا",
    "رضا",
  ]);
  const ownerMember = await detail().then((d) => d.group.my_member_id);
  const [mahsa, sara, reza] = members;
  for (const mode of ["equal", "exact"]) {
    const payload = {
      title: mode === "equal" ? "شام مساوی" : "تاکسی دقیق",
      amount: 300000,
      currency: "IRT",
      date: "2026-10-02",
      category: "food",
      mode,
      entries: [
        { id: ownerMember, value: mode === "equal" ? 1 : 100000 },
        { id: mahsa.id, value: mode === "equal" ? 1 : 200000 },
      ],
      payers: [{ id: ownerMember, value: 300000 }],
    };
    await post("/groups/" + group.id + "/expenses", payload);
  }
  await page.goto("/");
  await page.locator(".groupnav").filter({ hasText: "سفر آزمایشی" }).click();
  for (const [index, title] of ["شام مساوی", "تاکسی دقیق"].entries()) {
    await page
      .locator(".expense-row")
      .filter({ hasText: title })
      .click();
    await page.getByRole("button", { name: /ویرایش/ }).click();
    await expect(page.locator("#expense-form")).toBeVisible();
    await page.getByLabel("انتخاب سارا").check();
    await page.getByLabel("انتخاب رضا").check();
    if (index === 1)
      for (const member of [ownerMember, mahsa.id, sara.id, reza.id])
        await expect(page.locator(`[data-share="${member}"]`)).toHaveValue(
          "75000",
        );
    await expect(page.locator("#split-preview")).toContainText("۷۵٬۰۰۰");
    await page.locator("#expense-form button[type=submit]").click();
    await expect(page.locator("#modal")).not.toBeVisible();
    await expect
      .poll(async () => {
        const e = (await detail()).expenses.find((x) => x.title === title);
        return e.allocations.map((x) => x.value).sort((a, b) => a - b);
      })
      .toEqual([75000, 75000, 75000, 75000]);
  }
  expect(errors).toEqual([]);
});

test("Group member account and statement link name the debtor and creditor", async ({
  page,
  browser,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { post, group, members } = await seed(page, "یاشار", ["مهسا", "رضا"]);
  const [mahsa, reza] = members;
  await post("/groups/" + group.id + "/expenses", {
    title: "کافه",
    amount: 100000,
    currency: "IRT",
    date: "2026-10-02",
    category: "food",
    mode: "equal",
    entries: [
      { id: mahsa.id, value: 1 },
      { id: reza.id, value: 1 },
    ],
    payers: [{ id: reza.id, value: 100000 }],
  });
  await page.goto("/");
  await page.locator(".groupnav").filter({ hasText: "سفر آزمایشی" }).click();
  await expect(
    page.locator(".member-line .name").filter({ hasText: /^مهسا\s/ }),
  ).toContainText("بدهکار به رضا");
  await expect(
    page.locator(".member-line .name").filter({ hasText: /^رضا\s/ }),
  ).toContainText("طلبکار از مهسا");
  await page
    .getByRole("button", { name: "لینک مشاهدهٔ حساب عضو" })
    .click();
  await page
    .locator("[data-action=statement-group-member]")
    .filter({ hasText: "مهسا" })
    .click();
  await page
    .getByRole("button", { name: "ساخت لینک فقط‌خواندنی" })
    .click();
  const link = await page
    .getByRole("textbox", { name: "لینک مشاهدهٔ صورتحساب", exact: true })
    .inputValue();
  const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    }),
    guest = await ctx.newPage();
  guest.on("pageerror", (e) => errors.push(e.message));
  await guest.goto(link);
  await expect(
    guest.getByRole("heading", {
      name: "مهسا، صورتحساب شما در گروه سفر آزمایشی",
      exact: true,
    }),
  ).toBeVisible();
  await expect(guest.locator("body")).toContainText("شما به رضا بدهکارید");
  await expect(guest.locator("body")).toContainText("۵۰٬۰۰۰");
  await expect(guest.locator("body")).not.toContainText("به یاشار بدهکارید");
  await guest.screenshot({
    path: "test-results/v8-statement-mobile.png",
    fullPage: true,
  });
  expect(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  await ctx.close();
});
