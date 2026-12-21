export interface TextSurfacePair {
  name: string;
  foreground: string;
  background: string;
}

export const TEXT_SURFACE_PAIRS: readonly TextSurfacePair[] = [
  // Homepage backdrop. The body paints the sky gradient, so the darkest stop (#7fc9d9) is the
  // worst case for anything that sits directly on it.
  { name: "body text on sky", foreground: "#0e2419", background: "#7fc9d9" },
  { name: "lobby description on sky", foreground: "#2f4a3d", background: "#7fc9d9" },
  { name: "connection status on sky", foreground: "#2f4a3d", background: "#7fc9d9" },
  { name: "accent title (fire) on sky", foreground: "#862a05", background: "#7fc9d9" },
  { name: "accent title (ice) on sky", foreground: "#0c4e6f", background: "#7fc9d9" },
  { name: "room eyebrow on sky", foreground: "#5f3d05", background: "#7fc9d9" },
  { name: "room code on sky", foreground: "#0e2419", background: "#7fc9d9" },
  { name: "versus on sky", foreground: "#2f4a3d", background: "#7fc9d9" },
  { name: "focus ring on sky", foreground: "#5f3d05", background: "#7fc9d9" },
  // Lobby card (#fbfdf8) and its inputs (#ffffff).
  { name: "card heading", foreground: "#0e2419", background: "#fbfdf8" },
  { name: "card subheading", foreground: "#2f4a3d", background: "#fbfdf8" },
  { name: "field label", foreground: "#0e2419", background: "#fbfdf8" },
  { name: "divider text", foreground: "#2f4a3d", background: "#fbfdf8" },
  { name: "card note", foreground: "#2f4a3d", background: "#fbfdf8" },
  { name: "step mark (fire)", foreground: "#862a05", background: "#fbfdf8" },
  { name: "step mark (ice)", foreground: "#0c4e6f", background: "#fbfdf8" },
  { name: "focus ring on card", foreground: "#5f3d05", background: "#fbfdf8" },
  { name: "field text", foreground: "#0e2419", background: "#ffffff" },
  { name: "field placeholder", foreground: "#55705f", background: "#ffffff" },
  { name: "element option title", foreground: "#0e2419", background: "#ffffff" },
  { name: "element option detail", foreground: "#2f4a3d", background: "#ffffff" },
  { name: "selected option title (fire)", foreground: "#0e2419", background: "#fde9dc" },
  { name: "selected option detail (fire)", foreground: "#2f4a3d", background: "#fde9dc" },
  { name: "selected option title (ice)", foreground: "#0e2419", background: "#dff2fb" },
  { name: "selected option detail (ice)", foreground: "#2f4a3d", background: "#dff2fb" },
  { name: "fire symbol", foreground: "#862a05", background: "#fde3d2" },
  { name: "ice symbol", foreground: "#0c4e6f", background: "#d9effa" },
  { name: "primary button (fire)", foreground: "#ffffff", background: "#c14a17" },
  { name: "primary button (ice)", foreground: "#ffffff", background: "#14709d" },
  { name: "secondary button", foreground: "#0e2419", background: "#ffffff" },
  // Loading panel: #fffffff2 composited over the sky's bottom stop is #fcfefd.
  { name: "loader stage", foreground: "#2f4a3d", background: "#fcfefd" },
  { name: "loader stage lit (fire)", foreground: "#862a05", background: "#fcfefd" },
  { name: "loader stage lit (ice)", foreground: "#0c4e6f", background: "#fcfefd" },
  { name: "loader percent", foreground: "#0e2419", background: "#fcfefd" },
  // Protocol notice (#fff4ee).
  { name: "notice title", foreground: "#a23a12", background: "#fff4ee" },
  { name: "notice body", foreground: "#5c2410", background: "#fff4ee" },
  // Room view: the seat is #fbfdf8f2 over the sky, at worst #f5faf6.
  { name: "seat name", foreground: "#0e2419", background: "#f5faf6" },
  { name: "seat detail", foreground: "#2f4a3d", background: "#f5faf6" },
  { name: "seat glyph", foreground: "#2f4a3d", background: "#f5faf6" },
  { name: "seat element (fire)", foreground: "#862a05", background: "#f5faf6" },
  { name: "seat element (ice)", foreground: "#0c4e6f", background: "#f5faf6" },
  { name: "element switch idle", foreground: "#d7e7dc", background: "#172b23" },
  { name: "ghost button", foreground: "#d7e7dc", background: "#172b23" },
  // Stage HUD (#07130f) and its player cards (#0b1c16).
  { name: "HUD text", foreground: "#c0d5c8", background: "#07130f" },
  { name: "HUD room", foreground: "#91a89e", background: "#07130f" },
  { name: "HUD accent", foreground: "#e6bc74", background: "#07130f" },
  { name: "HUD kbd", foreground: "#91a89e", background: "#07130f" },
  { name: "focus ring on HUD", foreground: "#e6bc74", background: "#07130f" },
  { name: "HUD player stats", foreground: "#c0d5c8", background: "#0b1c16" },
  { name: "HUD player name", foreground: "#edf5ef", background: "#0b1c16" },
  { name: "HUD player element", foreground: "#91a89e", background: "#0b1c16" },
  // Stage overlays (#06120ee8 over the canvas, at worst #06120e).
  { name: "overlay text", foreground: "#9ab2a5", background: "#06120e" },
  { name: "overlay eyebrow", foreground: "#e6bc74", background: "#06120e" },
  { name: "overlay title", foreground: "#edf5ef", background: "#06120e" },
  { name: "overlay hint", foreground: "#91a89e", background: "#06120e" },
  { name: "countdown number", foreground: "#a6e5c1", background: "#06120e" },
  { name: "result row", foreground: "#edf5ef", background: "#06120e" },
  { name: "result value", foreground: "#c0d5c8", background: "#06120e" },
  { name: "result divider", foreground: "#7b998b", background: "#06120e" },
  // Character selection: names and status readouts on the room's dark seats.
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
