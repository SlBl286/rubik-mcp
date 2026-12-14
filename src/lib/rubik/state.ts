import type {
  Axis,
  CubeFaces,
  CubeState,
  CubieState,
  FaceColor,
  FaceGrid,
  FaceKey,
  Mat3,
  ParsedMove,
  Quat,
  Vec3,
} from "./types";

export const FACE_HEX_COLORS: Record<FaceColor, string> = {
  W: "#f8fafc", // Down - White
  Y: "#facc15", // Up - Yellow
  G: "#22c55e", // Back - Green
  B: "#2563eb", // Front - Blue
  R: "#ef4444", // Right - Red
  O: "#f97316", // Left - Orange
};

const IDENTITY_MAT3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const FACE_NORMALS: Record<FaceKey, Vec3> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
  R: [1, 0, 0],
  L: [-1, 0, 0],
};

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

/** Exact integer 90-degree rotation matrix around an axis for k quarter turns. */
export function rotationMat3ForQuarterTurns(
  axis: Axis,
  quarterTurns: number
): Mat3 {
  const k = ((quarterTurns % 4) + 4) % 4;
  // cos(k * pi/2) and sin(k * pi/2)
  const cosTable = [1, 0, -1, 0];
  const sinTable = [0, 1, 0, -1];
  const c = cosTable[k];
  const s = sinTable[k];

  if (axis === "x") {
    return [
      1,
      0,
      0,
      0,
      normalizeZero(c),
      normalizeZero(-s),
      0,
      normalizeZero(s),
      normalizeZero(c),
    ];
  }
  if (axis === "y") {
    return [
      normalizeZero(c),
      0,
      normalizeZero(s),
      0,
      1,
      0,
      normalizeZero(-s),
      0,
      normalizeZero(c),
    ];
  }
  return [
    normalizeZero(c),
    normalizeZero(-s),
    0,
    normalizeZero(s),
    normalizeZero(c),
    0,
    0,
    0,
    1,
  ];
}

export function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    normalizeZero(a[0] * b[0] + a[1] * b[3] + a[2] * b[6]),
    normalizeZero(a[0] * b[1] + a[1] * b[4] + a[2] * b[7]),
    normalizeZero(a[0] * b[2] + a[1] * b[5] + a[2] * b[8]),
    normalizeZero(a[3] * b[0] + a[4] * b[3] + a[5] * b[6]),
    normalizeZero(a[3] * b[1] + a[4] * b[4] + a[5] * b[7]),
    normalizeZero(a[3] * b[2] + a[4] * b[5] + a[5] * b[8]),
    normalizeZero(a[6] * b[0] + a[7] * b[3] + a[8] * b[6]),
    normalizeZero(a[6] * b[1] + a[7] * b[4] + a[8] * b[7]),
    normalizeZero(a[6] * b[2] + a[7] * b[5] + a[8] * b[8]),
  ];
}

export function mulMat3Vec3(m: Mat3, v: Vec3): Vec3 {
  return [
    normalizeZero(m[0] * v[0] + m[1] * v[1] + m[2] * v[2]),
    normalizeZero(m[3] * v[0] + m[4] * v[1] + m[5] * v[2]),
    normalizeZero(m[6] * v[0] + m[7] * v[1] + m[8] * v[2]),
  ];
}

/** Convert a 3x3 orthogonal rotation matrix to a unit quaternion [x, y, z, w]. */
export function mat3ToQuat(m: Mat3): Quat {
  const m00 = m[0],
    m01 = m[1],
    m02 = m[2];
  const m10 = m[3],
    m11 = m[4],
    m12 = m[5];
  const m20 = m[6],
    m21 = m[7],
    m22 = m[8];

  const trace = m00 + m11 + m22;
  let x = 0,
    y = 0,
    z = 0,
    w = 1;

  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }

  const len = Math.hypot(x, y, z, w) || 1;
  return [x / len, y / len, z / len, w / len];
}

