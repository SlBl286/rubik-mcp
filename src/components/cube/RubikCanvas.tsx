"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  FACE_HEX_COLORS,
  getCameraDirection,
  isCubieAffectedByMove,
  isStickerLit,
  mat3ToQuat,
  type CameraAngle,
  type CubieState,
  type FaceKey,
  type TimelineFrameState,
  type Vec3,
} from "@/lib/rubik";

export interface RubikCanvasProps {
  frameState: TimelineFrameState;
  width: number;
  height: number;
  zoom?: number;
  cameraAngle?: CameraAngle;
  idleMotion?: boolean;
  showcaseOnDone?: boolean;
  turnShake?: boolean;
  transparentBackground: boolean;
  onReady?: () => void;
}

function createRoundedStickerGeometry(size: number, radius: number): THREE.ShapeGeometry {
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

const AXIS_VECTORS: Record<"x" | "y" | "z", THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

function configureCamera(
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  zoom = 1,
  cameraDir?: Vec3,
  cameraAngle: CameraAngle = "front-top-right"
): void {
  const aspect = width / height;
  const isPortrait = height > width;
  const safeZoom = Math.max(0.4, Math.min(2.5, zoom));

  const dirTuple = cameraDir ?? getCameraDirection(cameraAngle);
  const dir = new THREE.Vector3(...dirTuple).normalize();
  const fov = 36;
  const halfVFovRad = THREE.MathUtils.degToRad(fov / 2);
  const tanV = Math.tan(halfVFovRad);
  const tanH = tanV * aspect;

  // Projected radius of the 3x3 cube (including rotation swing)
  const cubeRadius = 2.45;
  // Target framing: leave generous breathing room for top move grid, bottom Stackmat timer, and side margins
  const distForWidth = cubeRadius / (tanH * (isPortrait ? 0.72 : 0.55));
  const distForHeight = cubeRadius / (tanV * (isPortrait ? 0.46 : 0.48));
  const distance = Math.max(distForWidth, distForHeight) / safeZoom;

  const lookY = isPortrait ? 0.28 : 0.1;

  camera.fov = fov;
  camera.aspect = aspect;
  camera.position.copy(dir.multiplyScalar(distance));
  camera.position.y += lookY;
  camera.lookAt(0, lookY, 0);
  camera.updateProjectionMatrix();
}

export const RubikCanvas: React.FC<RubikCanvasProps> = ({
  frameState,
  width,
  height,
  zoom = 1,
  cameraAngle = "front-top-right",
  idleMotion = true,
  showcaseOnDone = true,
  turnShake = true,
  transparentBackground,
  onReady,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    cubeRoot: THREE.Group;
    cubieGroups: Map<string, THREE.Group>;
    dimMaterial: THREE.MeshStandardMaterial;
    stickerEntries: Array<{
      mesh: THREE.Mesh;
      cubie: CubieState;
      localFace: FaceKey;
      litMaterial: THREE.MeshStandardMaterial;
    }>;
  } | null>(null);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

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
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);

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
      cameraAngle
    );

    // Studio 3-point lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.95);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(8, 12, 10);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fillLight.position.set(-9, 4, 6);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfef3c7, 0.45);
    rimLight.position.set(-4, -8, -8);
    scene.add(rimLight);

    // Shared geometries & materials (slim speedcube black borders + softer rounded center caps)
    const bodyGeometry = new THREE.BoxGeometry(0.975, 0.975, 0.975);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0x0f1117,
      roughness: 0.42,
      metalness: 0.12,
    });

    const stickerGeometry = createRoundedStickerGeometry(0.895, 0.085);
    const centerStickerGeometry = createRoundedStickerGeometry(0.895, 0.3);
    const dimMaterial = new THREE.MeshStandardMaterial({
      color: 0x363e4d,
      roughness: 0.62,
      metalness: 0.05,
    });
    const stickerMaterials = new Map<string, THREE.MeshStandardMaterial>();
    for (const [key, hex] of Object.entries(FACE_HEX_COLORS)) {
      stickerMaterials.set(
        key,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex),
          roughness: 0.24,
          metalness: 0.04,
        })
      );
    }

    const cubeRoot = new THREE.Group();
    scene.add(cubeRoot);

    const cubieGroups = new Map<string, THREE.Group>();
    const stickerEntries: Array<{
      mesh: THREE.Mesh;
      cubie: CubieState;
      localFace: FaceKey;
      litMaterial: THREE.MeshStandardMaterial;
    }> = [];

    for (const cubie of frameState.baseState.cubies) {
      const group = new THREE.Group();
      const bodyMesh = new THREE.Mesh(bodyGeometry, bodyMaterial);
      group.add(bodyMesh);

      const isCenterCubie =
        Math.abs(cubie.homePos[0]) +
          Math.abs(cubie.homePos[1]) +
          Math.abs(cubie.homePos[2]) ===
        1;
      const geo = isCenterCubie ? centerStickerGeometry : stickerGeometry;

      for (const [faceKey, color] of Object.entries(cubie.stickers) as [
        FaceKey,
        string,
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
      dimMaterial,
      stickerEntries,
    };
    onReady?.();

    return () => {
      sceneRef.current = null;
      bodyGeometry.dispose();
      bodyMaterial.dispose();
      stickerGeometry.dispose();
      centerStickerGeometry.dispose();
      dimMaterial.dispose();
      for (const mat of stickerMaterials.values()) {
        mat.dispose();
      }
      renderer.dispose();
      container.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      cameraAngle
    );

    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, transparentBackground ? 0 : 0);
    renderer.render(scene, camera);
  }, [width, height, zoom, cameraAngle, transparentBackground]);

  // Deterministically apply frameState, per-frame camera angle, idle sway, and post-solve 360° showcase
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    const {
      renderer,
      scene,
      camera,
      cubeRoot,
      cubieGroups,
      dimMaterial,
      stickerEntries,
    } = ctx;

    // -1. Apply CFOP spotlight sticker mask deterministically
    const activeSpotlight = frameState.spotlight ?? "none";
    for (const entry of stickerEntries) {
      const lit = isStickerLit(entry.cubie, entry.localFace, activeSpotlight);
      entry.mesh.material = lit ? entry.litMaterial : dimMaterial;
    }

    // 0. Apply per-frame / per-phase interpolated camera direction
    configureCamera(
      camera,
      width,
      height,
      zoom,
      frameState.cameraDir,
      cameraAngle
    );

    // 1. Whole-cube deterministic motion (idle sway, DONE showcase, & subtle turn recoil shake)
    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let posOffsetX = 0;
    let posOffsetY = 0;
    let posOffsetZ = 0;

    const activeMove = frameState.activeMove;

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
      // Tactile damped mechanical recoil & snap vibration during each turn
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

      if (activeMove && isCubieAffectedByMove(cubie, activeMove.move)) {
        posVec.applyQuaternion(animQuat);
        rotQuat.premultiply(animQuat);
      }

      group.position.copy(posVec);
      group.quaternion.copy(rotQuat);
    }

    renderer.render(scene, camera);
  }, [
    frameState,
    width,
    height,
    zoom,
    cameraAngle,
    idleMotion,
    showcaseOnDone,
    turnShake,
    transparentBackground,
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
