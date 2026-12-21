import {
  collectErrors,
  createRoom,
  expect,
  joinRoom,
  readyAndStart,
  test,
  type TwoPlayers
} from "./fixtures/two-players";

async function expectInsideStage(page: TwoPlayers["host"], selector: string): Promise<void> {
  const stage = await page.locator(".stage-wrap").boundingBox();
  const element = await page.locator(selector).boundingBox();
  expect(stage).not.toBeNull();
  expect(element).not.toBeNull();
  expect(element!.x).toBeGreaterThanOrEqual(stage!.x);
  expect(element!.y).toBeGreaterThanOrEqual(stage!.y);
  expect(element!.x + element!.width).toBeLessThanOrEqual(stage!.x + stage!.width + 1);
  expect(element!.y + element!.height).toBeLessThanOrEqual(stage!.y + stage!.height + 1);
}

test("desktop HUD, pause focus, and both viewports remain usable", async ({ twoPlayers }) => {
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");
  await readyAndStart(host, guest);

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 }
  ]) {
    await Promise.all([host.setViewportSize(viewport), guest.setViewportSize(viewport)]);
    await expect(host.locator("#hud-view")).toBeVisible();
    await expect(guest.locator("#hud-view")).toBeVisible();
    await expect(host.locator(".hud-player")).toHaveCount(2);
    await expect(guest.locator(".hud-player")).toHaveCount(2);
    await expect(host.locator(".hud-player").nth(0)).toContainText("Host");
    await expect(host.locator(".hud-player").nth(1)).toContainText("Guest");
    await expect(host.locator(".hud-player-gems").nth(0)).toHaveText("宝石 0/3");
    await expect(host.locator(".hud-player-gems").nth(1)).toHaveText("宝石 0/3");
    await expect(host.locator(".hud-player-deaths").nth(0)).toHaveText("死亡 0");
    await expect(guest.locator(".hud-player-deaths").nth(1)).toHaveText("死亡 0");
    await expectInsideStage(host, "#hud-view");
    await expectInsideStage(guest, "#hud-view");
    for (let index = 0; index < 2; index += 1) {
      await expectInsideStage(host, `.hud-player:nth-child(${index + 1})`);
      await expectInsideStage(guest, `.hud-player:nth-child(${index + 1})`);
    }
    await expectInsideStage(host, "#pause-button");
    await expectInsideStage(guest, "#pause-button");
  }

  await host.bringToFront();
  await host.keyboard.press("Escape");
  await expect(host.locator("#pause-view")).toBeVisible();
  await expect(host.locator("#resume-button")).toBeFocused();
  await host.keyboard.press("Tab");
  await expect(host.locator("#resume-button")).toBeFocused();
  await host.keyboard.press("Shift+Tab");
  await expect(host.locator("#resume-button")).toBeFocused();

  const tickBefore = await host.evaluate(() => {
    const game = window.game;
    const store = game?.registry.get("store") as
      { getState(): { snapshot: { serverTick: number } | null } } | undefined;
    return store?.getState().snapshot?.serverTick ?? 0;
  });
  await host.locator("#resume-button").click();
  await expect(host.locator("#pause-view")).toBeHidden();
  await expect(host.locator("#pause-button")).toBeFocused();
  await expect
    .poll(() =>
      host.evaluate(() => {
        const game = window.game;
        const store = game?.registry.get("store") as
          { getState(): { snapshot: { serverTick: number } | null } } | undefined;
        return store?.getState().snapshot?.serverTick ?? 0;
      })
    )
    .toBeGreaterThan(tickBefore);
  await expect(host.locator("#pause-button")).toBeFocused();
  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});

test("completed result renders ordered player rows and traps desktop dialog focus", async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await expect(page.locator("#connection-status")).toHaveAttribute("data-connection", "connected");
  await page.evaluate(async () => {
    const modulePath = "/src/ui/overlay-controller.ts";
    const { createOverlayController } = await import(modulePath);
    const shell = document.querySelector<HTMLElement>("main")!;
    const clone = shell.cloneNode(true) as HTMLElement;
    document.body.replaceChildren(clone);
    const state = {
      connection: "connected",
      screen: "result",
      fatal: false,
      room: {
        roomCode: "ABC234",
        reconnectCountdownMs: null,
        players: [
          { playerId: "p2", displayName: "Guest", element: "ice", character: "ice-kenney" },
          { playerId: "p1", displayName: "Host", element: "fire", character: "fire-kenney" }
        ]
      },
      localPlayerId: "p1",
      snapshot: null,
      events: [],
      result: {
        elapsedTicks: 7_260,
        totalDeaths: [4, 9],
        collectedGems: [11, 14]
      },
      countdownTicks: null,
      nextLevelId: null,
      error: null
    };
    const store = {
      getState: () => state,
      setState: (patch: Partial<typeof state>) => Object.assign(state, patch),
      subscribe: () => () => {}
    };
    const commands = {
      createRoom() {},
      joinRoom() {},
      selectCharacter() {},
      setReady() {},
      leaveRoom() {},
      togglePause() {},
      restart() {}
    };
    createOverlayController(clone, store, commands);
  });

  await expect(page.locator("#result-view")).toBeVisible();
  await expect(page.locator("#result-summary")).toContainText("总用时 121.0 秒");
  await expect(page.locator("#result-player-stats li")).toHaveCount(2);
  await expect(page.locator("#result-player-stats li").nth(0)).toContainText("Guest · 冰");
  await expect(page.locator("#result-player-stats li").nth(0)).toContainText("宝石 11 · 死亡 4");
  await expect(page.locator("#result-player-stats li").nth(1)).toContainText("Host · 火");
  await expect(page.locator("#result-player-stats li").nth(1)).toContainText("宝石 14 · 死亡 9");
  await expect(page.locator("#restart-button")).toBeEnabled();
  await expect(page.locator("#restart-button")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#result-leave")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#restart-button")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#result-leave")).toBeFocused();
  await expectInsideStage(page, "#result-view");
  await expectInsideStage(page, "#result-player-stats");
  await expectInsideStage(page, ".result-actions");
});
