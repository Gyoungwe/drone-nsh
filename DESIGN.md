# Drone Research Workbench Design System (`DESIGN.md`)

> **Single Source of Truth** for `Gyoungwe/drone-nsh` (Native AppKit/Win32 UI) and `Gyoungwe/Drone` (Mobile Web Gateway).
>
> **Architecture**: **Pillar A — Drone Quiet Monochrome Research Workbench DNA** × **Pillar B — Apple HIG** (Desktop Hierarchy & 3-Pane Split View) × **Material Design 3** (5-Tier Window Size Classes) × **Microsoft Fluent 2** (4px Spacing Grid & 6-State Control Contract) × **IBM Carbon** (Scientific Data Density & Productive Typography).

---

## 1. Design Hierarchy & Conflict Resolution (5-Level Order)

Whenever two design guidelines conflict, resolve strictly in this precedence order:

1. **Drone Visual Identity & Low-Glare Redlines** — Warm Alabaster & Soft Light Glass dual presets, zero cold SaaS blue (`#2563EB` / `#007AFF` forbidden in UI chrome), always-opaque matte reading stage, solid motion surfaces (zero blur during movement/scaling), single `<WebView>` sandbox.
2. **Apple HIG** — Desktop visual hierarchy (top-down, leading-to-trailing), generous whitespace and `1px` hairlines over nested boxes, 3-pane Split View width clamps, `44pt` touch target floor.
3. **Material Design 3** — 5-tier responsive Window Size Classes (`compact / medium / expanded / large / extraLarge`) and canonical pane transitions (`Feed / List-Detail / Supporting Pane`).
4. **Microsoft Fluent 2** — Strict `4px` spacing rhythm (`SPACE.*`; only `2/6/10` optical micro-adjustments), `4px` control height ladder (`28/32/36/40/44`), mandatory 6-state control coverage (`Rest / Hover / Pressed / Focused / Disabled / Selected`).
5. **IBM Carbon** — High-density scientific tables and panels using Productive Typography (`14px` base + `tabular-nums`) and 4 matched row/toolbar density tiers (`compact 28 / short 36 / medium 48 / tall 64`).

---

## 2. Pillar A · Drone Mature Research Workbench Specifications (Locked)

These 7 battle-tested specifications are **non-negotiable** and must never regress in future UI work.

### 2.1 Dual-Theme Low-Glare Paper-and-Ink DNA & Quiet Materials

> Never hardcode hex/rgba colors outside `src/theme/**` (except allowlisted WebView PDF themes). Always read via `palette()`.

