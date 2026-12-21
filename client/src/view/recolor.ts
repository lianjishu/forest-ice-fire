export type Rgb = readonly [number, number, number];

/** A flat colour and the darker shade the art uses for folds and edges. */
export interface ColorPair {
  readonly base: Rgb;
  readonly shade: Rgb;
}

/**
 * How a garment's colours are told apart from the rest of the picture.
 *
 * - `blue-over-red`: the shirt is bluer than it is red. Works for blue and grey-blue shirts.
 * - `green-over-max`: the shirt is greener than it is red or blue. Works for the green shirt of
 *   the current character.
 */
export type ColorKey = "blue-over-red" | "green-over-max";

export interface KeyExcessOptions {
  /** How far a pixel's hue may stray from the garment's base hue, in degrees. Default 35. */
  readonly hueGate?: number;
  /** Ignore pixels that are less than this fraction garment. Default 0.25. */
  readonly minRatio?: number;
}

function keyOf(key: ColorKey, r: number, g: number, b: number): number {
  return key === "blue-over-red" ? b - r : g - Math.max(r, b);
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Hue in degrees, 0..360. */
function hue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const span = max - min;
  if (span === 0) return 0;
  let value: number;
  if (max === r) value = ((g - b) / span) % 6;
  else if (max === g) value = (b - r) / span + 2;
  else value = (r - g) / span + 4;
  value *= 60;
  return value < 0 ? value + 360 : value;
}

function hueDistance(a: number, b: number): number {
  const distance = Math.abs(a - b) % 360;
  return distance > 180 ? 360 - distance : distance;
}

function mix(from: Rgb, to: Rgb, t: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t
  ];
}

function clampByte(value: number): number {
  return Math.round(Math.min(255, Math.max(0, value)));
}

function canvasOf(source: HTMLImageElement | HTMLCanvasElement): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas is unavailable");
  context.drawImage(source, 0, 0);
  return { canvas, context };
}

/**
 * Replace exact colours, the way the game does it today.
 *
 * Only pixels whose colour is exactly one of the keys change, so the anti-aliased edge pixels
 * around a garment keep their original hue - which is what leaves a green rim on a recoloured
 * shirt. Kept here so the "current" column is a faithful copy of the game.
 */
export function recolorExact(
  source: HTMLImageElement | HTMLCanvasElement,
  swaps: Readonly<Record<string, Rgb>>
): HTMLCanvasElement {
  const { canvas, context } = canvasOf(source);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] === 0) continue;
    const r = pixels[index]!;
    const g = pixels[index + 1]!;
    const b = pixels[index + 2]!;
    const swap = swaps[((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")];
    if (!swap) continue;
    pixels[index] = swap[0];
    pixels[index + 1] = swap[1];
    pixels[index + 2] = swap[2];
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Recolour a garment including its anti-aliased edges.
 *
 * The art blends the garment into its neighbours, so an edge pixel is "part garment, part skin"
 * rather than one of the two flat colours. For each pixel this estimates how much of it is
 * garment (`key / key of the pure garment colour at that shade`) and moves the pixel by that
 * fraction towards the target colour. Pixels that are not garment at all (key <= 0) or that sit
 * on a different hue (skin, hair, the white of an eye) are left alone.
 *
 * Verified on the Adventurer and Female sprites: no rim, no bleed into skin or hair.
 */
export function recolorByKeyExcess(
  source: HTMLImageElement | HTMLCanvasElement,
  from: ColorPair,
  to: ColorPair,
  key: ColorKey,
  options: KeyExcessOptions = {}
): HTMLCanvasElement {
  const hueGate = options.hueGate ?? 35;
  const minRatio = options.minRatio ?? 0.25;
  const { canvas, context } = canvasOf(source);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const baseKey = keyOf(key, from.base[0], from.base[1], from.base[2]);
  const lumaSpan =
    luma(from.base[0], from.base[1], from.base[2]) -
    luma(from.shade[0], from.shade[1], from.shade[2]);
  const baseHue = hue(from.base[0], from.base[1], from.base[2]);
  if (baseKey <= 0) throw new Error("The garment's base colour does not satisfy its key");

  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] === 0) continue;
    const r = pixels[index]!;
    const g = pixels[index + 1]!;
    const b = pixels[index + 2]!;
    const excess = keyOf(key, r, g, b);
    if (excess <= 0) continue;
    if (hueDistance(hue(r, g, b), baseHue) > hueGate) continue;
    const shade =
      lumaSpan === 0
        ? 0
        : Math.min(
            1,
            Math.max(0, (luma(from.base[0], from.base[1], from.base[2]) - luma(r, g, b)) / lumaSpan)
          );
    const sourceColor = mix(from.base, from.shade, shade);
    const pureKey = keyOf(key, sourceColor[0], sourceColor[1], sourceColor[2]);
    if (pureKey <= 0) continue;
    const ratio = Math.min(1, Math.max(0, excess / pureKey));
    if (ratio < minRatio) continue;
    const target = mix(to.base, to.shade, shade);
    pixels[index] = clampByte(r + ratio * (target[0] - sourceColor[0]));
    pixels[index + 1] = clampByte(g + ratio * (target[1] - sourceColor[1]));
    pixels[index + 2] = clampByte(b + ratio * (target[2] - sourceColor[2]));
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
