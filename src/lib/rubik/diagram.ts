import { getSpotlightDimOpacity, isStickerLit } from "./spotlight";
import { FACE_HEX_COLORS, mulMat3Vec3 } from "./state";
import type {
  CubeState,
  FaceColor,
  FaceKey,
  ResolvedSpotlight,
  SpotlightMode,
  Vec3,
} from "./types";

export type DiagramKind = "net" | "top-down";

export interface DiagramCell {
  color: FaceColor;
  lit: boolean;
}

export type DiagramFaceGrid = [
  [DiagramCell, DiagramCell, DiagramCell],
  [DiagramCell, DiagramCell, DiagramCell],
  [DiagramCell, DiagramCell, DiagramCell],
];

export type DiagramFaces = Record<FaceKey, DiagramFaceGrid>;

export interface RubikCasePreset {
  id: string;
  category: "CROSS" | "F2L" | "OLL" | "PLL";
  name: string;
  /** Moves applied to a solved cube to set up this exact case. */
  setupMoves: string;
  /** Standard solution algorithm for this case. */
  solutionMoves: string;
  /** Recommended spotlight mode for teaching this case. */
  spotlight: SpotlightMode;
  /** Recommended diagram view ("net" or "top-down"). */
  recommendedDiagram: DiagramKind;
}

export const RUBIK_CASE_PRESETS: RubikCasePreset[] = [
  {
    id: "oll-sune",
    category: "OLL",
    name: "OLL 27 — Sune (Cá thuận)",
    setupMoves: "R U2 R' U' R U' R'",
    solutionMoves: "R U R' U R U2 R'",
    spotlight: "oll",
    recommendedDiagram: "top-down",
  },
  {
    id: "oll-antisune",
    category: "OLL",
    name: "OLL 26 — Antisune (Cá ngược)",
    setupMoves: "R U R' U R U2 R'",
    solutionMoves: "R U2 R' U' R U' R'",
    spotlight: "oll",
    recommendedDiagram: "top-down",
  },
  {
    id: "oll-t",
    category: "OLL",
    name: "OLL 45 — Chữ T cơ bản",
    setupMoves: "F U R U' R' F'",
    solutionMoves: "F R U R' U' F'",
    spotlight: "oll",
    recommendedDiagram: "top-down",
  },
  {
    id: "oll-h",
    category: "OLL",
    name: "OLL 21 — Chữ H (Double Sune)",
    setupMoves: "R U2 R' U' R U R' U' R U' R'",
    solutionMoves: "R U R' U R U' R' U R U2 R'",
    spotlight: "oll",
    recommendedDiagram: "top-down",
  },
  {
    id: "oll-pi",
    category: "OLL",
    name: "OLL 22 — Pi (Xe tăng)",
    setupMoves: "R' U2 R2 U R2 U R2 U2 R'",
    solutionMoves: "R U2 R2 U' R2 U' R2 U2 R",
    spotlight: "oll",
    recommendedDiagram: "top-down",
  },
  {
    id: "oll-headlights",
    category: "OLL",
    name: "OLL 23 — Headlights (Đèn pha)",
    setupMoves: "R U2 R D R' U2 R D' R2",
    solutionMoves: "R2 D R' U2 R D' R' U2 R'",
    spotlight: "oll",
    recommendedDiagram: "top-down",
  },
  {
    id: "pll-t",
    category: "PLL",
    name: "PLL — T-Perm",
    setupMoves: "R U R' U' R' F R2 U' R' U' R U R' F'",
    solutionMoves: "R U R' U' R' F R2 U' R' U' R U R' F'",
    spotlight: "none",
    recommendedDiagram: "top-down",
  },
  {
    id: "pll-jb",
    category: "PLL",
    name: "PLL — Jb-Perm",
    setupMoves: "R U R' F' R U R' U' R' F R2 U' R' U'",
    solutionMoves: "R U R' F' R U R' U' R' F R2 U' R' U'",
    spotlight: "none",
    recommendedDiagram: "top-down",
  },
  {
    id: "pll-ua",
    category: "PLL",
    name: "PLL — Ua-Perm (Đảo 3 cạnh)",
    setupMoves: "R2 U R U R' U' R' U' R' U R'",
    solutionMoves: "R U' R U R U R U' R' U' R2",
    spotlight: "none",
    recommendedDiagram: "top-down",
  },
  {
    id: "pll-h",
    category: "PLL",
    name: "PLL — H-Perm (Đổi cạnh đối)",
    setupMoves: "M2 U M2 U2 M2 U M2",
    solutionMoves: "M2 U M2 U2 M2 U M2",
    spotlight: "none",
    recommendedDiagram: "top-down",
  },
  {
    id: "pll-z",
    category: "PLL",
    name: "PLL — Z-Perm (Đổi 2 cặp cạnh kề)",
    setupMoves: "U2 M U2 M2 U2 M U' M2 U' M2",
    solutionMoves: "M2 U M2 U M' U2 M2 U2 M' U2",
    spotlight: "none",
    recommendedDiagram: "top-down",
  },
  {
    id: "f2l-basic-right",
    category: "F2L",
    name: "F2L — Chèn cặp phải cơ bản",
    setupMoves: "R U R' U'",
    solutionMoves: "U R U' R'",
    spotlight: "f2l-fr",
    recommendedDiagram: "net",
  },
  {
    id: "f2l-sexy-insert",
    category: "F2L",
    name: "F2L — Tách & ghép cặp (Sexy)",
    setupMoves: "F' U' F U R U' R'",
    solutionMoves: "R U R' U' F' U F",
    spotlight: "f2l-fr",
    recommendedDiagram: "net",
  },
  {
    id: "cross-daisy",
    category: "CROSS",
    name: "Cross — Cạnh trắng về tầng D",
    setupMoves: "F2 R2 U' L2 B2",
    solutionMoves: "B2 L2 U R2 F2",
    spotlight: "cross",
    recommendedDiagram: "net",
  },
];

