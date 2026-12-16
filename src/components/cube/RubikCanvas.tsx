"use client";

import React, { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  FACE_HEX_COLORS,
  getCameraDirection,
  getSpotlightDimOpacity,
  isCubieAffectedByMove,
  isStickerLit,
  mat3ToQuat,
  type Axis,
  type CameraAngle,
  type CubeLightingConfig,
  type CubeStyleConfig,
  type CubieState,
  type FaceColor,
  type FaceKey,
  type ParsedMove,
  type TimelineFrameState,
  type Vec3,
} from "@/lib/rubik";

export interface RubikCanvasProps {
  frameState: TimelineFrameState;
  width: number;
  height: number;
  zoom?: number;
  cameraAngle?: CameraAngle;
  dimOpacity?: number;
  highlightLayer?: boolean;
  turnArrow?: boolean;
  cubeStyle?: CubeStyleConfig;
  idleMotion?: boolean;
  showcaseOnDone?: boolean;
  turnShake?: boolean;
  transparentBackground: boolean;
  onReady?: () => void;
}

function createRoundedStickerGeometry(
  size: number,
  radius: number
): THREE.ShapeGeometry {
  const half = size / 2;
  const r = Math.min(radius, half * 0.92);
  const shape = new THREE.Shape();

  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half);
  shape.quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r);
  shape.quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half);
  shape.quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r);
  shape.quadraticCurveTo(-half, -half, -half + r, -half);

  return new THREE.ShapeGeometry(shape, 10);
}

const STICKER_OFFSETS: Record<
  FaceKey,
  { pos: [number, number, number]; rot: [number, number, number] }
> = {
  F: { pos: [0, 0, 0.491], rot: [0, 0, 0] },
  B: { pos: [0, 0, -0.491], rot: [0, Math.PI, 0] },
  U: { pos: [0, 0.491, 0], rot: [-Math.PI / 2, 0, 0] },
  D: { pos: [0, -0.491, 0], rot: [Math.PI / 2, 0, 0] },
  R: { pos: [0.491, 0, 0], rot: [0, Math.PI / 2, 0] },
  L: { pos: [-0.491, 0, 0], rot: [0, -Math.PI / 2, 0] },
};

const AXIS_VECTORS: Record<Axis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

// Orthonormal basis (u, v) in the plane perpendicular to axis such that u x v = axis
const AXIS_PLANE_BASIS: Record<
  Axis,
  { u: THREE.Vector3; v: THREE.Vector3 }
> = {
  x: { u: new THREE.Vector3(0, 1, 0), v: new THREE.Vector3(0, 0, 1) },
  y: { u: new THREE.Vector3(0, 0, 1), v: new THREE.Vector3(1, 0, 0) },
  z: { u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 1, 0) },
};

const LIGHTING_PRESETS: Record<
  NonNullable<CubeLightingConfig["preset"]>,
  {
    ambient: number;
    key: number;
    fill: number;
    rim: number;
    exposure: number;
  }
> = {
  studio: { ambient: 0.95, key: 1.35, fill: 0.55, rim: 0.45, exposure: 1.08 },
  soft: { ambient: 1.25, key: 0.95, fill: 0.75, rim: 0.35, exposure: 1.05 },
  dramatic: { ambient: 0.45, key: 1.95, fill: 0.25, rim: 0.85, exposure: 1.12 },
  bright: { ambient: 1.35, key: 1.55, fill: 0.85, rim: 0.5, exposure: 1.18 },
};

