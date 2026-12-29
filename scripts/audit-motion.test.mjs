import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { auditRepository, auditSource, isOverlayMotionFile } from "./audit-motion.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDIT_SCRIPT = path.join(__dirname, "audit-motion.mjs");

function rulesOf(violations) {
  return violations.map((v) => v.rule);
}

test("comments and plain strings do not trigger false positives", () => {
  const code = `
    // ignoreReduceMotion: true
    /*
      LayoutAnimation.configureNext(LayoutAnimation.Presets.spring);
      ref.animateLayout({ duration: 200 });
      transitionProperty: "all";
      backdropFilter: "blur(20px)";
      const bad = "#ff00aa";
    */
    export function DocumentationView() {
      const note = "Never use ignoreReduceMotion or LayoutAnimation.configureNext or transitionProperty: all";
      const issue = "Tracked in Item #509 and PR #123";
      const tpl = \`Mentioning surfaceProps("floating") in docs is harmless\`;
      return note + issue + tpl;
    }
  `;
  const v = auditSource("src/screens/demo/Docs.tsx", code);
  assert.deepEqual(v, []);
});

test("expressions inside template literals are still audited", () => {
  const code = `
    export function Sneaky(x: any) {
      return \`\${x.animateLayout({ duration: 150 })}\`;
    }
  `;
  const v = auditSource("src/screens/demo/Sneaky.tsx", code);
  assert.ok(rulesOf(v).includes("restricted-animate-layout"));
});

test("blocks ignoreReduceMotion everywhere", () => {
  const code = `
    export function BadMotion() {
      return { ignoreReduceMotion: true };
    }
  `;
  const v = auditSource("src/motion/BadMotion.tsx", code);
  assert.deepEqual(rulesOf(v), ["no-ignore-reduce-motion"]);
  assert.equal(v[0].line, 3);
});

test("blocks LayoutAnimation.configureNext (direct, aliased, and namespace imports)", () => {
  const aliased = `
    import { LayoutAnimation as LA } from "nsh";
    export function trigger() {
      LA.configureNext({ duration: 200 });
    }
  `;
  const v1 = auditSource("src/screens/shell/Bad.tsx", aliased);
  assert.ok(v1.filter((x) => x.rule === "no-global-layout-animation").length >= 2);

  const ns = `
    import * as nsh from "nsh";
    export function trigger() {
      nsh.LayoutAnimation.configureNext({});
    }
  `;
  const v2 = auditSource("src/screens/shell/BadNs.tsx", ns);
  assert.ok(rulesOf(v2).includes("no-global-layout-animation"));
});

test("blocks raw nsh motion imports outside src/motion/** including aliases", () => {
  const outside = `
    import { createMotion as cm, Animated as Anim } from "nsh";
    export const m = cm();
    export const a = Anim;
  `;
  const vOut = auditSource("src/screens/shell/Bypass.tsx", outside);
  assert.equal(vOut.filter((x) => x.rule === "no-raw-nsh-motion-import").length, 2);

  const inside = `
    import { createMotion } from "nsh";
    export function make() {
      return createMotion();
    }
  `;
  const vIn = auditSource("src/motion/springs.ts", inside);
  assert.deepEqual(vIn, []);
});

