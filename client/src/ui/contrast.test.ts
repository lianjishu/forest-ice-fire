import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEXT_SURFACE_PAIRS, contrastRatio, relativeLuminance } from "./contrast";

const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");

describe("WCAG contrast", () => {
  it("calculates relative luminance and contrast ratio", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBe(1);
    expect(contrastRatio("#000000", "#ffffff")).toBe(21);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 8);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.478, 3);
    expect(contrastRatio("#123456", "#123456")).toBe(1);
  });

  it.each(TEXT_SURFACE_PAIRS)("$name meets 4.5:1", ({ foreground, background }) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the shipped body, HUD, card, divider, versus, footer, placeholder and focus tokens", () => {
    for (const token of ["--muted", "--line", "--gold", "--mint"]) {
      expect(css).toContain(`${token}:`);
    }
    expect(css).toMatch(/\.hud\s*\{[^}]*background:\s*#07130f\s*;/s);
    expect(css).not.toContain("#07130fbb");
    expect(css).not.toMatch(/\.footer\s*\{[^}]*color:\s*#506b5e/s);
    expect(css).not.toMatch(/\.protocol-badge\s*\{[^}]*color:\s*#69877b/s);
    expect(css).not.toMatch(/input::placeholder\s*\{[^}]*color:\s*#567066/s);
    expect(css).not.toMatch(/\.versus\s*\{[^}]*color:\s*#587367/s);
    expect(css).not.toMatch(/\.element-switch button\s*\{[^}]*color:\s*#819d8f/s);
    expect(css).not.toMatch(/\.card-note\s*\{[^}]*color:\s*#648176/s);
    expect(css).not.toMatch(/\.panel-overlay small\s*\{[^}]*color:\s*#688578/s);
  });
});
