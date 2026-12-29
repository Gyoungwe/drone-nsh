---
description: Enforce Drone Research Workbench DESIGN.md and 6-step drone-ui-design closed loop when editing src/**/*.tsx
globs:
  - "src/**/*.tsx"
  - "src/theme/**/*.ts"
---

# Drone UI Design Workspace Rule

When creating or modifying any file matching `src/**/*.tsx` or `src/theme/**/*.ts`:

1. Read `DESIGN.md` at the repository root and follow `.agents/skills/drone-ui-design/SKILL.md`.
2. Use semantic tokens exclusively: `palette()`, `RADIUS.*` (locked 8-tier table, zero new radius tokens), `TYPOGRAPHY.fontSize.*`, `SPACE.*`, `CONTROL_HEIGHT.*`, `CARBON_DENSITY.*`, and `WINDOW_BREAKPOINTS` / `resolveWindowSizeClass()`.
3. Never introduce forbidden spacing literals (`1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19`), `<Input>` without `fieldStyle` + `focusVisibleStyle`/`focusStyle`, raw `windowSize().width` magic numbers, cold SaaS blue, raw `boxShadow`, or icon-only buttons without `accessibilityLabel`.
4. Enforce Anti-Slop craft rules (`DESIGN.md` §6):
   - Use concentric radii (`TrayCard`: `RADIUS.panel 14 = RADIUS.control 8 + SPACE.smOptical 6`; menus: `RADIUS.overlay 10 = RADIUS.tag 6 + SPACE.xs 4`) and zero box-in-box (`borderWidth: 1` or nested `<CardFrame>` inside `<CardFrame>`).
   - Align sidebar top brand height with `DOCK_TAB_BAR_HEIGHT = 36`; use named geometry constants (`TREE_PITCH`, `TREE_INDENT`, `CARD_HALF_GAP`).
   - Prefer icon-capable `SlidingTabBar` / `Segmented` over `UnderlineTabs`; never pair generic `sparkles` on brand + CTA.
   - No ALL-CAPS English section headings, no `letterSpacing >= 0.4`, and no em-dash `—` sentence copy (standalone `"—"` empty-cell placeholders remain allowed).
   - Use `<InlineCount>` for static counts (`tabularNums`, zero capsule) and reserve `<CountBadge>` strictly for alerts, pending reviews, and unread counts; use `MetaTag` (`RADIUS.tag = 6`) for status tags.
   - Data cards carry 1 KPI + optional delta `MetaTag` + `<DotMatrixSparkline>` (brand `accent` on peak/today column only); content cards follow the 3-band layout (category/badge, title + 2-line summary, 1px hairline + tabular metadata/action).
5. Before finishing, run:
   - `node scripts/check-structure.mjs`
   - `node scripts/check-design-ratchets.mjs`
   - `node scripts/audit-motion.mjs --all`
   - `nsh check && nsh test`
   - Multi-viewport visual QA via `scripts/visual-qa-capture.mjs` when layout/visuals change.
