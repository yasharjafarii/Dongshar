import { test, expect } from "@playwright/test";

test("A friend's account creates one readable link for personal and all group books", async ({
  page,
  browser,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  async function post(path, data) {
    const response = await page.request.post("/api" + path, {
      headers: { Origin: "http://127.0.0.1:8787" },
      data,
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const host = await post("/auth/register", {
      name: "یاشار",
      email: `overview${Date.now()}-${crypto.randomUUID()}@test.com`,
      password: "correct-password-123",
    }),
    friend = await post("/people", {
      requestId: crypto.randomUUID(),
      name: "سارا",
      currency: "IRT",
      note: "PRIVATE_CONTACT_NOTE",
    });
  await post(`/people/${friend.id}/entries`, {
    requestId: crypto.randomUUID(),
    kind: "expense",
    title: "قرض",
    amount: 100,
    currency: "IRT",
    paid_by: "self",
    my_share: 0,
    date: "2026-10-02",
    note: "PRIVATE_ENTRY_NOTE",
  });
  for (const [name, amount, payer] of [
    ["سفر اول", 100, "host"],
    ["سفر دوم", 80, "friend"],
  ]) {
    const group = await post("/groups", { name, currency: "IRT" });
    const member = await post(`/groups/${group.id}/members`, {
      account_id: friend.id,
    });
    await post(`/groups/${group.id}/expenses`, {
      requestId: crypto.randomUUID(),
      title: name + "، شام",
      amount,
      currency: "IRT",
      date: "2026-10-03",
      category: "food",
      mode: "equal",
      entries: [
        { id: host.user.id, value: 1 },
        { id: member.id, value: 1 },
      ],
      payers: [{ id: payer === "host" ? host.user.id : member.id, value: amount }],
    });
  }
  await page.goto("/");
  await page.locator(".person-card").filter({ hasText: "سارا" }).click();
  await page.getByRole("button", { name: "لینک حساب کلی با سارا" }).click();
  await expect(page.locator("#modal")).toContainText("در هر گروه مشترک");
  await page.getByRole("button", { name: "ساخت لینک فقط‌خواندنی" }).click();
  const link = await page.locator("#statement-link").inputValue();
  expect(link).toContain("#statement=");

  const publicPage = await browser.newPage();
  publicPage.on("pageerror", (e) => errors.push(e.message));
  try {
    await publicPage.goto(link);
    await expect(
      publicPage.getByRole("heading", { name: "سارا، کل حساب شما در گروه‌های مشترک و دفترهای شخصی" }),
    ).toBeVisible();
    await expect(publicPage.locator(".statement-summary")).toContainText("۱۱۰");
    await expect(publicPage.locator(".statement-summary")).toContainText("در مجموع بدهکارید");
    await expect(publicPage.locator(".statement-section")).toHaveCount(3);
    for (const title of ["سارا", "گروه: سفر اول", "گروه: سفر دوم"])
      await expect(
        publicPage.locator(".statement-section").filter({
          has: publicPage.getByRole("heading", { name: title, exact: true }),
        }),
      ).toBeVisible();
    await expect(
      publicPage.locator(".statement-section").filter({
        has: publicPage.getByRole("heading", { name: "گروه: سفر دوم" }),
      }),
    ).toContainText("۴۰");
    await expect(
      publicPage.locator(".statement-section").filter({
        has: publicPage.getByRole("heading", { name: "گروه: سفر دوم" }),
      }),
    ).toContainText("یاشار به شما بدهکار است");
    await expect(publicPage.getByText("PRIVATE_CONTACT_NOTE")).toHaveCount(0);
    await expect(publicPage.getByText("PRIVATE_ENTRY_NOTE")).toHaveCount(0);
    await publicPage
      .locator(".statement-section")
      .first()
      .locator(".statement-rows summary")
      .click();
    await expect(publicPage.getByRole("heading", { name: "قرض" })).toBeVisible();
    await publicPage.setViewportSize({ width: 390, height: 844 });
    await expect(publicPage.locator(".statement-page")).toBeVisible();
    expect(
      await publicPage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await publicPage.close();
  }
  await page.locator("#modal [data-action=close]").click();
  await page.locator(".groupnav").filter({ hasText: "سفر اول" }).click();
  await page.getByRole("button", { name: "لینک مشاهدهٔ حساب عضو" }).click();
  await page
    .locator('#modal [data-action="statement-overview"]')
    .filter({ hasText: "سارا" })
    .click();
  await expect(page.locator("#modal")).toContainText(
    "در هر گروه مشترک",
  );
  await expect(page.locator("#modal")).toContainText("لینک فعال تا");
});