| Semantic Token | Warm Alabaster (Matte Default / Win / macOS <26) | Soft Light Glass (macOS 26+ Native Liquid Glass) | Usage |
| :--- | :--- | :--- | :--- |
| `shellBackdrop` | `#EAE7DF` | `#ECE8E0` (135° `#EEEAE2→#F1EDE5→#E9E4DA`) | Outer window canvas behind floating cards |
| `chromeSurface` | `#F1EFE8` | `rgba(244, 243, 238, 0.88)` + `glassEffect: regular` | Non-reading chrome (topbar, inspector rail) |
| `canvas` / `stageCard` | `#FAF8F3` | `#FAF8F3` / `rgba(250, 248, 243, 0.88)` (**zero blur**) | Primary reading & editing stage |
| `surface` | `#F4F2EB` | `rgba(253, 252, 249, 0.78)` | Cards, inputs, buttons |
| `surfaceSubtle` | `#ECE9E0` | `rgba(236, 233, 224, 0.78)` | Status bar, tracks, subtle wells |
| `surfaceHover` | `#E5E2D7` | `rgba(229, 226, 215, 0.82)` | Hover wash & subtle active rows |
| `popover` | `#FAF8F3` | `#FBFAF7` | Modals, menus, floating solid motion surfaces |
| `ink` / `inkMuted` / `inkSubtle` | `#1F1E1A` / `#5A574E` / `#7A766B` | `#1F1E1A` / `#5A574E` / `#7A766B` | Primary / secondary / tertiary ink |
| `border` / `borderStrong` | `#DDD9CE` / `#C9C4B6` | `rgba(210,208,198,0.72)` / `rgba(186,183,172,0.88)` | `1px` hairlines & focused/active borders |
| `primary` / `accent` | `#2F6655` (Botanical Pine) | `#A65438` (Editorial Terracotta) | Primary CTA, focus ring, selected indicators |
| `accentSoft` | `#E2EDE8` | `#F6E6DC` | Selected capsules & soft accent highlights |
| `primaryForeground` | `#FAF8F3` | `#FAF8F3` | Text/icon on `primary` |
| `ok` / `okSurface` | `#2F6655` / `#E6F0EE` | `#3C735B` / `#E8F1EC` | Verified, passed, healthy state |
| `warn` / `warnSurface` | `#B47422` / `#F7EFE2` | `#B47422` / `#F7EFE2` | Pending review, caution, warning |
| `destructive` / `destructiveSurface` | `#B83B3B` / `#F9ECEC` | `#B83B3B` / `#F9ECEC` | Error, conflict, delete |
| `info` / `infoSurface` | `#8A6444` / `#F3ECE3` | `#8B6443` / `#F3ECE3` | Neutral warm note (**zero cold blue**) |
| `idle` | `#9A968B` | `#9A968B` | Inactive / queued / archived |
| `chartSeries[0..4]` | `#3B7E6C`, `#B86646`, `#BC863E`, `#866882`, `#757068` | `#B05B3D`, `#4A7C65`, `#BE893F`, `#89677D`, `#7A736B` | OKLab botanical-mineral 5-color data plots |

- **Instant Preset Switching**: Warm Alabaster and Soft Light Glass switch reactively in Settings with zero restart.
- **Zero Cold Blue Ban**: UI chrome and controls MUST NOT use cold SaaS blues (`#2563EB`, `#007AFF`, etc.). **Allowlisted exception**: user-chosen PDF academic highlighter `LITERATURE_ANNOTATION_STYLES.blue` (`#0284C7` in `src/theme/reading.ts`) is strictly for document highlights, never UI chrome.
- **Reading Stage Always Opaque**: `stage` surfaces never use blur or transparency so long-form reading stays low-glare.
- **Glass-Stillness & Solid Motion**: Moving/scaling overlays MUST use `motionSurface()` / `floatingSolid()` (`src/theme/motion-surface.ts`) — never `backdropFilter` or `glassEffect`, and never stack glass on glass.
- **Warm-Paper Low-Glare Terminal**: Terminal palettes (`WARM_ALABASTER_TERMINAL_THEME` / `LIGHT_GLASS_TERMINAL_THEME`) stay warm and low-glare; pure black `#000000` is forbidden.
- **OKLab Charts & Square Heatmaps**: Data visualizations use the 5-color botanical-mineral `CHART_SERIES` palette; heatmaps render square cells matching legend proportions (never stretched horizontal bricks).

### 2.2 8-Level Geometric Radius Grammar & 8-Tier Scalable Academic Typography

#### Radius Grammar (`RADIUS.*` in `src/theme/tokens.ts`, locked)
| Token | Value | Allowed Usage |
| :--- | :---: | :--- |
| `RADIUS.dialog` | `18px` | Top-level modals (`EditorialModal`) |
| `RADIUS.panel` | `14px` | Floating desktop shell cards, split panes, sheets |
| `RADIUS.avatar` | `12px` | Avatars, media thumbnails, featured cards |
| `RADIUS.overlay` | `10px` | Popovers, menus, tooltips |
| `RADIUS.control` | `8px` | **All action buttons (`V2Button`)**, inputs, selects, rows |
| `RADIUS.tag` | `6px` | Inline tags, entity chips, compact badges |
| `RADIUS.swatch` | `2px` | Color swatches, heatmap cells, thin bars |
| `RADIUS.none` | `0px` | Flush structural edges |
| `RADIUS.pill` | `999px` | **Strictly restricted** to `Switch`, `Segmented`, `SlidingTabBar`, `FilterPillGroup`, `ActionChip`, `CountBadge`, status dots. **Action buttons NEVER use `999`.** |

