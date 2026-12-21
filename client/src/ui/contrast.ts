export interface TextSurfacePair {
  name: string;
  foreground: string;
  background: string;
}

export const TEXT_SURFACE_PAIRS: readonly TextSurfacePair[] = [
  { name: "body", foreground: "#edf5ef", background: "#081310" },
  { name: "body muted", foreground: "#91a89e", background: "#081310" },
  { name: "card muted", foreground: "#91a89e", background: "#0d1d19" },
  { name: "card heading", foreground: "#f4f3e8", background: "#13271f" },
  { name: "gold on card", foreground: "#e6bc74", background: "#13271f" },
  { name: "HUD text", foreground: "#c0d5c8", background: "#07130f" },
  { name: "HUD room", foreground: "#8ba99a", background: "#07130f" },
  { name: "HUD accent", foreground: "#e6bc74", background: "#07130f" },
  { name: "footer", foreground: "#8ba99a", background: "#081310" },
  { name: "divider text", foreground: "#8ba99a", background: "#0d1d19" },
  { name: "divider line", foreground: "#7b998b", background: "#0d1d19" },
  { name: "versus", foreground: "#8ba99a", background: "#081310" },
  { name: "placeholder", foreground: "#8ba99a", background: "#091712" },
  { name: "focus ring on body", foreground: "#e6bc74", background: "#081310" },
  { name: "focus ring on card", foreground: "#e6bc74", background: "#0d1d19" },
  { name: "focus ring on HUD", foreground: "#e6bc74", background: "#07130f" },
  { name: "primary button", foreground: "#172219", background: "#a6e5c1" },
  { name: "secondary button", foreground: "#d7e7dc", background: "#172b23" },
  { name: "ghost button", foreground: "#9db7a9", background: "#081310" },
  { name: "card note", foreground: "#8ba99a", background: "#0d1d19" },
  { name: "dialog secondary text", foreground: "#9ab2a5", background: "#06120e" },
  { name: "dialog hint", foreground: "#8ba99a", background: "#06120e" },
  { name: "fire element", foreground: "#ffb282", background: "#482d20" },
  { name: "body muted on bright gradient", foreground: "#91a89e", background: "#1c4032" },
  { name: "footer on bright gradient", foreground: "#8ba99a", background: "#1c4032" },
  { name: "footer on cool gradient", foreground: "#8ba99a", background: "#153039" },
  { name: "HUD player card", foreground: "#c0d5c8", background: "#0b1c16" },
  { name: "HUD player name", foreground: "#edf5ef", background: "#0b1c16" },
  { name: "HUD player element", foreground: "#8ba99a", background: "#0b1c16" },
  { name: "player seat detail", foreground: "#809c8e", background: "#10221b" },
  { name: "player seat glyph", foreground: "#9cb9a9", background: "#10221b" },
  { name: "feature badge", foreground: "#91b3a1", background: "#1c4032" },
  { name: "unselected element on bright gradient", foreground: "#8ba99a", background: "#1c4032" },
  { name: "player seat detail on bright gradient", foreground: "#809c8e", background: "#122820" },
  { name: "dialog hint on bright backdrop", foreground: "#8ba99a", background: "#1a211f" },
  { name: "ice element", foreground: "#b9e8ff", background: "#193947" },
  { name: "character name", foreground: "#f4f3e8", background: "#10221b" },
  { name: "character status", foreground: "#91a89e", background: "#10221b" },
  { name: "character fire name", foreground: "#ffb282", background: "#10221b" },
  { name: "character ice name", foreground: "#b9e8ff", background: "#10221b" },
  { name: "character selected name", foreground: "#f6d9a4", background: "#182a20" },
  { name: "character opponent status", foreground: "#e6bc74", background: "#10221b" },
  { name: "character disabled name", foreground: "#a9bdb2", background: "#0c1a15" },
  { name: "character disabled status", foreground: "#91a89e", background: "#0c1a15" },
  { name: "character disabled opponent status", foreground: "#d8b878", background: "#0c1a15" }
];

function parseHexChannel(channel: string): number {
  const value = channel.length === 1 ? `${channel}${channel}` : channel;
  return Number.parseInt(value, 16) / 255;
}

export function relativeLuminance(hex: string): number {
  const normalized = hex.replace("#", "");
  if (!/^[\da-f]{3}(?:[\da-f]{3})?$/i.test(normalized)) {
    throw new Error(`Expected an RGB hex color, received: ${hex}`);
  }
  const expanded =
    normalized.length === 3
      ? normalized
          .split("")
          .map((channel) => `${channel}${channel}`)
          .join("")
      : normalized;
  const [red, green, blue] = [0, 2, 4].map((offset) => {
    const channel = parseHexChannel(expanded.slice(offset, offset + 2));
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return red! * 0.2126 + green! * 0.7152 + blue! * 0.0722;
}

export function contrastRatio(foreground: string, background: string): number {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}
