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
  const narrowTab = signal("t1");
  const narrowSeg = signal("s1");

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

      <View style={{ width: 360, gap: SPACE.xs }}>
        <SlidingTabBar
          testID="demo-narrow-tabs"
          ariaLabel="Narrow 6 tabs"
          size="md"
          fullWidth
          value={narrowTab()}
          onChange={(v) => narrowTab.set(v)}
          tabs={[
            { id: "t1", label: "Overview", icon: "home", testID: "demo-ntab-1" },
            { id: "t2", label: "Papers", icon: "book-open", testID: "demo-ntab-2" },
            { id: "t3", label: "Datasets", icon: "folder", testID: "demo-ntab-3" },
            { id: "t4", label: "Models", icon: "layers", testID: "demo-ntab-4" },
            { id: "t5", label: "Notes", icon: "bookmark", testID: "demo-ntab-5" },
            { id: "t6", label: "Settings", icon: "settings", testID: "demo-ntab-6" },
          ]}
        />
        <Segmented
          testID="demo-narrow-seg"
          label="Narrow 6 segments"
          size="sm"
          fullWidth
          value={narrowSeg()}
          onChange={(v) => narrowSeg.set(v)}
          options={[
            { value: "s1", label: "Overview", icon: "home", testID: "demo-nseg-1" },
            { value: "s2", label: "Papers", icon: "book-open", testID: "demo-nseg-2" },
            { value: "s3", label: "Datasets", icon: "folder", testID: "demo-nseg-3" },
            { value: "s4", label: "Models", icon: "layers", testID: "demo-nseg-4" },
            { value: "s5", label: "Notes", icon: "bookmark", testID: "demo-nseg-5" },
            { value: "s6", label: "Settings", icon: "settings", testID: "demo-nseg-6" },
          ]}
        />
      </View>

      <Text testID="demo-active-state">{`${activeTab()}:${activeSeg()}:${narrowTab()}:${narrowSeg()}`}</Text>
    </View>
  );
}

mount(UnslopWave0Harness);