#### Scalable Academic Typography (`FONT_SCALE` / `TYPOGRAPHY.fontSize.*` in `src/theme/typography.ts`)
Global base size scales reactively across `[13, 14, 15, 16]` px (`DEFAULT = 14px`, `⌘+` / `⌘-` / `⌘0` with zero restart). **Zero half-pixel literals; zero `<11px` font sizes outside data-plot axis ticks.**

| Token (`TYPOGRAPHY.fontSize.*`) | Base (`@14px`) | Line Height | Weight | Role |
| :--- | :---: | :---: | :---: | :--- |
| `dense` | `11px` | `16px` | `500` | Dense chrome only: status bar, table headers, badges, tab counts |
| `xs` | `12px` | `16px` | `400/500` | Minimum baseline for captions, helper text, compact controls, secondary metadata |
| `sm` | `13px` | `18px` | `400/500/600` | Sidebar items, standard controls, table cells, compact body |
| `md` | `14px` | `20px` | `400/600` | Primary body text, list titles, Carbon Productive base |
| `lg` | `16px` | `24px` | `600` | Section headings, modal titles, compact topbar title |
| `xl` | `20px` | `28px` | `600` | Sub-hero editorial heading (Quire serif via `editorialTitleStyle("xl")`) |
| `title` | `22px` | `28px` | `600` | Page editorial serif title (`letterSpacing: -0.3`) |
| `hero` | `28px` | `36px` | `600` | Home clock & empty-state display title |

- **Quire Editorial Reading Measure**: Long-form reading columns target `62–72ch` golden line width (`MAX_READING_WIDTH`) with serif headings.
- **Monospace Scope**: Restricted to file paths, CLI commands, DOIs, IDs, code blocks, and numeric metrics.
- **Mandatory `tabular-nums`**: Every count, badge, timestamp, duration, year, cost, token metric, and numeric table column MUST apply `fontVariant: [...TYPOGRAPHY.tabularNums]`.

### 2.3 Quiet Monochrome Native Motion Iron Rules

- Use NSH native springs, `SlidingIndicator`, and `120ms` light feedback. **Forbidden**: 3D flips, particle bursts, neon glow, exaggerated overshoot bounce.
- **T39 Motion Quality Floor**:
  - Entry start scale `>= 0.95` (never pop from `0.8` or `0`).
  - Every entrance has a matching exit, and **exit is faster than entrance**.
  - Modals stay **100% opaque** on enter/exit in both presets (Warm Alabaster uses subtle scale only).
  - Strictly respect `reduceMotion` (instant state transitions when enabled).
- **Elevation & Shadow Restriction (T12)**:
  - `Level 0 (Canvas/Stage)`: `0` shadow, flat matte `#FAF8F3`.
  - `Level 1 (Floating Panels & Cards)`: `0` shadow, `1px` `border` hairline + `RADIUS.panel (14)`.
  - `Level 2 (Top-Layer Overlays: Modals / Popovers / Menus)`: warm-brown subtle shadow via `overlayShadow()` in `src/theme/overlay.ts` **ONLY**; raw `boxShadow` anywhere else is banned by `check-structure.mjs`.

### 2.4 Four Mature Research Workbench Page Masters (Reuse, Never Overturn)

1. **Academic Conversation Stage (`ConversationScreen`)**:
   - Full-width edge-anchored scrollbar (never overlaps text) + centered reading column + frameless 1-line process bar + `HorizonStreamBar` `2px` shimmer + compact single-line subagent tray (role / task / current step / timer) + inline low-glare `@entity` chips + embedded thumbnail gallery.
   - **Composer Zero-Redundancy Rule**: Use Antigravity-style compact numbered chips; never stack bulky cards above the input composer.
2. **Plan A Master-Detail (`ResourceLibraryScreen` & `ResourceIndexRow`)**:
   - `36px` index rows (exact Carbon `short` density), 4-element frameless list, `2.5px` left selection bar, zero resting-border buttons.
