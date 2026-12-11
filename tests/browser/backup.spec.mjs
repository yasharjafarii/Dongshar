import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("Download a full backup and import it in another account through mobile settings", async ({
  page,
  browser,
}) => {
  const response = await page.request.post("/api/auth/register", {
    headers: { Origin: "http://127.0.0.1:8787" },
    data: {
      email: `backup${Date.now()}@test.com`,
      name: "آزمایش بکاپ",
      password: "correct-password-123",
    },
  });
  expect(response.ok()).toBe(true);
  const book = await page.request.post("/api/people", {
    headers: { Origin: "http://127.0.0.1:8787" },
    data: {
      requestId: crypto.randomUUID(),
      name: "دوست منتقل‌شده",
      currency: "IRT",
    },
  });
  expect(book.ok()).toBe(true);
  await page.goto("/");
  await page.locator('[data-action="view"][data-value="settings"]').click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "دانلود بکاپ کامل" }).click();
  const download = await pending;
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.format).toBe("dongshar-account-backup");
  expect(data.user.name).toBe("آزمایش بکاپ");
  expect(data.data.groups).toEqual([]);
  await expect(page.locator("#backup-status")).toContainText("آماده");
  const destination = await browser.newContext({
    baseURL: "http://127.0.0.1:8787",
    viewport: { width: 390, height: 844 },
  });
  try {
    const result = await destination.request.post("/api/auth/register", {
      headers: { Origin: "http://127.0.0.1:8787" },
      data: {
        email: `destination${Date.now()}@test.com`,
        name: "حساب مقصد",
        password: "correct-password-123",
      },
    });
    expect(result.ok()).toBe(true);
    const mobile = await destination.newPage();
    await mobile.goto("/");
    await mobile.getByRole("button", { name: "بیشتر", exact: true }).click();
    await mobile
      .getByRole("dialog")
      .getByRole("button", { name: "تنظیمات" })
      .click();
    await mobile.getByRole("button", { name: "ورود از فایل بکاپ" }).click();
    const confirm = mobile.getByRole("button", {
      name: "تأیید و افزودن به حساب",
    });
    await expect(confirm).toBeDisabled();
    await mobile
      .getByLabel(/فایل بکاپ کامل دنگشار/)
      .setInputFiles(await download.path());
    await expect(mobile.locator("#restore-preview")).toContainText(
      "۱ دفتر شخصی",
    );
    await confirm.click();
    await expect(mobile.getByRole("dialog")).toBeHidden();
    await mobile
      .getByRole("navigation")
      .getByRole("button", { name: "دوستان" })
      .click();
    await expect(
      mobile.locator(".person-card").filter({ hasText: "دوست منتقل‌شده" }),
    ).toBeVisible();
  } finally {
    await destination.close();
  }
});
