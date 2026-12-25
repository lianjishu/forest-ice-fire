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

function capturePlayerInputs(page: TwoPlayers["host"]): string[] {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framesent", (frame) => {
      if (frame.payload.includes('"player:input"')) frames.push(frame.payload);
    });
  });
  return frames;
}

test("desktop HUD, pause focus, and both viewports remain usable", async ({ twoPlayers }) => {
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);
  const hostInputs = capturePlayerInputs(host);
  // The fixture opens both lobby pages before the test, so their first sockets predate the
  // framesent listener; recreate them now so every gameplay input frame is observed.
  await Promise.all([host.reload(), guest.reload()]);
  await Promise.all([
    expect(host.locator("#connection-status")).toHaveAttribute("data-connection", "connected"),
    expect(guest.locator("#connection-status")).toHaveAttribute("data-connection", "connected")
  ]);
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

  // With the HUD pause button focused, Space must jump instead of activating that button.
  const inputBaseline = hostInputs.length;
  await host.keyboard.down("Space");
  try {
    await expect
      .poll(() => hostInputs.some((frame) => frame.includes('"jumpHeld":true')))
      .toBe(true);
  } finally {
    await host.keyboard.up("Space");
  }
  await expect(host.locator("#pause-view")).toBeHidden();
  await expect(host.locator("#hud-view")).toBeVisible();
  expect(hostInputs.length).toBeGreaterThan(inputBaseline);

  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});