const FACE_NORMALS: Record<FaceKey, Vec3> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
  R: [1, 0, 0],
  L: [-1, 0, 0],
};

function normalToFaceKey(n: Vec3): FaceKey | null {
  if (n[1] === 1) return "U";
  if (n[1] === -1) return "D";
  if (n[2] === 1) return "F";
  if (n[2] === -1) return "B";
  if (n[0] === 1) return "R";
  if (n[0] === -1) return "L";
  return null;
}

/**
 * Extract all 6 faces with both sticker color and spotlight lit/dimmed status.
 */
export function getDiagramFaces(
  state: CubeState,
  spotlight: ResolvedSpotlight = "none"
): DiagramFaces {
  const emptyGrid = (): DiagramFaceGrid => [
    [
      { color: "W", lit: true },
      { color: "W", lit: true },
      { color: "W", lit: true },
    ],
    [
      { color: "W", lit: true },
      { color: "W", lit: true },
      { color: "W", lit: true },
    ],
    [
      { color: "W", lit: true },
      { color: "W", lit: true },
      { color: "W", lit: true },
    ],
  ];

  const faces: DiagramFaces = {
    U: emptyGrid(),
    D: emptyGrid(),
    F: emptyGrid(),
    B: emptyGrid(),
    R: emptyGrid(),
    L: emptyGrid(),
  };

  for (const cubie of state.cubies) {
    const [x, y, z] = cubie.pos;
    for (const [localFace, color] of Object.entries(cubie.stickers) as [
      FaceKey,
      FaceColor,
    ][]) {
      const worldNormal = mulMat3Vec3(cubie.rot, FACE_NORMALS[localFace]);
      const worldFace = normalToFaceKey(worldNormal);
      if (!worldFace) continue;

      let row = 0;
      let col = 0;

      switch (worldFace) {
        case "U":
          row = z + 1;
          col = x + 1;
          break;
        case "D":
          row = 1 - z;
          col = x + 1;
          break;
        case "F":
          row = 1 - y;
          col = x + 1;
          break;
        case "B":
          row = 1 - y;
          col = 1 - x;
          break;
        case "R":
          row = 1 - y;
          col = 1 - z;
          break;
        case "L":
          row = 1 - y;
          col = z + 1;
          break;
      }

      if (row >= 0 && row < 3 && col >= 0 && col < 3) {
        faces[worldFace][row][col] = {
          color,
          lit: isStickerLit(cubie, localFace, spotlight),
        };
      }
    }
  }

  return faces;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [148, 163, 184];
}

