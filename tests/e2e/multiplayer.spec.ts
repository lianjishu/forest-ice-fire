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
  const readCameraBounds = () =>
    host.evaluate(() => {
      const game = window.game;
      const frame = game?.registry.get("renderFrame") as
        { level: { worldWidth: number; worldHeight: number } } | undefined;
      const gameplay = game?.scene.getScene("gameplay") as
        | {
            cameras: {
              main: {
                x: number;
                y: number;
                width: number;
                height: number;
                zoom: number;
              };
            };
          }
        | null
        | undefined;
      const camera = gameplay?.cameras.main;
      if (!camera || !frame) return null;
      const halfWidth = camera.width / (2 * camera.zoom);
      const halfHeight = camera.height / (2 * camera.zoom);
      return {
        left: camera.x,
        right: camera.x + camera.width / camera.zoom,
        top: camera.y,
        bottom: camera.y + camera.height / camera.zoom,
        worldWidth: frame.level.worldWidth,
        worldHeight: frame.level.worldHeight,
        zoom: camera.zoom,
        centerX: camera.x + halfWidth,
        centerY: camera.y + halfHeight
      };
    });
  await expect.poll(readCameraBounds, { timeout: 10_000 }).not.toBeNull();
  const cameraBounds = await readCameraBounds();
  expect(cameraBounds).not.toBeNull();
  expect(cameraBounds!.zoom).toBeGreaterThan(0);
  expect(cameraBounds!.left).toBeGreaterThanOrEqual(-1);
  expect(cameraBounds!.top).toBeGreaterThanOrEqual(-1);
  expect(cameraBounds!.right).toBeLessThanOrEqual(cameraBounds!.worldWidth + 1);
  expect(cameraBounds!.bottom).toBeLessThanOrEqual(cameraBounds!.worldHeight + 1);
  expect(cameraBounds!.centerX).toBeGreaterThan(0);
  expect(cameraBounds!.centerY).toBeGreaterThan(0);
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
  // Reconnect restores the active match, not the selection room. The overlay must stay hidden.
  await expect(host.locator("#room-view")).toBeHidden({ timeout: 10_000 });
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
