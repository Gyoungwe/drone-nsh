# Drone Desktop UI (`drone-nsh`) — Agent Instructions

> Native AppKit/Win32 UI built on `longbridge/nsh` (QuickJS + native extensions, zero Electron / zero Chromium).

## Mandatory Design System & UI Workflow

Before editing **any** file under `src/` (screens, primitives, theme, layout, or visual styling):

1. **Read [`DESIGN.md`](./DESIGN.md) first** — it is the single source of truth combining Drone's 7 mature research workbench specifications with Apple HIG, Material Design 3, Microsoft Fluent 2, and IBM Carbon.
2. **Follow the `$drone-ui-design` 6-step closed-loop skill** in [`.agents/skills/drone-ui-design/SKILL.md`](./.agents/skills/drone-ui-design/SKILL.md):
   - Step 1: Read `DESIGN.md` & lock exact tokens (`palette()`, `RADIUS.*`, `TYPOGRAPHY.fontSize.*`, `SPACE.*`, `CONTROL_HEIGHT.*`, `CARBON_DENSITY.*`, `WINDOW_BREAKPOINTS` / `resolveWindowSizeClass()`).
   - Step 2: Edit code & run all 4 deterministic static gates.
   - Step 3: Render across all 4 mandatory M3 viewports (`1440×900`, `1080×760`, `768×1024`, `390×844`).
   - Step 4: Capture background 2× Retina screenshots + Contact Sheet + text-redundancy audit via `scripts/visual-qa-capture.mjs`.
   - Step 5: Complete the 12-point visual self-audit checklist (`references/viewport-matrix.md`).
   - Step 6: Auto-fix any failed visual item and re-verify (up to 3 rounds).

## Required Static & Visual Verification Commands

Run from the `drone-nsh` repository root before finishing any task:

```bash
# 1. Structural, token, a11y, spacing, focus-ring & breakpoint ratchets
node scripts/check-structure.mjs

# 2. Motion quality & glass-stillness audit
node scripts/audit-motion.mjs --all

# 3. Script unit tests
node --test scripts/check-structure.test.mjs scripts/audit-motion.test.mjs scripts/visual-qa-capture.test.mjs

# 4. TypeScript & NSH static check + tests (use nsh 0.11.0)
npx tsc --noEmit
nsh check
nsh test

# 5. Visual QA capture (use --dry-run in headless CI; omit --dry-run on live macOS desktop)
node scripts/visual-qa-capture.mjs --app Drone --run-dir /tmp/drone-ui-qa --viewports desktop,laptop,tablet,mobile
```

## Non-Negotiable Redlines

- Never raise ratchet limits in `scripts/structure-baseline.json` (new production files `<= 400L`, target `<= 350L`).
- Never modify `src/client/protocol.generated.ts` manually.
- Never introduce cold SaaS blue (`#2563EB` / `#007AFF`) in UI chrome, raw `boxShadow` outside `src/theme/overlay.ts`, raw `<Dialog>`/`<Collapsible>` in `src/screens/`, or extra `<WebView>` outside `src/screens/literature/LazyArtifactWebView.tsx`.
- Never bypass native NSH widgets with Web UI libraries; see [`.agents/skills/drone-ui-design/references/nsh-guide-precedence.md`](./.agents/skills/drone-ui-design/references/nsh-guide-precedence.md).
