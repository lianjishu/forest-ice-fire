export {
  FIXED_POINT_SCALE,
  LOGIC_TILE_SIZE,
  LOGIC_TILE_SIZE_FIXED,
  TICK_RATE_HZ,
  MAX_FIXED_COORDINATE,
  MAX_FIXED_VELOCITY,
  fromFixedPoint,
  multiplyFixedByRatio,
  pixelsToFixedAcceleration,
  pixelsToFixedVelocity,
  toFixedPoint,
  type FixedPoint,
  type FixedVector
} from "./fixed-point.js";

export {
  aabbOverlap,
  assertFixedRect,
  createFixedRect,
  moveAndCollide,
  type ColliderKind,
  type CollisionQuery,
  type ColliderSource,
  type FixedRect,
  type MovementResult,
  type StaticCollider
} from "./collision.js";

export { StaticColliderGrid, COLLISION_GRID_CELL_SIZE_FIXED } from "./broadphase.js";

export {
  createCharacterState,
  stepCharacter,
  type CharacterInput,
  type CharacterState
} from "./character.js";

export {
  JUMP_MEASUREMENT_MAX_TICKS,
  measureJumpMetrics,
  type JumpMetrics
} from "./jump-metrics.js";

export {
  DEFAULT_CHARACTER_TUNING,
  CHARACTER_BODY_WIDTH,
  CHARACTER_BODY_HEIGHT,
  CHARACTER_MOVE_SPEED_PER_TICK,
  CHARACTER_JUMP_SPEED_PER_TICK,
  CHARACTER_RISE_GRAVITY_PER_TICK,
  CHARACTER_FALL_GRAVITY_PER_TICK,
  CHARACTER_MAX_FALL_SPEED_PER_TICK,
  CHARACTER_COYOTE_TICKS,
  CHARACTER_JUMP_BUFFER_TICKS,
  CHARACTER_JUMP_CUT_NUMERATOR,
  CHARACTER_JUMP_CUT_DENOMINATOR,
  type CharacterTuning
} from "../tuning/character.js";
