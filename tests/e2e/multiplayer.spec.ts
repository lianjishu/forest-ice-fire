import {
  test,
  expect,
  collectErrors,
  createRoom,
  joinRoom,
  readyAndStart
} from "./fixtures/two-players";

test("two desktop players can create, join, move, pause, and reconnect", async ({ twoPlayers }) => {
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);

  const code = await createRoom(host, "<b>Host</b>");
  await expect(host.locator("#seat-0 [data-name]")).toHaveText("<b>Host</b>");
  await expect(host.locator("#seat-0 img")).toHaveCount(0);
  await joinRoom(guest, code, "Guest");
  await readyAndStart(host, guest);

  await expect(host.locator("#countdown-view")).toBeHidden({ timeout: 10_000 });
  await expect(guest.locator("#countdown-view")).toBeHidden({ timeout: 10_000 });
  const hostPlayerId = await host.evaluate(() => {
    const game = window.game;
    const store = game?.registry.get("store") as
      { getState(): { localPlayerId: string | null } } | undefined;
    return store?.getState().localPlayerId;
  });
  expect(hostPlayerId).toBeTruthy();
  const remoteHostX = () =>
    guest.evaluate((playerId) => {
      const game = window.game;
      const frame = game?.registry.get("renderFrame") as
        { players: { playerId: string; x: number }[] } | undefined;
      return frame?.players.find((player) => player.playerId === playerId)?.x ?? 0;
    }, hostPlayerId);
  const before = await remoteHostX();
  const hostSnapshotX = () =>
    host.evaluate((playerId) => {
      const game = window.game;
      const store = game?.registry.get("store") as
        | { getState(): { snapshot: { players: { playerId: string; x: number }[] } | null } }
        | undefined;
      return (
        store?.getState().snapshot?.players.find((player) => player.playerId === playerId)?.x ?? 0
      );
    }, hostPlayerId);
  const hostBefore = await hostSnapshotX();
  await host.bringToFront();
  await host.keyboard.down("KeyD");
  await expect.poll(hostSnapshotX, { timeout: 5000 }).toBeGreaterThan(hostBefore + 20);
  await expect.poll(remoteHostX, { timeout: 5000 }).toBeGreaterThan(before + 20);
  await host.keyboard.up("KeyD");

  await host.keyboard.press("Escape");
  await expect(host.locator("#pause-view")).toBeVisible();
  await expect(guest.locator("#pause-view")).toBeVisible();
  await guest.locator("#resume-button").click();
  await expect(host.locator("#pause-view")).toBeHidden();
  await expect(guest.locator("#pause-view")).toBeHidden();

  const roomBeforeRefresh = await host.locator("#room-code-display").textContent();
  await host.reload();
  await expect(host.locator("#room-view")).toBeVisible({ timeout: 10_000 });
  await expect(host.locator("#room-code-display")).toHaveText(roomBeforeRefresh ?? "");
  await expect(host.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
  await expect(host.locator("#seat-0 [data-name]")).toHaveText("<b>Host</b>");

  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});

test("shows room and element errors without leaving the lobby", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/");
  await expect(page.locator("#connection-status")).toHaveAttribute("data-connection", "connected");
  await page.locator("#display-name").fill("Visitor");
  await page.locator("#room-code").fill("ZZZZZZ");
  await page.locator("#join-room").click();
  await expect(page.locator("#error-message")).toContainText("Room not found");
  await expect(page.locator("#lobby-view")).toBeVisible();
  expect(errors).toEqual({ pageErrors: [], failedRequests: [] });
});
