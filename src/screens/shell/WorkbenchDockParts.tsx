import { Text, View } from "nsh";
import { Button, type DockTab } from "nsh/base";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, scaledFontSize, terminalTheme } from "../../theme";
import { DOCK_PANEL_LABELS, type DockPanelId } from "./DockLayoutManager";

export function DockSplitFallback(props: {
  readonly panel: "literature" | "knowledge";
  readonly isZh: boolean;
  readonly onOpenRoute: (route: "literature" | "knowledge") => void;
}) {
  const isLit = () => props.panel === "literature";
  return (
    <View style={{ flex: 1, padding: 16, gap: 10 }}>
      <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>
        {isLit() ? (props.isZh ? "文献对照分屏" : "Literature Split") : (props.isZh ? "知识笔记对照分屏" : "Knowledge Split")}
      </Text>
      <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>
        {isLit()
          ? (props.isZh ? "在左侧同步阅读论文 PDF 与批注，右侧保持科研对话不离场。" : "Read papers and annotations alongside your conversation.")
          : (props.isZh ? "在左侧对照编辑知识笔记与手册，随时引用到右侧科研对话。" : "Compare knowledge notes and manuals alongside your stage.")}
      </Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <V2Button size="xs" variant="secondary" onPress={() => props.onOpenRoute(props.panel)}>
          {isLit() ? (props.isZh ? "前往文献书架" : "Open Literature") : (props.isZh ? "前往知识库" : "Open Knowledge")}
        </V2Button>
      </View>
    </View>
  );
}

export function DockTerminalFallback(props: {
  readonly cwd: string;
  readonly isZh: boolean;
  readonly onHide: () => void;
}) {
  const tt = () => terminalTheme();
  return (
    <View testID="dock-panel-terminal" style={{ flex: 1, backgroundColor: tt().background, padding: 12, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: tt().foreground }}>
          {props.isZh ? "嵌入式科研终端（柔雾暖纸模式）" : "Embedded Research Terminal (Soft Mist)"}
        </Text>
        <V2Button size="xs" variant="ghost" onPress={props.onHide}>
          {props.isZh ? "收起 ⌘`" : "Hide ⌘`"}
        </V2Button>
      </View>
      <Text style={{ fontSize: scaledFontSize(11.5), color: palette().inkMuted }}>
        {`${props.cwd || "~"} $ ${props.isZh ? "原生 PTY 终端槽位已就绪，支持自由停靠与撕出独立窗口。" : "Native PTY terminal slot ready for docking and tear-out."}`}
      </Text>
    </View>
  );
}

export function DockTabItem(props: {
  readonly tab: DockTab;
  readonly isZh: boolean;
  readonly locked: boolean;
  readonly onToggleZoom: (group: number) => void;
  readonly onClosePanel: (panel: string) => void;
}) {
  const label = () => DOCK_PANEL_LABELS[props.tab.panel as DockPanelId];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4 }}>
      <Text style={{ fontSize: 11.5, fontWeight: props.tab.active ? "600" : "400", color: props.tab.active ? palette().ink : palette().inkMuted }}>
        {label() ? (props.isZh ? label()!.zh : label()!.en) : props.tab.panel}
      </Text>
      <Button
        testID={`dock-zoom-${props.tab.panel}`}
        accessibilityLabel={props.isZh ? "放大聚焦" : "Toggle Zoom"}
        onPress={() => props.onToggleZoom(props.tab.group)}
        style={{ padding: 2, borderRadius: RADIUS.tag }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <UiIcon name="external-link" size={10} color={palette().inkSubtle} strokeWidth={1.6} />
      </Button>
      <If when={!props.locked && props.tab.panel !== "stage"}>
        <Button onPress={() => props.onClosePanel(props.tab.panel)} style={{ padding: 2 }}>
          <UiIcon name="x" size={10} color={palette().inkSubtle} strokeWidth={1.8} />
        </Button>
      </If>
    </View>
  );
}