export function createSolvedCubeState(): CubeState {
  const cubies: CubieState[] = [];

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const stickers: Partial<Record<FaceKey, FaceColor>> = {};
        if (y === 1) stickers.U = "Y";
        if (y === -1) stickers.D = "W";
        if (z === 1) stickers.F = "B";
        if (z === -1) stickers.B = "G";
        if (x === 1) stickers.R = "R";
        if (x === -1) stickers.L = "O";

        cubies.push({
          id: `${x},${y},${z}`,
          homePos: [x, y, z],
          pos: [x, y, z],
          rot: [...IDENTITY_MAT3] as Mat3,
          stickers,
        });
      }
    }
  }

  return { cubies };
}

export function cloneCubeState(state: CubeState): CubeState {
  return {
    cubies: state.cubies.map((c) => ({
      id: c.id,
      homePos: [...c.homePos] as Vec3,
      pos: [...c.pos] as Vec3,
      rot: [...c.rot] as Mat3,
      stickers: { ...c.stickers },
    })),
  };
}

export function isCubieAffectedByMove(
  cubie: CubieState,
  move: ParsedMove
): boolean {
  const axisIndex = move.axis === "x" ? 0 : move.axis === "y" ? 1 : 2;
  return move.layers.includes(cubie.pos[axisIndex]);
}

export function applyMove(state: CubeState, move: ParsedMove): CubeState {
  const rotMat = rotationMat3ForQuarterTurns(move.axis, move.quarterTurns);

  return {
    cubies: state.cubies.map((cubie) => {
      if (!isCubieAffectedByMove(cubie, move)) {
        return {
          ...cubie,
          homePos: [...cubie.homePos] as Vec3,
          pos: [...cubie.pos] as Vec3,
          rot: [...cubie.rot] as Mat3,
          stickers: { ...cubie.stickers },
        };
      }

      return {
        ...cubie,
        homePos: [...cubie.homePos] as Vec3,
        pos: mulMat3Vec3(rotMat, cubie.pos),
        rot: mulMat3(rotMat, cubie.rot),
        stickers: { ...cubie.stickers },
      };
    }),
  };
}

export function applyMoves(state: CubeState, moves: ParsedMove[]): CubeState {
  let current = state;
  for (const move of moves) {
    current = applyMove(current, move);
  }
  return current;
}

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
 * Extract the 6 faces as 3x3 grids (row 0 = top, col 0 = left when looking directly at each face).
 */
export function getCubeFaces(state: CubeState): CubeFaces {
  const emptyGrid = (): FaceGrid => [
    ["W", "W", "W"],
    ["W", "W", "W"],
    ["W", "W", "W"],
  ];

  const faces: CubeFaces = {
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
          // Looking down at U: back (-z) is top, right (+x) is right
          row = z + 1;
          col = x + 1;
          break;
        case "D":
          // Looking up at D: front (+z) is top, right (+x) is right
          row = 1 - z;
          col = x + 1;
          break;
        case "F":
          // Looking at F: up (+y) is top, right (+x) is right
          row = 1 - y;
          col = x + 1;
          break;
        case "B":
          // Looking at B: up (+y) is top, left (-x) is right
          row = 1 - y;
          col = 1 - x;
          break;
        case "R":
          // Looking at R: up (+y) is top, back (-z) is right
          row = 1 - y;
          col = 1 - z;
          break;
        case "L":
          // Looking at L: up (+y) is top, front (+z) is right
          row = 1 - y;
          col = z + 1;
          break;
      }

      if (row >= 0 && row < 3 && col >= 0 && col < 3) {
        faces[worldFace][row][col] = color;
      }
    }
  }

  return faces;
}

export function isCubeSolved(state: CubeState): boolean {
  const faces = getCubeFaces(state);
  return (Object.values(faces) as FaceGrid[]).every((grid) => {
    const center = grid[1][1];
    return grid.every((row) => row.every((cell) => cell === center));
  });
}

export function isCubeIdentity(state: CubeState): boolean {
  return state.cubies.every((c) => {
    const samePos =
      c.pos[0] === c.homePos[0] &&
      c.pos[1] === c.homePos[1] &&
      c.pos[2] === c.homePos[2];
    const sameRot = c.rot.every((v, idx) => v === IDENTITY_MAT3[idx]);
    return samePos && sameRot;
  });
}

export function cubeStateSignature(state: CubeState): string {
  return state.cubies
    .map((c) => `${c.id}:${c.pos.join(",")}:${c.rot.join(",")}`)
    .join("|");
}
