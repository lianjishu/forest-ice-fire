import type Phaser from "phaser";
import type { Character, Platform } from "@forest-ice-fire/shared";
import {
  CHARACTER_ART_HEIGHT,
  characterTexture,
  readStripMeta,
  stripAnimationKey,
  stripMetaKey,
  type KenneyPose,
  type OptionAPose,
  type StripAnimation,
  type StripMeta
} from "./art-assets";
import { CHARACTER_RENDER_HEIGHT, CHARACTER_RENDER_WIDTH, type RenderPlayer } from "./render-state";

/** Depth band the player sprites are drawn in; scenery sits below 0. */
const CHARACTER_DEPTH = 10;
/** Body height maps to the sprite's opaque area, so feet land on the physics-body bottom. */
const SPRITE_SCALE = CHARACTER_RENDER_HEIGHT / CHARACTER_ART_HEIGHT;
/** Horizontal speed above which a walk/run cycle plays instead of the idle pose. */
const WALK_SPEED_THRESHOLD = 12;

/**
 * One player's on-screen character.
 *
 * The snapshot is the truth: position, facing, alive and invulnerable come from the server (or its
 * interpolation). A view may only *decorate* that - poses, squash and stretch, flashing, shadows.
 * It never moves the body.
 */
export interface CharacterSprite {
  readonly character: Character;
  update(player: RenderPlayer, dtSeconds: number, nowMs: number): void;
  destroy(): void;
}

export function createCharacterSprite(
  scene: Phaser.Scene,
  player: RenderPlayer,
  platforms: readonly Platform[]
): CharacterSprite {
  switch (player.character) {
    case "fire-female":
    case "ice-adventurer":
      return new OptionASprite(scene, player.character, platforms);
    case "fire-3d":
    case "ice-3d":
      return new StripSprite(scene, player.character);
    default:
      return new KenneySprite(scene, player.character);
  }
}

/**
 * Derive the discrete events the pose logic needs from two consecutive snapshots.
 *
 * The server only sends positions and flags, so `jump`, `land`, `stopped`, `died` and `respawned`
 * are inferred here. A long horizontal jump is a teleport (respawn or level change) and is
 * reported as a respawn, which clears the death animation and the walk distance.
 */
export interface CharacterEvents {
  jump: boolean;
  land: boolean;
  stopped: boolean;
  died: boolean;
  respawned: boolean;
}

/** A jump of more than this many pixels in one frame is a teleport, not a walk. */
export const TELEPORT_PX = 40;

const NO_EVENTS: CharacterEvents = {
  jump: false,
  land: false,
  stopped: false,
  died: false,
  respawned: false
};

export function deriveEvents(previous: RenderPlayer | null, next: RenderPlayer): CharacterEvents {
  if (!previous) return NO_EVENTS;
  const died = previous.alive && !next.alive;
  const respawned = (!previous.alive && next.alive) || Math.abs(next.x - previous.x) > TELEPORT_PX;
  const becameGrounded = next.grounded && !previous.grounded;
  // Walking off a ledge starts a fall; only a rise is a jump.
  const jump =
    next.alive && !died && !respawned && !next.grounded && next.vy < 0 && previous.grounded;
  const land = next.alive && !respawned && becameGrounded;
  const stopped =
    next.alive &&
    next.grounded &&
    previous.grounded &&
    Math.abs(previous.vx) > WALK_SPEED_THRESHOLD &&
    Math.abs(next.vx) <= WALK_SPEED_THRESHOLD;
  return { jump, land, stopped, died, respawned };
}

/** The original five-pose renderer, now keyed by character instead of element. */
const KENNEY_WALK_FRAME_MS = 140;
const KENNEY_INVULNERABLE_ALPHA = 0.45;

class KenneySprite implements CharacterSprite {
  private readonly image: Phaser.GameObjects.Image;

  constructor(
    scene: Phaser.Scene,
    readonly character: "fire-kenney" | "ice-kenney"
  ) {
    this.image = scene.add
      .image(0, 0, characterTexture(character, "stand"))
      .setOrigin(0.5, 1)
      .setScale(SPRITE_SCALE)
      .setDepth(CHARACTER_DEPTH);
  }

