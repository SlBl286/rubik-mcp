import type { Axis, MoveBase, MoveModifier, ParsedMove } from "./types";

export class MoveParseError extends Error {
  readonly token: string;
  readonly tokenIndex: number;
  readonly startOffset: number;
  readonly endOffset: number;

  constructor(
    message: string,
    token: string,
    tokenIndex: number,
    startOffset: number,
    endOffset: number
  ) {
    super(message);
    this.name = "MoveParseError";
    this.token = token;
    this.tokenIndex = tokenIndex;
    this.startOffset = startOffset;
    this.endOffset = endOffset;
  }
}

interface MoveSpec {
  axis: Axis;
  layers: number[];
  /** Right-hand rule direction around positive axis for a standard clockwise move. */
  direction: 1 | -1;
}

const MOVE_SPECS: Record<MoveBase, MoveSpec> = {
  // Face moves
  R: { axis: "x", layers: [1], direction: -1 },
  L: { axis: "x", layers: [-1], direction: 1 },
  U: { axis: "y", layers: [1], direction: -1 },
  D: { axis: "y", layers: [-1], direction: 1 },
  F: { axis: "z", layers: [1], direction: -1 },
  B: { axis: "z", layers: [-1], direction: 1 },

  // Wide moves (2 layers)
  r: { axis: "x", layers: [0, 1], direction: -1 },
  l: { axis: "x", layers: [-1, 0], direction: 1 },
  u: { axis: "y", layers: [0, 1], direction: -1 },
  d: { axis: "y", layers: [-1, 0], direction: 1 },
  f: { axis: "z", layers: [0, 1], direction: -1 },
  b: { axis: "z", layers: [-1, 0], direction: 1 },

  // Slice moves (WCA standard: M follows L, E follows D, S follows F)
  M: { axis: "x", layers: [0], direction: 1 },
  E: { axis: "y", layers: [0], direction: 1 },
  S: { axis: "z", layers: [0], direction: -1 },

  // Cube rotations (x follows R, y follows U, z follows F)
  x: { axis: "x", layers: [-1, 0, 1], direction: -1 },
  y: { axis: "y", layers: [-1, 0, 1], direction: -1 },
  z: { axis: "z", layers: [-1, 0, 1], direction: -1 },
};

const TOKEN_REGEX =
  /^([UDLRFB]w|[UDLRFBudlrfbMESxyz])(2'|2|'|’)?$/;

const WIDE_ALIAS_MAP: Record<string, MoveBase> = {
  Uw: "u",
  Dw: "d",
  Lw: "l",
  Rw: "r",
  Fw: "f",
  Bw: "b",
};

export function parseMoves(input: string): ParsedMove[] {
  if (!input || !input.trim()) {
    return [];
  }

  const moves: ParsedMove[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  let tokenIndex = 0;

  while ((match = regex.exec(input)) !== null) {
    const raw = match[0];
    const startOffset = match.index;
    const endOffset = startOffset + raw.length;

    const parsed = TOKEN_REGEX.exec(raw);
    if (!parsed) {
      throw new MoveParseError(
        `Invalid Rubik move "${raw}" at token #${tokenIndex + 1} (index ${startOffset}-${endOffset}). Expected WCA notation like R, U', F2, Rw, r', M2, x, y'.`,
        raw,
        tokenIndex,
        startOffset,
        endOffset
      );
    }

    const rawBase = parsed[1];
    const rawMod = parsed[2] ?? "";
    const base: MoveBase = WIDE_ALIAS_MAP[rawBase] ?? (rawBase as MoveBase);
    const modifier: MoveModifier =
      rawMod === "’" ? "'" : (rawMod as MoveModifier);

    const spec = MOVE_SPECS[base];
    let multiplier = 1;
    if (modifier === "'") {
      multiplier = -1;
    } else if (modifier === "2") {
      multiplier = 2;
    } else if (modifier === "2'") {
      multiplier = -2;
    }

    const quarterTurns = spec.direction * multiplier;
    const normalized = `${rawBase}${modifier}`;

    moves.push({
      raw,
      normalized,
      base,
      modifier,
      axis: spec.axis,
      layers: [...spec.layers],
      quarterTurns,
      tokenIndex,
      startOffset,
      endOffset,
    });

    tokenIndex += 1;
  }

  return moves;
}

export function tryParseMoves(
  input: string
):
  | { ok: true; moves: ParsedMove[] }
  | {
      ok: false;
      error: string;
      token: string;
      tokenIndex: number;
      startOffset: number;
      endOffset: number;
    } {
  try {
    return { ok: true, moves: parseMoves(input) };
  } catch (err) {
    if (err instanceof MoveParseError) {
      return {
        ok: false,
        error: err.message,
        token: err.token,
        tokenIndex: err.tokenIndex,
        startOffset: err.startOffset,
        endOffset: err.endOffset,
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      token: "",
      tokenIndex: 0,
      startOffset: 0,
      endOffset: 0,
    };
  }
}