3. **Quire Literature Deep Reading (`LiteratureDetailPane`)**:
   - Publication serif typography, adjustable `Aa` popover, focus reading mode, bilingual abstract comparison, subtractive top action bar (1 primary CTA + minimal secondary actions; no high-saturation kanban strips).
4. **Seamless 3-Pane Dockable Workbench (`DockArea` + `adaptive-dock-layout` + Slide Studio)**:
   - `14px` floating rounded cards, zero gray splitter bar at rest (only `2px` accent drag handle on hover), 5-level anti-squeeze convergence, lossless cross-window detach/re-dock, 3-pane Slide Studio reusing the single `LazyArtifactWebView` and `ConversationScreen`.

### 2.5 Right Inspector Artifact & Annotation Spec (Item #622)

- **Single-Filename De-Duplication**: Display an artifact's filename **only once** across preview header, toolbar, and footer.
- **Path & File Actions**: Show absolute path + one-click Copy Path (instant `📋→✓` 1.2s in-place feedback) + Open Containing Folder + image prev/next navigation and Copy Image.
- **Press `C` Annotation Loop**: Image Pin, drag-select Region, and SVG element picker all emit standard `commentRefs` straight into the right-pane conversation composer.
- **Single `<WebView>` Hard Redline**: Only `src/screens/literature/LazyArtifactWebView.tsx` may instantiate `<WebView>`, with strict CSP sandboxing. Lists, galleries, and thumbnails MUST NEVER spawn extra `<WebView>` instances.

### 2.6 Visual Identity, Icons & Natural Scientific Chinese Copy

- **5 Insect Squadron Line-Art**: Lead / Literature / Analysis / Review / Knowledge icons use clean fine-line insect illustrations with dynamic contrast `>= 4.5` (`INSECT_BODY_MIN_CONTRAST`) — never chibi mascots or heavy badges.
- **Provider & Model Icons**: Use `16–18px` color vendor SVGs (`@lobehub/icons-static-svg`) in provider and model pickers.
- **Unified Iconography**: All UI icons use Lucide fine-line `<UiIcon>`, and hierarchy connectors use `TreeConnector`. **Raw Unicode glyphs (`▸`, `▾`, `💬`, `🔒`, `⚙`) are banned.**
- **Natural Scientific Chinese Copy**: Write user-facing text in natural bioinformatics / research Chinese. Never expose raw internal engineering jargon (`uv`, `venv`, `AST`, `RPC`, `JSONL`) to researchers, and maintain zero Chinese/English leakage (e.g., no stray `pass` / `issue` inside Chinese UI copy).

### 2.7 Interaction Hit Areas, Zero Redundancy & Structural Floor

- **`Zero Box-in-Box`**: Never nest bordered cards inside bordered cards; separate regions with spacing and `1px` hairlines.
- **`Zero Text Redundancy`**: Zero duplicate long paragraphs and zero `>=3×` repeated filenames on the same screen.
- **Scrollbar Clearance**: Scrollbars must sit flush to the container edge and never cover body text or right-aligned counts.
- **Button Affordance Distinction**: Interactive actions must look clearly distinct from static labels via `V2Button` / `PressableRow` subtle fill or icon affordance.
- **Safe Hit Areas & Accessibility**:
  - Small icons and close buttons MUST stay outside `windowDrag` regions and declare `hitSlop: 4`.
  - Touch / `compact` interactive controls MUST enforce `>= 44pt` (`CONTROL_HEIGHT.touch`).
  - Every icon-only `<V2Button>`, `<PressableRow>`, or `<Button>` MUST declare a non-empty `accessibilityLabel`.
- **400L File Ratchet**: Target `<= 350L` for new production modules; hard ceiling `400L` enforced by `scripts/check-structure.mjs`.

---

## 3. Pillar B · Four-System Structural Skeleton

### 3.1 Split-Pane & Chrome Geometry (Apple HIG)

Defined in `src/theme/breakpoints.ts` (`SPLIT_PANE_GEOMETRY`):

