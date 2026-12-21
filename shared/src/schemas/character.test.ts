import { describe, expect, it } from "vitest";
import {
  CHARACTERS,
  CHARACTER_ELEMENT,
  CharacterSchema,
  DEFAULT_CHARACTER_BY_ELEMENT,
  ElementSchema,
  defaultCharacterForElement,
  elementForCharacter,
  type Character,
  type Element
} from "./common.js";
import { PROTOCOL_VERSION } from "../protocol/constants.js";
import {
  RoomCreateRequestSchema,
  RoomJoinRequestSchema,
  RoomSelectCharacterRequestSchema,
  RoomSelectElementRequestSchema
} from "./client-events.js";
import { ProtocolErrorSchema, RoomPlayerSchema } from "./server-events.js";

const baseCreate = {
  protocolVersion: PROTOCOL_VERSION,
  displayName: "Player",
  preferredElement: "fire"
};

const baseJoin = {
  protocolVersion: PROTOCOL_VERSION,
  roomCode: "ABC234",
  displayName: "Player",
  preferredElement: "ice"
};

describe("character catalog", () => {
  it("exposes exactly the six designed characters", () => {
    expect([...CHARACTERS]).toEqual([
      "fire-kenney",
      "fire-female",
      "fire-3d",
      "ice-kenney",
      "ice-adventurer",
      "ice-3d"
    ]);
    expect(CharacterSchema.options).toHaveLength(6);
  });

  it("maps every character to exactly one element", () => {
    expect(Object.keys(CHARACTER_ELEMENT).sort()).toEqual([...CHARACTERS].sort());
    for (const character of CHARACTERS) {
      const element = elementForCharacter(character);
      expect(ElementSchema.options).toContain(element);
      expect(character.startsWith(element)).toBe(true);
    }
    expect(elementForCharacter("fire-female")).toBe("fire");
    expect(elementForCharacter("fire-3d")).toBe("fire");
    expect(elementForCharacter("ice-adventurer")).toBe("ice");
    expect(elementForCharacter("ice-3d")).toBe("ice");
  });

  it("maps each element to its default character and back", () => {
    expect(DEFAULT_CHARACTER_BY_ELEMENT).toEqual({ fire: "fire-kenney", ice: "ice-kenney" });
    for (const element of ElementSchema.options) {
      const character = defaultCharacterForElement(element);
      expect(elementForCharacter(character)).toBe(element);
    }
    expect(defaultCharacterForElement("fire")).toBe("fire-kenney");
    expect(defaultCharacterForElement("ice")).toBe("ice-kenney");
  });
});

describe("character request schemas", () => {
  it("accepts a preferred character on create and join", () => {
    expect(
      RoomCreateRequestSchema.parse({ ...baseCreate, preferredCharacter: "fire-3d" })
        .preferredCharacter
    ).toBe("fire-3d");
    expect(
      RoomJoinRequestSchema.parse({ ...baseJoin, preferredCharacter: "ice-adventurer" })
        .preferredCharacter
    ).toBe("ice-adventurer");
  });

  it("treats the preferred character as optional", () => {
    expect(RoomCreateRequestSchema.parse(baseCreate).preferredCharacter).toBeUndefined();
    expect(RoomJoinRequestSchema.parse(baseJoin).preferredCharacter).toBeUndefined();
  });

  it("rejects unknown characters", () => {
    expect(
      RoomCreateRequestSchema.safeParse({ ...baseCreate, preferredCharacter: "fire-ninja" }).success
    ).toBe(false);
    expect(
      RoomJoinRequestSchema.safeParse({ ...baseJoin, preferredCharacter: "water-kenney" }).success
    ).toBe(false);
    expect(
      RoomSelectCharacterRequestSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room-1",
        character: "fire-kenney"
      }).success
    ).toBe(true);
    expect(
      RoomSelectCharacterRequestSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room-1",
        character: "FIRE-KENNEY"
      }).success
    ).toBe(false);
  });

  it("requires a character on the select-character event", () => {
    expect(
      RoomSelectCharacterRequestSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room-1"
      }).success
    ).toBe(false);
    // 旧事件保持原样：只接受元素。
    expect(
      RoomSelectElementRequestSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room-1",
        element: "fire"
      }).success
    ).toBe(true);
    expect(
      RoomSelectElementRequestSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room-1",
        character: "fire-kenney"
      }).success
    ).toBe(false);
  });
});

describe("character aware room payloads", () => {
  it("requires a character on every room player", () => {
    const player = {
      playerId: "player-1",
      displayName: "Player",
      element: "fire",
      character: "fire-kenney",
      ready: false,
      connectionState: "connected",
      connectionEpoch: 0
    };
    expect(RoomPlayerSchema.safeParse(player).success).toBe(true);
    const { character: _character, ...withoutCharacter } = player;
    expect(RoomPlayerSchema.safeParse(withoutCharacter).success).toBe(false);
  });

  it("includes the character-taken error code", () => {
    expect(
      ProtocolErrorSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        code: "CHARACTER_TAKEN",
        message: "That character is already taken",
        retryable: false
      }).success
    ).toBe(true);
  });

  it("keeps every character assignable to a known element type", () => {
    const character: Character = "ice-3d";
    const element: Element = elementForCharacter(character);
    expect(element).toBe("ice");
  });
});