  update(player: RenderPlayer, _dtSeconds: number, nowMs: number): void {
    this.image.setVisible(player.alive);
    if (!player.alive) return;
    const pose = kenneyPose(player, nowMs);
    const key = characterTexture(this.character, pose);
    if (this.image.texture.key !== key) this.image.setTexture(key);
    this.image.setPosition(
      player.x + CHARACTER_RENDER_WIDTH / 2,
      player.y + CHARACTER_RENDER_HEIGHT
    );
    this.image.setFlipX(player.facing < 0);
    this.image.setAlpha(player.invulnerable ? KENNEY_INVULNERABLE_ALPHA : 1);
  }

  destroy(): void {
    this.image.destroy();
  }
}

/** Pure, so the pose rules can be tested without Phaser. */
export function kenneyPose(player: RenderPlayer, nowMs: number): KenneyPose {
  if (!player.grounded) return player.vy < 0 ? "jump" : "fall";
  if (Math.abs(player.vx) > WALK_SPEED_THRESHOLD) {
    return Math.floor(nowMs / KENNEY_WALK_FRAME_MS) % 2 === 0 ? "walk1" : "walk2";
  }
  return "stand";
}

/** Half of the idle/stand breathing cycle: a full breath is about one second. */
const BREATH_HALF_MS = 520;
/**
 * Ground covered between one walking pose and the next, in world pixels.
 *
 * One `walk1` -> `walk2` -> `walk1` cycle covers one boot-spread of ground (32.5 art px), which is
 * only 10.2 world px at the game's scale of 30/96. Each pose is held for two cycles: about 20
 * world px, or 11 pose changes per second at walking speed.
 */
export const WALK_CYCLE_ART_PX = 32.5;
export const WALK_CYCLES_PER_POSE = 2;
export const WALK_FRAME_DISTANCE =
  WALK_CYCLES_PER_POSE * WALK_CYCLE_ART_PX * (CHARACTER_RENDER_HEIGHT / CHARACTER_ART_HEIGHT);
/** How long the skid pose is held after the body stops. */
const SKID_MS = 180;
/** How long each cheer frame is held. */
const CHEER_FRAME_MS = 220;
/** Squash and stretch strengths and their easing time. */
const JUMP_STRETCH_Y = 0.2;
const JUMP_STRETCH_X = -0.15;
const LAND_SQUASH_Y = -0.2;
const LAND_SQUASH_X = 0.2;
const STRETCH_MS = 190;
/** The dying body shrinks and fades out over this long. */
const DEATH_FADE_MS = 700;
const DEATH_SHRINK = 0.8;
/** Invulnerability blinks between full alpha and this, at about 10 Hz. */
const BLINK_LOW_ALPHA = 0.35;
const BLINK_HALF_PERIOD_MS = 50;

interface PoseState {
  pose: OptionAPose;
  stretchX: number;
  stretchY: number;
  fade: number;
  alpha: number;
}

interface PoseMemory {
  walkDistance: number;
  lastX: number | null;
  breathClockMs: number;
  skidUntilMs: number;
  deathAtMs: number | null;
  deathX: number;
  deathY: number;
  cheering: boolean;
  cheerClockMs: number;
  stretchKind: "none" | "jump" | "land";
  stretchStartMs: number;
}

function createPoseMemory(): PoseMemory {
  return {
    walkDistance: 0,
    lastX: null,
    breathClockMs: 0,
    skidUntilMs: 0,
    deathAtMs: null,
    deathX: 0,
    deathY: 0,
    cheering: false,
    cheerClockMs: 0,
    stretchKind: "none",
    stretchStartMs: 0
  };
}

function resetPoseMemory(memory: PoseMemory): void {
  memory.walkDistance = 0;
  memory.breathClockMs = 0;
  memory.skidUntilMs = 0;
  memory.deathAtMs = null;
  memory.cheering = false;
  memory.cheerClockMs = 0;
  memory.stretchKind = "none";
}

function easeOutCubic(t: number): number {
  const inverse = 1 - t;
  return 1 - inverse * inverse * inverse;
}

/** A damped ease that overshoots once on its way back to 1. */
function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/**
 * Option A: the flat 2D Kenney Female/Adventurer characters with more poses and motion.
 *
 * Adds a breathing idle, a walk cycle advanced by the distance travelled, a skid pose on stopping,
 * a hurt pose where the body died, cheer poses, squash and stretch, an invulnerability blink and a
 * ground shadow. The body itself is never moved by any of this.
 */
class OptionASprite implements CharacterSprite {
  private readonly image: Phaser.GameObjects.Image;
  private readonly shadow: GroundShadow;
  private readonly memory = createPoseMemory();
  private previous: RenderPlayer | null = null;