| Slot | Default | Min | Max | Collapse Behavior |
| :--- | :---: | :---: | :---: | :--- |
| **Left Sidebar** | `256px` | `240px` | `340px` | Collapses to `52px` `SidebarIconRail` (`⌘B` or auto-squeeze) |
| **Center Stage** | `flex: 1` | `360px` (`420px` dock min) | — | Never squeezed below `360px`; splits fold to tabs automatically |
| **Right Inspector** | `296px` | `280px` | `620px` | Auto-collapses first on narrow width (`⌘I`); contextual to active route/selection |
| **Bottom StatusBar** | `28px` | `28px` | `28px` | Hidden in `compact` / `medium`; visible in `expanded`+ |

### 3.2 Responsive Window Size Classes (Material Design 3)

Defined in `src/theme/breakpoints.ts` (`WINDOW_BREAKPOINTS`, `resolveWindowSizeClass(width)`). Never write raw width magic numbers (`< 720`, `< 780`, `< 900`, etc.) in screens.

| Window Size Class | Width Range (pt/dp) | Target Devices | Shell Chrome & Pane Pattern | Page Margin |
| :--- | :---: | :--- | :--- | :---: |
| **`compact`** | `< 600` | Phones (`390×844` / `393×852`), ultra-narrow split | Single pane + compact TopBar + bottom TabBar + `EditorialSheet` drawers; all cards stack vertically (`1 col`); `44pt` touch floor | `12px` / `16px` |
| **`medium`** | `600 – 839` | Portrait tablets (`768×1024`), narrow desktop window | **`52px` `SidebarIconRail` + 1 primary pane** + overlay `EditorialSheet` Inspector; galleries `2 cols` | `16px` |
| **`expanded`** | `840 – 1199` | Landscape tablets, standard laptops (`1080×760`) | **2-pane desktop** (auto-collapse Inspector first, then Sidebar→`52px` Rail via `adaptive-dock-layout`); List-Detail side-by-side; Slides `top-rail + canvas|chat`; galleries `2–3 cols` | `20px` |
| **`large`** | `1200 – 1599` | Desktops (`1440×900`) | Full **3-pane Split View** (`256px` Sidebar + Dockable Center Stage + `296px` Inspector) + `28px` StatusBar; galleries `3 cols` | `20px` |
| **`extraLarge`** | `>= 1600` | Ultrawide / 4K monitors | 3-pane + multi-split `DockArea`; form/reading columns enforce `maxWidth` (`720–1040px`) so lines never exceed `85ch` | `24px` |

### 3.3 4px Spacing Grid, Control Heights & 6-State Contract (Microsoft Fluent 2)

#### Spacing Tokens (`SPACE.*` in `src/theme/space.ts`)
| Token | Value (px) | Semantic Role |
| :--- | :---: | :--- |
| `SPACE.none` | `0` | Flush edges |
| `SPACE.xxs` *(optical)* | `2` | Micro hairline offset, pill-track inner padding, swatch gap |
| `SPACE.xs` | `4` | Tight inline icon-text gap, compact chip gap, tooltip offset |
| `SPACE.smOptical` *(optical)* | `6` | Icon-to-label gap inside buttons/chips, dense metadata gap |
| `SPACE.sm` | `8` | Default control gap, toolbar gap, compact card inner gap, dock card gap |
| `SPACE.mdOptical` *(optical)* | `10` | Input horizontal padding, compact panel horizontal inset |
| `SPACE.md` | `12` | Compact page padding, card section gap, list item horizontal padding |
| `SPACE.lg` | `16` | Standard page gap (`PAGE.gap`), compact horizontal margin, card padding, modal gap |
| `SPACE.xl` | `20` | Desktop page padding, modal padding, scroll bottom breathing room |
| `SPACE.xxl` | `24` | Major section separation, gallery horizontal inset |
| `SPACE.xxxl` | `32` | Empty-state vertical breathing room, hero vertical separation |
| `SPACE.section` | `40` | Extra-Large canvas breathing margin |

> **Forbidden Spacing Literals**: `1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19` (enforced via ratchet in `scripts/check-structure.mjs`).