function blendHex(baseHex: string, targetHex: string, factor: number): string {
  const f = Math.max(0, Math.min(1, factor));
  const [br, bg, bb] = parseHexRgb(baseHex);
  const [tr, tg, tb] = parseHexRgb(targetHex);
  const r = Math.round(br + (tr - br) * f);
  const g = Math.round(bg + (tg - bg) * f);
  const b = Math.round(bb + (tb - bb) * f);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface RenderDiagramSvgOptions {
  kind: DiagramKind;
  spotlight?: ResolvedSpotlight;
  dimOpacity?: number;
  colors?: Partial<Record<FaceColor, string>>;
  bodyColor?: string;
  backgroundColor?: string;
  transparentBackground?: boolean;
  showFaceLabels?: boolean;
  title?: string;
  subtitle?: string;
  /** Pixel size of each sticker cell (default 56 for net, 110 for top-down). */
  cellSize?: number;
}

/**
 * Generate a crisp, standalone SVG string for either:
 * - "net": Unfolded 6-face cross net (U on top; L, F, R, B across middle; D on bottom)
 * - "top-down": Classic cubing case diagram (3x3 U face + 4 surrounding side sticker strips)
 */
export function renderCubeDiagramSvg(
  state: CubeState,
  options: RenderDiagramSvgOptions
): { svg: string; width: number; height: number } {
  const spotlight = options.spotlight ?? "none";
  const dim = getSpotlightDimOpacity(spotlight, options.dimOpacity);
  const palette: Record<FaceColor, string> = {
    ...FACE_HEX_COLORS,
    ...(options.colors ?? {}),
  };
  const bodyColor = options.bodyColor ?? "#0f172a";
  const transparent = Boolean(options.transparentBackground);
  const bg = options.backgroundColor ?? "#090d1a";
  const showFaceLabels = options.showFaceLabels ?? true;
  const title = options.title?.trim() ?? "";
  const subtitle = options.subtitle?.trim() ?? "";

  const faces = getDiagramFaces(state, spotlight);

  const cellFill = (cell: DiagramCell): string => {
    const litHex = palette[cell.color] ?? "#94a3b8";
    return cell.lit ? litHex : blendHex("#232834", litHex, dim);
  };

  const fontFamily =
    '"Be Vietnam Pro", "Noto Sans", "Segoe UI", Roboto, "DejaVu Sans", sans-serif';

  if (options.kind === "top-down") {
    const cell = options.cellSize ?? 108;
    const gap = Math.round(cell * 0.08);
    const barThickness = Math.round(cell * 0.24);
    const barGap = Math.round(cell * 0.1);
    const pad = Math.round(cell * 0.45);
    const titleBlockH = title ? Math.round(cell * (subtitle ? 0.92 : 0.58)) : 0;

    const gridSize = cell * 3 + gap * 2;
    const outerSpan = gridSize + (barThickness + barGap) * 2;
    const width = outerSpan + pad * 2;
    const height = outerSpan + pad * 2 + titleBlockH;

    const originX = pad + barThickness + barGap;
    const originY = pad + titleBlockH + barThickness + barGap;

    const parts: string[] = [];
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    );
    if (!transparent) {
      parts.push(
        `<rect x="0" y="0" width="${width}" height="${height}" rx="28" fill="${escapeXml(bg)}" />`
      );
    }

    if (title) {
      parts.push(
        `<text x="${width / 2}" y="${pad + Math.round(cell * 0.34)}" text-anchor="middle" fill="#f8fafc" font-family='${fontFamily}' font-size="${Math.round(cell * 0.3)}" font-weight="800">${escapeXml(title)}</text>`
      );
      if (subtitle) {
        parts.push(
          `<text x="${width / 2}" y="${pad + Math.round(cell * 0.68)}" text-anchor="middle" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${Math.round(cell * 0.2)}" font-weight="600">${escapeXml(subtitle)}</text>`
        );
      }
    }

    // Dark backing plate behind the 3x3 U grid
    const platePad = Math.round(gap * 1.1);
    parts.push(
      `<rect x="${originX - platePad}" y="${originY - platePad}" width="${gridSize + platePad * 2}" height="${gridSize + platePad * 2}" rx="${Math.round(cell * 0.16)}" fill="${escapeXml(bodyColor)}" />`
    );

    // 3x3 U face tiles
    const r = Math.round(cell * 0.14);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const x = originX + col * (cell + gap);
        const y = originY + row * (cell + gap);
        const fill = cellFill(faces.U[row][col]);
        parts.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="${r}" fill="${fill}" stroke="rgba(0,0,0,0.28)" stroke-width="2" />`
        );
      }
    }

    const barR = Math.round(barThickness * 0.36);
    // Top side strip = B[0][2], B[0][1], B[0][0]
    const topStrip = [faces.B[0][2], faces.B[0][1], faces.B[0][0]];
    for (let col = 0; col < 3; col++) {
      const x = originX + col * (cell + gap);
      const y = originY - barGap - barThickness;
      parts.push(
        `<rect x="${x}" y="${y}" width="${cell}" height="${barThickness}" rx="${barR}" fill="${cellFill(topStrip[col])}" stroke="${escapeXml(bodyColor)}" stroke-width="3" />`
      );
    }

    // Bottom side strip = F[0][0], F[0][1], F[0][2]
    const bottomStrip = [faces.F[0][0], faces.F[0][1], faces.F[0][2]];
    for (let col = 0; col < 3; col++) {
      const x = originX + col * (cell + gap);
      const y = originY + gridSize + barGap;
      parts.push(
        `<rect x="${x}" y="${y}" width="${cell}" height="${barThickness}" rx="${barR}" fill="${cellFill(bottomStrip[col])}" stroke="${escapeXml(bodyColor)}" stroke-width="3" />`
      );
    }

    // Left side strip = L[0][0], L[0][1], L[0][2]
    const leftStrip = [faces.L[0][0], faces.L[0][1], faces.L[0][2]];
    for (let row = 0; row < 3; row++) {
      const x = originX - barGap - barThickness;
      const y = originY + row * (cell + gap);
      parts.push(
        `<rect x="${x}" y="${y}" width="${barThickness}" height="${cell}" rx="${barR}" fill="${cellFill(leftStrip[row])}" stroke="${escapeXml(bodyColor)}" stroke-width="3" />`
      );
    }

    // Right side strip = R[0][2], R[0][1], R[0][0]
    const rightStrip = [faces.R[0][2], faces.R[0][1], faces.R[0][0]];
    for (let row = 0; row < 3; row++) {
      const x = originX + gridSize + barGap;
      const y = originY + row * (cell + gap);
      parts.push(
        `<rect x="${x}" y="${y}" width="${barThickness}" height="${cell}" rx="${barR}" fill="${cellFill(rightStrip[row])}" stroke="${escapeXml(bodyColor)}" stroke-width="3" />`
      );
    }

    parts.push("</svg>");
    return { svg: parts.join("\n"), width, height };
  }

  // Unfolded 6-face Cube Net:
  //       [U]
  // [L]   [F]   [R]   [B]
  //       [D]
  const cell = options.cellSize ?? 56;
  const gap = Math.round(cell * 0.09);
  const facePad = Math.round(cell * 0.14);
  const faceGap = Math.round(cell * 0.24);
  const outerPad = Math.round(cell * 0.55);
  const titleBlockH = title ? Math.round(cell * (subtitle ? 1.3 : 0.85)) : 0;

  const faceInner = cell * 3 + gap * 2;
  const faceBox = faceInner + facePad * 2;

  const width = outerPad * 2 + faceBox * 4 + faceGap * 3;
  const height = outerPad * 2 + titleBlockH + faceBox * 3 + faceGap * 2;

  const faceCoords: Record<FaceKey, { gx: number; gy: number; label: string }> = {
    U: { gx: 1, gy: 0, label: "U (Trên)" },
    L: { gx: 0, gy: 1, label: "L (Trái)" },
    F: { gx: 1, gy: 1, label: "F (Trước)" },
    R: { gx: 2, gy: 1, label: "R (Phải)" },
    B: { gx: 3, gy: 1, label: "B (Sau)" },
    D: { gx: 1, gy: 2, label: "D (Dưới)" },
  };

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
  );
  if (!transparent) {
    parts.push(
      `<rect x="0" y="0" width="${width}" height="${height}" rx="24" fill="${escapeXml(bg)}" />`
    );
  }

  if (title) {
    parts.push(
      `<text x="${width / 2}" y="${outerPad + Math.round(cell * 0.48)}" text-anchor="middle" fill="#f8fafc" font-family='${fontFamily}' font-size="${Math.round(cell * 0.46)}" font-weight="800">${escapeXml(title)}</text>`
    );
    if (subtitle) {
      parts.push(
        `<text x="${width / 2}" y="${outerPad + Math.round(cell * 0.96)}" text-anchor="middle" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${Math.round(cell * 0.3)}" font-weight="600">${escapeXml(subtitle)}</text>`
      );
    }
  }

  const r = Math.round(cell * 0.14);
  for (const faceKey of ["U", "L", "F", "R", "B", "D"] as FaceKey[]) {
    const { gx, gy, label } = faceCoords[faceKey];
    const fx = outerPad + gx * (faceBox + faceGap);
    const fy = outerPad + titleBlockH + gy * (faceBox + faceGap);

    parts.push(
      `<rect x="${fx}" y="${fy}" width="${faceBox}" height="${faceBox}" rx="${Math.round(cell * 0.22)}" fill="${escapeXml(bodyColor)}" stroke="rgba(148,163,184,0.22)" stroke-width="2" />`
    );

    const grid = faces[faceKey];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const x = fx + facePad + col * (cell + gap);
        const y = fy + facePad + row * (cell + gap);
        const fill = cellFill(grid[row][col]);
        parts.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="${r}" fill="${fill}" stroke="rgba(0,0,0,0.28)" stroke-width="1.5" />`
        );
      }
    }

    if (showFaceLabels) {
      parts.push(
        `<text x="${fx + faceBox / 2}" y="${fy + faceBox + Math.round(cell * 0.26)}" text-anchor="middle" fill="#94a3b8" font-family='${fontFamily}' font-size="${Math.round(cell * 0.22)}" font-weight="700">${escapeXml(label)}</text>`
      );
    }
  }

  parts.push("</svg>");
  return { svg: parts.join("\n"), width, height };
}