  constructor(
    scene: Phaser.Scene,
    readonly character: "fire-female" | "ice-adventurer",
    platforms: readonly Platform[]
  ) {
    this.image = scene.add
      .image(0, 0, characterTexture(character, "stand"))
      .setOrigin(0.5, 1)
      .setScale(SPRITE_SCALE)
      .setDepth(CHARACTER_DEPTH);
    this.shadow = new GroundShadow(scene, platforms);
  }

  update(player: RenderPlayer, dtSeconds: number, nowMs: number): void {
    const events = deriveEvents(this.previous, player);
    const state = this.nextPose(player, events, dtSeconds, nowMs);
    this.previous = { ...player };

    // A dead body is shown where it died, not at the snapshot's position.
    const dead = !player.alive;
    const x = dead ? this.memory.deathX : player.x;
    const y = dead ? this.memory.deathY : player.y;
    const feet = y + CHARACTER_RENDER_HEIGHT;

    const key = characterTexture(this.character, state.pose);
    if (this.image.texture.key !== key) this.image.setTexture(key);
    // The origin is (0.5, 1), so the sprite grows from its feet: the character never floats above
    // the ground nor sinks into it, whatever the squash and stretch does.
    this.image.setPosition(x + CHARACTER_RENDER_WIDTH / 2, feet);
    this.image.setFlipX(player.facing < 0);
    this.image.setScale(SPRITE_SCALE * state.stretchX, SPRITE_SCALE * state.stretchY);
    this.image.setAlpha(state.alpha * (1 - state.fade));
    this.shadow.update(player, x, y, !dead);
  }

  destroy(): void {
    this.shadow.destroy();
    this.image.destroy();
  }

  private nextPose(
    player: RenderPlayer,
    events: CharacterEvents,
    dtSeconds: number,
    nowMs: number
  ): PoseState {
    const memory = this.memory;
    const travelled = memory.lastX === null ? 0 : Math.abs(player.x - memory.lastX);
    // A level change teleports both players back to the spawn; nothing of the old level carries
    // over, including the cheer.
    if (memory.lastX !== null && travelled > TELEPORT_PX) resetPoseMemory(memory);
    if (events.respawned) memory.deathAtMs = null;
    if (player.cheering && !memory.cheering) {
      memory.cheering = true;
      memory.cheerClockMs = 0;
    } else if (!player.cheering && memory.cheering) {
      memory.cheering = false;
      memory.cheerClockMs = 0;
    }
    if (events.died) {
      memory.deathAtMs = nowMs;
      memory.deathX = player.x;
      memory.deathY = player.y;
      memory.cheering = false;
      memory.stretchKind = "none";
    }
    if (events.jump) {
      memory.stretchKind = "jump";
      memory.stretchStartMs = nowMs;
    } else if (events.land) {
      memory.stretchKind = "land";
      memory.stretchStartMs = nowMs;
    }
    if (events.stopped && player.grounded && player.alive && !memory.cheering) {
      // The game has no acceleration, so the body stops dead in one tick. The skid pose is only
      // decoration: it never holds the body back.
      memory.skidUntilMs = nowMs + SKID_MS;
    }

    // Advance the walk by the distance actually travelled, so the feet match the ground.
    if (player.alive && travelled < TELEPORT_PX) memory.walkDistance += travelled;
    memory.lastX = player.x;
    memory.breathClockMs += dtSeconds * 1000;
    memory.cheerClockMs += dtSeconds * 1000;

    const stretch = stretchAt(memory, nowMs);
    if (!player.alive) {
      // The body is gone for a second before it respawns: show the hurt pose where it died,
      // shrinking and fading out. A controller that first sees the body already dead (level
      // rebuild, late join) records the spot here instead of drawing at the origin.
      if (memory.deathAtMs === null) {
        memory.deathAtMs = nowMs;
        memory.deathX = player.x;
        memory.deathY = player.y;
      }
      const fade = Math.min(1, Math.max(0, (nowMs - memory.deathAtMs) / DEATH_FADE_MS));
      const shrink = 1 - (1 - DEATH_SHRINK) * fade;
      return { pose: "hurt", stretchX: shrink, stretchY: shrink, fade, alpha: 1 };
    }

    let pose: OptionAPose;
    if (!player.grounded) {
      pose = player.vy < 0 ? "jump" : "fall";
    } else if (memory.cheering) {
      pose = Math.floor(memory.cheerClockMs / CHEER_FRAME_MS) % 2 === 0 ? "cheer1" : "cheer2";
    } else if (Math.abs(player.vx) > WALK_SPEED_THRESHOLD) {
      pose = Math.floor(memory.walkDistance / WALK_FRAME_DISTANCE) % 2 === 0 ? "walk1" : "walk2";
    } else if (nowMs < memory.skidUntilMs) {
      pose = "skid";
    } else {
      pose = Math.floor(memory.breathClockMs / BREATH_HALF_MS) % 2 === 0 ? "idle" : "stand";
    }
    const alpha = player.invulnerable
      ? Math.floor(nowMs / BLINK_HALF_PERIOD_MS) % 2 === 0
        ? 1
        : BLINK_LOW_ALPHA
      : 1;
    return { pose, stretchX: stretch.x, stretchY: stretch.y, fade: 0, alpha };
  }
}

