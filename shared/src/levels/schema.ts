import { z } from "zod";
import { ElementSchema, LevelIdSchema } from "../schemas/common.js";

const IdSchema = z.string().min(1).max(64);
const CoordinateSchema = z.number().int().min(-10_000).max(100_000);
const SizeSchema = z.number().int().min(1).max(100_000);

export const PlatformSchema = z.strictObject({
  id: IdSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
  width: SizeSchema,
  height: SizeSchema,
  oneWay: z.boolean().default(false),
  material: z.enum(["ground", "stone", "wood", "ice", "metal"])
});
export type Platform = z.infer<typeof PlatformSchema>;

export const HazardSchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(["water", "lava", "spikes"]),
  x: CoordinateSchema,
  y: CoordinateSchema,
  width: SizeSchema,
  height: SizeSchema
});
export type Hazard = z.infer<typeof HazardSchema>;

export const GemSchema = z.strictObject({
  id: IdSchema,
  element: ElementSchema,
  x: CoordinateSchema,
  y: CoordinateSchema
});
export type Gem = z.infer<typeof GemSchema>;

export const CheckpointSchema = z.strictObject({
  id: IdSchema,
  element: ElementSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
  width: SizeSchema,
  height: SizeSchema
});
export type Checkpoint = z.infer<typeof CheckpointSchema>;

export const ExitSchema = z.strictObject({
  id: IdSchema,
  element: ElementSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
  width: SizeSchema,
  height: SizeSchema
});
export type Exit = z.infer<typeof ExitSchema>;

export const SpawnSchema = z.strictObject({
  x: CoordinateSchema,
  y: CoordinateSchema
});
export type Spawn = z.infer<typeof SpawnSchema>;

export const DecorationSchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(["tree", "crystal", "rock", "torch", "ruin"]),
  x: CoordinateSchema,
  y: CoordinateSchema,
  scale: z.number().min(0.25).max(4).default(1)
});
export type Decoration = z.infer<typeof DecorationSchema>;

export const TeachingHintSchema = z.strictObject({
  id: IdSchema,
  text: z.string().min(1).max(160),
  x: CoordinateSchema,
  y: CoordinateSchema
});
export type TeachingHint = z.infer<typeof TeachingHintSchema>;

export const LevelSchema = z.strictObject({
  id: LevelIdSchema,
  theme: z.enum(["forest", "ice-cave", "fire"]),
  version: z.literal(1),
  worldWidth: SizeSchema,
  worldHeight: SizeSchema,
  spawns: z.strictObject({
    fire: SpawnSchema,
    ice: SpawnSchema
  }),
  platforms: z.array(PlatformSchema).min(1).max(256),
  hazards: z.array(HazardSchema).max(128),
  gems: z.array(GemSchema).min(2).max(64),
  checkpoints: z.array(CheckpointSchema).max(32),
  exits: z.array(ExitSchema).length(2),
  decorations: z.array(DecorationSchema).max(256).default([]),
  teachingHints: z.array(TeachingHintSchema).max(32).default([]),
  suggestedPacing: z.enum(["tutorial", "cooperative", "climactic"])
});
export type Level = z.infer<typeof LevelSchema>;
