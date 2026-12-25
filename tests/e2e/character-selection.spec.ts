import {
  collectErrors,
  createRoom,
  expect,
  joinRoom,
  readyAndStart,
  test
} from "./fixtures/two-players";

/**
 * Character selection: six characters, each tied to one element, exclusive across the room.
 *
 * The room view is the only place the choice is made; picking a hero also picks its element. The
 * lobby no longer selects an element, so the server seeds the host with fire and the guest with
 * the other element, and each starts on that element's default character. These tests use the
 * real UI, so they also cover the character panel's card states and the room preview.
 */

test("each player can pick a different character and both see the choice", async ({
  twoPlayers
}) => {
  const { host, guest } = twoPlayers;
  const hostErrors = collectErrors(host);
  const guestErrors = collectErrors(guest);

  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");

  // No element is picked in the lobby, so each seat starts on its element's default character.
  const hostDefault = host.locator('.character-card[data-character="fire-kenney"]');
  const guestDefault = guest.locator('.character-card[data-character="ice-kenney"]');
  await expect(hostDefault).toHaveAttribute("aria-pressed", "true");
  await expect(guestDefault).toHaveAttribute("aria-pressed", "true");

  // Six cards, three per element, each with a live preview canvas.
  await expect(host.locator(".character-card")).toHaveCount(6);
  await expect(host.locator(".character-card canvas")).toHaveCount(6);

  // The other player's element is taken: every card of that element is disabled.
  await expect(host.locator('.character-card[data-character="ice-kenney"]')).toBeDisabled();
  await expect(host.locator('.character-card[data-character="ice-adventurer"]')).toBeDisabled();
  await expect(host.locator('.character-card[data-character="ice-3d"]')).toBeDisabled();
  await expect(guest.locator('.character-card[data-character="fire-kenney"]')).toBeDisabled();
  await expect(guest.locator('.character-card[data-character="fire-female"]')).toBeDisabled();
  await expect(guest.locator('.character-card[data-character="fire-3d"]')).toBeDisabled();

  // Picking a different character of the same element switches the character and keeps the element.
  await host.locator('.character-card[data-character="fire-female"]').click();
  await expect(host.locator('.character-card[data-character="fire-female"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(hostDefault).toHaveAttribute("aria-pressed", "false");
  await expect(guest.locator('.character-card[data-character="fire-female"]')).toBeDisabled();

  await guest.locator('.character-card[data-character="ice-3d"]').click();
  await expect(guest.locator('.character-card[data-character="ice-3d"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(host.locator('.character-card[data-character="ice-3d"]')).toBeDisabled();

  // Seats show the chosen character, not just the element.
  await expect(host.locator("#seat-0 [data-element]")).toContainText("火");
  await expect(guest.locator("#seat-0 [data-element]")).toContainText("火");

  await readyAndStart(host, guest);

  // The render frame carries the chosen character for both players on both screens.
  const characters = (page: typeof host) =>
    page.evaluate(() => {
      const game = window.game;
      const frame = game?.registry.get("renderFrame") as
        { players: { character: string }[] } | undefined;
      return (frame?.players.map((player) => player.character) ?? []).sort();
    });
  await expect.poll(() => characters(host), { timeout: 10_000 }).toEqual(["fire-female", "ice-3d"]);
  await expect
    .poll(() => characters(guest), { timeout: 10_000 })
    .toEqual(["fire-female", "ice-3d"]);

  expect(hostErrors).toEqual({ pageErrors: [], failedRequests: [] });
  expect(guestErrors).toEqual({ pageErrors: [], failedRequests: [] });
});

test("readying locks the character panel until the player un-readies", async ({ twoPlayers }) => {
  const { host, guest } = twoPlayers;
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");

  await host.locator("#ready-button").click();
  await expect(host.locator("#ready-button")).toHaveText("取消准备");

  // Every card is locked while ready, including the ones that were selectable before.
  for (const character of ["fire-kenney", "fire-female", "fire-3d"]) {
    await expect(host.locator(`.character-card[data-character="${character}"]`)).toBeDisabled();
  }
  // The other player is not locked by the host's ready state.
  await expect(guest.locator('.character-card[data-character="ice-adventurer"]')).toBeEnabled();

  await host.locator("#ready-button").click();
  await expect(host.locator("#ready-button")).toHaveText("准备");
  await expect(host.locator('.character-card[data-character="fire-female"]')).toBeEnabled();

  // A character change by one player clears the other player's ready state.
  await guest.locator("#ready-button").click();
  await expect(guest.locator("#ready-button")).toHaveText("取消准备");
  await host.locator('.character-card[data-character="fire-3d"]').click();
  await expect(guest.locator("#ready-button")).toHaveText("准备");
  await expect(guest.locator('.character-card[data-character="ice-kenney"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
});