function stretchAt(memory: PoseMemory, nowMs: number): { x: number; y: number } {
  if (memory.stretchKind === "none") return { x: 1, y: 1 };
  const t = Math.min(1, Math.max(0, (nowMs - memory.stretchStartMs) / STRETCH_MS));
  if (memory.stretchKind === "jump") {
    const amount = 1 - easeOutCubic(t);
    return { x: 1 + JUMP_STRETCH_X * amount, y: 1 + JUMP_STRETCH_Y * amount };
  }
  const amount = 1 - easeOutBack(t);
  return { x: 1 + LAND_SQUASH_X * amount, y: 1 + LAND_SQUASH_Y * amount };
}

/** Alpha of the contact shadow when the body is standing on the ground. */
const SHADOW_ALPHA = 0.3;
const SHADOW_RADIUS = 11;
const SHADOW_HEIGHT = 5;
/** The shadow has faded out completely this many pixels above the ground. */
const SHADOW_FADE_HEIGHT = 190;
/** Above the platform art (depth -10) and below the character. */
const SHADOW_DEPTH = -9;
/** Tolerance for "the feet are exactly on this platform". */
const SHADOW_EPSILON = 0.5;

/**
 * A soft dark ellipse on the ground the body is standing on or about to land on.
 *
 * Unlike the demo this knows the active level, so it needs no level inference: it just looks for
 * the nearest platform top at or below the feet.
 */
class GroundShadow {
  private readonly graphics: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    private readonly platforms: readonly Platform[]
  ) {
    this.graphics = scene.add.graphics().setDepth(SHADOW_DEPTH);
    this.graphics.setVisible(false);
  }

  update(player: RenderPlayer, x: number, y: number, visible: boolean): void {
    const ground = visible && player.alive ? this.groundUnder(x, y) : null;
    if (ground === null) {
      this.graphics.setVisible(false);
      return;
    }
    const height = Math.max(0, ground - (y + CHARACTER_RENDER_HEIGHT));
    const closeness = Math.max(0, 1 - height / SHADOW_FADE_HEIGHT);
    const radius = SHADOW_RADIUS * (0.55 + 0.45 * closeness);
    this.graphics.setVisible(true);
    this.graphics.clear();
    this.graphics.setAlpha(SHADOW_ALPHA * (0.35 + 0.65 * closeness));
    this.graphics.fillStyle(0x000000, 1);
    this.graphics.fillEllipse(
      x + CHARACTER_RENDER_WIDTH / 2,
      ground + 1,
      radius * 2,
      SHADOW_HEIGHT * (0.6 + 0.4 * closeness)
    );
  }

  destroy(): void {
    this.graphics.destroy();
  }

  /** The top of the nearest platform at or below the feet, or `null` over a gap. */
  private groundUnder(x: number, y: number): number | null {
    const feet = y + CHARACTER_RENDER_HEIGHT;
    let best: number | null = null;
    for (const platform of this.platforms) {
      if (x + CHARACTER_RENDER_WIDTH <= platform.x || x >= platform.x + platform.width) continue;
      if (platform.y < feet - SHADOW_EPSILON) continue;
      if (best === null || platform.y < best) best = platform.y;
    }
    return best;
  }
}

