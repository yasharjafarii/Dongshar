import { test, expect } from "@playwright/test";

async function signup(page, email, name) {
  await page.getByRole("button", { name: "ساخت حساب", exact: true }).click();
  await page.getByLabel("نام شما").fill(name);
  await page.getByLabel("ایمیل", { exact: true }).fill(email);
  await page
    .getByLabel("رمز عبور", { exact: true })
    .fill("delete-password-123");
  await page.locator("#auth-form button[type=submit]").click();
  await page.getByRole("button", { name: "کلید را ذخیره کردم" }).click();
}

test("Friends and entries can be deleted from the personal account UI", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const seed = Date.now();
  await page.goto("/");
  await signup(page, `delete-friend-${seed}@example.com`, "یاشار");
  await page.getByRole("button", { name: "افزودن اولین دوست" }).click();
  await page.getByLabel("نام دوست", { exact: true }).fill("سارا");
  await page.locator("#personal-new-form button[type=submit]").click();
  await expect(
    page.getByRole("heading", { name: "حساب با سارا" }),
  ).toBeVisible();

  // Deleting an entry still uses its own confirmation action.
  await page.getByRole("button", { name: "ثبت طلب من" }).click();
  await page.getByLabel("مبلغ کل", { exact: true }).fill("50000");
  await page.locator("#personal-entry-form button[type=submit]").click();
  await expect(page.locator(".personal-balance-grid")).toContainText(
    "سارا به شما بدهکار است",
  );
  await page.locator("#person-entries .expense-row").first().click();
  await page.getByRole("button", { name: "حذف تراکنش" }).click();
  await page.getByRole("button", { name: "تأیید حذف" }).click();
  await expect(page.locator("#person-entries")).toContainText(
    "تراکنشی پیدا نشد",
  );

  await page.getByRole("button", { name: "حذف دوست", exact: true }).click();
  await expect(page.locator("#modal")).toContainText("حذف دوست");
  await page.getByRole("button", { name: "تأیید حذف" }).click();
  await expect(
    page.getByRole("heading", { name: "دوستان و حساب‌های فردی" }),
  ).toBeVisible();
  await expect(page.locator("#content")).not.toContainText("سارا");
  expect(errors).toEqual([]);
});

test("Group owner can delete a group from the group page", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const seed = Date.now();
  await page.goto("/");
  await signup(page, `delete-group-${seed}@example.com`, "یاشار");
  await page.getByRole("button", { name: "ساخت اولین گروه" }).click();
  await page.getByLabel("اسم گروه").fill("سفر آزمایشی");
  await page.locator("#group-form button[type=submit]").click();
  await expect(
    page.getByRole("heading", { name: "سفر آزمایشی" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "بستن" }).click();
  await page.getByRole("button", { name: "حذف گروه", exact: true }).click();
  await expect(page.locator("#modal")).toContainText("حذف گروه");
  await page.getByRole("button", { name: "بله، انجام بده" }).click();
  await expect(
    page.getByRole("heading", { name: "گروه‌های من" }),
  ).toBeVisible();
  await expect(page.locator("#content")).not.toContainText("سفر آزمایشی");
  expect(errors).toEqual([]);
});