#### 4px Control Heights (`CONTROL_HEIGHT.*` in `src/theme/space.ts`)
- `CONTROL_HEIGHT.xs` = `28px` (desktop compact icon/inline actions, paired with `hitSlop: 4`)
- `CONTROL_HEIGHT.sm` = `32px` (dense toolbars, compact `<Input>`, `Select sm`, `Segmented`, `SlidingTabBar`)
- `CONTROL_HEIGHT.md` = `36px` (standard forms, primary buttons, normal `<Input>`, `Select md`, `DockTabBar`)
- `CONTROL_HEIGHT.lg` = `40px` (prominent modal/header CTAs, desktop `TitleBar` / `TopBar`)
- `CONTROL_HEIGHT.touch` = `44px` (mandatory floor on `compact`/mobile or via `touchSlop`)

#### Mandatory 6-State Interactive Control Contract
Every interactive primitive (`V2Button`, `PressableRow`, `Input`, `Select`, `Checkbox`, `Switch`, `Segmented`, `UnderlineTabs`, `SlidingTabBar`, `FilterPillGroup`, `ActionChip`, `NarrowSwitcherBar`, `CloseButton`) MUST define all applicable states:

| State | Required Visual Treatment |
| :--- | :--- |
| **Rest** | Calm surface (`surface` / `transparent` / `primary`) + `1px` hairline where framed |
| **Hover** | `surfaceHover` fill (or subtle primary tint on primary CTA) with `120ms` micro color transition |
| **Pressed** | Tactile feedback (`scale: 0.97` on buttons/chips, `translateY: 1` + `surfaceSubtle` on rows; instant under `reduceMotion`) |
| **Focused** | Mandatory `focusRingStyle()` (`2px solid primary`, `offset: 2`) or `inputFocusStyle()` (`offset: 0` + `borderColor: primary`) on keyboard focus-visible |
| **Disabled** | `opacity: 0.45`, pointer/press handlers suppressed, no hover/active/focus transitions |
| **Selected** | High-contrast active indicator: `accentSoft()` fill + `primary` hairline/dot/2.5px bar, or `popover` sliding capsule + `ink` `600` text |

### 3.4 High-Density Scientific Data Tiers (IBM Carbon)

Defined in `src/theme/space.ts` (`CARBON_DENSITY`):

| Density Tier | Row Height | Header Height | Paired Toolbar Height | Applicable Drone Views |
| :--- | :---: | :---: | :---: | :--- |
| **`compact`** | `28px` | `28px` | `32px` | `ArtifactDataTablePreview` (bioinformatics CSV/TSV), dense logs |
| **`short`** | `36px` | `32px` | `36px` | `ResourceIndexRow`, `KnowledgeTree`, compact `LiteratureTable` option |
| **`medium`** *(default)* | `48px` | `36px` | `40px` | `LiteratureTable` (default), `ComputeJobsSection`, `Schedule` list |
| **`tall`** | `64px` | `36px` | `40px` | Multi-line `ResearchPlanOverviewSection` steps, `LiteratureTable` narrow 2-line |

---

## 4. Anti-Patterns (Hard Ban)

- ❌ Nested card-inside-card boxes (`Zero Box-in-Box`).
- ❌ Cold SaaS blue buttons (`#2563EB` / `#007AFF`) or pure-black `#000000` terminals.
- ❌ `999px` pill radius on action buttons (`V2Button` is ALWAYS `RADIUS.control = 8px`).
- ❌ `boxShadow` outside `src/theme/overlay.ts`; `backdropFilter`/`glassEffect` on moving/scaling surfaces.
- ❌ Raw `<Dialog>`, `<Collapsible>`, or `<WebView>` in `src/screens/`; raw `<Input>` without `fieldStyle` + `focusVisibleStyle`/`focusStyle`; `<View role="button">` without focus ring (use `PressableRow`).
- ❌ Raw Unicode icons (`▸/▾/💬/🔒/⚙`) or raw engineering jargon (`uv`/`venv`/`AST`/`RPC`/`JSONL`) in user-facing copy.
- ❌ Hardcoded width magic numbers (`windowSize().width < 720` / `780` / `900`) — import from `src/theme/breakpoints.ts`.
- ❌ Hardcoded forbidden spacing literals (`1/3/5/7/9/11/13/14/15/17/18/19`) or `<11px` / half-pixel `fontSize`.
- ❌ Installing Web UI component libraries (MUI, Fluent UI React, Carbon React, shadcn-ui) or bypassing native NSH widgets with `<WebView>`.

