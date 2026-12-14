import type { CameraAngle, Vec3 } from "./types";

export const CAMERA_ANGLE_DIRS: Record<CameraAngle, Vec3> = {
  "front-top-right": [5.2, 4.3, 5.8],
  "front-top-left": [-5.2, 4.3, 5.8],
  "front-bottom-right": [5.2, -4.3, 5.8],
  "top-down": [1.4, 8.6, 3.2],
  "bottom-up": [1.4, -8.6, 3.2],
  back: [-5.2, 4.3, -5.8],
  front: [0.0, 1.8, 8.2],
};

export const CAMERA_ANGLE_LABELS: Record<CameraAngle, string> = {
  "front-top-right": "Front / Top / Right",
  "front-top-left": "Front / Top / Left",
  "front-bottom-right": "Front / Bottom / Right",
  "top-down": "Top-Down (Trên xuống)",
  "bottom-up": "Bottom-Up (Dưới lên)",
  back: "Back View (Phía sau)",
  front: "Front Straight (Chính diện)",
};

export function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function getCameraDirection(angle: CameraAngle): Vec3 {
  return normalizeVec3(
    CAMERA_ANGLE_DIRS[angle] ?? CAMERA_ANGLE_DIRS["front-top-right"]
  );
}

/**
 * Smooth spherical interpolation between two camera direction vectors.
 * Prevents passing through the origin even on ~180-degree cuts (e.g. front -> back).
 */
export function slerpCameraDirection(a: Vec3, b: Vec3, rawT: number): Vec3 {
  const t = Math.max(0, Math.min(1, rawT));
  // Smoothstep cubic-in-out
  const s = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const ua = normalizeVec3(a);
  const ub = normalizeVec3(b);
  let dot = ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2];
  dot = Math.max(-1, Math.min(1, dot));

  if (dot > 0.9995) {
    return normalizeVec3([
      ua[0] + (ub[0] - ua[0]) * s,
      ua[1] + (ub[1] - ua[1]) * s,
      ua[2] + (ub[2] - ua[2]) * s,
    ]);
  }

  // If nearly opposite (~180 deg), orbit around +Y so the camera sweeps smoothly around the side
  if (dot < -0.995) {
    const angle = Math.PI * s;
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    return normalizeVec3([
      ua[0] * c + ua[2] * sn,
      ua[1] + (ub[1] - ua[1]) * s,
      -ua[0] * sn + ua[2] * c,
    ]);
  }

  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const wa = Math.sin((1 - s) * theta) / sinTheta;
  const wb = Math.sin(s * theta) / sinTheta;

  return normalizeVec3([
    ua[0] * wa + ub[0] * wb,
    ua[1] * wa + ub[1] * wb,
    ua[2] * wa + ub[2] * wb,
  ]);
}
