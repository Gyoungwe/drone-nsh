import { expect, test } from "nsh/test";
import {
  EYE_ANCHORS,
  getInsectEyelessAsset,
  getInsectStaticAsset,
  INSECT_IDS,
  normalizeInsectId,
  type CanonicalInsectId,
} from "../assets/insects/registry";
import type { SessionActivityKind } from "../client/protocol.generated";
import { BOT_AVATAR_STYLES } from "../theme/bot-avatar-prefs";
import {
  BLOUB_EYE_MOODS,
  DEG_TO_RAD,
  projectSphericalEye,
  resolveEyeMood,
  resolveEyeMoodSpec,
  resolveHappyArcGeometry,
  resolveInsectEyesLayout,
  shouldRenderHappyArc,
  SPHERICAL_PITCH_GAIN,
  SPHERICAL_YAW_GAIN,
  type BloubEyeMood,
} from "./bloub-eye-math";

test("EYE_ANCHORS and asset registry cover all 5 species and 4 material styles", () => {
  expect(INSECT_IDS).toEqual(["bee", "dragonfly", "beetle", "mantis", "ant"]);
  for (const insect of INSECT_IDS) {
    const entry = EYE_ANCHORS[insect];
    expect(entry).toBeDefined();
    expect(entry.eyeShape.length).toBeGreaterThan(0);
    for (const side of [entry.leftEye, entry.rightEye]) {
      expect(side.x).toBeGreaterThan(0);
      expect(side.x).toBeLessThan(1);
      expect(side.y).toBeGreaterThan(0);
      expect(side.y).toBeLessThan(1);
      expect(side.rx).toBeGreaterThan(0);
      expect(side.ry).toBeGreaterThan(0);
      expect(Number.isFinite(side.angleDeg)).toBe(true);
    }
    expect(getInsectEyelessAsset(insect)).toBeDefined();
    for (const style of BOT_AVATAR_STYLES) {
      expect(getInsectStaticAsset(style, insect)).toBeDefined();
    }
  }
  expect(EYE_ANCHORS.bee.eyeShape).toBe("pill");
  expect(EYE_ANCHORS.dragonfly.eyeShape).toBe("oval");
  expect(EYE_ANCHORS.beetle.eyeShape).toBe("asymmetric-oval");
  expect(EYE_ANCHORS.mantis.eyeShape).toBe("angled-almond");
  expect(EYE_ANCHORS.ant.eyeShape).toBe("happy-arc");
});

test("normalizeInsectId maps role aliases and legacy species names deterministically", () => {
  expect(normalizeInsectId(undefined)).toBe("bee");
  expect(normalizeInsectId("")).toBe("bee");
  expect(normalizeInsectId("main")).toBe("bee");
  expect(normalizeInsectId("scheduler")).toBe("bee");
  expect(normalizeInsectId("coordinator")).toBe("bee");
  expect(normalizeInsectId("literature")).toBe("dragonfly");
  expect(normalizeInsectId("butterfly")).toBe("dragonfly");
  expect(normalizeInsectId("analysis")).toBe("beetle");
  expect(normalizeInsectId("review")).toBe("mantis");
  expect(normalizeInsectId("knowledge")).toBe("ant");
  expect(normalizeInsectId("  MANTIS  ")).toBe("mantis");
  expect(normalizeInsectId("unknown-custom-bot")).toBe("bee");
});

test("resolveEyeMood maps all 15 Item #672 SessionActivityKind values + undefined to 6 moods", () => {
  const expected: Record<SessionActivityKind, BloubEyeMood> = {
    thinking: "thinking",
    literature: "searching",
    web: "searching",
    knowledge: "searching",
    mcp: "searching",
    terminal: "working",
    python: "working",
    r_lang: "working",
    compute: "working",
    files: "working",
    visual: "working",
    subagent: "working",
    waiting_user: "reviewing",
    error: "reviewing",
    done: "done",
  };

  expect(resolveEyeMood(undefined)).toBe("idle");
  const kinds = Object.keys(expected) as SessionActivityKind[];
  expect(kinds.length).toBe(15);
  for (const kind of kinds) {
    expect(resolveEyeMood(kind)).toBe(expected[kind]);
  }
  for (const mood of BLOUB_EYE_MOODS) {
    const spec = resolveEyeMoodSpec(mood);
    expect(spec.mood).toBe(mood);
    expect(spec.blinkCycleMs).toBeGreaterThanOrEqual(2000);
    expect(spec.gazeCycleMs).toBeGreaterThanOrEqual(1200);
  }
  expect(resolveEyeMoodSpec("reviewing").blinkCycleMs).toBe(2400);
  expect(resolveEyeMoodSpec("idle").blinkCycleMs).toBe(3800);
});

