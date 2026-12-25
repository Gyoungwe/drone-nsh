import { host, mount, signal, Text, View } from "nsh";
import { setMotionPreference, TextShimmer } from "../../../src/motion";
import {
  CardFrame,
  CopyActionButton,
  SlidingTabBar,
  SlidingTabPanel,
  StatusChip,
  V2Button,
} from "../../../src/primitives";
import { droneToast, ToastHost } from "../../../src/primitives/ToastHost";
import {
  applyDroneTheme,
  palette,
  RADIUS,
  setDroneThemePreset,
  setPaletteOverrideForTests,
  TYPOGRAPHY,
  WARM_ALABASTER_PALETTE,
  type DroneThemePreset,
} from "../../../src/theme";

interface Wave2HarnessParams {
  readonly themeMode?: "light" | "dark";
  readonly themePreset?: DroneThemePreset;
  readonly copyFeedbackMs?: number;
  readonly copyShouldFail?: boolean;
  readonly toastDurationMs?: number;
  readonly initialToast?: boolean;
}

const DARK_OBSIDIAN_TEST_PALETTE = {
  ...WARM_ALABASTER_PALETTE,
  canvas: "#141416",
  surface: "#1B1B1E",
  surfaceSubtle: "#232327",
  surfaceHover: "#2C2C31",
  popover: "#2B2B31",
  border: "#303036",
  borderStrong: "#4A4A54",
  ink: "#F1EFEA",
  inkMuted: "#B8B5AE",
  inkSubtle: "#86847E",
  primary: "#8AB4F8",
  ok: "#4FA381",
  destructive: "#E06C75",
  stream: {
    ...WARM_ALABASTER_PALETTE.stream,
    mid: "#63A387",
    head: "#E5B96F",
    core: "#F6D99A",
  },
};

const params = ((host.params as unknown as Wave2HarnessParams | undefined) ?? {});
if (params.themePreset) setDroneThemePreset(params.themePreset);
setPaletteOverrideForTests(params.themeMode === "dark" ? DARK_OBSIDIAN_TEST_PALETTE : null);
applyDroneTheme();

const activeTab = signal<"overview" | "swarm" | "links" | "files" | "compute">("overview");
const copyCount = signal(0);
const copyFail = signal(Boolean(params.copyShouldFail));
const shimmerActive = signal(true);
const toastPaused = signal(false);

if (params.initialToast) {
  droneToast.resetForTests();
  droneToast.push({
    title: "已复制路径至剪贴板",
    description: "/workspace/results/figure_2.png",
    tone: "success",
    durationMs: null,
  });
}

