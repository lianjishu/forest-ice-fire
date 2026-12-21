import { CHARACTER_ELEMENT, type Character, type Element } from "@forest-ice-fire/shared";
import { recolorByKeyExcess, recolorExact, type ColorPair, type Rgb } from "../view/recolor";
import { isCharacter } from "./character-selection";

/**
 * Live previews for the six character cards in the room view.
 *
 * Each card owns a plain 2D canvas (no Phaser): the art is loaded once, recoloured into offscreen
 * canvases with the same helpers the game renderer uses, and then a single animation loop draws
 * the current frame only when it changes. The loop pauses while the room is hidden and stops
 * completely on dispose.
 */

/** Shirt colour swaps for the Kenney art, matching `view/art-assets.ts`. */
const KENNEY_SWAPS: Record<Element, Readonly<Record<string, Rgb>>> = {
  fire: { "2ecc71": [240, 135, 63], "25a85c": [201, 106, 42] },
  ice: { "2ecc71": [79, 195, 247], "25a85c": [47, 143, 196] }
};

const OPTION_A_SOURCES: Record<
  "fire-female" | "ice-adventurer",
  { readonly folder: string; readonly from: ColorPair }
> = {
  "fire-female": {
    folder: "female",
    from: { base: [0x34, 0x98, 0xdb], shade: [0x2e, 0x88, 0xc4] }
  },
  "ice-adventurer": {
    folder: "adventurer",
    from: { base: [0x7e, 0x95, 0xa3], shade: [0x63, 0x74, 0x80] }
  }
};

const OPTION_A_TARGETS: Record<Element, ColorPair> = {
  fire: { base: [0xf0, 0x87, 0x3f], shade: [0xc9, 0x6a, 0x2a] },
  ice: { base: [0x4f, 0xc3, 0xf7], shade: [0x2f, 0x8f, 0xc4] }
};

const KENNEY_FRAME_MS = 460;
const OPTION_A_FRAME_MS = 520;

interface StripMeta {
  readonly frames: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly fps: number;
  readonly characterHeightPx: number;
  readonly groundPx: number;
  readonly bodyX: number;
}

const DEFAULT_STRIP_META: StripMeta = {
  frames: 16,
  frameWidth: 256,
  frameHeight: 320,
  fps: 12,
  characterHeightPx: 302.04,
  groundPx: 9.76,
  bodyX: 115.69
};

type PreviewKind = "sprite" | "strip";

interface PreviewCard {
  readonly character: Character;
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly kind: PreviewKind;
  meta: StripMeta | null;
  frames: HTMLCanvasElement[] | null;
  frameDurationMs: number;
  lastFrame: number;
  failed: boolean;
}

