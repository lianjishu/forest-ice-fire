import {
  CHARACTERS,
  CHARACTER_ELEMENT,
  defaultCharacterForElement,
  type Character,
  type Element,
  type RoomState
} from "@forest-ice-fire/shared";
import type { AppState } from "../app/store";

export const CHARACTER_NAMES: Record<Character, string> = {
  "fire-kenney": "火 · 经典",
  "fire-female": "火 · 女战士",
  "fire-3d": "火 · 3D",
  "ice-kenney": "冰 · 经典",
  "ice-adventurer": "冰 · 冒险者",
  "ice-3d": "冰 · 3D"
};

export interface CharacterCarrier {
  readonly element: Element;
  readonly character?: Character;
}

/** Old room payloads (and inline test fixtures) may omit `character`; tolerate that shape. */
export interface CharacterRoomPlayer extends CharacterCarrier {
  readonly playerId: string;
  readonly displayName: string;
  readonly ready?: boolean;
}

export interface CharacterRoomSnapshot {
  readonly phase?: RoomState["phase"];
  readonly players: readonly CharacterRoomPlayer[];
}

export function isCharacter(value: string | undefined): value is Character {
  return value !== undefined && Object.hasOwn(CHARACTER_ELEMENT, value);
}

export function resolveCharacter(player: CharacterCarrier): Character {
  if (isCharacter(player.character)) return player.character;
  const element: Element = player.element === "ice" ? "ice" : "fire";
  return defaultCharacterForElement(element);
}

export function characterLabelFor(player: CharacterCarrier): string {
  return CHARACTER_NAMES[resolveCharacter(player)];
}

/** Character choices are only editable while the room is waiting for players to ready up. */
export function isSelectionPhase(phase: RoomState["phase"] | undefined): boolean {
  return phase === undefined || phase === "waiting" || phase === "ready";
}

export interface CharacterCardView {
  readonly character: Character;
  readonly element: Element;
  readonly selected: boolean;
  readonly opponent: boolean;
  readonly disabled: boolean;
  readonly status: string;
}

export function deriveCharacterCards(
  room: CharacterRoomSnapshot,
  localPlayerId: string | null,
  connection: AppState["connection"]
): CharacterCardView[] {
  const local = room.players.find((player) => player.playerId === localPlayerId) ?? null;
  const opponent =
    localPlayerId === null
      ? null
      : (room.players.find((player) => player.playerId !== localPlayerId) ?? null);
  const localCharacter = local ? resolveCharacter(local) : null;
  const opponentCharacter = opponent ? resolveCharacter(opponent) : null;
  const locked =
    connection !== "connected" ||
    local === null ||
    !isSelectionPhase(room.phase) ||
    local.ready === true;

  return CHARACTERS.map((character) => {
    const element = CHARACTER_ELEMENT[character];
    const selected = localCharacter === character;
    const opponentSelected = opponentCharacter === character;
    const elementTaken = opponent !== null && opponent.element === element;
    let status = "";
    if (opponentSelected && opponent) status = `对方：${opponent.displayName}`;
    else if (selected) status = "已选择";
    else if (elementTaken) status = "该元素已被占用";
    return {
      character,
      element,
      selected,
      opponent: opponentSelected,
      disabled: locked || opponentSelected || elementTaken,
      status
    };
  });
}