test("room controls overlay the 16:9 canvas and cards scroll in short viewports", async ({
  twoPlayers
}) => {
  const { host, guest } = twoPlayers;
  await host.setViewportSize({ width: 1280, height: 720 });
  await guest.setViewportSize({ width: 1280, height: 720 });
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");

  // At 1280x720 the six cards should fit without an outer page scrollbar and the room
  // panel must sit inside the 16:9 stage, never below it.
  const stage = await host.locator(".stage-wrap").boundingBox();
  const panel = await host.locator("#character-panel").boundingBox();
  expect(stage).not.toBeNull();
  expect(panel).not.toBeNull();
  expect(stage!.width / stage!.height).toBeCloseTo(16 / 9, 1);
  expect(panel!.y).toBeGreaterThanOrEqual(stage!.y);
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(stage!.y + stage!.height + 1);
  expect(await host.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(
    true
  );
  await expect(host.locator("#hud-view")).toBeHidden();

  // The card grid is the designated scroll container, even when no scrollbar is needed.
  const gridAt720 = await host.locator(".character-grid").evaluate((grid) => ({
    clientHeight: grid.clientHeight,
    scrollHeight: grid.scrollHeight,
    overflowY: getComputedStyle(grid).overflowY
  }));
  expect(gridAt720.overflowY).toBe("auto");
  expect(gridAt720.scrollHeight).toBeGreaterThanOrEqual(gridAt720.clientHeight);

  // Shrink to the minimum desktop viewport: the grid must now scroll internally, the page
  // must not, and the last own-element card must remain clickable via scrollIntoView.
  for (const player of [host, guest]) {
    await player.setViewportSize({ width: 960, height: 600 });
  }
  await expect(host.locator("#room-view")).toBeVisible();
  const gridAt600 = await host.locator(".character-grid").evaluate((grid) => ({
    clientHeight: grid.clientHeight,
    scrollHeight: grid.scrollHeight,
    overflowY: getComputedStyle(grid).overflowY
  }));
  expect(gridAt600.overflowY).toBe("auto");
  expect(gridAt600.scrollHeight).toBeGreaterThan(gridAt600.clientHeight);
  expect(await host.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(
    true
  );

  // Stage stays 16:9 even at the minimum desktop width; panel still lives inside the stage.
  const shortStage = await host.locator(".stage-wrap").boundingBox();
  expect(shortStage).not.toBeNull();
  expect(shortStage!.width / shortStage!.height).toBeCloseTo(16 / 9, 1);
  await expectInsideStage(host, "#character-panel");

  // Click the host's last own (fire) card after scrolling it into view, and verify the
  // selection state actually flips — not just that the CSS overflow property is set.
  const lastFireCard = host.locator('.character-card[data-character="fire-3d"]');
  await lastFireCard.scrollIntoViewIfNeeded();
  await lastFireCard.click();
  await expect(lastFireCard).toHaveAttribute("aria-pressed", "true");

  // Same interaction on the guest side, whose own element is ice.
  const lastIceCard = guest.locator('.character-card[data-character="ice-3d"]');
  await lastIceCard.scrollIntoViewIfNeeded();
  await lastIceCard.click();
  await expect(lastIceCard).toHaveAttribute("aria-pressed", "true");

  // Keyboard-focus regression: with the grid scrolled and the last own card focused, the
  // 5px focus ring (outline 2px + offset 3px) must sit fully inside the grid's visible clip
  // region — the 5px padding/-5px margin on .character-grid reserves exactly that ring.
  // Strategy: programmatically focus the card (focus() scrolls it into view), then read the
  // computed outline metrics and compare geometry against the grid's padding box.
  await lastFireCard.focus();
  await expect(lastFireCard).toBeFocused();
  const focusGeometry = await lastFireCard.evaluate((card) => {
    const cardRect = card.getBoundingClientRect();
    const grid = card.closest(".character-grid")!;
    const gridRect = grid.getBoundingClientRect();
    const cardStyle = getComputedStyle(card);
    const outlineWidth = parseFloat(cardStyle.outlineWidth);
    const outlineOffset = parseFloat(cardStyle.outlineOffset);
    return {
      cardRect: {
        left: cardRect.left,
        top: cardRect.top,
        right: cardRect.right,
        bottom: cardRect.bottom
      },
      gridRect: {
        left: gridRect.left,
        top: gridRect.top,
        right: gridRect.right,
        bottom: gridRect.bottom
      },
      gridClientLeft: grid.clientLeft,
      gridClientTop: grid.clientTop,
      outlineWidth,
      outlineOffset,
      gridScrollTop: grid.scrollTop,
      gridScrollLeft: grid.scrollLeft,
      gridPaddingLeft: parseFloat(getComputedStyle(grid).paddingLeft),
      gridPaddingTop: parseFloat(getComputedStyle(grid).paddingTop)
    };
  });
  // The grid must reserve at least outlineWidth + outlineOffset = 5px on each side so the
  // focus ring never bleeds into the scroll-clip area.
  expect(focusGeometry.gridPaddingLeft).toBeGreaterThanOrEqual(
    focusGeometry.outlineWidth + focusGeometry.outlineOffset
  );
  expect(focusGeometry.gridPaddingTop).toBeGreaterThanOrEqual(
    focusGeometry.outlineWidth + focusGeometry.outlineOffset
  );
  // Focused card must be visible inside the grid viewport (focus() scrolled it into view).
  // Use the grid's content-box rect minus padding to derive the visible clip window.
  const ringExtent = focusGeometry.outlineWidth + focusGeometry.outlineOffset;
  const visibleLeft = focusGeometry.gridRect.left + focusGeometry.gridClientLeft;
  const visibleTop = focusGeometry.gridRect.top + focusGeometry.gridClientTop;
  // The clip window extends across the grid's padding box; scrollbars (scrollbar-gutter)
  // already reserve their own strip on the right, so the padding-box right edge is safe.
  const visibleRight = focusGeometry.gridRect.right;
  const visibleBottom = focusGeometry.gridRect.bottom;
  expect(focusGeometry.cardRect.left - ringExtent).toBeGreaterThanOrEqual(visibleLeft - 1);
  expect(focusGeometry.cardRect.top - ringExtent).toBeGreaterThanOrEqual(visibleTop - 1);
  expect(focusGeometry.cardRect.right + ringExtent).toBeLessThanOrEqual(visibleRight + 1);
  expect(focusGeometry.cardRect.bottom + ringExtent).toBeLessThanOrEqual(visibleBottom + 1);

  // Restore 1280x720 before finishing so subsequent assertions in this test (if extended)
  // start from the documented main viewport.
  await host.setViewportSize({ width: 1280, height: 720 });
  await guest.setViewportSize({ width: 1280, height: 720 });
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
