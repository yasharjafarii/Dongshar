import { test, expect } from "@playwright/test";

test("Group account shows direct member debts while settlement modal keeps optional simplified suggestions", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  async function post(path, data) {
    const r = await page.request.post("/api" + path, {
      headers: { Origin: "http://127.0.0.1:8787" },
      data,
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  const reg = await post("/auth/register", {
    email: `pc${Date.now()}-${Math.random().toString(16).slice(2)}@test.com`,
    name: "یاشار",
    password: "correct-password-123",
  });
  const contacts = {};
  for (const name of ["آرش", "بهار"])
    contacts[name] = await post("/people", {
      requestId: crypto.randomUUID(),
      name,
      currency: "IRT",
    });
  const group = await post("/groups", {
    name: "سفر مستقیم",
    currency: "IRT",
  });
  const arash = await post("/groups/" + group.id + "/members", {
      account_id: contacts["آرش"].id,
    }),
    bahar = await post("/groups/" + group.id + "/members", {
      account_id: contacts["بهار"].id,
    }),
    owner = reg.user.id;
  // Arash pays 90,000 for all three; Bahar pays 30,000 for herself and Yashar.
  await post("/groups/" + group.id + "/expenses", {
    title: "شام",
    amount: 90000,
    currency: "IRT",
    date: "2026-10-02",
    category: "food",
    mode: "equal",
    entries: [
      { id: owner, value: 1 },
      { id: arash.id, value: 1 },
      { id: bahar.id, value: 1 },
    ],
    payers: [{ id: arash.id, value: 90000 }],
  });
  await post("/groups/" + group.id + "/expenses", {
    title: "تاکسی",
    amount: 30000,
    currency: "IRT",
    date: "2026-10-03",
    category: "transport",
    mode: "equal",
    entries: [
      { id: owner, value: 1 },
      { id: bahar.id, value: 1 },
    ],
    payers: [{ id: bahar.id, value: 30000 }],
  });
  await page.goto("/");
  await page.locator(".groupnav").filter({ hasText: "سفر مستقیم" }).click();

  const hostLine = page
      .locator(".member-line")
      .filter({ has: page.locator(".name", { hasText: /^یاشار\s/ }) }),
    arashLine = page
      .locator(".member-line")
      .filter({ has: page.locator(".name", { hasText: /^آرش\s/ }) }),
    baharLine = page
      .locator(".member-line")
      .filter({ has: page.locator(".name", { hasText: /^بهار\s/ }) });
  await expect(hostLine).toContainText("بدهکار به آرش");
  await expect(hostLine).toContainText("بدهکار به بهار");
  await expect(hostLine).toContainText("۳۰٬۰۰۰");
  await expect(hostLine).toContainText("۱۵٬۰۰۰");
  await expect(arashLine).toContainText("طلبکار از یاشار");
  await expect(arashLine).toContainText("طلبکار از بهار");
  await expect(baharLine).toContainText("بدهکار به آرش");
  await expect(baharLine).toContainText("طلبکار از یاشار");
  const baharOverall = baharLine.locator(
    "xpath=following-sibling::button[contains(@class,'overall-inline')]",
  );
  await expect(baharOverall).toContainText("۱۵٬۰۰۰");
  await expect(baharOverall).toContainText("بدهی شما");

  await page.locator('.nav [data-value="reports"]').click();
  const reportRow = page.locator("table tbody tr").filter({
    has: page.locator("td:nth-child(1)", { hasText: /^بهار$/ }),
  });
  await expect(reportRow).toContainText("بدهکار به آرش");
  await expect(reportRow).toContainText("طلبکار از یاشار");
  await expect(
    page.getByText("ستون آخر ماندهٔ خالص هر عضو و حساب مستقیم او با دیگران"),
  ).toBeVisible();

  await page.locator(".groupnav").filter({ hasText: "سفر مستقیم" }).click();
  await page.getByRole("button", { name: /بالانس حساب/ }).click();
  const dialog = page.locator("#modal");
  await expect(dialog).toContainText("بالانس حساب گروه");
  await expect(dialog).toContainText(
    "ممکن است طرف پرداخت با بدهی مستقیم فرق کند",
  );
  await expect(dialog).toContainText("کمترین تعداد پرداخت برای این ارز");
  const suggested = dialog.locator(".expense-row").filter({
    hasText: "یاشار به آرش",
  });
  await expect(suggested).toContainText("پیشنهاد تسویه");
  await expect(suggested).toContainText("۴۵٬۰۰۰");
  await expect(
    dialog.locator(".expense-row").filter({ hasText: "بهار به آرش" }),
  ).toContainText("۱۵٬۰۰۰");
  await expect(
    dialog.locator(".expense-row").filter({ hasText: "یاشار به بهار" }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});
