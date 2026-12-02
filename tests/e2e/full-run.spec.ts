import {
  collectErrors,
  createRoom,
  expect,
  joinRoom,
  readyAndStart,
  test
} from "./fixtures/two-players";
import { FULL_RUN_ROUTES } from "./fixtures/full-run-routes";
import { driveRoute, readLocalView, waitForLevelPlaying } from "./fixtures/full-run-driver";

/**
 * Phase 5 exit condition: two independent browser contexts, real keyboard input only,
 * forest-01 -> ice-cave-01 -> fire-01 -> result screen. No state injection, no deterministic
 * level fixtures, no background intervention; every wait is an authoritative position or
 * phase condition. Routes are verified against the real shared simulation (see
 * fixtures/full-run-routes.ts).
 */
test("two real keyboard players clear all three levels and reach the result screen", async ({
  twoPlayers
}) => {
  test.setTimeout(300_000);
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);

  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");
  await readyAndStart(host, guest);
  await expect(host.locator("#countdown-view")).toBeHidden({ timeout: 15_000 });
  await expect(guest.locator("#countdown-view")).toBeHidden({ timeout: 15_000 });

  const attemptIds: string[] = [];
  let runId: string | null = null;

  for (const route of FULL_RUN_ROUTES) {
    const hostView = await waitForLevelPlaying(host, route.levelId, 20_000);
    const guestView = await waitForLevelPlaying(guest, route.levelId, 20_000);
    expect(hostView.levelAttemptId).toBe(guestView.levelAttemptId);
    if (runId === null) runId = hostView.runId;
    expect(hostView.runId, "runId must stay constant across levels").toBe(runId);
    expect(attemptIds, "each level must start a fresh levelAttemptId").not.toContain(
      hostView.levelAttemptId
    );
    attemptIds.push(hostView.levelAttemptId);

    // Fire (host) runs the whole route first and then holds its exit.
    await host.bringToFront();
    await driveRoute(host, route.fire, `host/fire ${route.levelId}`);
    await expect(host.locator('.hud-player[data-element="fire"] .hud-player-gems')).toHaveText(
      `宝石 ${route.fireGems}/${route.fireGems}`,
      { timeout: 5_000 }
    );

    // Ice (guest) runs its route while the host stands still on the fire exit.
    await guest.bringToFront();
    await driveRoute(guest, route.ice, `guest/ice ${route.levelId}`);
    await expect(guest.locator('.hud-player[data-element="ice"] .hud-player-gems')).toHaveText(
      `宝石 ${route.iceGems}/${route.iceGems}`,
      { timeout: 5_000 }
    );
    await expect(host.locator('.hud-player[data-element="ice"] .hud-player-gems')).toHaveText(
      `宝石 ${route.iceGems}/${route.iceGems}`,
      { timeout: 5_000 }
    );

    // Both players standing on their own exits with all gems -> authoritative level clear.
    await expect
      .poll(async () => (await readLocalView(host))?.phase ?? "", { timeout: 15_000 })
      .toBe("level-cleared");
    await expect
      .poll(async () => (await readLocalView(guest))?.phase ?? "", { timeout: 15_000 })
      .toBe("level-cleared");
  }

  await expect(host.locator("#result-view")).toBeVisible({ timeout: 15_000 });
  await expect(guest.locator("#result-view")).toBeVisible({ timeout: 15_000 });
  await expect(host.locator("#result-summary")).toContainText("双人通关");
  const summary = (await host.locator("#result-summary").textContent()) ?? "";
  const elapsedSeconds = Number(/总用时 ([\d.]+) 秒/.exec(summary)?.[1] ?? "0");
  expect(elapsedSeconds, "result must report a positive total time").toBeGreaterThan(0);

  await expect(host.locator("#result-player-stats li")).toHaveCount(2);
  await expect(
    host.locator("#result-player-stats li").filter({ hasText: "Host · 火" })
  ).toContainText("宝石 12 · 死亡 0");
  await expect(
    host.locator("#result-player-stats li").filter({ hasText: "Guest · 冰" })
  ).toContainText("宝石 12 · 死亡 0");
  await expect(guest.locator("#result-player-stats li")).toHaveCount(2);

  await expect(host.locator("#restart-button")).toBeVisible();
  await expect(host.locator("#restart-button")).toBeEnabled();
  await expect(guest.locator("#restart-button")).toBeVisible();
  await expect(guest.locator("#restart-button")).toBeEnabled();

  expect(attemptIds).toHaveLength(3);
  expect(new Set(attemptIds).size).toBe(3);
  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});