mount(() => (
  <View
    testID="wave2-harness-root"
    style={{
      flex: 1,
      backgroundColor: palette().canvas,
      padding: 20,
      gap: 16,
    }}
  >
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
        Drone Wave 2 · 原生动效与微交互
      </Text>
      <StatusChip tone="ok">{params.themeMode === "dark" ? "Dark Obsidian" : "Warm Alabaster"}</StatusChip>
    </View>

    <CardFrame title="1. 右栏滑动胶囊页签 (SlidingTabBar)">
      <View style={{ gap: 10 }}>
        <SlidingTabBar
          testID="wave2-sliding-tabs"
          ariaLabel="右栏工作台页签"
          fullWidth
          value={activeTab()}
          onChange={(next) => activeTab.set(next)}
          tabs={[
            { id: "overview", label: "总览", testID: "wave2-tab-overview" },
            { id: "swarm", label: "蜂群", count: 3, testID: "wave2-tab-swarm" },
            { id: "links", label: "关联", count: 5, testID: "wave2-tab-links" },
            { id: "files", label: "文件", testID: "wave2-tab-files" },
            { id: "compute", label: "算力", disabled: true, testID: "wave2-tab-compute" },
          ]}
        />
        <SlidingTabPanel tabKey={activeTab()} testID="wave2-sliding-panel">
          <View
            style={{
              backgroundColor: palette().surfaceSubtle,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              padding: 10,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
              {`ActiveTab:${activeTab()}`}
            </Text>
          </View>
        </SlidingTabPanel>
      </View>
    </CardFrame>

    <CardFrame title="2. 原位图标形变复制按钮 (CopyActionButton)">
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <CopyActionButton
          testID="wave2-copy-labeled"
          copiedTestID="wave2-copy-labeled-checked"
          variant="secondary"
          size="xs"
          label="复制路径"
          copiedLabel="已复制"
          errorLabel="复制失败"
          accessibilityLabel="复制路径"
          feedbackMs={params.copyFeedbackMs ?? 1200}
          onCopy={() => {
            copyCount.set(copyCount() + 1);
            return !copyFail();
          }}
        />
        <CopyActionButton
          testID="wave2-copy-icon"
          copiedTestID="wave2-copy-icon-checked"
          variant="ghost"
          size="xs"
          iconOnly
          accessibilityLabel="复制图片"
          copiedAccessibilityLabel="已复制图片"
          feedbackMs={params.copyFeedbackMs ?? 1200}
          onCopy={() => {
            copyCount.set(copyCount() + 1);
            return !copyFail();
          }}
        />
        <Text testID="wave2-copy-count" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
          {`Copies:${copyCount()}`}
        </Text>
        <V2Button testID="wave2-toggle-copy-fail" variant="ghost" size="xs" onPress={() => copyFail.set(!copyFail())}>
          ToggleFail
        </V2Button>
      </View>
    </CardFrame>

    <CardFrame title="3. 静谧编辑风思考微光 (TextShimmer)">
      <View style={{ gap: 8 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
          }}
        >
          <TextShimmer
            testID="wave2-shimmer-text"
            active={shimmerActive()}
            text="等待模型响应 · 12s"
            style={{ flex: 1, minWidth: 0 }}
          />
          <StatusChip tone="working">运行中</StatusChip>
        </View>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <V2Button testID="wave2-motion-full" variant="ghost" size="xs" onPress={() => setMotionPreference("full", { persist: false })}>
            Full
          </V2Button>
          <V2Button testID="wave2-motion-reduced" variant="ghost" size="xs" onPress={() => setMotionPreference("reduced", { persist: false })}>
            Reduced
          </V2Button>
          <V2Button testID="wave2-motion-instant" variant="ghost" size="xs" onPress={() => setMotionPreference("instant", { persist: false })}>
            Instant
          </V2Button>
          <V2Button testID="wave2-toggle-shimmer" variant="ghost" size="xs" onPress={() => shimmerActive.set(!shimmerActive())}>
            ToggleShimmer
          </V2Button>
        </View>
      </View>
    </CardFrame>

    <CardFrame title="4. Sonner 语义化 Toast 与悬停暂停">
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <V2Button
          testID="wave2-push-toast"
          variant="secondary"
          size="xs"
          onPress={() => {
            droneToast.resetForTests({ duration: 10, exitDuration: 10 });
            droneToast.push({
              title: "已保存研究笔记",
              description: "confirm · 2200ms 语义档位",
              tone: "success",
              durationMs: params.toastDurationMs ?? 45,
            });
          }}
        >
          PushToast
        </V2Button>
        <V2Button
          testID="wave2-hover-pause"
          variant="ghost"
          size="xs"
          onPress={() => {
            const next = !toastPaused();
            toastPaused.set(next);
            droneToast.setHoverPaused(next);
          }}
        >
          {`HoverPaused:${toastPaused() ? "on" : "off"}`}
        </V2Button>
        <V2Button
          testID="wave2-advance-toast"
          variant="ghost"
          size="xs"
          onPress={() => droneToast.advanceNow()}
        >
          AdvanceToast
        </V2Button>
      </View>
    </CardFrame>

    <ToastHost />
  </View>
));