test("projectSphericalEye computes accurate 3D spherical projection and clamps bounds", () => {
  const neutral = projectSphericalEye(60, 0, 0, 1, 1);
  expect(neutral.dx).toBe(0);
  expect(neutral.dy).toBe(0);
  expect(neutral.sx).toBe(1);
  expect(neutral.sy).toBe(1);

  const yaw = 0.26;
  const pitch = -0.22;
  const p = projectSphericalEye(60, yaw, pitch, 0.5, 0.88);
  expect(Math.abs(p.dx - Math.sin(yaw) * 60 * SPHERICAL_YAW_GAIN)).toBeLessThan(1e-9);
  expect(Math.abs(p.dy - Math.sin(pitch) * 60 * SPHERICAL_PITCH_GAIN)).toBeLessThan(1e-9);
  expect(Math.abs(p.sx - Math.cos(yaw))).toBeLessThan(1e-9);
  expect(Math.abs(p.sy - Math.cos(pitch) * 0.5 * 0.88)).toBeLessThan(1e-9);

  // Extreme input angles & blink/squint values are safely clamped
  const extreme = projectSphericalEye(40, 10, -10, -2, 5);
  expect(extreme.sx).toBeGreaterThanOrEqual(0.49);
  expect(extreme.sx).toBeLessThanOrEqual(1);
  expect(extreme.sy).toBeGreaterThan(0);
  expect(extreme.sy).toBeLessThanOrEqual(1.1);
});

test("shouldRenderHappyArc and resolveInsectEyesLayout handle ant default and done smiles", () => {
  for (const insect of INSECT_IDS) {
    expect(shouldRenderHappyArc(insect, "done")).toBe(true);
    const nonDoneExpected = insect === "ant";
    expect(shouldRenderHappyArc(insect, "idle")).toBe(nonDoneExpected);
    expect(shouldRenderHappyArc(insect, "thinking")).toBe(nonDoneExpected);
    expect(shouldRenderHappyArc(insect, "searching")).toBe(nonDoneExpected);
    expect(shouldRenderHappyArc(insect, "working")).toBe(nonDoneExpected);
    expect(shouldRenderHappyArc(insect, "reviewing")).toBe(nonDoneExpected);
  }

  const mantisLayout = resolveInsectEyesLayout("mantis", 60, "reviewing");
  expect(mantisLayout.eyeShape).toBe("angled-almond");
  expect(mantisLayout.happyArc).toBe(false);
  expect(Math.abs(mantisLayout.left.angleRad - EYE_ANCHORS.mantis.leftEye.angleDeg * DEG_TO_RAD)).toBeLessThan(1e-9);
  expect(Math.abs(mantisLayout.right.bx - EYE_ANCHORS.mantis.rightEye.x * 60)).toBeLessThan(1e-9);

  const beeDone = resolveInsectEyesLayout("bee" as CanonicalInsectId, 32, "done");
  expect(beeDone.happyArc).toBe(true);
  expect(beeDone.projectionAtMinYaw.dx).toBe(0);
  expect(beeDone.projectionAtMaxYaw.dx).toBe(0);
});

test("resolveHappyArcGeometry guarantees positive innerGap > 0 for all 5 species across 28/32/48/60pt", () => {
  const sizes = [28, 32, 48, 60] as const;
  for (const insect of INSECT_IDS) {
    for (const size of sizes) {
      const doneLayout = resolveInsectEyesLayout(insect, size, "done");
      const geom = resolveHappyArcGeometry(doneLayout, size);
      expect(geom.leftRx).toBeGreaterThan(0);
      expect(geom.leftRy).toBeGreaterThan(0);
      expect(geom.rightRx).toBeGreaterThan(0);
      expect(geom.rightRy).toBeGreaterThan(0);
      expect(geom.strokeWidth).toBeGreaterThan(0);
      expect(geom.innerGap).toBeGreaterThan(0);

      // Ant also renders happy-arc in idle mood with plump arch height and positive innerGap
      if (insect === "ant") {
        const idleLayout = resolveInsectEyesLayout("ant", size, "idle");
        const idleGeom = resolveHappyArcGeometry(idleLayout, size);
        expect(idleGeom.innerGap).toBeGreaterThan(0);
        expect(idleGeom.leftRy).toBeGreaterThanOrEqual(idleGeom.leftRx * 0.68 - 1e-6);
      }
    }
  }
});
