import { effect, keymap, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, Window } from "nsh/desktop";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { MetaTag, truncateGraphemes, UiIcon, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { droneToast } from "../../primitives/ToastHost";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { overlayShadow } from "../../theme/overlay";

export interface QuickCaptureWindowProps {
  readonly open: boolean;
  readonly client: DroneClient;
  readonly activeProjectName?: string;
  readonly onClose: () => void;
  readonly onSavedToKnowledge?: (notePath: string) => void;
  readonly onAskInBackground: (prompt: string) => Promise<void> | void;
  readonly onFocusMainWindow?: () => void;
  readonly testID?: string;
}

const DOI_RE = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/i;

export function extractDoi(text: string): string | null {
  const m = text.match(DOI_RE);
  return m ? m[0].replace(/[.,;)]+$/, "") : null;
}

export function buildQuickCaptureNote(
  rawText: string,
  now = new Date(),
): { path: string; title: string; content: string; tags: string[]; doi: string | null } {
  const cleaned = rawText.trim();
  const doi = extractDoi(cleaned);
  const firstLine = cleaned.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "Quick Capture";
  const title = firstLine.length > 64 ? `${firstLine.slice(0, 64)}…` : firstLine;
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
    "-",
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
    String(now.getSeconds()).padStart(2, "0"),
  ].join("");
  const path = `inbox/capture-${stamp}.md`;
  const lines = [`# ${title}`, ""];
  if (doi) lines.push(`- DOI: \`${doi}\``, "");
  lines.push(cleaned, "");
  return {
    path,
    title,
    content: lines.join("\n"),
    tags: doi ? ["quick-capture", "doi"] : ["quick-capture"],
    doi,
  };
}

/**
 * Lightweight floating Quick Capture bar (`<Window id="drone-quick-capture">`):
 * Paste a DOI, literature excerpt, or research idea from anywhere (Zotero / browser / terminal),
 * then save straight to the Knowledge vault or ask Drone in the background.
 */
