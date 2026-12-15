import type { CubieState, FaceKey, PhaseKind, SpotlightMode } from "./types";

export const SPOTLIGHT_LABELS: Record<SpotlightMode, string> = {
  none: "Full Color (Tất cả sáng)",
  auto: "Auto theo tên Phase (Cross/F2L/OLL/PLL)",
  cross: "Cross (6 tâm + 4 cạnh Trắng)",
  f2l: "F2L (6 tâm + 2 tầng dưới)",
  "f2l-fr": "F2L Pair FR (Cross + cặp Trước-Phải)",
  oll: "OLL (F2L + chỉ mặt Vàng tầng trên)",
  pll: "PLL (Full Color)",
};

export type ResolvedSpotlight = "none" | "cross" | "f2l" | "f2l-fr" | "oll";

export function resolveSpotlightForPhase(
  mode: SpotlightMode,
  phaseLabel: string,
  phaseKind: PhaseKind
): ResolvedSpotlight {
  if (mode === "none" || mode === "pll") return "none";
  if (mode !== "auto") return mode;

  if (phaseKind === "DONE") return "none";

  const upper = phaseLabel.toUpperCase();
  if (upper.includes("PLL") || upper.includes("AUF")) return "none";
  if (upper.includes("OLL")) return "oll";
  if (
    upper.includes("F2L") ||
    upper.includes("PAIR") ||
    upper.includes("SLOT") ||
    upper.includes("XXCROSS") ||
    upper.includes("XCROSS")
  ) {
    return "f2l";
  }
  if (upper.includes("CROSS")) return "cross";
  return "none";
}

/**
 * Determine whether a specific sticker on a cubie should be brightly lit or dimmed (gray)
 * under the active CFOP spotlight mode.
 * Orientation: U=Yellow (y=1), D=White (y=-1), F=Blue (z=1), B=Green (z=-1), R=Red (x=1), L=Orange (x=-1).
 */
export function isStickerLit(
  cubie: CubieState,
  localFace: FaceKey,
  mode: ResolvedSpotlight
): boolean {
  if (mode === "none") return true;

  const [hx, hy, hz] = cubie.homePos;
  const manhattan = Math.abs(hx) + Math.abs(hy) + Math.abs(hz);

  // All 6 centers are ALWAYS lit
  if (manhattan === 1) return true;

  // White cross edges: homePos y = -1 and manhattan = 2 (edges on D layer)
  const isWhiteCrossEdge = hy === -1 && manhattan === 2;

  if (mode === "cross") {
    return isWhiteCrossEdge;
  }

  if (mode === "f2l-fr") {
    const isFrCorner = hx === 1 && hy === -1 && hz === 1;
    const isFrEdge = hx === 1 && hy === 0 && hz === 1;
    return isWhiteCrossEdge || isFrCorner || isFrEdge;
  }

  if (mode === "f2l") {
    // First two layers (D layer y=-1 and middle E layer y=0)
    return hy <= 0;
  }

  if (mode === "oll") {
    // F2L stays lit; on top layer (hy === 1), ONLY the Yellow U sticker is lit
    if (hy <= 0) return true;
    return localFace === "U";
  }

  return true;
}
