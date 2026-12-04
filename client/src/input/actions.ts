export interface NamedAction {
  axis: -1 | 0 | 1;
  jumpHeld: boolean;
  jumpPressed: boolean;
}

export const NEUTRAL_ACTION: Readonly<NamedAction> = {
  axis: 0,
  jumpHeld: false,
  jumpPressed: false
};

export const KEY_ACTIONS = {
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
  Space: "jump",
  KeyW: "jump",
  ArrowUp: "jump"
} as const;

export function isGameplayKey(code: string): boolean {
  return Object.hasOwn(KEY_ACTIONS, code);
}

export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT")
  );
}