---

## 5. Protected "Keep Untouched" Mature Modules (6 Redlines)

Do **not** perform destructive redesigns on these 6 mature modules (only allowed: adding missing keyboard focus rings or swapping magic width constants to `src/theme/breakpoints.ts`):

1. **Dual-Theme Low-Glare Palettes & Material System** (`src/theme/{tokens,presets,motion-surface,overlay}.ts`) — Warm Alabaster & Soft Light Glass with unit-tested contrast invariants.
2. **Resource Library Plan A Master-Detail** (`ResourceLibraryScreen.tsx` & `ResourceIndexRow.tsx`) — `36px` Carbon `short` rows, 4-element frameless list, `2.5px` left selection bar.
3. **Literature Quire Deep Reading Pane** (`LiteratureDetailPane.tsx`) — serif reading typography, `Aa` popover, focus mode, bilingual abstract comparison.
4. **Desktop 3-Pane Floating Cards & Seamless Splitters** (`WorkbenchShell.tsx`, `workbench-dock-styles.ts`, `adaptive-dock-layout.ts`) — `14px` floating cards, zero gray bar at rest, 5-level anti-squeeze.
5. **Native Knowledge Graph** (`KnowledgeGraphView.tsx`) — zero-WebView `nsh-graph` force-directed layout with hysteresis label clipping.
6. **Academic Conversation Streaming Column** (`ConversationScreen.tsx`, `ConversationMessageStream.tsx`) — edge-anchored scrollbar, centered reading measure, frameless 1-line process bar, `HorizonStreamBar`.

---

## 6. 去 AI 味（Anti-Slop）工艺与层级细则

为消除模板化 AI 生成界面常见的视觉噪点（盒套盒、全大写标签、破折号套话、过度胶囊计数、多余火花装饰），所有新增与改造界面必须严格遵守以下 5 条工艺细则（其中 4 条由 `scripts/check-design-ratchets.mjs` 静态门禁强制防回退）。

### 6.1 间距阶梯与侧边栏四层轴线对齐

- **严格 `SPACE.*` 4px 网格**：所有 `padding*` / `gap` / `margin*` 必须使用 `src/theme/space.ts` 中的 `SPACE.*` 阶梯（`0/4/8/12/16/20/24/32/40`）及 3 个受控光学微调值（`xxs: 2`、`smOptical: 6`、`mdOptical: 10`）；严禁 `1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19` 等奇数/离格魔法像素。
- **几何具名常量**：层级树连线与浮动卡片间距必须复用具名常量（`TreeConnector` 的 `TREE_PITCH = 34` / `TREE_INDENT = 18`，以及 `workbench-dock-styles.ts` 的 `CARD_HALF_GAP = (DOCK_GAP - 1) / 2`），禁止在屏幕组件中内联临时偏移算式。
- **侧边栏四层垂直轴线对齐**：左侧边栏顶部品牌栏高度严格对齐中间停靠区标签栏高度 `DOCK_TAB_BAR_HEIGHT = 36`，使「品牌顶栏 → 快捷导航 → 项目分组 → 树形会话行」四层结构保持统一基线与干净的垂直对齐轴。

### 6.2 同心圆角与零阴影 `TrayCard`

- **锁定既有 8 级圆角表，零新增圆角 Token**：严格保持 `RADIUS.*`（`dialog: 18 / panel: 14 / avatar: 12 / overlay: 10 / control: 8 / tag: 6 / swatch: 2 / none: 0 / pill: 999`），通过数学同心公式 $R_{\text{outer}} = R_{\text{inner}} + \text{padding}$ 组合层级：
  - **托盘卡片（`TrayCard`）**：外层 `RADIUS.panel (14)` + 内边距 `SPACE.smOptical (6)` → 内层纸面卡片 `RADIUS.control (8)`（$14 = 8 + 6$）。
  - **菜单浮层（`menuPopupStyle` / `menuItemStyle`）**：外层 `RADIUS.overlay (10)` + 内边距 `SPACE.xs (4)` → 内层菜单项高亮 `RADIUS.tag (6)`（$10 = 6 + 4$）。