export interface CharacterPreviews {
  /** Begin loading art (once) and start the shared animation loop. */
  start(): void;
  /** Pause drawing and release the animation frame. */
  stop(): void;
  dispose(): void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load character preview: ${url}`));
    image.src = url;
  });
}

function parseStripMeta(value: unknown): StripMeta | null {
  if (value === null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const { frames, frameWidth, frameHeight, fps } = record;
  if (
    typeof frames !== "number" ||
    !Number.isFinite(frames) ||
    frames < 1 ||
    typeof frameWidth !== "number" ||
    !Number.isFinite(frameWidth) ||
    frameWidth <= 0 ||
    typeof frameHeight !== "number" ||
    !Number.isFinite(frameHeight) ||
    frameHeight <= 0 ||
    typeof fps !== "number" ||
    !Number.isFinite(fps) ||
    fps <= 0
  ) {
    return null;
  }
  const positive = (candidate: unknown, fallback: number): number =>
    typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0
      ? candidate
      : fallback;
  const nonNegative = (candidate: unknown, fallback: number): number =>
    typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0
      ? candidate
      : fallback;
  return {
    frames: Math.floor(frames),
    frameWidth,
    frameHeight,
    fps,
    characterHeightPx: positive(record.characterHeightPx, DEFAULT_STRIP_META.characterHeightPx),
    groundPx: nonNegative(record.groundPx, DEFAULT_STRIP_META.groundPx),
    bodyX: positive(record.bodyX, DEFAULT_STRIP_META.bodyX)
  };
}

async function loadStripMeta(url: string): Promise<StripMeta> {
  if (typeof fetch !== "function") return DEFAULT_STRIP_META;
  try {
    const response = await fetch(url);
    if (!response.ok) return DEFAULT_STRIP_META;
    return parseStripMeta(await response.json()) ?? DEFAULT_STRIP_META;
  } catch {
    return DEFAULT_STRIP_META;
  }
}

function extractStripFrames(image: HTMLImageElement, meta: StripMeta): HTMLCanvasElement[] {
  const available = Math.floor(image.naturalWidth / meta.frameWidth);
  if (available < 1) throw new Error("3D idle strip is narrower than one frame");
  const count = Math.min(meta.frames, available);
  const frames: HTMLCanvasElement[] = [];
  for (let index = 0; index < count; index += 1) {
    const frame = document.createElement("canvas");
    frame.width = meta.frameWidth;
    frame.height = meta.frameHeight;
    const context = frame.getContext("2d");
    if (!context) throw new Error("2D canvas is unavailable");
    context.drawImage(
      image,
      index * meta.frameWidth,
      0,
      meta.frameWidth,
      meta.frameHeight,
      0,
      0,
      meta.frameWidth,
      meta.frameHeight
    );
    frames.push(frame);
  }
  return frames;
}

async function loadPreviewCard(card: PreviewCard): Promise<void> {
  const { character } = card;
  if (character === "fire-kenney" || character === "ice-kenney") {
    const element: Element = character === "fire-kenney" ? "fire" : "ice";
    const [stand, walk] = await Promise.all([
      loadImage("/art/characters/stand.png"),
      loadImage("/art/characters/walk1.png")
    ]);
    const swaps = KENNEY_SWAPS[element];
    card.frames = [recolorExact(stand, swaps), recolorExact(walk, swaps)];
    card.frameDurationMs = KENNEY_FRAME_MS;
  } else if (character === "fire-female" || character === "ice-adventurer") {
    const element = CHARACTER_ELEMENT[character];
    const source = OPTION_A_SOURCES[character];
    const [idle, stand] = await Promise.all([
      loadImage(`/art/characters/${source.folder}/idle.png`),
      loadImage(`/art/characters/${source.folder}/stand.png`)
    ]);
    const target = OPTION_A_TARGETS[element];
    card.frames = [
      recolorByKeyExcess(idle, source.from, target, "blue-over-red"),
      recolorByKeyExcess(stand, source.from, target, "blue-over-red")
    ];
    card.frameDurationMs = OPTION_A_FRAME_MS;
  } else {
    const element = CHARACTER_ELEMENT[character];
    const [meta, strip] = await Promise.all([
      loadStripMeta(`/art/characters/3d/${element}/idle.json`),
      loadImage(`/art/characters/3d/${element}/idle.png`)
    ]);
    card.meta = meta;
    card.frames = extractStripFrames(strip, meta);
    card.frameDurationMs = 1000 / meta.fps;
  }
  card.lastFrame = -1;
}

function drawPlaceholder(card: PreviewCard, label: boolean): void {
  const { context: ctx, canvas } = card;
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(145, 168, 158, 0.28)";
  const centerX = width / 2;
  ctx.beginPath();
  ctx.arc(centerX, height * 0.3, width * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(centerX, height * 0.64, width * 0.24, height * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  if (!label) return;
  ctx.fillStyle = "rgba(180, 198, 188, 0.9)";
  ctx.font = `600 ${Math.round(width * 0.1)}px Inter, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("暂无预览", centerX, height * 0.94);
}