function configureCamera(
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  zoom = 1,
  cameraDir?: Vec3,
  cameraAngle: CameraAngle = "front-top-right",
  options?: {
    rollDeg?: number;
    distance?: number;
    fov?: number;
    lookAtY?: number;
  }
): void {
  const aspect = width / height;
  const isPortrait = height > width;
  const safeZoom = Math.max(0.4, Math.min(2.5, zoom));

  const dirTuple = cameraDir ?? getCameraDirection(cameraAngle);
  const dir = new THREE.Vector3(...dirTuple).normalize();
  const fov =
    typeof options?.fov === "number" && Number.isFinite(options.fov)
      ? Math.max(15, Math.min(85, options.fov))
      : 36;
  const halfVFovRad = THREE.MathUtils.degToRad(fov / 2);
  const tanV = Math.tan(halfVFovRad);
  const tanH = tanV * aspect;

  // Projected radius of the 3x3 cube (including rotation swing)
  const cubeRadius = 2.45;
  const distForWidth = cubeRadius / (tanH * (isPortrait ? 0.72 : 0.55));
  const distForHeight = cubeRadius / (tanV * (isPortrait ? 0.46 : 0.48));
  let distance = Math.max(distForWidth, distForHeight) / safeZoom;

  if (
    typeof options?.distance === "number" &&
    Number.isFinite(options.distance) &&
    options.distance > 0
  ) {
    // <= 3.5 acts as distance multiplier; > 3.5 acts as explicit Three.js distance units
    distance =
      options.distance <= 3.5 ? distance * options.distance : options.distance;
  }

  const lookY =
    typeof options?.lookAtY === "number" && Number.isFinite(options.lookAtY)
      ? options.lookAtY
      : isPortrait
        ? 0.28
        : 0.1;

  camera.fov = fov;
  camera.aspect = aspect;
  camera.position.copy(dir.multiplyScalar(distance));
  camera.position.y += lookY;
  camera.lookAt(0, lookY, 0);

  if (options?.rollDeg && Math.abs(options.rollDeg) > 0.001) {
    camera.rotateZ(THREE.MathUtils.degToRad(options.rollDeg));
  }

  camera.updateProjectionMatrix();
}

function createTurnArrowMeshes(
  move: ParsedMove,
  cameraDir: Vec3,
  spacing: number,
  opacity: number
): THREE.Group {
  const group = new THREE.Group();
  const axisVec = AXIS_VECTORS[move.axis];
  const { u, v } = AXIS_PLANE_BASIS[move.axis];
  const dirSign = Math.sign(move.quarterTurns) || 1;
  const isDouble = Math.abs(move.quarterTurns) === 2;

  // Average layer position along axis
  const avgLayer =
    move.layers.reduce((sum, l) => sum + l, 0) / Math.max(1, move.layers.length);
  const isOuterSingle = move.layers.length === 1 && Math.abs(move.layers[0]) === 1;
  const axisOffset = isOuterSingle ? avgLayer * spacing * 1.18 : avgLayer * spacing;
  // Cube corners swing to sqrt(1.5^2 + 1.5^2) ≈ 2.12; keep arrow safely outside (~2.42+)
  const radius = isOuterSingle ? 2.42 : 2.48;

  // Project camera direction onto (u, v) plane so the arc is always on the camera-facing side
  const camVec = new THREE.Vector3(...cameraDir).normalize();
  const camU = camVec.dot(u);
  const camV = camVec.dot(v);
  const centerAngle =
    Math.hypot(camU, camV) > 0.05 ? Math.atan2(camV, camU) : Math.PI * 0.25;

  const arcSpan = isDouble ? 1.85 : 1.18;
  const startAngle = centerAngle - dirSign * (arcSpan * 0.5);
  const endAngle = centerAngle + dirSign * (arcSpan * 0.5);

  const steps = 28;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = startAngle + (endAngle - startAngle) * t;
    const pt = new THREE.Vector3()
      .addScaledVector(axisVec, axisOffset)
      .addScaledVector(u, Math.cos(angle) * radius)
      .addScaledVector(v, Math.sin(angle) * radius);
    points.push(pt);
  }

  const curve = new THREE.CatmullRomCurve3(points);
  const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.078, 12, false);
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.1,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });

  const tubeMesh = new THREE.Mesh(tubeGeo, arrowMat);
  tubeMesh.renderOrder = 20;
  group.add(tubeMesh);

  // Tangent at the tip in direction of motion
  const tangent = new THREE.Vector3()
    .addScaledVector(u, -Math.sin(endAngle) * dirSign)
    .addScaledVector(v, Math.cos(endAngle) * dirSign)
    .normalize();

  const coneGeo = new THREE.ConeGeometry(0.19, 0.42, 16);
  const coneMesh = new THREE.Mesh(coneGeo, arrowMat);
  const tipPos = points[points.length - 1].clone().addScaledVector(tangent, 0.14);
  coneMesh.position.copy(tipPos);
  coneMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
  coneMesh.renderOrder = 20;
  group.add(coneMesh);

  return group;
}