- **零「盒套盒」（`boxInBoxLint` 静态防回退）**：严禁在带边框的 `<CardFrame>` 内再嵌套 `borderWidth: 1` 盒子或嵌套 `<CardFrame>`。当区域需要外托盘与内纸面层次时，统一使用 `src/primitives/TrayCard.tsx`（柔和 `surfaceSubtle` 外托盘 + 高对比哑光 `canvas` 内纸卡，**零内联阴影**）。

### 6.3 图标克制、树形连线与标签页层级

- **拒绝成对 `sparkles` 模板图标**：品牌标识与主 CTA 按钮禁止成对使用通用 `sparkles` 星火图标，保持科研工作台的克制气质。
- **低噪点项目实体色标**：项目区分色标使用低饱和度植物/矿物色微标记，避免高饱和彩色大徽章干扰阅读。
- **侧栏折叠按钮静止态微边框**：`SidebarToggleButton` 在静止态保留克制的 `1px` 边框以提供清晰可点击提示，同时不破坏玻璃/哑光静谧感。
- **统一单层标签页层级**：逐步淘汰 `UnderlineTabs`，统一采用支持图标的 `SlidingTabBar` 或 `Segmented`（支持可选 `icon?: UiIconName`，13–14px `UiIcon` 与标签自然对齐），严禁多层标签栏堆叠。

### 6.4 反 AI 味排版与微组件降噪

- **禁止全大写英文小节标题与大字距（`noAllCapsHeading` 静态防回退）**：禁止使用 `"GOAL"`、`"PROJECTS & SESSIONS"`、`"OFFICIAL PACKS"` 等全大写英文标题，禁止 `letterSpacing >= 0.4`；一律采用自然句首大写（Sentence Case）或自然科研中文（`API`、`MCP`、`PDF`、`DOI`、`CPU`、`MEM` 等真实技术缩略语豁免）。
- **禁止长破折号 `—` 套话文案（`noEmDashCopy` 静态防回退）**：禁止在用户可见提示与引导句子中使用 AI 模板式 `—`（`\u2014`）连接句（如 `"Welcome — start here"`）；表格与指标中的独立空值占位符 `"—"` 允许保留。
- **静态计数与警示徽章严格分流（`countBadgeRatchet` 静态防回退）**：
  - 静态列表数量、总数、分类计数统一使用 `<InlineCount>`（右对齐柔和 `TYPOGRAPHY.tabularNums` 纯数字，**零胶囊背景与边框**）。
  - `<CountBadge>` 仅限**警示、待审核与未读提醒**使用；全仓 `<CountBadge>` 总数只减不增。
- **标签圆角与字号底线**：状态与元数据标签统一使用 `MetaTag`（`RADIUS.tag = 6`），不滥用 `RADIUS.pill (999)`；严禁 `< 11px` 或半像素 `fontSize` 字面量。

### 6.5 数据卡片减法与三段式内容卡片

- **数据卡片减法**：单张指标卡片仅承载 **1 个核心 KPI** + 可选右上角变化量 `MetaTag` + 底部 `<DotMatrixSparkline>`（中性灰点阵轨道与常规点，仅峰值或今日列使用主色 `palette().accent` 高亮，并严格遵守 `reduceMotion`）。
- **统一三段式内容卡片**：
  1. **顶栏**：类别 `<UiIcon>` + 简短类别标签（左）｜`MetaTag`（`RADIUS.tag = 6`，右）。
  2. **主体**：清晰标题 + 最多 2 行克制摘要。
  3. **底栏**：`1px` 发丝分隔线 + `tabular-nums` 元数据（左）｜单个安静操作按钮（右）。
