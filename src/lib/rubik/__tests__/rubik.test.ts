import { describe, expect, test } from "bun:test";
import {
  MoveParseError,
  RUBIK_CASE_PRESETS,
  applyEasing,
  applyMoves,
  buildMovesTimelineJson,
  buildTimelinePlan,
  createSolvedCubeState,
  directionFromSpherical,
  evaluateTimeline,
  getCubeFaces,
  getSpotlightDimOpacity,
  isCubeIdentity,
  isCubeSolved,
  isStickerLit,
  parseMoves,
  renderCubeDiagramSvg,
  resolveRenderConfig,
  resolveSpotlightForPhase,
  tryParseMoves,
} from "../index";

describe("WCA Move Parser", () => {
  test("parses face, wide, slice, and cube rotation moves with modifiers", () => {
    const moves = parseMoves(
      "U D' L2 R F' B2 u d' Rw Uw2 M E' S2 x y' z2"
    );
    expect(moves.length).toBe(16);
    expect(moves[0].base).toBe("U");
    expect(moves[0].modifier).toBe("");
    expect(moves[1].modifier).toBe("'");
    expect(moves[2].modifier).toBe("2");
    expect(moves[8].base).toBe("r");
    expect(moves[8].layers).toEqual([0, 1]);
    expect(moves[9].base).toBe("u");
    expect(moves[9].quarterTurns).toBe(-2);
    expect(moves[10].base).toBe("M");
    expect(moves[10].layers).toEqual([0]);
    expect(moves[13].base).toBe("x");
    expect(moves[13].layers).toEqual([-1, 0, 1]);
  });

  test("reports exact token and offset on invalid notation", () => {
    const res = tryParseMoves("R U BADMOVE F'");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.token).toBe("BADMOVE");
      expect(res.tokenIndex).toBe(2);
      expect(res.startOffset).toBe(4);
      expect(res.endOffset).toBe(11);
    }

    expect(() => parseMoves("R U3")).toThrow(MoveParseError);
  });
});

describe("3x3 Cube State Machine", () => {
  test("M followed by M' returns to exact identity solved state", () => {
    const solved = createSolvedCubeState();
    const after = applyMoves(solved, parseMoves("M M'"));
    expect(isCubeIdentity(after)).toBe(true);
    expect(isCubeSolved(after)).toBe(true);
  });

  test("repeating any basic, wide, slice, or rotation move 4 times returns to identity", () => {
    const bases = [
      "U",
      "D",
      "L",
      "R",
      "F",
      "B",
      "u",
      "r",
      "Rw",
      "M",
      "E",
      "S",
      "x",
      "y",
      "z",
    ];
    for (const move of bases) {
      const seq = parseMoves(`${move} ${move} ${move} ${move}`);
      const after = applyMoves(createSolvedCubeState(), seq);
      expect(isCubeIdentity(after)).toBe(true);
    }
  });

  test("sexy move (R U R' U') repeated 6 times returns to identity", () => {
    const seq = parseMoves(
      "R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'"
    );
    const after = applyMoves(createSolvedCubeState(), seq);
    expect(isCubeIdentity(after)).toBe(true);
  });

  test("T-Perm applied twice solves the cube (and 4x restores supercube center orientation)", () => {
    const tPerm = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const afterOnce = applyMoves(createSolvedCubeState(), parseMoves(tPerm));
    expect(isCubeSolved(afterOnce)).toBe(false);

    const afterTwice = applyMoves(afterOnce, parseMoves(tPerm));
    expect(isCubeSolved(afterTwice)).toBe(true);

    const afterFour = applyMoves(
      applyMoves(afterTwice, parseMoves(tPerm)),
      parseMoves(tPerm)
    );
    expect(isCubeIdentity(afterFour)).toBe(true);
  });

  test("R move clockwise moves Front right column (Blue) onto Up right column", () => {
    const afterR = applyMoves(createSolvedCubeState(), parseMoves("R"));
    const faces = getCubeFaces(afterR);
    expect(faces.U[0][2]).toBe("B");
    expect(faces.U[1][2]).toBe("B");
    expect(faces.U[2][2]).toBe("B");
    // White (D) moves onto Front right column
    expect(faces.F[0][2]).toBe("W");
    expect(faces.F[1][2]).toBe("W");
    expect(faces.F[2][2]).toBe("W");
  });

  test("whole cube rotations preserve solved status", () => {
    const rotated = applyMoves(createSolvedCubeState(), parseMoves("x y z'"));
    expect(isCubeIdentity(rotated)).toBe(false);
    expect(isCubeSolved(rotated)).toBe(true);
  });
});