function disposeGroup(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) materials.add(m);
      } else if (obj.material) {
        materials.add(obj.material);
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}

export const RubikCanvas: React.FC<RubikCanvasProps> = ({
  frameState,
  width,
  height,
  zoom = 1,
  cameraAngle = "front-top-right",
  dimOpacity,
  highlightLayer = false,
  turnArrow = false,
  cubeStyle,
  idleMotion = true,
  showcaseOnDone = true,
  turnShake = true,
  transparentBackground,
  onReady,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Stable key for structural cubeStyle changes that require rebuilding geometries/materials
  const styleKey = useMemo(() => JSON.stringify(cubeStyle ?? {}), [cubeStyle]);

  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    cubeRoot: THREE.Group;
    cubieGroups: Map<string, THREE.Group>;
    cubieBodies: Map<string, THREE.Mesh>;
    bodyMaterial: THREE.MeshStandardMaterial;
    highlightBodyMaterial: THREE.MeshStandardMaterial;
    layerHighlightGroup: THREE.Group;
    layerHighlightMesh: THREE.Mesh;
    layerHighlightMat: THREE.MeshBasicMaterial;
    turnArrowContainer: THREE.Group;
    dimMaterials: Map<FaceColor, THREE.MeshStandardMaterial>;
    paletteHex: Record<FaceColor, string>;
    lastDimOpacity: number;
    stickerEntries: Array<{
      mesh: THREE.Mesh;
      cubie: CubieState;
      localFace: FaceKey;
      colorKey: FaceColor;
      litMaterial: THREE.MeshStandardMaterial;
    }>;
  } | null>(null);

  // Initialize Three.js scene (rebuilds cleanly if cubeStyle changes)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const paletteHex: Record<FaceColor, string> = {
      ...FACE_HEX_COLORS,
      ...(cubeStyle?.colors ?? {}),
    };

    const lightingPreset =
      LIGHTING_PRESETS[cubeStyle?.lighting?.preset ?? "studio"] ??
      LIGHTING_PRESETS.studio;
    const exposure = cubeStyle?.lighting?.exposure ?? lightingPreset.exposure;
    const enableDropShadow = Boolean(cubeStyle?.dropShadow);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
    renderer.setClearColor(0x000000, 0);
    if (enableDropShadow) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    configureCamera(
      camera,
      width,
      height,
      zoom,
      frameState.cameraDir,
      cameraAngle,
      {
        rollDeg: frameState.cameraRollDeg,
        distance: frameState.cameraDistance,
        fov: frameState.cameraFov,
        lookAtY: frameState.cameraLookAtY,
      }
    );

    // Studio 3-point lighting
    const ambient = new THREE.AmbientLight(
      0xffffff,
      cubeStyle?.lighting?.ambientIntensity ?? lightingPreset.ambient
    );
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(
      0xffffff,
      cubeStyle?.lighting?.keyIntensity ?? lightingPreset.key
    );
    keyLight.position.set(8, 12, 10);
    if (enableDropShadow) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 35;
      const d = 5;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.radius = 4;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(
      0xdbeafe,
      cubeStyle?.lighting?.fillIntensity ?? lightingPreset.fill
    );
    fillLight.position.set(-9, 4, 6);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(
      0xfef3c7,
      cubeStyle?.lighting?.rimIntensity ?? lightingPreset.rim
    );
    rimLight.position.set(-4, -8, -8);
    scene.add(rimLight);

    // Optional grounded drop shadow plane
    let shadowPlaneGeo: THREE.PlaneGeometry | null = null;
    let shadowPlaneMat: THREE.ShadowMaterial | null = null;
    if (enableDropShadow) {
      shadowPlaneGeo = new THREE.PlaneGeometry(18, 18);
      shadowPlaneMat = new THREE.ShadowMaterial({
        opacity: Math.max(0, Math.min(1, cubeStyle?.shadowOpacity ?? 0.35)),
      });
      const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = -2.45;
      shadowPlane.receiveShadow = true;
      scene.add(shadowPlane);
    }

    // Shared geometries & materials
    const bodyGeometry = new THREE.BoxGeometry(0.975, 0.975, 0.975);
    const bodyColor = cubeStyle?.bodyColor ?? "#0f1117";
    const bodyRoughness = cubeStyle?.bodyRoughness ?? 0.42;

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(bodyColor),
      roughness: bodyRoughness,
      metalness: 0.12,
    });

    const highlightBodyMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(bodyColor).lerp(new THREE.Color("#38bdf8"), 0.25),
      emissive: new THREE.Color("#38bdf8"),
      emissiveIntensity: 0.32,
      roughness: Math.max(0.15, bodyRoughness - 0.1),
      metalness: 0.18,
    });

    const stickerSize = Math.max(
      0.65,
      Math.min(0.96, cubeStyle?.stickerSize ?? 0.895)
    );
    const stickerRadius = Math.max(
      0.01,
      Math.min(0.35, cubeStyle?.stickerRadius ?? 0.085)
    );
    const centerRadius = Math.min(
      stickerSize * 0.44,
      Math.max(stickerRadius, 0.3)
    );
    const stickerRoughness = cubeStyle?.stickerRoughness ?? 0.24;
    const stickerMetalness = cubeStyle?.stickerMetalness ?? 0.04;
    const stickerClearcoat = Math.max(
      0,
      Math.min(1, cubeStyle?.stickerClearcoat ?? 0)
    );

    const stickerGeometry = createRoundedStickerGeometry(
      stickerSize,
      stickerRadius
    );
    const centerStickerGeometry = createRoundedStickerGeometry(
      stickerSize,
      centerRadius
    );

    const stickerMaterials = new Map<FaceColor, THREE.MeshStandardMaterial>();
    const dimMaterials = new Map<FaceColor, THREE.MeshStandardMaterial>();
    const baseGray = new THREE.Color(0x232834);

    for (const [key, hex] of Object.entries(paletteHex) as [
      FaceColor,
      string,
    ][]) {
      const litMat =
        stickerClearcoat > 0
          ? new THREE.MeshPhysicalMaterial({
              color: new THREE.Color(hex),
              roughness: stickerRoughness,
              metalness: stickerMetalness,
              clearcoat: stickerClearcoat,
              clearcoatRoughness: 0.12,
            })
          : new THREE.MeshStandardMaterial({
              color: new THREE.Color(hex),
              roughness: stickerRoughness,
              metalness: stickerMetalness,
            });
      stickerMaterials.set(key, litMat);

      dimMaterials.set(
        key,
        new THREE.MeshStandardMaterial({
          color: baseGray.clone(),
          roughness: 0.68,
          metalness: 0.05,
        })
      );
    }

    const cubeRoot = new THREE.Group();
    scene.add(cubeRoot);

    // Translucent glowing highlight frame for highlightLayer
    const layerHighlightGroup = new THREE.Group();
    const layerHighlightGeo = new THREE.BoxGeometry(3.16, 3.16, 1.06);
    const layerHighlightMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const layerHighlightMesh = new THREE.Mesh(
      layerHighlightGeo,
      layerHighlightMat
    );
    layerHighlightGroup.add(layerHighlightMesh);
    layerHighlightGroup.visible = false;
    cubeRoot.add(layerHighlightGroup);

    // Dynamic 3D turn arrow container attached to cubeRoot so it moves with cube idle/shake
    const turnArrowContainer = new THREE.Group();
    cubeRoot.add(turnArrowContainer);

    const cubieGroups = new Map<string, THREE.Group>();
    const cubieBodies = new Map<string, THREE.Mesh>();
    const stickerEntries: Array<{
      mesh: THREE.Mesh;
      cubie: CubieState;
      localFace: FaceKey;
      colorKey: FaceColor;
      litMaterial: THREE.MeshStandardMaterial;
    }> = [];

    for (const cubie of frameState.baseState.cubies) {
      const group = new THREE.Group();
      const bodyMesh = new THREE.Mesh(bodyGeometry, bodyMaterial);
      if (enableDropShadow) {
        bodyMesh.castShadow = true;
      }
      group.add(bodyMesh);
      cubieBodies.set(cubie.id, bodyMesh);

      const isCenterCubie =
        Math.abs(cubie.homePos[0]) +
          Math.abs(cubie.homePos[1]) +
          Math.abs(cubie.homePos[2]) ===
        1;
      const geo = isCenterCubie ? centerStickerGeometry : stickerGeometry;

      for (const [faceKey, color] of Object.entries(cubie.stickers) as [
        FaceKey,
        FaceColor,
      ][]) {
        const mat = stickerMaterials.get(color);
        if (!mat) continue;
        const offset = STICKER_OFFSETS[faceKey];
        const stickerMesh = new THREE.Mesh(geo, mat);
        stickerMesh.position.set(...offset.pos);
        stickerMesh.rotation.set(...offset.rot);
        group.add(stickerMesh);
        stickerEntries.push({
          mesh: stickerMesh,
          cubie,
          localFace: faceKey,
          colorKey: color,
          litMaterial: mat,
        });
      }

      cubeRoot.add(group);
      cubieGroups.set(cubie.id, group);
    }

    sceneRef.current = {
      renderer,
      scene,
      camera,
      cubeRoot,
      cubieGroups,
      cubieBodies,
      bodyMaterial,
      highlightBodyMaterial,
      layerHighlightGroup,
      layerHighlightMesh,
      layerHighlightMat,
      turnArrowContainer,
      dimMaterials,
      paletteHex,
      lastDimOpacity: 0,
      stickerEntries,
    };
    onReady?.();

    return () => {
      disposeGroup(turnArrowContainer);
      sceneRef.current = null;
      bodyGeometry.dispose();
      bodyMaterial.dispose();
      highlightBodyMaterial.dispose();
      layerHighlightGeo.dispose();
      layerHighlightMat.dispose();
      stickerGeometry.dispose();
      centerStickerGeometry.dispose();
      shadowPlaneGeo?.dispose();
      shadowPlaneMat?.dispose();
      for (const mat of stickerMaterials.values()) {
        mat.dispose();
      }
      for (const mat of dimMaterials.values()) {
        mat.dispose();
      }
      renderer.dispose();
      container.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleKey]);

  // Update renderer size & camera aspect if dimensions change
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    const { renderer, camera, scene } = ctx;
    configureCamera(
      camera,
      width,
      height,
      zoom,
      frameState.cameraDir,
      cameraAngle,
      {
        rollDeg: frameState.cameraRollDeg,
        distance: frameState.cameraDistance,
        fov: frameState.cameraFov,
        lookAtY: frameState.cameraLookAtY,
      }
    );

    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, transparentBackground ? 0 : 0);
    renderer.render(scene, camera);
  }, [width, height, zoom, cameraAngle, transparentBackground, styleKey]);

  // Deterministically apply frameState, spotlight, layer highlight, 3D turn arrow, camera, and motion
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    const {
      renderer,
      scene,
      camera,
      cubeRoot,
      cubieGroups,
      cubieBodies,
      bodyMaterial,
      highlightBodyMaterial,
      layerHighlightGroup,
      layerHighlightMesh,
      layerHighlightMat,
      turnArrowContainer,
      dimMaterials,
      paletteHex,
      stickerEntries,
    } = ctx;

    // -1. Apply spotlight sticker mask & dynamic dimOpacity
    const activeSpotlight = frameState.spotlight ?? "none";
    const resolvedDim = getSpotlightDimOpacity(activeSpotlight, dimOpacity);
    if (Math.abs(resolvedDim - ctx.lastDimOpacity) > 0.001) {
      const baseGray = new THREE.Color(0x232834);
      for (const [colorKey, mat] of dimMaterials.entries()) {
        const litColor = new THREE.Color(paletteHex[colorKey]);
        mat.color.copy(baseGray).lerp(litColor, resolvedDim);
        mat.roughness = 0.68 - resolvedDim * 0.3;
      }
      ctx.lastDimOpacity = resolvedDim;
    }

    for (const entry of stickerEntries) {
      const lit = isStickerLit(entry.cubie, entry.localFace, activeSpotlight);
      entry.mesh.material = lit
        ? entry.litMaterial
        : (dimMaterials.get(entry.colorKey) ?? entry.litMaterial);
    }

    // 0. Apply per-frame / per-phase interpolated camera direction & continuous params
    configureCamera(
      camera,
      width,
      height,
      zoom,
      frameState.cameraDir,
      cameraAngle,
      {
        rollDeg: frameState.cameraRollDeg,
        distance: frameState.cameraDistance,
        fov: frameState.cameraFov,
        lookAtY: frameState.cameraLookAtY,
      }
    );

    // 1. Whole-cube deterministic motion (idle sway, DONE showcase, & subtle turn recoil shake)
    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let posOffsetX = 0;
    let posOffsetY = 0;
    let posOffsetZ = 0;

    const activeMove = frameState.activeMove;
    const upcomingMove = frameState.upcomingMove ?? null;
    const focusMove = activeMove?.move ?? upcomingMove;

    if (frameState.phaseKind === "DONE" && showcaseOnDone) {
      const t = frameState.phaseProgress;
      if (t > 0.12) {
        const u = Math.max(0, Math.min(1, (t - 0.12) / 0.88));
        const eased =
          u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        yaw = eased * Math.PI * 2;
        pitch = Math.sin(eased * Math.PI * 2) * 0.34;
      }
    } else if (
      idleMotion &&
      (frameState.phaseKind === "IDLE" ||
        frameState.phaseKind === "INSPECTION" ||
        frameState.phaseKind === "DONE")
    ) {
      const fadeOut =
        frameState.phaseKind === "INSPECTION" && frameState.phaseProgress > 0.82
          ? Math.max(0, (1 - frameState.phaseProgress) / 0.18)
          : 1;
      yaw = Math.sin(frameState.timeMs * 0.0022) * 0.24 * fadeOut;
      pitch = Math.sin(frameState.timeMs * 0.0014) * 0.05 * fadeOut;
    } else if (turnShake && activeMove) {
      const p = activeMove.progress;
      const dir = Math.sign(activeMove.move.quarterTurns) || 1;
      const envelope = Math.sin(p * Math.PI);
      const microVib = Math.sin(p * Math.PI * 3) * (1 - p) * 0.45;
      const kick = (envelope * 0.032 + microVib * 0.018) * dir;
      const translatePulse = Math.sin(p * Math.PI * 2) * (1 - p) * 0.022;

      if (activeMove.move.axis === "x") {
        pitch += kick;
        roll += kick * 0.28;
        posOffsetY += translatePulse * dir;
      } else if (activeMove.move.axis === "y") {
        yaw += kick;
        roll += kick * 0.22;
        posOffsetX += translatePulse * dir;
      } else {
        roll += kick;
        pitch += kick * 0.22;
        posOffsetZ += translatePulse * dir;
      }
    }

    cubeRoot.rotation.set(pitch, yaw, roll, "YXZ");
    cubeRoot.position.set(posOffsetX, posOffsetY, posOffsetZ);

    const animQuat = new THREE.Quaternion();
    if (activeMove) {
      animQuat.setFromAxisAngle(
        AXIS_VECTORS[activeMove.move.axis],
        activeMove.angleRad
      );
    }

    const posVec = new THREE.Vector3();
    const rotQuat = new THREE.Quaternion();
    const spacing = 1.004;

    // 2. Position cubies & optionally highlight affected layer
    const showLayerHighlight = Boolean(highlightLayer && focusMove);
    const layerEnvelope = activeMove
      ? Math.sin(Math.min(1, Math.max(0, activeMove.progress)) * Math.PI)
      : upcomingMove
        ? 0.55 + 0.35 * Math.sin((frameState.upcomingMoveProgress ?? 0.5) * Math.PI)
        : 0;

    if (showLayerHighlight && focusMove) {
      highlightBodyMaterial.emissiveIntensity = 0.2 + 0.35 * layerEnvelope;
    }

    for (const cubie of frameState.baseState.cubies) {
      const group = cubieGroups.get(cubie.id);
      if (!group) continue;

      posVec.set(
        cubie.pos[0] * spacing,
        cubie.pos[1] * spacing,
        cubie.pos[2] * spacing
      );
      const q = mat3ToQuat(cubie.rot);
      rotQuat.set(q[0], q[1], q[2], q[3]);

      const isAffectedByActive = Boolean(
        activeMove && isCubieAffectedByMove(cubie, activeMove.move)
      );
      const isAffectedByFocus = Boolean(
        focusMove && isCubieAffectedByMove(cubie, focusMove)
      );

      if (isAffectedByActive) {
        posVec.applyQuaternion(animQuat);
        rotQuat.premultiply(animQuat);
      }

      group.position.copy(posVec);
      group.quaternion.copy(rotQuat);

      const bodyMesh = cubieBodies.get(cubie.id);
      if (bodyMesh) {
        bodyMesh.material =
          showLayerHighlight && isAffectedByFocus
            ? highlightBodyMaterial
            : bodyMaterial;
      }
    }

    // 3. Translucent glowing slice highlight frame
    if (showLayerHighlight && focusMove) {
      const minL = Math.min(...focusMove.layers);
      const maxL = Math.max(...focusMove.layers);
      const centerL = ((minL + maxL) / 2) * spacing;
      const thickness = (maxL - minL + 1) * spacing + 0.08;
      const span = 3.14;

      if (focusMove.axis === "x") {
        layerHighlightMesh.scale.set(thickness / 3.16, span / 3.16, span / 1.06);
        layerHighlightMesh.position.set(centerL, 0, 0);
      } else if (focusMove.axis === "y") {
        layerHighlightMesh.scale.set(span / 3.16, thickness / 3.16, span / 1.06);
        layerHighlightMesh.position.set(0, centerL, 0);
      } else {
        layerHighlightMesh.scale.set(span / 3.16, span / 3.16, thickness / 1.06);
        layerHighlightMesh.position.set(0, 0, centerL);
      }

      layerHighlightGroup.quaternion.copy(activeMove ? animQuat : new THREE.Quaternion());
      layerHighlightMat.opacity = 0.1 + 0.16 * layerEnvelope;
      layerHighlightGroup.visible = true;
    } else {
      layerHighlightGroup.visible = false;
    }

    // 4. 3D Turn Direction Arrow
    while (turnArrowContainer.children.length > 0) {
      const child = turnArrowContainer.children[0];
      turnArrowContainer.remove(child);
      if (child instanceof THREE.Group) {
        disposeGroup(child);
      }
    }

    if (turnArrow && focusMove) {
      const arrowOpacity = activeMove
        ? Math.min(1, Math.sin(activeMove.progress * Math.PI) * 1.6 + 0.2)
        : 0.92;
      const arrowGroup = createTurnArrowMeshes(
        focusMove,
        frameState.cameraDir,
        spacing,
        arrowOpacity
      );
      turnArrowContainer.add(arrowGroup);
    }

    renderer.render(scene, camera);
  }, [
    frameState,
    width,
    height,
    zoom,
    cameraAngle,
    dimOpacity,
    highlightLayer,
    turnArrow,
    idleMotion,
    showcaseOnDone,
    turnShake,
    transparentBackground,
    styleKey,
  ]);

  return (
    <div
      ref={containerRef}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        position: "absolute",
        inset: 0,
      }}
    />
  );
};
