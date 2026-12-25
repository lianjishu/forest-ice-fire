import {
  isEditableTarget,
  isGameplayKey,
  KEY_ACTIONS,
  NEUTRAL_ACTION,
  type NamedAction
} from "./actions";

export interface ActionSampler {
  sample(): NamedAction;
  clear(): void;
  dispose(): void;
}

/** Elements that activate themselves natively when Space is pressed. */
function isNativeActivationTarget(target: EventTarget | null): boolean {
  if (typeof HTMLButtonElement !== "undefined" && target instanceof HTMLButtonElement) return true;
  if (typeof HTMLAnchorElement !== "undefined" && target instanceof HTMLAnchorElement) return true;
  return false;
}

export function createActionSampler(target: Window = window): ActionSampler {
  const held = new Set<string>();
  let jumpPressed = false;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isEditableTarget(event.target) || !isGameplayKey(event.code)) return;
    // Leave Space alone when it is the browser's native activation for a focused button/link, so
    // room and HUD controls still respond to the keyboard while the gameplay sampler is attached.
    if (event.code === "Space" && isNativeActivationTarget(event.target)) return;
    if (KEY_ACTIONS[event.code as keyof typeof KEY_ACTIONS] === "jump" && !held.has(event.code)) {
      jumpPressed = true;
    }
    held.add(event.code);
    if (event.code.startsWith("Arrow") || event.code === "Space") event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.code);
  };
  const onBlur = (): void => {
    held.clear();
    jumpPressed = false;
  };
  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", onBlur);

  return {
    sample() {
      if (isEditableTarget(target.document.activeElement)) {
        held.clear();
        jumpPressed = false;
        return { ...NEUTRAL_ACTION };
      }
      const left = held.has("KeyA") || held.has("ArrowLeft");
      const right = held.has("KeyD") || held.has("ArrowRight");
      const action: NamedAction = {
        axis: left === right ? 0 : left ? -1 : 1,
        jumpHeld: held.has("Space") || held.has("KeyW") || held.has("ArrowUp"),
        jumpPressed
      };
      jumpPressed = false;
      return action;
    },
    clear() {
      held.clear();
      jumpPressed = false;
    },
    dispose() {
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      target.removeEventListener("blur", onBlur);
    }
  };
}
