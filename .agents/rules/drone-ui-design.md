---
description: Enforce Drone Research Workbench DESIGN.md and 6-step drone-ui-design closed loop when editing src/**/*.tsx
globs:
  - "src/**/*.tsx"
  - "src/theme/**/*.ts"
---

# Drone UI Design Workspace Rule

When creating or modifying any file matching `src/**/*.tsx` or `src/theme/**/*.ts`:

1. Read `DESIGN.md` at the repository root and follow `.agents/skills/drone-ui-design/SKILL.md`.
2. Use semantic tokens exclusively: `palette()`, `RADIUS.*`, `TYPOGRAPHY.fontSize.*`, `SPACE.*`, `CONTROL_HEIGHT.*`, `CARBON_DENSITY.*`, and `WINDOW_BREAKPOINTS` / `resolveWindowSizeClass()`.
3. Never introduce forbidden spacing literals (`1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19`), `<Input>` without `fieldStyle` + `focusVisibleStyle`/`focusStyle`, raw `windowSize().width` magic numbers, cold SaaS blue, raw `boxShadow`, or icon-only buttons without `accessibilityLabel`.
4. Before finishing, run:
   - `node scripts/check-structure.mjs`
   - `node scripts/audit-motion.mjs --all`
   - `nsh check && nsh test`
   - Multi-viewport visual QA via `scripts/visual-qa-capture.mjs` when layout/visuals change.
