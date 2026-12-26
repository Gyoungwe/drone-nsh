---
name: drone-ui-design
description: Design, build, refine, and visually verify UI in Gyoungwe/drone-nsh (and Drone mobile-gateway) strictly following DESIGN.md (Drone Quiet Monochrome × Apple HIG × Material Design 3 × Fluent 2 × Carbon). Triggers on any screen/component/theme/layout change, responsive breakpoint work, Before/After visual polish, or UI review. Runs a 6-step read → edit & gate → 4-viewport render → Contact Sheet capture → 12-point visual self-audit → auto-fix & re-verify loop.
---

# Drone UI Design & Visual Self-Verification Workflow

Use this skill for **every** UI, layout, token, primitive, or responsive change in `drone-nsh` (and `Drone/packages/backend/src/nsh-host/mobile-gateway/`).

## Authority & Precedence

1. Read [`DESIGN.md`](../../../DESIGN.md) first (non-negotiable source of truth for Color, Typography, 4px Space, Radius, M3 Breakpoints, Carbon Density, Fluent 2 6-States, HIG Split-Pane, and Drone's 7 mature workbench rules).
2. Follow `longbridge/nsh` (`nsh-design-guides`) for native NSH component APIs and layout/performance constraints; never bypass native primitives with `<WebView>` or web UI libraries.
3. For `Drone` `mobile-gateway/` HTML/CSS only, align colors/radii/breakpoints with `DESIGN.md` AND consult `modern-web-guidance`.
4. See [`references/nsh-guide-precedence.md`](./references/nsh-guide-precedence.md) for the exact 3-way arbitration table.

## Mandatory 6-Step Closed-Loop Execution

### Step 1 · Read `DESIGN.md` & Plan Exact Tokens
- Identify the target screen's M3 Window Size Class behavior (`compact <600`, `medium 600–839`, `expanded 840–1199`, `large 1200–1599`, `extraLarge >=1600`) via `src/theme/breakpoints.ts`.
- Confirm all colors come from `palette()`, radii from `RADIUS.*`, font sizes from `TYPOGRAPHY.fontSize.*`, spacing from `SPACE.*` (4px grid; only `2/6/10` optical), heights from `CONTROL_HEIGHT.*`, table density from `CARBON_DENSITY.*`, and every interactive control covers Fluent 2's 6 states (`Rest / Hover / Pressed / Focused / Disabled / Selected`).
- Verify you are not modifying any of the 6 protected "Keep Untouched" modules in `DESIGN.md §5`.

### Step 2 · Edit Code & Run 4 Deterministic Static Gates
Run in `drone-nsh` root before opening any UI window:

```bash
node scripts/check-structure.mjs \
  && node scripts/audit-motion.mjs --all \
  && nsh check \
  && nsh test
```

- All 4 gates MUST exit `0` with 0 violations.
- Never raise ratchet ceilings in `scripts/structure-baseline.json` (`maxNewFileLines: 400`, `forbiddenSpacingFiles`, `inputMissingFocusFiles`, `rawBreakpointFiles`, `halfPixelFontSizeFiles`, `sub11FontSizeFiles`).

### Step 3 · Real Rendering Across 4 Mandatory Viewports
Launch or refresh the native app (using `nsh 0.11.0` or the packaged `Drone` / `DroneDev` desktop shell) and exercise all affected routes across the 4 canonical M3 viewports defined in [`references/viewport-matrix.md`](./references/viewport-matrix.md):

| Tier | Viewport (pt) | M3 Class | Expected Shell & Verification Focus |
| :--- | :---: | :---: | :--- |
| **Desktop** | `1440 × 900` | `large` | Full 3-pane Split View (Sidebar + Stage + Inspector) + 28px StatusBar |
| **Laptop** | `1080 × 760` | `expanded` | 2-pane adaptive convergence, zero horizontal squeeze, Slide Studio split |
| **Tablet** | `768 × 1024` | `medium` | 52px `SidebarIconRail` + single primary pane + overlay Inspector Sheet |
| **Mobile** | `390 × 844` | `compact` | `MobileAppShell` (or `MobilePreviewModal`) + `44pt` touch targets |

### Step 4 · Background Screenshot Capture & Contact Sheet Stitching
Capture 2× Retina screenshots in the background without stealing focus (`screencapture -l <wid> -o -x`) and run the AX-tree text-redundancy check:

```bash
RUN_DIR="/tmp/drone-ui-qa-$(date +%Y%m%d-%H%M%S)"
node scripts/visual-qa-capture.mjs \
  --app Drone \
  --run-dir "$RUN_DIR" \
  --viewports desktop,laptop,tablet,mobile
```

- Never pass `--restore-window` or send global keystrokes across macOS Spaces; keep capture strictly in background.
- Inspect the generated `manifest.json` and stitched Contact Sheet at `medium` resolution first; inspect individual PNGs at `high` resolution only for suspicious frames.

### Step 5 · 12-Point Visual Self-Audit Checklist
Evaluate every captured frame against all 12 criteria in [`references/viewport-matrix.md`](./references/viewport-matrix.md) (mark `PASS` / `FAIL` per frame):
1. Zero Clipping / Overflow
2. 4px Spatial Rhythm
3. Whitespace & Zero Box-in-Box
4. Visual Hierarchy
5. Single Primary CTA
6. Radius Grammar (`RADIUS.control` on action buttons, `999` pills only)
7. Typography & Tabular Numerals (zero `<11px`, `tabular-nums`)
8. Contrast & Zero Cold Blue
9. 6-State & Focus Ring Clarity
10. High-Density Table Alignment (Carbon density tiers)
11. 4-Viewport Graceful Fit (`1440×900`, `1080×760`, `768×1024`, `390×844`)
12. Zero Text Redundancy (0 duplicate long paragraphs, 0 `>=3×` repeated filenames)

### Step 6 · Active Auto-Fix & Re-Verify Loop
- If **any** item in Step 5 fails: diagnose root cause in TSX/theme → apply minimal fix → re-run Step 2 gates → re-capture failed viewports (Step 3–4) → re-audit updated Contact Sheet (Step 5).
- **Exit Condition**: 0 static gate violations **AND** 12/12 visual checklist items PASS across all touched viewports (max 3 auto-fix iterations before escalating a platform/runtime blocker).
