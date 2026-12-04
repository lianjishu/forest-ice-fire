import { expect, test } from "@playwright/test";

test("loads the desktop lobby and connects to the server", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");

  await expect(page.locator(".brand")).toHaveText("FOREST / ICE / FIRE");
  await expect(page.locator("#connection-status")).toHaveAttribute("data-connection", "connected", {
    timeout: 10_000
  });
  await expect(page.locator("#lobby-view")).toBeVisible();
  await expect(page.locator("#game canvas")).toBeVisible();
  expect(pageErrors).toEqual([]);
});
