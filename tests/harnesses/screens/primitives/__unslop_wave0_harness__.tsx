import { host, mount, signal, Text, View } from "nsh";
import {
  DotMatrixSparkline,
  InlineCount,
  Segmented,
  SlidingTabBar,
  TrayCard,
} from "../../../../src/primitives";
import {
  applyDroneTheme,
  palette,
  setDroneThemePreset,
  setPaletteOverrideForTests,
  SPACE,
} from "../../../../src/theme";
import { TRUE_DARK_HARNESS_PALETTE } from "../../shared/dark-palette";

function UnslopWave0Harness() {
  const params = (host.params ?? {}) as { theme?: string };
  applyDroneTheme();
  if (params.theme === "dark") {
    setDroneThemePreset("warm-alabaster", { persist: false });
    setPaletteOverrideForTests(TRUE_DARK_HARNESS_PALETTE);
  } else if (params.theme === "light-glass") {
    setPaletteOverrideForTests(null);
    setDroneThemePreset("light-glass", { persist: false });
  } else {
    setPaletteOverrideForTests(null);
    setDroneThemePreset("warm-alabaster", { persist: false });
  }

  const activeTab = signal<"overview" | "files">("overview");
  const activeSeg = signal<"list" | "grid">("list");

  return (
    <View style={{ flex: 1, padding: SPACE.lg, gap: SPACE.md, backgroundColor: palette().shellBackdrop }}>
      <TrayCard
        testID="demo-tray-card"
        contentTestID="demo-tray-card-inner"
        title="Active studies"
        count={12}
      >
        <Text testID="demo-tray-body">Concentric paper content</Text>
        <DotMatrixSparkline
          testID="demo-sparkline"
          values={[1, 3, 2, 5, 4, 8, 6]}
          highlightMode="peak"
          ariaLabel="Weekly activity"
        />
      </TrayCard>

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md }}>
        <InlineCount testID="demo-inline-count" count={1284} />
        <InlineCount testID="demo-inline-count-cap" count={1284} max={99} tone="default" />
      </View>

      <SlidingTabBar
        testID="demo-sliding-tabs"
        ariaLabel="Section tabs"
        value={activeTab()}
        onChange={(v) => activeTab.set(v)}
        tabs={[
          { id: "overview", label: "Overview", icon: "home", count: 3, testID: "demo-tab-overview" },
          { id: "files", label: "Files", icon: "folder", testID: "demo-tab-files" },
        ]}
      />

      <Segmented
        testID="demo-segmented"
        label="Layout mode"
        value={activeSeg()}
        onChange={(v) => activeSeg.set(v)}
        options={[
          { value: "list", label: "List", icon: "layers", testID: "demo-seg-list" },
          { value: "grid", label: "Grid", icon: "book-open", testID: "demo-seg-grid" },
        ]}
      />

      <Text testID="demo-active-state">{`${activeTab()}:${activeSeg()}`}</Text>
    </View>
  );
}

mount(UnslopWave0Harness);