/** Cross-fade between two 3D states, in milliseconds. */
const CROSS_FADE_MS = 80;
/** How long the landing squash and the jump stretch take, in milliseconds. */
const SQUASH_MS = 140;
const STRETCH_3D_MS = 110;
const BLINK_HZ = 10;
/**
 * The Kenney run clip runs on the spot: the hips do not translate, so no playback rate makes the
 * feet stop sliding against the ground. The rate is therefore tied to the horizontal speed and
 * clamped so the cycle stays readable.
 */
const RUN_RATE_MIN = 0.45;
const RUN_RATE_MAX = 1.8;
/** The game's own top walking speed, in world pixels per second. */
const MAX_WALK_SPEED = 220;

/** Pure frame selection, so the 3D playback can be tested without a scene. */
export function stripFrameAt(
  sinceStateMs: number,
  meta: Pick<StripMeta, "frames" | "fps">,
  animation: StripAnimation,
  vx: number
): number {
  if (meta.frames <= 1 || animation === "jump" || animation === "fall") return 0;
  const rate = animation === "run" ? runRate(vx) : 1;
  const frame = Math.floor((Math.max(0, sinceStateMs) / 1000) * meta.fps * rate);
  return ((frame % meta.frames) + meta.frames) % meta.frames;
}

/** Playback rate of the run strip for a horizontal speed. */
export function runRate(vx: number): number {
  return clamp((Math.abs(vx) / MAX_WALK_SPEED) * RUN_RATE_MAX, RUN_RATE_MIN, RUN_RATE_MAX);
}

/** Which strip the snapshot asks for. */
export function stripPoseFor(player: Pick<RenderPlayer, "grounded" | "vx" | "vy">): StripAnimation {
  if (!player.grounded) return player.vy < 0 ? "jump" : "fall";
  return Math.abs(player.vx) > WALK_SPEED_THRESHOLD ? "run" : "idle";
}

/**
 * Option B: the 3D rigged characters, pre-rendered to 2D sprite strips.
 *
 * The strips are rendered side-on facing right, so the sprite is flipped when the player faces
 * left. The frame is picked from the game clock (`scene.time.now`) instead of Phaser's animation
 * clock, so the renderer has no external time source to agree with; the Phaser animations are
 * still registered for previews that just want to `play` a strip.
 */
class StripSprite implements CharacterSprite {
  private readonly element: "fire" | "ice";
  private readonly scene: Phaser.Scene;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly metas = new Map<StripAnimation, StripMeta>();
  private readonly scale: number;
  private readonly offsetX: number;
  private readonly offsetY: number;
  /** The sprite holding the pose the character is fading away from. */
  private ghost: Phaser.GameObjects.Sprite | null = null;
  private fadeStart = 0;
  private current: StripAnimation = "idle";
  private stateStart = 0;
  private shownFrame = 0;
  private flipped = false;
  private previous: RenderPlayer | null = null;
  private squash = 0;
  private stretch = 0;
  private drawX = 0;
  private drawY = 0;
  private drawScaleX: number;
  private drawScaleY: number;

  constructor(
    scene: Phaser.Scene,
    readonly character: "fire-3d" | "ice-3d"
  ) {
    this.scene = scene;
    this.element = character === "fire-3d" ? "fire" : "ice";
    const idle = readStripMeta(scene, stripMetaKey(this.element, "idle"));
    // Scale the ~302 px tall render down onto the 30 world pixels of the body.
    this.scale = idle ? CHARACTER_RENDER_HEIGHT / idle.characterHeightPx : SPRITE_SCALE;
    this.drawScaleX = this.scale;
    this.drawScaleY = this.scale;
    this.offsetX = idle ? (idle.frameWidth / 2 - idle.bodyX) * this.scale : 0;
    this.offsetY = idle ? idle.groundPx * this.scale : 0;
    this.sprite = scene.add
      .sprite(0, 0, characterTexture(character, "idle"), 0)
      .setOrigin(0.5, 1)
      .setDepth(CHARACTER_DEPTH);
    if (scene.anims.exists(stripAnimationKey(character, "idle"))) {
      this.sprite.anims.play(stripAnimationKey(character, "idle"), true);
    }
  }

