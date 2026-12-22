import { test as base, expect, type Browser, type Page } from "@playwright/test";

export interface TwoPlayers {
  host: Page;
  guest: Page;
}

export const test = base.extend<{ twoPlayers: TwoPlayers }>({
  twoPlayers: async ({ browser }, use) => {
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    try {
      await Promise.all([openLobby(host), openLobby(guest)]);
      await use({ host, guest });
    } finally {
      await Promise.all([hostContext.close(), guestContext.close()]);
    }
  }
});

async function openLobby(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator("#connection-status")).toHaveAttribute("data-connection", "connected", {
    timeout: 10_000
  });
}

export async function createRoom(page: Page, name = "Host"): Promise<string> {
  await page.locator("#display-name").fill(name);
  await page.locator("#create-room").click();
  await expect(page.locator("#room-view")).toBeVisible();
  return (await page.locator("#room-code-display").textContent()) ?? "";
}

export async function joinRoom(page: Page, code: string, name = "Guest"): Promise<void> {
  await page.locator("#display-name").fill(name);
  // The lobby no longer picks an element; the host holds fire, so the guest's join is retried
  // onto ice automatically and lands on the default ice character.
  await page.locator("#room-code").fill(code);
  await page.locator("#join-room").click();
  await expect(page.locator("#room-view")).toBeVisible();
}

export async function readyAndStart(host: Page, guest: Page): Promise<void> {
  await expect(host.locator("#seat-1 [data-name]")).toHaveText("Guest");
  await host.locator("#ready-button").click();
  await guest.locator("#ready-button").click();
  await expect(host.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
  await expect(guest.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
}

export function collectErrors(page: Page): { pageErrors: string[]; failedRequests: string[] } {
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`);
  });
  return { pageErrors, failedRequests };
}

export { expect };
export type { Browser };