export function QuickCaptureWindow(props: QuickCaptureWindowProps) {
  const draft = signal("");
  const busy = signal(false);
  const errorText = signal<string | null>(null);
  const isZh = () => language() === "zh";
  const detectedDoi = () => extractDoi(draft());

  const closeCleanly = () => {
    errorText.set(null);
    props.onClose();
  };

  effect(() => {
    if (!props.open) return;
    return keymap.bind({
      escape: () => {
        closeCleanly();
      },
    });
  });

  const handleSaveToKnowledge = async () => {
    const text = draft().trim();
    if (!text || busy()) return;
    busy.set(true);
    errorText.set(null);
    try {
      const note = buildQuickCaptureNote(text);
      const saved = await props.client.knowledge.createNote({
        path: note.path,
        title: note.title,
        content: note.content,
        tags: note.tags,
      });
      const savedPath = saved?.path || note.path;
      draft.set("");
      props.onSavedToKnowledge?.(savedPath);
      droneToast.push({
        title: isZh() ? "已写入知识库收件箱" : "Saved to Knowledge inbox",
        description: note.title,
        tone: "success",
        action: props.onFocusMainWindow
          ? { label: isZh() ? "查看笔记" : "View Note", onPress: () => props.onFocusMainWindow?.() }
          : undefined,
      });
      closeCleanly();
    } catch {
      errorText.set(isZh() ? "写入知识库失败，请稍后重试。" : "Failed to save note. Please try again.");
    } finally {
      busy.set(false);
    }
  };

  const handleAskInBackground = async () => {
    const text = draft().trim();
    if (!text || busy()) return;
    busy.set(true);
    errorText.set(null);
    try {
      await props.onAskInBackground(text);
      draft.set("");
      droneToast.push({
        title: isZh() ? "已在后台向 Drone 发起提问" : "Sent question to Drone in background",
        description: props.activeProjectName || (text.length > 48 ? `${text.slice(0, 48)}…` : text),
        tone: "info",
        action: props.onFocusMainWindow
          ? { label: isZh() ? "切回主窗" : "Focus Main", onPress: () => props.onFocusMainWindow?.() }
          : undefined,
      });
      closeCleanly();
    } catch {
      errorText.set(isZh() ? "后台发问失败，请稍后重试。" : "Failed to send question. Please try again.");
    } finally {
      busy.set(false);
    }
  };

  const renderCard = () => (
    <View
      testID={props.testID ?? "quick-capture-window"}
      style={{
        ...surfaceProps("floating"),
        ...overlayShadow(),
        flex: 1,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        padding: SPACE.lg,
        gap: SPACE.mdOptical,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <UiIcon name="sparkles" size={14} color={palette().primary} strokeWidth={1.7} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flexShrink: 0 }}>
            {isZh() ? "Drone 全局快捕" : "Drone Quick Capture"}
          </Text>
          <If when={Boolean(props.activeProjectName)}>
            <MetaTag>{truncateGraphemes(props.activeProjectName ?? "", 26)}</MetaTag>
          </If>
          <If when={Boolean(detectedDoi())}>
            <MetaTag>{`DOI ${truncateGraphemes(detectedDoi() ?? "", 28)}`}</MetaTag>
          </If>
        </View>
        <V2Button
          testID="quick-capture-close"
          variant="ghost"
          size="xs"
          onPress={closeCleanly}
        >
          Esc
        </V2Button>
      </View>

      <Input focusVisibleStyle={inputFocusStyle()}
        testID="quick-capture-input"
        value={draft()}
        multiline={true}
        placeholder={
          isZh()
            ? "粘贴 DOI、文献摘录或科研灵感…（Esc 关闭）"
            : "Paste a DOI, paper excerpt, or research idea… (Esc to close)"
        }
        onChange={(e) => {
          draft.set(e.value);
          if (errorText()) errorText.set(null);
        }}
        style={{
          ...fieldStyle({ density: "normal" }),
          minHeight: 84,
          flex: 1,
        }}
      />

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 32 }}>
        <If
          when={Boolean(errorText())}
          else={
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {isZh() ? "自动识别 DOI · 一键入库或后台研究" : "Auto-detects DOI · Save or ask in background"}
            </Text>
          }
        >
          <Text testID="quick-capture-error" style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().warn, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {errorText() ?? ""}
          </Text>
        </If>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="quick-capture-save-kb"
            variant="secondary"
            size="sm"
            disabled={busy() || !draft().trim()}
            onPress={() => void handleSaveToKnowledge()}
          >
            {isZh() ? "写入知识库" : "Save to Knowledge"}
          </V2Button>
          <V2Button
            testID="quick-capture-ask-drone"
            variant="primary"
            size="sm"
            disabled={busy() || !draft().trim()}
            onPress={() => void handleAskInBackground()}
          >
            {isZh() ? "后台问 Drone" : "Ask Drone"}
          </V2Button>
        </View>
      </View>
    </View>
  );

  if (isAvailable) {
    return (
      <If when={props.open}>
        <Window
          id="drone-quick-capture"
          open={props.open}
          title={isZh() ? "Drone 全局快捕" : "Drone Quick Capture"}
          kind="panel"
          frame="none"
          level="floating"
          closeOnEscape={true}
          closeOnBlur={false}
          resizable={false}
          defaultSize={{ width: 560, height: 230 }}
          defaultPosition="center"
          onOpenChange={(ev) => {
            if (!ev.open) closeCleanly();
          }}
        >
          {renderCard()}
        </Window>
      </If>
    );
  }

  return (
    <If when={props.open}>
      <View
        testID="quick-capture-fallback-backdrop"
        style={{
          position: "absolute",
          top: 64,
          left: 0,
          right: 0,
          alignItems: "center",
          paddingHorizontal: 16,
        }}
      >
        <View style={{ width: 540, maxWidth: "100%" }}>{renderCard()}</View>
      </View>
    </If>
  );
}
