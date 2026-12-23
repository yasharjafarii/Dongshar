import { test, expect } from "@playwright/test";

test("installed public shell launches offline and reports offline API state without hanging", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.locator("#auth-form")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, {once:true}));
  });
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator("[data-action=retry]")).toBeVisible({timeout:15000});
    await expect(page.locator("#app")).toContainText("ارتباط");
  } finally { await context.setOffline(false); }
  await page.locator("[data-action=retry]").click();
  // An unauthenticated retry should return to login, not trap the user on the offline screen.
  await expect(page.locator("#auth-form")).toBeVisible();
});
