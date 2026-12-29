import type { SessionActivityKind } from "../client/protocol.generated";
import {
  EYE_ANCHORS,
  normalizeInsectId,
  type CanonicalInsectId,
  type EyeAnchor,
  type EyeShape,
} from "../assets/insects/registry";

export type BloubEyeMood =
  | "idle"
  | "thinking"
  | "searching"
  | "working"
  | "reviewing"
  | "done";

export const BLOUB_EYE_MOODS = [
  "idle",
  "thinking",
  "searching",
  "working",
  "reviewing",
  "done",
] as const;

export const SPHERICAL_YAW_GAIN = 0.055;
export const SPHERICAL_PITCH_GAIN = 0.045;
export const DEG_TO_RAD = Math.PI / 180;

const MAX_SPHERICAL_ANGLE_RAD = Math.PI / 3;

export interface EyeMoodSpec {
  readonly mood: BloubEyeMood;
  readonly yawRange: readonly [number, number];
  readonly pitch: number;
  readonly squintY: number;
  readonly blinkCycleMs: number;
  readonly gazeCycleMs: number;
  readonly tiltOffsetRad: number;
}

export interface EyePixelAnchor {
  readonly bx: number;
  readonly by: number;
  readonly rxPx: number;
  readonly ryPx: number;
  readonly angleRad: number;
}

export interface SphericalEyeProjection {
  readonly dx: number;
  readonly dy: number;
  readonly sx: number;
  readonly sy: number;
}

export interface InsectEyesLayout {
  readonly insect: CanonicalInsectId;
  readonly eyeShape: EyeShape;
  readonly happyArc: boolean;
  readonly spec: EyeMoodSpec;
  readonly left: EyePixelAnchor;
  readonly right: EyePixelAnchor;
  readonly projectionAtMinYaw: SphericalEyeProjection;
  readonly projectionAtMaxYaw: SphericalEyeProjection;
}

export interface HappyArcGeometry {
  readonly leftRx: number;
  readonly leftRy: number;
  readonly rightRx: number;
  readonly rightRy: number;
  readonly strokeWidth: number;
  /** Guaranteed inner gap (px) between left & right smiling arcs including round end-caps. */
  readonly innerGap: number;
}