describe("Timeline Planner", () => {
  test("easing functions respect [0, 1] boundary conditions", () => {
    for (const easing of ["linear", "cubic-out", "quart-in-out"] as const) {
      expect(applyEasing(0, easing)).toBeCloseTo(0, 6);
      expect(applyEasing(1, easing)).toBeCloseTo(1, 6);
    }
  });

  test("plans SCRAMBLE, INSPECTION, custom SOLVE phases, and DONE with Stackmat timer rules", () => {
    const plan = buildTimelinePlan({
      setupMoves: "R U",
      animateScramble: true,
      scrambleTurnDurationMs: 100,
      inspectionMs: 500,
      turnDurationMs: 200,
      pauseBetweenMovesMs: 20,
      pauseBetweenPhasesMs: 200,
      doneHoldMs: 1000,
      phases: [
        { label: "OLL", moves: "U'" },
        { label: "PLL", moves: "R'" },
      ],
    });

    expect(plan.totalScrambleMoves).toBe(2);
    expect(plan.totalSolveMoves).toBe(2);
    expect(isCubeIdentity(plan.finalState)).toBe(true);

    // During SCRAMBLE: timer = 0, not running
    const fScramble = evaluateTimeline(plan, 50);
    expect(fScramble.phaseKind).toBe("SCRAMBLE");
    expect(fScramble.timerMs).toBe(0);
    expect(fScramble.timerRunning).toBe(false);
    expect(fScramble.activeMove?.move.normalized).toBe("R");

    // During INSPECTION: timer = 0, not running
    const fInsp = evaluateTimeline(plan, plan.solveStartMs - 100);
    expect(fInsp.phaseKind).toBe("INSPECTION");
    expect(fInsp.timerMs).toBe(0);
    expect(fInsp.timerRunning).toBe(false);

    // During SOLVE: timer is running and equals (timeMs - solveStartMs)
    const solveMid = plan.solveStartMs + 100;
    const fSolve = evaluateTimeline(plan, solveMid);
    expect(fSolve.phaseKind).toBe("SOLVE");
    expect(fSolve.phaseLabel).toBe("OLL");
    expect(fSolve.timerRunning).toBe(true);
    expect(fSolve.timerMs).toBeCloseTo(100, 4);
    expect(fSolve.activeMove?.move.normalized).toBe("U'");

    // During DONE: timer frozen at exact solve duration
    const fDone = evaluateTimeline(plan, plan.totalDurationMs - 100);
    expect(fDone.phaseKind).toBe("DONE");
    expect(fDone.timerRunning).toBe(false);
    expect(fDone.timerMs).toBe(plan.solveEndMs - plan.solveStartMs);
  });

  test("supports standalone IDLE clip and per-timestamp cameraCuts", () => {
    const plan = buildTimelinePlan({
      idleDurationMs: 3000,
      idleLabel: "STANDBY",
      cameraAngle: "front-top-right",
      cameraCuts: [
        { startMs: 1000, cameraAngle: "front-bottom-right", transitionMs: 200 },
      ],
    });

    expect(plan.totalDurationMs).toBe(3000);
    expect(plan.totalSolveMoves).toBe(0);

    const fBefore = evaluateTimeline(plan, 500);
    expect(fBefore.phaseKind).toBe("IDLE");
    expect(fBefore.phaseLabel).toBe("STANDBY");
    expect(fBefore.cameraAngle).toBe("front-top-right");
    expect(fBefore.cameraDir[1]).toBeGreaterThan(0);

    const fAfter = evaluateTimeline(plan, 1500);
    expect(fAfter.cameraAngle).toBe("front-bottom-right");
    expect(fAfter.cameraDir[1]).toBeLessThan(0);
  });

  test("exports frame-accurate moves timeline JSON for external editors", () => {
    const config = resolveRenderConfig({
      phases: [
        { label: "OLL", moves: "R U R'", cameraAngle: "top-down" },
        { label: "PLL", moves: "U'", cameraAngle: "front-top-right" },
      ],
      fps: 60,
      inspectionMs: 500,
      turnDurationMs: 200,
      pauseBetweenMovesMs: 0,
      pauseBetweenPhasesMs: 0,
      doneHoldMs: 500,
      embedOverlays: false,
      exportMovesJson: true,
    });

    const plan = buildTimelinePlan(config);
    const json = buildMovesTimelineJson(plan, config);

    expect(json.schemaVersion).toBe("1.0");
    expect(json.video.embedOverlays).toBe(false);
    expect(json.video.solveStartMs).toBe(500);
    expect(json.video.solveStartFrame).toBe(30);
    expect(json.moves.length).toBe(4);
    expect(json.moves[0].move).toBe("R");
    expect(json.moves[0].startMs).toBe(500);
    expect(json.moves[0].endMs).toBe(700);
    expect(json.moves[0].startFrame).toBe(30);
    expect(json.moves[0].endFrame).toBe(42);
    expect(json.phases.find((p) => p.label === "OLL")?.cameraAngle).toBe(
      "top-down"
    );
  });

  test("CFOP spotlight masks pieces accurately while keeping all 6 centers lit", () => {
    const solved = createSolvedCubeState();
    const uCenter = solved.cubies.find((c) => c.id === "0,1,0")!;
    const whiteEdge = solved.cubies.find((c) => c.id === "0,-1,1")!;
    const whiteCorner = solved.cubies.find((c) => c.id === "1,-1,1")!;
    const topEdge = solved.cubies.find((c) => c.id === "0,1,1")!;

    // Cross: centers + 4 white edges lit; corners & top layer dimmed
    expect(isStickerLit(uCenter, "U", "cross")).toBe(true);
    expect(isStickerLit(whiteEdge, "D", "cross")).toBe(true);
    expect(isStickerLit(whiteEdge, "F", "cross")).toBe(true);
    expect(isStickerLit(whiteCorner, "D", "cross")).toBe(false);
    expect(isStickerLit(topEdge, "U", "cross")).toBe(false);

    // F2L: bottom 2 layers lit, top layer dimmed
    expect(isStickerLit(whiteCorner, "F", "f2l")).toBe(true);
    expect(isStickerLit(topEdge, "U", "f2l")).toBe(false);

    // OLL: F2L lit; on top layer ONLY U (Yellow) sticker is lit, side stickers dimmed
    expect(isStickerLit(topEdge, "U", "oll")).toBe(true);
    expect(isStickerLit(topEdge, "F", "oll")).toBe(false);

    // Auto spotlight resolves per phase label
    const plan = buildTimelinePlan({
      spotlight: "auto",
      inspectionMs: 0,
      turnDurationMs: 100,
      pauseBetweenMovesMs: 0,
      pauseBetweenPhasesMs: 0,
      doneHoldMs: 100,
      phases: [
        { label: "WHITE CROSS", moves: "R" },
        { label: "F2L", moves: "U" },
        { label: "OLL (SUNE)", moves: "R'" },
        { label: "PLL", moves: "U'" },
      ],
    });
    expect(evaluateTimeline(plan, 50).spotlight).toBe("cross");
    expect(evaluateTimeline(plan, 150).spotlight).toBe("f2l");
    expect(evaluateTimeline(plan, 250).spotlight).toBe("oll");
    expect(evaluateTimeline(plan, 350).spotlight).toBe("none");
  });

  test("custom per-piece/per-sticker spotlight and dimOpacity work accurately", () => {
    const solved = createSolvedCubeState();
    const dCenter = solved.cubies.find((c) => c.id === "0,-1,0")!;
    const uCenter = solved.cubies.find((c) => c.id === "0,1,0")!;
    const dfEdge = solved.cubies.find((c) => c.id === "0,-1,1")!;
    const drEdge = solved.cubies.find((c) => c.id === "1,-1,0")!;
    const dlEdge = solved.cubies.find((c) => c.id === "-1,-1,0")!;
    const ufEdge = solved.cubies.find((c) => c.id === "0,1,1")!;

    const custom = resolveSpotlightForPhase(
      { stickers: ["D", "D,F", "D,R", "U:U,F"], dim: 0.35 },
      "CUSTOM",
      "SOLVE"
    );

    expect(getSpotlightDimOpacity(custom)).toBeCloseTo(0.35, 5);
    expect(isStickerLit(dCenter, "D", custom)).toBe(true);
    expect(isStickerLit(uCenter, "U", custom)).toBe(false);
    expect(isStickerLit(dfEdge, "D", custom)).toBe(true);
    expect(isStickerLit(dfEdge, "F", custom)).toBe(true);
    expect(isStickerLit(drEdge, "R", custom)).toBe(true);
    expect(isStickerLit(dlEdge, "D", custom)).toBe(false);
    // Single-sticker selector U:U,F lights ONLY U sticker on UF edge
    expect(isStickerLit(ufEdge, "U", custom)).toBe(true);
    expect(isStickerLit(ufEdge, "F", custom)).toBe(false);
  });

  test("draft mode scales short side to 480p (even dims) and caps fps at 12", () => {
    const portrait = resolveRenderConfig({
      width: 1080,
      height: 1920,
      fps: 60,
      draft: true,
    });
    expect(portrait.draft).toBe(true);
    expect(portrait.width).toBe(480);
    expect(portrait.height % 2).toBe(0);
    expect(portrait.height).toBe(854);
    expect(portrait.fps).toBe(12);

    const square = resolveRenderConfig({
      width: 1440,
      height: 1440,
      fps: 60,
      draft: true,
    });
    expect(square.width).toBe(480);
    expect(square.height).toBe(480);
    expect(square.fps).toBe(12);
  });

  test("per-move pauseBefore and holdBefore insert emphasis pauses with upcomingMove", () => {
    const plan = buildTimelinePlan({
      moves: "R U R'",
      inspectionMs: 0,
      turnDurationMs: 200,
      pauseBetweenMovesMs: 0,
      doneHoldMs: 0,
      pauseBefore: [0, 600, 0],
    });

    // Total = 200 (R) + 600 (pauseBefore U) + 200 (U) + 200 (R') = 1200ms
    expect(plan.totalDurationMs).toBe(1200);

    const duringHold = evaluateTimeline(plan, 450);
    expect(duringHold.activeMove).toBeNull();
    expect(duringHold.upcomingMove?.normalized).toBe("U");
    expect(duringHold.upcomingMoveProgress).toBeCloseTo(250 / 600, 3);

    const duringU = evaluateTimeline(plan, 900);
    expect(duringU.activeMove?.move.normalized).toBe("U");

    const planByName = buildTimelinePlan({
      moves: "R U R'",
      inspectionMs: 0,
      turnDurationMs: 200,
      pauseBetweenMovesMs: 0,
      doneHoldMs: 0,
      holdBefore: { "R'": 500 },
    });
    expect(planByName.totalDurationMs).toBe(1100);
  });

  test("continuous spherical camera and enriched moves.json face/direction fields", () => {
    const dir = directionFromSpherical(0, 0);
    expect(dir[0]).toBeCloseTo(0, 5);
    expect(dir[1]).toBeCloseTo(0, 5);
    expect(dir[2]).toBeCloseTo(1, 5);

    const config = resolveRenderConfig({
      moves: "R U' F2 Rw M x'",
      inspectionMs: 0,
      turnDurationMs: 200,
      pauseBetweenMovesMs: 0,
      doneHoldMs: 0,
      camera: { azimuthDeg: 35, elevationDeg: 28, rollDeg: 5, distance: 1.1 },
      pauseBefore: [0, 400],
    });
    const plan = buildTimelinePlan(config);
    const frame = evaluateTimeline(plan, 100);
    expect(frame.cameraRollDeg).toBeCloseTo(5, 5);
    expect(frame.cameraDistance).toBeCloseTo(1.1, 5);

    const json = buildMovesTimelineJson(plan, config);
    expect(json.moves[0].face).toBe("R");
    expect(json.moves[0].direction).toBe("cw");
    expect(json.moves[0].turns).toBe(1);
    expect(json.moves[1].face).toBe("U");
    expect(json.moves[1].direction).toBe("ccw");
    expect(json.moves[1].pauseBeforeMs).toBe(400);
    expect(json.moves[2].face).toBe("F");
    expect(json.moves[2].direction).toBe("double");
    expect(json.moves[2].turns).toBe(2);
    expect(json.moves[3].face).toBe("R");
    expect(json.moves[3].isWide).toBe(true);
    expect(json.moves[4].face).toBe("M");
    expect(json.moves[4].isSlice).toBe(true);
    expect(json.moves[5].face).toBe("x");
    expect(json.moves[5].isRotation).toBe(true);
    expect(json.moves[5].direction).toBe("ccw");
  });

  test("2D Net and Top-Down Case Diagrams render valid SVG and all case presets solve cleanly", () => {
    for (const preset of RUBIK_CASE_PRESETS) {
      const scrambled = applyMoves(
        createSolvedCubeState(),
        parseMoves(preset.setupMoves)
      );
      const solved = applyMoves(scrambled, parseMoves(preset.solutionMoves));
      expect(isCubeSolved(solved)).toBe(true);
    }

    const suneState = applyMoves(
      createSolvedCubeState(),
      parseMoves("R U2 R' U' R U' R'")
    );
    const net = renderCubeDiagramSvg(suneState, {
      kind: "net",
      title: "Trải phẳng Sune",
    });
    expect(net.svg).toContain("<svg");
    expect(net.svg).toContain("Trải phẳng Sune");
    expect(net.width).toBeGreaterThan(400);

    const topDown = renderCubeDiagramSvg(suneState, {
      kind: "top-down",
      spotlight: "oll",
      title: "OLL 27 — Sune",
      subtitle: "R U R' U R U2 R'",
    });
    expect(topDown.svg).toContain("<svg");
    expect(topDown.svg).toContain("OLL 27 — Sune");
    expect(topDown.width).toBeGreaterThan(300);
  });
});