test("animateLayout / animateLocalLayout requires pragma and forbids prohibited containers", () => {
  const unannotated = `
    import { animateLocalLayout as layoutAnim } from "../../motion";
    export function update(pillRef: any) {
      layoutAnim(pillRef, "snap");
    }
  `;
  assert.deepEqual(
    rulesOf(auditSource("src/screens/demo/PillBar.tsx", unannotated)),
    ["restricted-animate-layout"],
  );

  const validLocal = `
    import { animateLocalLayout } from "../../motion";
    export function update(pillRef: any) {
      // motion-audit: local-layout pill-bar <=5
      animateLocalLayout(pillRef, "snap");
    }
  `;
  assert.deepEqual(auditSource("src/screens/demo/PillBar.tsx", validLocal), []);

  const tooManyChildren = `
    import { animateLocalLayout } from "../../motion";
    export function update(pillRef: any) {
      // motion-audit: local-layout pill-bar <=24
      animateLocalLayout(pillRef, "snap");
    }
  `;
  assert.deepEqual(
    rulesOf(auditSource("src/screens/demo/PillBar.tsx", tooManyChildren)),
    ["restricted-animate-layout"],
  );

  for (const container of [
    "WorkbenchShell",
    "ResizablePanelGroup",
    "DockArea",
    "List",
    "Scroll",
    "DataTable",
    "Tree",
  ]) {
    const forbiddenRef = `
      import { animateLocalLayout } from "../../motion";
      export function bad(${container}Ref: any) {
        // motion-audit: local-layout safe <=4
        animateLocalLayout(${container}Ref, "glide");
      }
    `;
    const v = auditSource("src/screens/demo/Container.tsx", forbiddenRef);
    assert.ok(
      rulesOf(v).includes("restricted-animate-layout"),
      `Expected ${container} to be blocked even with pragma`,
    );
  }

  const forbiddenFile = `
    import { animateLocalLayout } from "../../motion";
    export function bad(boxRef: any) {
      // motion-audit: local-layout box <=3
      animateLocalLayout(boxRef, "glide");
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/screens/shell/WorkbenchShell.tsx", forbiddenFile)).includes(
      "restricted-animate-layout",
    ),
  );
});

test("blocks transitionProperty all/filter and allows opacity/transform", () => {
  const bad = `
    import { motionTransition as mt } from "../../motion";
    export const s1 = { transitionProperty: "all" };
    export const s2 = { transitionProperty: "opacity, filter" };
    export const s3 = mt("filter");
    export const s4 = { transitionProperty: ["opacity", "backdrop-filter"] };
  `;
  const v = auditSource("src/screens/demo/Trans.tsx", bad);
  assert.equal(v.filter((x) => x.rule === "no-forbidden-transition-property").length, 4);

  const good = `
    import { motionTransition } from "../../motion";
    export const s1 = motionTransition("opacity, transform");
    export const s2 = { transitionProperty: "opacity" };
  `;
  assert.deepEqual(auditSource("src/screens/demo/GoodTrans.tsx", good), []);
});

test("detects direct & indirect glass penetration via aliases, namespaces, and variables", () => {
  const aliasedGlass = `
    import { RevealCard } from "../../motion";
    import { surfaceProps as sp } from "../../theme";
    export function AnimatedTooltip() {
      const role = "floating";
      const cardSurface = sp(role);
      return { RevealCard, style: { ...cardSurface } };
    }
  `;
  const v1 = auditSource("src/screens/demo/AnimatedTooltip.tsx", aliasedGlass);
  assert.ok(rulesOf(v1).includes("no-motion-blur-glass"));

  const nsGlass = `
    import { SlidingIndicator } from "../../motion";
    import * as theme from "../../theme";
    export function AnimatedTabs() {
      return { SlidingIndicator, style: theme.surfaceProps("pill") };
    }
  `;
  const v2 = auditSource("src/screens/demo/AnimatedTabs.tsx", nsGlass);
  assert.ok(rulesOf(v2).includes("no-motion-blur-glass"));

  const directBlur = `
    export const s = { backdropFilter: "blur(20px)", filter: "blur(8px)" };
  `;
  const v3 = auditSource("src/screens/demo/DirectBlur.tsx", directBlur);
  assert.equal(v3.filter((x) => x.rule === "no-motion-blur-glass").length, 2);
});

test("allows legitimate static surfaces and solid motion surfaces", () => {
  const solidInAnimated = `
    import { RevealCard, SlidingIndicator } from "../../motion";
    import { surfaceProps, floatingSolid, pillTrack, motionSurface } from "../../theme";
    export function GoodAnimatedOverlay() {
      const a = surfaceProps("floatingSolid");
      const b = surfaceProps("pillTrack");
      const c = floatingSolid();
      const d = pillTrack();
      const e = motionSurface("floating");
      return { RevealCard, SlidingIndicator, a, b, c, d, e };
    }
  `;
  assert.deepEqual(auditSource("src/primitives/ToastHost.tsx", solidInAnimated), []);

  const staticGlass = `
    import { surfaceProps } from "../../theme";
    export function StaticPopover() {
      return { style: surfaceProps("floating") };
    }
  `;
  assert.deepEqual(auditSource("src/screens/demo/StaticPopover.tsx", staticGlass), []);

  const annotatedStaticChrome = `
    import { SlidingIndicator } from "../../motion";
    import { surfaceProps } from "../../theme";
    export function StaticHeader() {
      // motion-audit: static-glass fixed top bar, never translates
      const bar = surfaceProps("chrome");
      return { SlidingIndicator, bar };
    }
  `;
  assert.deepEqual(auditSource("src/screens/shell/Header.tsx", annotatedStaticChrome), []);
});

test("blocks hardcoded colors outside src/theme/** while respecting theme & WebView allowlist", () => {
  const badColors = `
    export const a = { color: "#fff" };
    export const b = { backgroundColor: "#1e293b" };
    export const c = { borderColor: "rgba(12, 34, 56, 0.5)" };
    export const d = { color: "hsl(210, 40%, 50%)" };
    export const e = { border: "1px solid #eee" };
  `;
  const v = auditSource("src/screens/demo/BadColors.tsx", badColors);
  assert.equal(v.filter((x) => x.rule === "no-hardcoded-color").length, 5);

  // Allowed in src/theme/**
  assert.deepEqual(auditSource("src/theme/custom.ts", badColors), []);

  // Allowed in WebView allowlist
  assert.deepEqual(
    auditSource("src/screens/literature/LazyArtifactWebView.tsx", badColors),
    [],
  );
  assert.deepEqual(
    auditSource("src/screens/literature/reader-continuous-pdf.ts", badColors),
    [],
  );
});

test("enforces <= 400 lines on added/modified files while ignoring untouched legacy files", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-motion-test-"));
  try {
    const runGit = (...args) =>
      execFileSync("git", args, { cwd: tmpDir, stdio: "pipe" }).toString("utf8").trim();

    runGit("init");
    runGit("config", "user.email", "auditor@example.com");
    runGit("config", "user.name", "Motion Auditor");

    const legacyLines = Array.from({ length: 500 }, (_, i) => `export const l${i} = ${i};`).join("\n") + "\n";
    fs.mkdirSync(path.join(tmpDir, "src/screens/legacy"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "src/screens/legacy/BigLegacy.tsx"), legacyLines);
    runGit("add", ".");
    runGit("commit", "-m", "baseline");
    const baseSha = runGit("rev-parse", "HEAD");

    // Add a 400-line file (should PASS) and a 401-line file (should FAIL)
    const lines400 = Array.from({ length: 400 }, (_, i) => `export const a${i} = ${i};`).join("\n") + "\n";
    const lines401 = Array.from({ length: 401 }, (_, i) => `export const b${i} = ${i};`).join("\n") + "\n";
    fs.mkdirSync(path.join(tmpDir, "src/screens/new"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "src/screens/new/Exact400.tsx"), lines400);
    fs.writeFileSync(path.join(tmpDir, "src/screens/new/Over401.tsx"), lines401);

    const report = auditRepository({ root: tmpDir, base: baseSha });
    assert.equal(report.filesScanned, 2);
    assert.deepEqual(
      report.violations.map((v) => ({ file: v.file, rule: v.rule, line: v.line })),
      [{ file: "src/screens/new/Over401.tsx", rule: "max-file-lines", line: 401 }],
    );

    // Verify CLI exits non-zero on violation and emits valid JSON with --json --warn
    const cliOut = execFileSync(
      process.execPath,
      [AUDIT_SCRIPT, "--root", tmpDir, "--base", baseSha, "--json", "--warn"],
      { encoding: "utf8" },
    );
    const parsed = JSON.parse(cliOut);
    assert.equal(parsed.violations.length, 1);
    assert.equal(parsed.violations[0].file, "src/screens/new/Over401.tsx");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("blocks JS frame loops and missing reduceMotion gate inside src/motion/**", () => {
  const badMotion = `
    import { Animated } from "nsh";
    export function loopBad() {
      const id = setInterval(() => {}, 16);
      Animated.timing({} as any, { toValue: 1, duration: 200 }).start();
      return id;
    }
  `;
  const v = auditSource("src/motion/BadLoop.ts", badMotion);
  assert.ok(rulesOf(v).includes("no-js-frame-loop"));
  assert.ok(rulesOf(v).includes("motion-reduce-gating"));
});

test("T39: isOverlayMotionFile automatically matches Popover, Modal, Sheet, and Dialog files", () => {
  assert.equal(isOverlayMotionFile("src/screens/foo/CustomPopover.tsx"), true);
  assert.equal(isOverlayMotionFile("src/screens/foo/ConfirmModal.tsx"), true);
  assert.equal(isOverlayMotionFile("src/screens/foo/DrawerSheet.tsx"), true);
  assert.equal(isOverlayMotionFile("src/screens/foo/WarningDialog.tsx"), true);
  assert.equal(isOverlayMotionFile("src/screens/foo/PlainCard.tsx"), false);
});

test("T39-1: allows overlay enter scale >= 0.95 and ignores active press scale", () => {
  const okModal = `
    import { View } from "nsh";
    export function GoodModal() {
      const enter = { opacity: 0, transform: [{ scale: 0.96 }] };
      const exit = { opacity: 0, transform: [{ scale: 0.98 }] };
      return <View startingStyle={enter} endingStyle={exit} activeStyle={{ transform: [{ scale: 0.94 }] }} />;
    }
  `;
  const violations = auditSource("src/screens/demo/GoodModal.tsx", okModal);
  assert.deepEqual(
    violations.filter((v) => v.rule.startsWith("t39-")),
    [],
  );
});

test("T39-1: flags overlay enter scale < 0.95 in style and startingClass", () => {
  const badModal = `
    import { View } from "nsh";
    export function BadModal() {
      const enter = { opacity: 0, transform: [{ scale: 0.88 }] };
      const exit = { opacity: 0, transform: [{ scale: 0.96 }] };
      return <View startingStyle={enter} endingStyle={exit} />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/BadModal.tsx", badModal)).includes("t39-min-enter-scale"));

  const badClass = `
    import { View } from "nsh";
    export function BadPopover() {
      return <View startingClass="opacity-0 scale-90" endingClass="opacity-0 scale-95" />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/BadPopover.tsx", badClass)).includes("t39-min-enter-scale"));
});

test("T39-2: requires symmetric endingStyle/endingClass for startingStyle/startingClass", () => {
  const missingEnding = `
    import { Popover } from "nsh/base";
    export function OneWayPopover() {
      return <Popover popupStartingStyle={{ opacity: 0 }} />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/OneWayPopover.tsx", missingEnding)).includes("t39-symmetric-enter-exit"));

  const missingClass = `
    import { Toast } from "nsh/base";
    export function OneWayDialog() {
      return <Toast startingClass="opacity-0 translate-y-2" />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/OneWayDialog.tsx", missingClass)).includes("t39-symmetric-enter-exit"));
});

test("T39-3: requires exit duration <= enter duration", () => {
  const goodMotion = `
    import { DURATION } from "../../motion";
    export const cfg = { duration: 200, exitDuration: DURATION.micro };
    export const s = (exit: boolean) => ({ transitionDuration: exit ? DURATION.micro : DURATION.standard });
  `;
  const ok = auditSource("src/screens/demo/GoodSheet.tsx", goodMotion);
  assert.deepEqual(
    ok.filter((v) => v.rule === "t39-exit-faster-than-enter"),
    [],
  );

  const badObj = `export const cfg = { duration: 150, exitDuration: 260 };`;
  assert.ok(rulesOf(auditSource("src/screens/demo/BadSheet.tsx", badObj)).includes("t39-exit-faster-than-enter"));

  const badTernary = `
    import { DURATION } from "../../motion";
    export const s = (exit: boolean) => ({ transitionDuration: exit ? DURATION.standard : DURATION.micro });
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/BadDialog.tsx", badTernary)).includes("t39-exit-faster-than-enter"));

  const negatedOk = `
    import { DURATION } from "../../motion";
    export const s = (exit: boolean) => ({ transitionDuration: !exit ? DURATION.standard : DURATION.micro });
  `;
  assert.deepEqual(
    auditSource("src/screens/demo/NegatedGoodDialog.tsx", negatedOk).filter((v) => v.rule === "t39-exit-faster-than-enter"),
    [],
  );

  const negatedBad = `
    import { DURATION } from "../../motion";
    export const s = (exit: boolean) => ({ transitionDuration: !exit ? DURATION.micro : DURATION.standard });
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/NegatedBadDialog.tsx", negatedBad)).includes("t39-exit-faster-than-enter"));

  const badMotionTrans = `
    import { motionTransition } from "../../motion";
    export const s = (status: string) => ({ ...motionTransition("opacity, transform", status === "ending" ? "standard" : "micro") });
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/BadToast.tsx", badMotionTrans)).includes("t39-exit-faster-than-enter"));
});

test("T39 edge cases: scale 0, non-overlay inline startingStyle, and generic JSX tags", () => {
  const zeroScale = `
    import { View } from "nsh";
    export function ZeroScaleModal() {
      return <View startingStyle={{ opacity: 0, transform: [{ scale: 0 }] }} endingStyle={{ opacity: 0 }} />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/ZeroScaleModal.tsx", zeroScale)).includes("t39-min-enter-scale"));

  const zeroClass = `
    import { View } from "nsh";
    export function ZeroClassPopover() {
      return <View startingClass="opacity-0 scale-0" endingClass="opacity-0" />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/ZeroClassPopover.tsx", zeroClass)).includes("t39-min-enter-scale"));

  const nonOverlayInline = `
    import { Popover } from "nsh/base";
    export function CustomMenu() {
      return <Popover popupStartingStyle={{ opacity: 0, transform: [{ scale: 0.85 }] }} popupEndingStyle={{ opacity: 0 }} />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/CustomMenu.tsx", nonOverlayInline)).includes("t39-min-enter-scale"));

  const popupStartClass = `
    import { Popover } from "nsh/base";
    export function BadPopupClass() {
      return <Popover popupStartingClass="opacity-0 scale-90" popupEndingClass="opacity-0" />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/BadPopupClass.tsx", popupStartClass)).includes("t39-min-enter-scale"));

  const genericTag = `
    import { Popover } from "nsh/base";
    export function GenericPopover() {
      return <Popover<string> popupStartingStyle={{ opacity: 0 }} />;
    }
  `;
  assert.ok(rulesOf(auditSource("src/screens/demo/GenericPopover.tsx", genericTag)).includes("t39-symmetric-enter-exit"));
});

test("Item #709 P1-3: canvas-loop-framerate-cap enforces explicit frameRate <= 30 on <Canvas> Animated.loop", () => {
  const validLiteral = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function GoodCanvasLoop() {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(Animated.timing(a, { toValue: 1, duration: 900, frameRate: 30 })).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.deepEqual(
    auditSource("src/motion/GoodCanvasLoop.tsx", validLiteral).filter((v) => v.rule === "canvas-loop-framerate-cap"),
    [],
  );

  const validConstSequence = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    const EYES_FPS = 24;
    export function GoodEyes() {
      const v = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(
          Animated.sequence([
            Animated.delay(1000),
            Animated.timing(v, { toValue: 1, duration: 90, frameRate: EYES_FPS }),
            Animated.timing(v, { toValue: 0, duration: 130, frameRate: EYES_FPS }),
          ]),
        ).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.deepEqual(
    auditSource("src/motion/GoodEyes.tsx", validConstSequence).filter((v) => v.rule === "canvas-loop-framerate-cap"),
    [],
  );

  const missingFrameRate = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function UncappedSpinner() {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(Animated.timing(a, { toValue: 6.28, duration: 900, easing: "linear" })).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/UncappedSpinner.tsx", missingFrameRate)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  const overCapLiteral = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function TooFastCanvas() {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(Animated.timing(a, { toValue: 1, duration: 900, frameRate: 60 })).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/TooFastCanvas.tsx", overCapLiteral)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  const overCapConstAndPartialSeq = `
    import { Animated as Anim, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    const FAST_FPS = 120;
    export function SneakySeq() {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Anim.loop(
          Anim.sequence([
            Anim.timing(a, { toValue: 1, duration: 200, frameRate: 24 }),
            Anim.timing(a, { toValue: 0, duration: 200, frameRate: FAST_FPS }),
          ]),
        ).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/SneakySeq.tsx", overCapConstAndPartialSeq)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  const indirectLoopUncapped = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function IndirectSpin() {
      const a = createAnimatedValue(0);
      const step = Animated.timing(a, { toValue: 1, duration: 800 });
      if (motionAllowed()) Animated.loop(step).start();
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/IndirectSpin.tsx", indirectLoopUncapped)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  const dynamicUnverifiedFps = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function DynamicFps(fps: number) {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(Animated.timing(a, { toValue: 1, duration: 800, frameRate: fps })).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/DynamicFps.tsx", dynamicUnverifiedFps)).includes(
      "canvas-loop-framerate-cap",
    ),
  );
});

test("Item #709 P1-3: keepalive-unguarded-live-eyes blocks hardcoded/shorthand/unguarded liveEyes in src/screens/**", () => {
  const validGuarded = `
    import { BloubInsectAvatar } from "../../primitives";
    export function SafeScreen(props: { active?: boolean; liveEyes?: boolean; style: () => string }) {
      return (
        <>
          <BloubInsectAvatar id="bee" size={28} liveEyes={false} />
          <BloubInsectAvatar id="bee" size={28} liveEyes={props.active !== false} />
          <BloubInsectAvatar id="bee" size={48} liveEyes={props.active !== false && props.style() === "plush"} />
          <BloubInsectAvatar id="bee" size={32} liveEyes={Boolean(props.liveEyes)} />
        </>
      );
    }
  `;
  assert.deepEqual(
    auditSource("src/screens/home/SafeScreen.tsx", validGuarded).filter(
      (v) => v.rule === "keepalive-unguarded-live-eyes",
    ),
    [],
  );

  const hardcodedTrue = `
    import { BloubInsectAvatar } from "../../primitives";
    export function LeakyBotSelect() {
      return <BloubInsectAvatar id="bee" size={28} liveEyes={true} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/screens/home/LeakyBotSelect.tsx", hardcodedTrue)).includes(
      "keepalive-unguarded-live-eyes",
    ),
  );

  const booleanShorthand = `
    import { BloubInsectAvatar } from "../../primitives";
    export function ShorthandLeak() {
      return <BloubInsectAvatar id="bee" size={44} liveEyes />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/screens/ops/ShorthandLeak.tsx", booleanShorthand)).includes(
      "keepalive-unguarded-live-eyes",
    ),
  );

  const aliasedTrueConst = `
    import { BloubInsectAvatar } from "../../primitives";
    const ALWAYS_LIVE = true;
    export function IndirectLeak() {
      return <BloubInsectAvatar id="bee" size={44} liveEyes={ALWAYS_LIVE} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/screens/ops/IndirectLeak.tsx", aliasedTrueConst)).includes(
      "keepalive-unguarded-live-eyes",
    ),
  );

  const unguardedStyleOnly = `
    import { BloubInsectAvatar } from "../../primitives";
    export function UnguardedSettings(props: { style: () => string }) {
      return <BloubInsectAvatar id="bee" size={48} liveEyes={props.style() === "plush"} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/screens/settings/UnguardedSettings.tsx", unguardedStyleOnly)).includes(
      "keepalive-unguarded-live-eyes",
    ),
  );

  const commentIgnored = `
    // <BloubInsectAvatar liveEyes={true} />
    export function DocsOnly() {
      return "liveEyes={true}";
    }
  `;
  assert.deepEqual(
    auditSource("src/screens/demo/DocsOnly.tsx", commentIgnored).filter(
      (v) => v.rule === "keepalive-unguarded-live-eyes",
    ),
    [],
  );
});

test("Item #709 adversarial counterexamples: canvas-loop-framerate-cap & keepalive-unguarded-live-eyes reject sneaky bypasses without false positives", () => {
  // 1. Conflicting/shadowed const FPS=60 later followed by FPS=24 must NOT pass
  const shadowedConst = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function Bad() {
      const FPS = 60;
      const a = createAnimatedValue(0);
      if (motionAllowed()) Animated.loop(Animated.timing(a, { toValue: 1, duration: 500, frameRate: FPS })).start();
      return <Canvas draw={() => {}} />;
    }
    export function Decoy() { const FPS = 24; return FPS; }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/ShadowedConst.tsx", shadowedConst)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  // 2. Fake frameRate inside first-arg helper or nested config sub-object must NOT pass
  const fakeFirstArg = `
    import { Animated, Canvas } from "nsh";
    import { motionAllowed } from "./env";
    export function Bad(pick: any) {
      if (motionAllowed()) Animated.loop(Animated.timing(pick({ frameRate: 24 }), { toValue: 1, duration: 500 })).start();
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/FakeFirstArg.tsx", fakeFirstArg)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  const nestedMetaFrameRate = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function Bad() {
      const a = createAnimatedValue(0);
      if (motionAllowed()) Animated.loop(Animated.timing(a, { toValue: 1, meta: { frameRate: 24 } })).start();
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/NestedMeta.tsx", nestedMetaFrameRate)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  // 3. Legitimate object literal in 1st arg + valid frameRate <= 30 in 2nd arg + comments/newlines must PASS
  const validComplexCall = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function Good(pick: any) {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(
          Animated.timing(pick({ target: a }), {
            toValue: 1,
            // comment
            frameRate:
              /* cap */ 24,
          }),
        ).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.deepEqual(
    auditSource("src/motion/ValidComplex.tsx", validComplexCall).filter(
      (v) => v.rule === "canvas-loop-framerate-cap",
    ),
    [],
  );

  // 4. Multiline frameRate: 31 with inline comment must FAIL
  const multiline31 = `
    import { Animated, Canvas, createAnimatedValue } from "nsh";
    import { motionAllowed } from "./env";
    export function Over31() {
      const a = createAnimatedValue(0);
      if (motionAllowed()) {
        Animated.loop(
          Animated.timing(a, {
            toValue: 1,
            frameRate:
              /* just over */ 31,
          }),
        ).start();
      }
      return <Canvas draw={() => {}} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/motion/Over31.tsx", multiline31)).includes(
      "canvas-loop-framerate-cap",
    ),
  );

  // 5. String literal "active" / "open" must NOT satisfy keepalive-unguarded-live-eyes
  const stringLiteralActive = `
    import { BloubInsectAvatar } from "../../primitives";
    export function SneakyStatus(props: { status: string; mode: string }) {
      return (
        <>
          <BloubInsectAvatar id="bee" size={32} liveEyes={props.status === "active"} />
          <BloubInsectAvatar id="bee" size={32} liveEyes={props.mode === "open"} />
        </>
      );
    }
  `;
  assert.equal(
    auditSource("src/screens/ops/SneakyStatus.tsx", stringLiteralActive).filter(
      (v) => v.rule === "keepalive-unguarded-live-eyes",
    ).length,
    2,
  );

  // 6. Tautology `props.active || true` and multiline `liveEyes={true}` must FAIL
  const tautologyAndMultiline = `
    import { BloubInsectAvatar } from "../../primitives";
    export function BadTautology(props: { active?: boolean }) {
      return (
        <>
          <BloubInsectAvatar id="bee" size={32} liveEyes={props.active || true} />
          <BloubInsectAvatar
            id="bee"
            size={32}
            liveEyes={
              /* always */ true
            }
          />
        </>
      );
    }
  `;
  assert.equal(
    auditSource("src/screens/ops/BadTautology.tsx", tautologyAndMultiline).filter(
      (v) => v.rule === "keepalive-unguarded-live-eyes",
    ).length,
    2,
  );

  // 7. src/app/** non-DroneAppMainStage files are also guarded
  const appPanelLeak = `
    import { BloubInsectAvatar } from "../primitives";
    export function DockLeak() {
      return <BloubInsectAvatar id="bee" size={32} liveEyes={true} />;
    }
  `;
  assert.ok(
    rulesOf(auditSource("src/app/DockPanelContent.tsx", appPanelLeak)).includes(
      "keepalive-unguarded-live-eyes",
    ),
  );
});
