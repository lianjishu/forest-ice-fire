import type { Page } from "@playwright/test";
import { collectErrors, createRoom, expect, joinRoom, test } from "./fixtures/two-players";

function capturePlayerInputs(page: Page): string[] {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framesent", (frame) => {
      if (frame.payload.includes('"player:input"')) frames.push(frame.payload);
    });
  });
  return frames;
}

function activeScenes(page: Page): Promise<string[] | undefined> {
  return page.evaluate(() => window.game?.scene.getScenes(true).map((scene) => scene.scene.key));
}

test("forest preview is read-only and gameplay restores input", async ({ twoPlayers }) => {
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);
  const hostInputs = capturePlayerInputs(host);
  const guestInputs = capturePlayerInputs(guest);
  // The fixture opens both lobby pages before handing them to the test, so their first sockets
  // predate the listeners. Recreate those sockets now, still before room creation, to observe
  // every application frame rather than injecting a protocol-level test hook.
  await Promise.all([host.reload(), guest.reload()]);
  await Promise.all([
    expect(host.locator("#connection-status")).toHaveAttribute("data-connection", "connected"),
    expect(guest.locator("#connection-status")).toHaveAttribute("data-connection", "connected")
  ]);
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");
  await expect(host.locator("#game canvas")).toBeVisible();
  await expect(host.locator("#room-view")).toBeVisible();
  await expect(host.locator("#hud-view")).toBeHidden();
  await expect.poll(() => activeScenes(host)).toEqual(["room-preview"]);
  await expect.poll(() => activeScenes(guest)).toEqual(["room-preview"]);

  for (const page of [host, guest]) {
    await page.bringToFront();
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("Space");
    await page.waitForTimeout(300);
    await page.keyboard.up("Space");
    await page.keyboard.up("ArrowRight");
  }
  await host.waitForTimeout(300);
  expect(hostInputs).toEqual([]);
  expect(guestInputs).toEqual([]);
  expect(await activeScenes(host)).toEqual(["room-preview"]);
  expect(await activeScenes(guest)).toEqual(["room-preview"]);

  await expect(host.locator("#seat-1 [data-name]")).toHaveText("Guest");
  await host.locator("#ready-button").click();
  await guest.locator("#ready-button").click();
  // Assert before readyAndStart(): that helper waits for playing/HUD, which is too late to
  // prove the room UI disappears at the start of countdown.
  await expect(host.locator("#countdown-view")).toBeVisible({ timeout: 10_000 });
  await expect(host.locator("#room-view")).toBeHidden();
  await expect(guest.locator("#room-view")).toBeHidden();
  await expect.poll(() => activeScenes(host)).toEqual(["gameplay"]);
  await expect.poll(() => activeScenes(guest)).toEqual(["gameplay"]);
  await expect(host.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
  await expect(guest.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
  await expect(host.locator("#countdown-view")).toBeHidden({ timeout: 10_000 });
  await host.bringToFront();
  await expect.poll(() => hostInputs.length, { timeout: 3_000 }).toBeGreaterThan(0);
  const inputBaseline = hostInputs.length;
  await host.keyboard.down("ArrowRight");
  try {
    await expect.poll(() => hostInputs.length).toBeGreaterThan(inputBaseline);
  } finally {
    await host.keyboard.up("ArrowRight");
  }
  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});

test("room code copies by mouse and keyboard and its confirmation resets", async ({
  twoPlayers
}) => {
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);
  await host.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");
  const roomCode = host.locator("#room-code-display");

  await roomCode.hover();
  await expect(roomCode).toHaveAttribute("title", "点击复制房间码");
  await roomCode.click();
  await expect(roomCode).toHaveAttribute("data-copied", "true");
  await expect.poll(() => host.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await expect(roomCode).not.toHaveAttribute("data-copied", "true", { timeout: 3_000 });

  await roomCode.press("Enter");
  await expect(roomCode).toHaveAttribute("data-copied", "true");
  await expect.poll(() => host.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await expect(roomCode).not.toHaveAttribute("data-copied", "true", { timeout: 3_000 });

  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});
