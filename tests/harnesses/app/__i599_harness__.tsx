import { host, mount, signal, Text, View } from "nsh";
import { ArtifactPreviewSlot } from "../../../src/app/ArtifactPreviewSlot";
import type { ArtifactSiblingImage } from "../../../src/app/artifact-image-siblings";
import type { ArtifactPreviewState } from "../../../src/app/use-drone-app";
import type { DroneClient } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { CloseButton, UiIcon, V2Button } from "../../../src/primitives";
import { PaneTabCapsule } from "../../../src/screens/shell/PaneTabCapsule";
import { RightInspectorPane } from "../../../src/screens/shell/RightInspectorPane";
import { SidebarProjectHeader } from "../../../src/screens/shell/SidebarRowActions";
import { InspectorToggleButton, SidebarToggleButton } from "../../../src/screens/shell/sidebar-toggle-button";
import { palette, RADIUS, TYPOGRAPHY } from "../../../src/theme";
import { createMockFixtureDriver } from "../../mocks";
import { applyHarnessTheme } from "../shared/dark-palette";

interface I599HarnessParams {
  readonly theme?: "light" | "dark";
  readonly cleanScreenshot?: boolean;
  readonly initialIndex?: number;
  readonly fixtureDir?: string;
}

const DEFAULT_SIBLING_NAMES = [
  "fig1_volcano.png",
  "fig2_umap.png",
  "fig3_heatmap.png",
  "fig4_survival.png",
  "fig5_manhattan.png",
  "fig6_roc.png",
] as const;

export default function I599Harness() {
  const params = (host.params ?? {}) as I599HarnessParams;
  applyHarnessTheme(params.theme === "dark" ? "dark" : "light");
  setLanguage("zh");

  const baseDir = params.fixtureDir || "/Users/alice/research/figures";
  const siblings: readonly ArtifactSiblingImage[] = DEFAULT_SIBLING_NAMES.map((name) => ({
    path: `${baseDir}/${name}`,
    title: name,
  }));

  const startIdx = Math.max(0, Math.min(params.initialIndex ?? 0, siblings.length - 1));
  const activeIdx = signal(startIdx);
  const rpcLog = signal("rpc:none");
  const closeLog = signal("close:none");

  const currentArtifact = (): ArtifactPreviewState => {
    const item = siblings[activeIdx()]!;
    return {
      id: `file:${item.path}`,
      title: item.title,
      kind: "PNG",
      subtitle: item.path,
      path: item.path,
      loading: false,
      error: null,
    };
  };

  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const client: DroneClient = {
    ...base,
    workspace: {
      ...base.workspace,
      async listFiles() {
        return siblings.map((s) => ({ name: s.title, path: s.path, kind: "file" as const }));
      },
      async revealInFolder(input) {
        const p = typeof input === "string" ? input : input.path;
        rpcLog.set(`reveal:${p}`);
        return { ok: true, path: p };
      },
      async copyImage(input) {
        const p = typeof input === "string" ? input : input.path;
        rpcLog.set(`copyImage:${p}`);
        return { ok: true, mimeType: "image/png" };
      },
    },
  };

  const navigateTo = (next: { readonly path: string; readonly title: string }) => {
    const idx = siblings.findIndex((s) => s.path === next.path);
    if (idx >= 0) activeIdx.set(idx);
  };

  return (
    <View
      testID="i599-harness-root"
      style={{
        flex: 1,
        backgroundColor: palette().shellBackdrop,
        padding: 12,
        gap: 10,
      }}
    >
      {/* Top Dock Tab Bar Showcase (enlarged 22px PaneTabCapsule × + windowDrag-isolated toggles) */}
      <View
        testID="i599-topbar-showcase"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 10,
          height: 40,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().chromeSurface,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <SidebarToggleButton open={true} onPress={() => closeLog.set("toggle-sidebar")} />
          <PaneTabCapsule
            testID="i599-tab-active"
            closeTestID="i599-tab-active-close"
            variant="dock-multi"
            label="单细胞差异表达 · 主研究"
            selected={true}
            groupFocused={true}
            closable={true}
            closeLabel="关闭标签"
            onClose={() => closeLog.set("close:active-tab")}
          />
          <PaneTabCapsule
            testID="i599-tab-inactive"
            closeTestID="i599-tab-inactive-close"
            variant="dock-multi"
            label="文献精读 · Nature 2026"
            selected={false}
            groupFocused={true}
            closable={true}
            closeLabel="关闭标签"
            onClose={() => closeLog.set("close:inactive-tab")}
          />
          <PaneTabCapsule
            testID="i599-tab-terminal"
            closeTestID="i599-tab-terminal-close"
            variant="capsule"
            label="zsh · Rscript"
            selected={true}
            closable={true}
            closeLabel="关闭终端"
            onClose={() => closeLog.set("close:terminal-tab")}
          />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <V2Button
            testID="i599-icon-only-xs"
            variant="ghost"
            size="xs"
            iconOnly
            accessibilityLabel="Add item"
            onPress={() => closeLog.set("icon-only-pressed")}
          >
            <UiIcon name="plus" size={13} color={palette().inkMuted} strokeWidth={1.7} />
          </V2Button>
          <CloseButton
            testID="i599-standalone-close"
            accessibilityLabel="Close panel"
            onPress={() => closeLog.set("standalone-close")}
          />
          <InspectorToggleButton open={true} onPress={() => closeLog.set("toggle-inspector")} />
        </View>
      </View>

      {/* Main Split: Left Compact Sidebar/Controls + Right Inspector Image Preview */}
      <View style={{ flex: 1, flexDirection: "row", gap: 12, minHeight: 0 }}>
        <View
          style={{
            width: 240,
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().chromeSurface,
            padding: 10,
            gap: 8,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            工作区项目
          </Text>
          <SidebarProjectHeader
            groupIndex={0}
            label="scRNA-seq 课题"
            daily={false}
            expanded={true}
            containsActive={true}
            onToggle={() => {}}
            onNewSession={() => closeLog.set("new-session-0")}
          />
          <SidebarProjectHeader
            groupIndex={1}
            label="归档队列（隐藏操作）"
            daily={false}
            expanded={false}
            containsActive={false}
            onToggle={() => {}}
            onNewSession={() => closeLog.set("new-session-1")}
          />
          <If when={!params.cleanScreenshot}>
            <View style={{ marginTop: "auto", gap: 4 }}>
              <Text testID="i599-rpc-log" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {rpcLog()}
              </Text>
              <Text testID="i599-close-log" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {closeLog()}
              </Text>
            </View>
          </If>
        </View>

        <View
          style={{
            flex: 1,
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            overflow: "hidden",
          }}
        >
          <RightInspectorPane
            inSheet={true}
            workspaceFiles={[]}
            previewArtifact={{
              id: currentArtifact().id,
              title: currentArtifact().title,
              kind: currentArtifact().kind,
              subtitle: currentArtifact().subtitle,
            }}
            onCloseArtifactPreview={() => closeLog.set("close:inspector")}
            artifactPreviewSlot={
              <ArtifactPreviewSlot
                artifact={currentArtifact()}
                siblingImages={siblings}
                client={client}
                projectCwd="/Users/alice/research"
                onClose={() => closeLog.set("close:slot")}
                onNavigateArtifact={navigateTo}
              />
            }
          />
        </View>
      </View>
    </View>
  );
}

mount(I599Harness);
