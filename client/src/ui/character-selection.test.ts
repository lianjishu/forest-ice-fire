import { describe, expect, it } from "vitest";
import { CHARACTERS, PROTOCOL_VERSION, type RoomState } from "@forest-ice-fire/shared";
import {
  CHARACTER_NAMES,
  characterLabelFor,
  deriveCharacterCards,
  isSelectionPhase,
  resolveCharacter,
  type CharacterRoomSnapshot
} from "./character-selection";

function room(overrides: Partial<CharacterRoomSnapshot> = {}): CharacterRoomSnapshot {
  return {
    phase: "waiting",
    players: [
      {
        playerId: "p1",
        displayName: "Host",
        element: "fire",
        character: "fire-kenney",
        ready: false
      },
      {
        playerId: "p2",
        displayName: "Guest",
        element: "ice",
        character: "ice-kenney",
        ready: false
      }
    ],
    ...overrides
  };
}

describe("character selection", () => {
  it("lists three fire characters followed by three ice characters", () => {
    expect(CHARACTERS).toEqual([
      "fire-kenney",
      "fire-female",
      "fire-3d",
      "ice-kenney",
      "ice-adventurer",
      "ice-3d"
    ]);
    expect(CHARACTERS.map((character) => CHARACTER_NAMES[character])).toEqual([
      "火 · 经典",
      "火 · 女战士",
      "火 · 3D",
      "冰 · 经典",
      "冰 · 冒险者",
      "冰 · 3D"
    ]);
  });

  it("falls back to the element default when character is missing", () => {
    expect(resolveCharacter({ element: "fire" })).toBe("fire-kenney");
    expect(resolveCharacter({ element: "ice" })).toBe("ice-kenney");
    expect(resolveCharacter({ element: "fire", character: "fire-female" })).toBe("fire-female");
    expect(characterLabelFor({ element: "ice" })).toBe("冰 · 经典");
    expect(characterLabelFor({ element: "fire", character: "fire-3d" })).toBe("火 · 3D");
  });

  it("marks the local pick, the opponent pick, and the opponent's element", () => {
    const cards = deriveCharacterCards(room(), "p1", "connected");
    const byCharacter = Object.fromEntries(cards.map((card) => [card.character, card]));

    expect(byCharacter["fire-kenney"]).toMatchObject({
      selected: true,
      disabled: false,
      status: "已选择"
    });
    expect(byCharacter["fire-female"]).toMatchObject({
      selected: false,
      disabled: false,
      status: ""
    });
    expect(byCharacter["ice-kenney"]).toMatchObject({
      selected: false,
      opponent: true,
      disabled: true,
      status: "对方：Guest"
    });
    expect(byCharacter["ice-adventurer"]).toMatchObject({
      opponent: false,
      disabled: true,
      status: "该元素已被占用"
    });
    expect(byCharacter["ice-3d"]).toMatchObject({
      opponent: false,
      disabled: true,
      status: "该元素已被占用"
    });
  });

  it("treats missing character fields in old fixtures as the element default", () => {
    const legacy = {
      players: [
        { playerId: "p1", displayName: "Host", element: "fire", ready: false },
        { playerId: "p2", displayName: "Guest", element: "ice", ready: false }
      ]
    } as unknown as CharacterRoomSnapshot;
    const cards = deriveCharacterCards(legacy, "p1", "connected");
    const byCharacter = Object.fromEntries(cards.map((card) => [card.character, card]));
    expect(byCharacter["fire-kenney"]?.selected).toBe(true);
    expect(byCharacter["ice-kenney"]).toMatchObject({
      opponent: true,
      disabled: true,
      status: "对方：Guest"
    });
    expect(byCharacter["ice-3d"]?.status).toBe("该元素已被占用");
  });

  it("locks every card while ready, disconnected, or outside the selection phases", () => {
    const ready = deriveCharacterCards(
      room({
        players: [
          {
            playerId: "p1",
            displayName: "Host",
            element: "fire",
            character: "fire-kenney",
            ready: true
          },
          {
            playerId: "p2",
            displayName: "Guest",
            element: "ice",
            character: "ice-kenney",
            ready: false
          }
        ]
      }),
      "p1",
      "connected"
    );
    expect(ready.every((card) => card.disabled)).toBe(true);

    const disconnected = deriveCharacterCards(room(), "p1", "reconnecting");
    expect(disconnected.every((card) => card.disabled)).toBe(true);

    for (const phase of ["countdown", "playing", "paused", "completed"] as const) {
      const cards = deriveCharacterCards(room({ phase }), "p1", "connected");
      expect(cards.every((card) => card.disabled)).toBe(true);
    }
    expect(isSelectionPhase("waiting")).toBe(true);
    expect(isSelectionPhase("ready")).toBe(true);
    expect(isSelectionPhase("playing")).toBe(false);
    expect(isSelectionPhase(undefined)).toBe(true);
  });

  it("keeps the local element editable while the opponent is ready", () => {
    const state = room({
      phase: "ready",
      players: [
        {
          playerId: "p1",
          displayName: "Host",
          element: "fire",
          character: "fire-female",
          ready: false
        },
        {
          playerId: "p2",
          displayName: "Guest",
          element: "ice",
          character: "ice-adventurer",
          ready: true
        }
      ]
    });
    const cards = deriveCharacterCards(state, "p1", "connected");
    const byCharacter = Object.fromEntries(cards.map((card) => [card.character, card]));
    expect(byCharacter["fire-female"]).toMatchObject({ selected: true, disabled: false });
    expect(byCharacter["fire-3d"]).toMatchObject({ disabled: false });
    expect(byCharacter["ice-adventurer"]).toMatchObject({
      opponent: true,
      disabled: true,
      status: "对方：Guest"
    });
  });

  it("disables cards when there is no local player", () => {
    const state: RoomState = {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      roomCode: "ABC234",
      revision: 1,
      phase: "waiting",
      hostPlayerId: "p1",
      levelId: null,
      players: [
        {
          playerId: "p1",
          displayName: "Host",
          element: "fire",
          character: "fire-kenney",
          ready: false,
          connectionState: "connected",
          connectionEpoch: 1
        }
      ],
      restartConfirmedPlayerIds: [],
      reconnectCountdownMs: null
    };
    const cards = deriveCharacterCards(state, null, "connected");
    expect(cards.every((card) => card.disabled)).toBe(true);
  });
});
