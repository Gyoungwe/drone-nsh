# Three-Way Precedence Arbitration (`DESIGN.md` × `nsh-design-guides` × `modern-web-guidance`)

When working across `Gyoungwe/drone-nsh` (native desktop) and `Gyoungwe/Drone` (mobile Web gateway), apply these three authorities strictly by domain so they never conflict:

| Specification Source | Jurisdiction | Precedence & Arbitration Rule |
| :--- | :--- | :--- |
| **`drone-nsh/DESIGN.md` + `drone-ui-design`** | Visual system, semantic color tokens, `RADIUS.*`, `TYPOGRAPHY.*`, `SPACE.*` (4px grid), `WINDOW_BREAKPOINTS` (M3 5-tier), `CONTROL_HEIGHT.*`, Fluent 2 6-state contract, `CARBON_DENSITY.*`, HIG 3-pane geometry, Drone's 7 mature workbench rules | **Highest authority for all visual, layout, density, and state-machine decisions** across both `drone-nsh` and `Drone` mobile-gateway. Overrides any generic styling advice. |
| **`longbridge/nsh` (`nsh-design-guides`)** | Native NSH component APIs (`<DataTable>`, `<Tree>`, `<DockArea>`, `<ResizablePanelGroup>`, `<Plot>`, `<Tabs>`), AppKit/Win32 layout constraints, gesture/focus semantics, native performance redlines | **Highest authority for NSH runtime APIs and native platform capabilities.** If a visual expectation in `DESIGN.md` cannot be expressed natively by an NSH component, degrade cleanly using native NSH primitives — **never** bypass native widgets with `<WebView>` or web UI libraries. |
| **`modern-web-guidance`** | Browser HTML/CSS/DOM APIs **exclusively** inside `Drone/packages/backend/src/nsh-host/mobile-gateway/` and HTML rendered inside `LazyArtifactWebView` | **Applies only to Web HTML/CSS surfaces.** Never apply browser-only CSS assumptions to native `drone-nsh` TSX views. Within Web surfaces, visual tokens (`palette`, `RADIUS`, M3 breakpoints) still come from `DESIGN.md`, while modern CSS/DOM mechanics follow `modern-web-guidance`. |

## Quick Decision Flowchart

1. Is the file native `drone-nsh/src/**/*.tsx`?
   - Visual/layout/spacing/breakpoint/density/state rule → **`DESIGN.md` wins**.
   - Component prop/layout/platform capability constraint → **`longbridge/nsh` wins** (never escape hatch to `<WebView>`).
   - Do **not** invoke `modern-web-guidance`.
2. Is the file `Drone/packages/backend/src/nsh-host/mobile-gateway/**` or WebView HTML?
   - Colors, radii, typography floor, M3 breakpoints (`600px` / `840px`) → **`DESIGN.md` wins**.
   - Modern HTML/CSS/DOM APIs, accessibility, safe areas, responsive CSS features → **`modern-web-guidance` wins**.
