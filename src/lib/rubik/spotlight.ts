import type {
  CubieState,
  CustomSpotlight,
  FaceKey,
  PhaseKind,
  ResolvedCustomSpotlight,
  ResolvedSpotlight,
  ResolvedSpotlightPreset,
  SpotlightMode,
  SpotlightPreset,
} from "./types";

export const SPOTLIGHT_LABELS: Record<SpotlightPreset, string> = {
  none: "Full Color (Tất cả sáng)",
  auto: "Auto theo tên Phase (Cross/F2L/OLL/PLL)",
  cross: "Cross (6 tâm + 4 cạnh Trắng)",
  f2l: "F2L (6 tâm + 2 tầng dưới)",
  "f2l-fr": "F2L Pair FR (Cross + cặp Trước-Phải)",
  oll: "OLL (F2L + chỉ mặt Vàng tầng trên)",
  pll: "PLL (Full Color)",
};

export const DEFAULT_DIM_OPACITY = 0.22;

const VALID_FACES = new Set<FaceKey>(["U", "D", "F", "B", "R", "L"]);

function clampDim(val?: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return DEFAULT_DIM_OPACITY;
  }
  return Math.max(0, Math.min(1, val));
}

function normalizeFaceList(raw: string): FaceKey[] {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) return [];
  const tokens = cleaned.includes(",")
    ? cleaned.split(",").map((s) => s.trim())
    : cleaned.split("");
  const out: FaceKey[] = [];
  for (const t of tokens) {
    if (VALID_FACES.has(t as FaceKey) && !out.includes(t as FaceKey)) {
      out.push(t as FaceKey);
    }
  }
  out.sort();
  return out;
}

/**
 * Returns the canonical sorted face key for a cubie's home position.
 * E.g. center (0,-1,0) -> "D", edge (0,-1,1) -> "D,F", corner (1,-1,1) -> "D,F,R".
 */
export function getCubiePieceKey(cubie: CubieState): string {
  const [hx, hy, hz] = cubie.homePos;
  const faces: FaceKey[] = [];
  if (hy === 1) faces.push("U");
  if (hy === -1) faces.push("D");
  if (hz === 1) faces.push("F");
  if (hz === -1) faces.push("B");
  if (hx === 1) faces.push("R");
  if (hx === -1) faces.push("L");
  faces.sort();
  return faces.join(",");
}

function resolveCustomSpotlight(
  custom: CustomSpotlight,
  fallbackDimOpacity?: number
): ResolvedCustomSpotlight {
  const rawItems = [
    ...(custom.stickers ?? []),
    ...(custom.pieces ?? []),
  ];

  const pieceKeys = new Set<string>();
  const stickerKeys = new Set<string>();
  const layers = new Set<string>();

  for (const item of rawItems) {
    const trimmed = item.trim().toUpperCase();
    if (!trimmed) continue;

    if (trimmed.startsWith("LAYER:")) {
      const layer = trimmed.slice(6).trim();
      if (layer) layers.add(layer);
      continue;
    }

    // Specific single sticker syntax: "U:U,F" or "U@U,F" or "U:UF"
    const sepIdx = trimmed.includes(":")
      ? trimmed.indexOf(":")
      : trimmed.indexOf("@");
    if (sepIdx > 0) {
      const facePart = trimmed.slice(0, sepIdx).trim() as FaceKey;
      const piecePart = normalizeFaceList(trimmed.slice(sepIdx + 1));
      if (VALID_FACES.has(facePart) && piecePart.length > 0) {
        stickerKeys.add(`${facePart}:${piecePart.join(",")}`);
        continue;
      }
    }

    const faces = normalizeFaceList(trimmed);
    if (faces.length > 0) {
      pieceKeys.add(faces.join(","));
    }
  }

  const base: ResolvedSpotlightPreset = custom.base ?? "none";
  const includeCenters =
    custom.includeCenters ?? (custom.base !== undefined && custom.base !== "none");
  const dimOpacity = clampDim(
    custom.dim ?? custom.dimOpacity ?? fallbackDimOpacity
  );

  return {
    kind: "custom",
    base,
    includeCenters,
    pieceKeys: Array.from(pieceKeys),
    stickerKeys: Array.from(stickerKeys),
    layers: Array.from(layers),
    dimOpacity,
  };
}

export function resolveSpotlightForPhase(
  mode: SpotlightMode,
  phaseLabel: string,
  phaseKind: PhaseKind,
  fallbackDimOpacity?: number
): ResolvedSpotlight {
  if (typeof mode === "object" && mode !== null) {
    return resolveCustomSpotlight(mode, fallbackDimOpacity);
  }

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

export function getSpotlightDimOpacity(
  mode: ResolvedSpotlight,
  fallbackDimOpacity?: number
): number {
  if (typeof mode === "object" && mode.kind === "custom") {
    return clampDim(mode.dimOpacity);
  }
  return clampDim(fallbackDimOpacity);
}

function isStickerLitPreset(
  cubie: CubieState,
  localFace: FaceKey,
  mode: ResolvedSpotlightPreset
): boolean {
  if (mode === "none") return true;

  const [hx, hy, hz] = cubie.homePos;
  const manhattan = Math.abs(hx) + Math.abs(hy) + Math.abs(hz);

  // All 6 centers are ALWAYS lit in preset CFOP modes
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

function isCubieInLayer(cubie: CubieState, layer: string): boolean {
  const [hx, hy, hz] = cubie.homePos;
  switch (layer) {
    case "U":
      return hy === 1;
    case "D":
      return hy === -1;
    case "E":
      return hy === 0;
    case "F":
      return hz === 1;
    case "B":
      return hz === -1;
    case "S":
      return hz === 0;
    case "R":
      return hx === 1;
    case "L":
      return hx === -1;
    case "M":
      return hx === 0;
    default:
      return false;
  }
}

/**
 * Determine whether a specific sticker on a cubie should be brightly lit or dimmed
 * under the active spotlight mode (CFOP preset or custom per-piece/per-sticker spec).
 * Orientation: U=Yellow (y=1), D=White (y=-1), F=Blue (z=1), B=Green (z=-1), R=Red (x=1), L=Orange (x=-1).
 */
export function isStickerLit(
  cubie: CubieState,
  localFace: FaceKey,
  mode: ResolvedSpotlight
): boolean {
  if (typeof mode === "string") {
    return isStickerLitPreset(cubie, localFace, mode);
  }

  const [hx, hy, hz] = cubie.homePos;
  const manhattan = Math.abs(hx) + Math.abs(hy) + Math.abs(hz);

  if (mode.includeCenters && manhattan === 1) return true;

  if (mode.base !== "none" && isStickerLitPreset(cubie, localFace, mode.base)) {
    return true;
  }

  for (const layer of mode.layers) {
    if (isCubieInLayer(cubie, layer)) return true;
  }

  const pieceKey = getCubiePieceKey(cubie);
  if (mode.pieceKeys.includes(pieceKey)) return true;

  const stickerKey = `${localFace}:${pieceKey}`;
  if (mode.stickerKeys.includes(stickerKey)) return true;

  return false;
}