function drawFrame(card: PreviewCard, frame: HTMLCanvasElement): void {
  const { context: ctx, canvas } = card;
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (card.kind === "strip") {
    const meta = card.meta ?? DEFAULT_STRIP_META;
    const padTop = height * 0.04;
    const padBottom = height * 0.035;
    const scale = (height - padTop - padBottom) / meta.characterHeightPx;
    const drawWidth = meta.frameWidth * scale;
    const drawHeight = meta.frameHeight * scale;
    const drawX = width / 2 - meta.bodyX * scale;
    const drawY = height - padBottom - (meta.frameHeight - meta.groundPx) * scale;
    ctx.drawImage(frame, drawX, drawY, drawWidth, drawHeight);
    return;
  }
  const padX = width * 0.08;
  const padTop = height * 0.04;
  const padBottom = height * 0.03;
  const scale = Math.min(
    (width - padX * 2) / frame.width,
    (height - padTop - padBottom) / frame.height
  );
  const drawWidth = frame.width * scale;
  const drawHeight = frame.height * scale;
  const drawX = (width - drawWidth) / 2;
  const drawY = height - padBottom - drawHeight;
  ctx.drawImage(frame, drawX, drawY, drawWidth, drawHeight);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function createCharacterPreviews(root: HTMLElement): CharacterPreviews {
  const cards: PreviewCard[] = [];
  for (const canvas of Array.from(
    root.querySelectorAll<HTMLCanvasElement>("[data-character-preview]")
  )) {
    const character = canvas.dataset.characterPreview;
    if (!isCharacter(character)) continue;
    if (typeof canvas.getContext !== "function") continue;
    const context = canvas.getContext("2d");
    if (!context) continue;
    const kind: PreviewKind = character.endsWith("-3d") ? "strip" : "sprite";
    const card: PreviewCard = {
      character,
      canvas,
      context,
      kind,
      meta: kind === "strip" ? DEFAULT_STRIP_META : null,
      frames: null,
      frameDurationMs: kind === "strip" ? 1000 / DEFAULT_STRIP_META.fps : KENNEY_FRAME_MS,
      lastFrame: -1,
      failed: false
    };
    cards.push(card);
    drawPlaceholder(card, false);
  }

  let disposed = false;
  let active = false;
  let loadsStarted = false;
  let rafId: number | null = null;

  function beginLoads(): void {
    if (loadsStarted) return;
    loadsStarted = true;
    if (typeof Image === "undefined") {
      for (const card of cards) {
        card.failed = true;
        drawPlaceholder(card, true);
      }
      return;
    }
    for (const card of cards) {
      void loadPreviewCard(card).then(
        () => {
          if (!disposed) card.lastFrame = -1;
        },
        () => {
          if (disposed) return;
          card.failed = true;
          card.frames = null;
          card.lastFrame = -1;
          drawPlaceholder(card, true);
        }
      );
    }
  }

  function drawCurrent(card: PreviewCard, now: number, reducedMotion: boolean): void {
    const frames = card.frames;
    if (card.failed || !frames || frames.length === 0) return;
    const index = reducedMotion
      ? 0
      : Math.max(0, Math.floor(now / card.frameDurationMs) % frames.length);
    if (index === card.lastFrame) return;
    card.lastFrame = index;
    drawFrame(card, frames[index]!);
  }

  function tick(now: number): void {
    rafId = null;
    if (disposed || !active) return;
    if (typeof document === "undefined" || !document.hidden) {
      const reducedMotion = prefersReducedMotion();
      for (const card of cards) drawCurrent(card, now, reducedMotion);
    }
    rafId = window.requestAnimationFrame(tick);
  }

  return {
    start() {
      if (disposed || active) return;
      active = true;
      beginLoads();
      for (const card of cards) card.lastFrame = -1;
      if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        const reducedMotion = prefersReducedMotion();
        for (const card of cards) drawCurrent(card, 0, reducedMotion);
        return;
      }
      if (rafId === null) rafId = window.requestAnimationFrame(tick);
    },
    stop() {
      active = false;
      if (
        rafId !== null &&
        typeof window !== "undefined" &&
        typeof window.cancelAnimationFrame === "function"
      ) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      active = false;
      if (
        rafId !== null &&
        typeof window !== "undefined" &&
        typeof window.cancelAnimationFrame === "function"
      ) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = null;
      for (const card of cards) {
        card.frames = null;
      }
      cards.length = 0;
    }
  };
}