const MOOD_SPECS: Readonly<Record<BloubEyeMood, EyeMoodSpec>> = {
  idle: {
    mood: "idle",
    yawRange: [-0.1, 0.1],
    pitch: 0,
    squintY: 1,
    blinkCycleMs: 3800,
    gazeCycleMs: 5200,
    tiltOffsetRad: 0,
  },
  thinking: {
    mood: "thinking",
    yawRange: [0.08, 0.16],
    pitch: -0.22,
    squintY: 1,
    blinkCycleMs: 3800,
    gazeCycleMs: 3200,
    tiltOffsetRad: 0,
  },
  searching: {
    mood: "searching",
    yawRange: [-0.26, 0.26],
    pitch: 0,
    squintY: 1,
    blinkCycleMs: 3800,
    gazeCycleMs: 1600,
    tiltOffsetRad: 0,
  },
  working: {
    mood: "working",
    yawRange: [-0.08, 0.08],
    pitch: 0.14,
    squintY: 0.88,
    blinkCycleMs: 3800,
    gazeCycleMs: 1800,
    tiltOffsetRad: 0,
  },
  reviewing: {
    mood: "reviewing",
    yawRange: [-0.04, 0.04],
    pitch: -0.06,
    squintY: 0.94,
    blinkCycleMs: 2400,
    gazeCycleMs: 2600,
    tiltOffsetRad: 0.06,
  },
  done: {
    mood: "done",
    yawRange: [0, 0],
    pitch: 0,
    squintY: 1,
    blinkCycleMs: 3800,
    gazeCycleMs: 3200,
    tiltOffsetRad: 0,
  },
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Map all 15 Item #672 `SessionActivityKind` states onto 6 Bloub live-eye moods
 * (100% same-source synchronization with `ActivityRing`).
 */
export function resolveEyeMood(
  activityKind?: SessionActivityKind,
  _insect?: CanonicalInsectId,
): BloubEyeMood {
  if (!activityKind) return "idle";
  switch (activityKind) {
    case "done":
      return "done";
    case "waiting_user":
    case "error":
      return "reviewing";
    case "thinking":
      return "thinking";
    case "literature":
    case "web":
    case "knowledge":
    case "mcp":
      return "searching";
    case "terminal":
    case "python":
    case "r_lang":
    case "compute":
    case "files":
    case "visual":
    case "subagent":
      return "working";
  }
}

export function resolveEyeMoodSpec(mood: BloubEyeMood): EyeMoodSpec {
  return MOOD_SPECS[mood];
}

/**
 * Whether `mood` runs continuous live-eye animation loops (`gazeLoop` + `blinkLoop`).
 * Only active working moods animate; resting `"idle"` and `"done"` render static eyes (0Hz).
 */
export function isActiveEyeMood(mood: BloubEyeMood): boolean {
  return mood !== "idle" && mood !== "done";
}

/** Whether to draw happy crescent arcs (`ant` default or any species on `done`). */
export function shouldRenderHappyArc(
  insect: CanonicalInsectId,
  mood: BloubEyeMood,
): boolean {
  return mood === "done" || EYE_ANCHORS[normalizeInsectId(insect)].eyeShape === "happy-arc";
}

/**
 * Analytic 2D projection of a 3D spherical eye surface (MIT Bloub projection, zero WebGL):
 * `dx = sin(yaw) * S * 0.055`, `dy = sin(pitch) * S * 0.045`,
 * `sx = cos(yaw)`, `sy = cos(pitch) * blinkOpen * squintY`.
 */
export function projectSphericalEye(
  size: number,
  yawRad: number,
  pitchRad: number,
  blinkOpen = 1,
  squintY = 1,
): SphericalEyeProjection {
  const safeSize = Math.max(0, size);
  const yaw = clamp(yawRad, -MAX_SPHERICAL_ANGLE_RAD, MAX_SPHERICAL_ANGLE_RAD);
  const pitch = clamp(pitchRad, -MAX_SPHERICAL_ANGLE_RAD, MAX_SPHERICAL_ANGLE_RAD);
  const blink = clamp(blinkOpen, 0.04, 1);
  const squint = clamp(squintY, 0.4, 1.1);
  return {
    dx: Math.sin(yaw) * safeSize * SPHERICAL_YAW_GAIN,
    dy: Math.sin(pitch) * safeSize * SPHERICAL_PITCH_GAIN,
    sx: Math.cos(yaw),
    sy: Math.cos(pitch) * blink * squint,
  };
}

export function resolveEyePixelAnchor(anchor: EyeAnchor, size: number): EyePixelAnchor {
  const safeSize = Math.max(0, size);
  return {
    bx: anchor.x * safeSize,
    by: anchor.y * safeSize,
    rxPx: anchor.rx * safeSize,
    ryPx: anchor.ry * safeSize,
    angleRad: anchor.angleDeg * DEG_TO_RAD,
  };
}

export function resolveInsectEyesLayout(
  insect: CanonicalInsectId,
  size: number,
  mood: BloubEyeMood,
): InsectEyesLayout {
  const canonical = normalizeInsectId(insect);
  const anchors = EYE_ANCHORS[canonical];
  const spec = resolveEyeMoodSpec(mood);
  return {
    insect: canonical,
    eyeShape: anchors.eyeShape,
    happyArc: shouldRenderHappyArc(canonical, mood),
    spec,
    left: resolveEyePixelAnchor(anchors.leftEye, size),
    right: resolveEyePixelAnchor(anchors.rightEye, size),
    projectionAtMinYaw: projectSphericalEye(size, spec.yawRange[0], spec.pitch, 1, spec.squintY),
    projectionAtMaxYaw: projectSphericalEye(size, spec.yawRange[1], spec.pitch, 1, spec.squintY),
  };
}

/**
 * Compute collision-free pixel-space happy-arc geometry for `ant` and all `done` smiles.
 * Caps `arcRx` by inter-eye center distance (`<= 0.34 * centerDist` and `<= 0.42 * (centerDist - strokeWidth)`)
 * so unstretched round-cap strokes maintain `innerGap > 0` across all 5 species and sizes (28–60pt).
 */
export function resolveHappyArcGeometry(
  layout: InsectEyesLayout,
  size: number,
): HappyArcGeometry {
  const safeSize = Math.max(0, size);
  const centerDist = Math.abs(layout.right.bx - layout.left.bx);
  const baseStroke = Math.max(1.2, safeSize * 0.042);
  const strokeWidth = centerDist > 0 ? Math.min(baseStroke, centerDist * 0.42) : baseStroke;
  const maxArcRx = Math.min(
    centerDist * 0.34,
    Math.max(0.45, (centerDist - strokeWidth) * 0.42),
  );

  const fitSide = (eye: EyePixelAnchor) => {
    const rawRx =
      layout.eyeShape === "happy-arc" ? eye.rxPx : Math.max(eye.rxPx, eye.ryPx * 0.85);
    const rx = Math.min(rawRx, maxArcRx);
    const ry =
      layout.eyeShape === "happy-arc"
        ? Math.max(eye.ryPx * 1.15, rx * 0.68)
        : Math.max(eye.ryPx * 0.65, rx * 0.72);
    return { rx, ry };
  };

  const left = fitSide(layout.left);
  const right = fitSide(layout.right);
  const innerGap = centerDist - left.rx - right.rx - strokeWidth;

  return {
    leftRx: left.rx,
    leftRy: left.ry,
    rightRx: right.rx,
    rightRy: right.ry,
    strokeWidth,
    innerGap,
  };
}
