# Viewport Matrix & 12-Point Visual Self-Audit Reference

## 1. Canonical 4-Viewport Matrix (Material Design 3 Window Size Classes)

Every UI change MUST be verified across these 4 canonical viewports:

| Name | CLI Key | Dimensions (pt) | M3 Class | Expected Shell & Layout Behavior |
| :--- | :--- | :---: | :---: | :--- |
| **Desktop** | `desktop` | `1440 × 900` | `large` | Full 3-pane Split View (`256px` Sidebar + Dockable Center Stage + `296px` Inspector) + `28px` StatusBar; 3-column galleries |
| **Laptop** | `laptop` | `1080 × 760` | `expanded` | 2-pane adaptive convergence (Inspector collapses first, then Sidebar→`52px` Rail); Slide Studio top-rail + canvas/chat split; zero horizontal squeeze |
| **Tablet** | `tablet` | `768 × 1024` | `medium` | `52px` `SidebarIconRail` + single primary pane + overlay `EditorialSheet` Inspector; 2-column galleries; StatusBar hidden |
| **Mobile** | `mobile` | `390 × 844` | `compact` | `MobileAppShell` (or `MobilePreviewModal`) + compact TopBar + bottom TabBar + `44pt` touch targets; 1-column vertical stack |

---

## 2. 12-Point Visual Self-Audit Checklist

Inspect every Contact Sheet frame and mark `PASS` or `FAIL` for each item:

1. **Zero Clipping / Overflow**: No mid-character text truncation, no clipped badges/buttons, no horizontal overflow on cards, toolbars, or tables.
2. **4px Spatial Rhythm**: Outer margins, card padding, and sibling gaps align visibly to the `4px` grid (`SPACE.*`, with only `2/6/10` optical micro-adjustments); no jagged edges.
3. **Whitespace & Zero Box-in-Box**: Generous breathing room with `1px` hairlines; zero nested bordered cards inside bordered cards.
4. **Visual Hierarchy**: Title → subtitle → primary CTA → metadata reads cleanly top-down, leading-to-trailing.
5. **Single Primary CTA**: At most one solid `primary` button per visible viewport region.
6. **Radius Grammar**: `RADIUS.control (8px)` on all action buttons; `999px` pill radius strictly limited to `Switch`, `Segmented`, `SlidingTabBar`, `FilterPillGroup`, `ActionChip`, `CountBadge`, and status dots.
7. **Typography & Tabular Numerals**: Zero `<11px` micro-text (outside plot ticks); zero half-pixel font sizes; all numeric counts, timestamps, years, costs, and table columns aligned with `tabular-nums`.
8. **Contrast & Zero Cold Blue**: Crisp ink legibility on Warm Alabaster (`#FAF8F3`) and Soft Light Glass; zero `#2563EB` / `#007AFF` leaks in UI chrome; reading stage remains opaque and low-glare.
9. **6-State & Focus Ring Clarity**: Selected tabs/rows are unmistakable; keyboard focus rings (`focusRingStyle` / `inputFocusStyle`) render cleanly without clipping.
10. **High-Density Table Alignment**: Scientific tables adhere to Carbon density tiers (`28/36/48/64px` rows paired with `32/36/40px` toolbars), right-aligning numbers and left-aligning text.
11. **4-Viewport Graceful Fit**: All 4 viewports (`1440×900`, `1080×760`, `768×1024`, `390×844`) degrade cleanly with neither cramped columns nor dead empty voids.
12. **Zero Text Redundancy**: AX-tree redundancy audit reports `0` duplicate long paragraphs (`>= 40` chars repeated) and `0` filenames repeated `>= 3×` on the same screen.