  update(player: RenderPlayer, dtSeconds: number, nowMs: number): void {
    const events = deriveEvents(this.previous, player);
    this.previous = { ...player };
    if (!player.alive) {
      this.sprite.setVisible(false);
      this.ghost?.setVisible(false);
      return;
    }
    this.sprite.setVisible(true);
    this.ghost?.setVisible(true);

    const next = stripPoseFor(player);
    if (events.respawned) {
      // A respawn teleports the body: start clean instead of cross-fading from the old pose.
      this.ghost?.destroy();
      this.ghost = null;
      this.current = next;
      this.stateStart = nowMs;
      this.shownFrame = 0;
      this.sprite.setTexture(characterTexture(this.character, next), 0);
    } else if (next !== this.current) {
      this.startCrossFade(next, nowMs);
    } else if (this.sprite.texture.key !== characterTexture(this.character, this.current)) {
      this.sprite.setTexture(characterTexture(this.character, this.current), 0);
    }
    if (events.land) this.squash = SQUASH_MS;
    if (events.jump) this.stretch = STRETCH_3D_MS;
    // The squash and the stretch are timed off the render clock, capped so a long frame cannot
    // skip the whole effect.
    const elapsed = Math.min(dtSeconds * 1000, 100);
    this.squash = Math.max(0, this.squash - elapsed);
    this.stretch = Math.max(0, this.stretch - elapsed);

    // The character's axis has to sit on the body's axis. When the sprite is mirrored the offset
    // inside the frame changes sign, so it is applied with the mirror.
    this.flipped = player.facing < 0;
    const axisOffset = this.flipped ? -this.offsetX : this.offsetX;
    this.drawX = player.x + CHARACTER_RENDER_WIDTH / 2 + axisOffset;
    this.drawY = player.y + CHARACTER_RENDER_HEIGHT + this.offsetY;
    this.sprite.setPosition(this.drawX, this.drawY);
    this.sprite.setFlipX(this.flipped);
    const squashAmount = this.squash / SQUASH_MS;
    const stretchAmount = this.stretch / STRETCH_3D_MS;
    this.drawScaleX = this.scale * (1 + 0.15 * squashAmount - 0.12 * stretchAmount);
    this.drawScaleY = this.scale * (1 - 0.15 * squashAmount + 0.12 * stretchAmount);
    this.sprite.setScale(this.drawScaleX, this.drawScaleY);

    const meta = this.metaFor(this.current);
    if (meta) {
      this.shownFrame = stripFrameAt(nowMs - this.stateStart, meta, this.current, player.vx);
      this.sprite.setFrame(this.shownFrame);
    }
    this.sprite.anims.timeScale = this.current === "run" ? runRate(player.vx) : 1;

    if (this.ghost) {
      const t = (nowMs - this.fadeStart) / CROSS_FADE_MS;
      if (t >= 1) {
        this.ghost.destroy();
        this.ghost = null;
      } else {
        this.ghost.setAlpha(1 - t);
        this.ghost.setPosition(this.drawX, this.drawY);
        this.ghost.setFlipX(this.flipped);
        this.ghost.setScale(this.drawScaleX, this.drawScaleY);
      }
    }
    this.sprite.setAlpha(
      player.invulnerable
        ? Math.floor((nowMs / 1000) * BLINK_HZ) % 2 === 0
          ? 1
          : BLINK_LOW_ALPHA
        : 1
    );
  }

  destroy(): void {
    this.ghost?.destroy();
    this.ghost = null;
    this.sprite.destroy();
  }

  private startCrossFade(next: StripAnimation, nowMs: number): void {
    const oldFrame = this.shownFrame;
    this.ghost?.destroy();
    this.ghost = this.scene.add
      .sprite(this.drawX, this.drawY, characterTexture(this.character, this.current), oldFrame)
      .setOrigin(0.5, 1)
      .setDepth(CHARACTER_DEPTH - 1)
      .setFlipX(this.flipped);
    const oldAnim = stripAnimationKey(this.character, this.current);
    if (this.scene.anims.exists(oldAnim)) this.ghost.anims.play(oldAnim, true);
    // `play` rewinds to the first frame, so the ghost is put back on the frame the old animation
    // was showing.
    this.ghost.setFrame(oldFrame);
    this.fadeStart = nowMs;
    this.current = next;
    this.stateStart = nowMs;
    this.sprite.setTexture(characterTexture(this.character, next), 0);
    const nextAnim = stripAnimationKey(this.character, next);
    if (this.scene.anims.exists(nextAnim)) this.sprite.anims.play(nextAnim, true);
  }

  private metaFor(animation: StripAnimation): StripMeta | null {
    const cached = this.metas.get(animation);
    if (cached) return cached;
    const meta = readStripMeta(this.scene, stripMetaKey(this.element, animation));
    if (meta) this.metas.set(animation, meta);
    return meta;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
