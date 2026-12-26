import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, LiteratureAnnotation, LiteratureRecord } from "../client";
import { language } from "../i18n";
import { MetaTag, V2Button } from "../primitives";
import { fieldStyle, inputFocusStyle } from "../primitives/fields";
import { droneToast } from "../primitives/ToastHost";
import { createPaperAnnotation, loadPaperAnnotations } from "../screens/literature/annotations";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import {
  defaultPanelTitle,
  type DetachedPanelMeta,
  type WorkbenchWindowRegistry,
} from "../screens/shell/workbench-window-registry";
import { palette, scaledFontSize, surfaceProps } from "../theme";
import { registerPanelSaveHandler } from "./UnsavedCloseDialog";

export function resolveDetachedPanelLabel(key: string, meta?: DetachedPanelMeta | null): string {
  if (meta?.title) return meta.title;
  if (meta?.notePath) return meta.notePath;
  if (key === "research-plan" || key.startsWith("research-plan:")) {
    return language() === "zh" ? "研究工单" : "Research Plan";
  }
  return defaultPanelTitle(key);
}

export function DetachedPaperPane(props: {
  readonly client: DroneClient;
  readonly registry?: WorkbenchWindowRegistry;
  readonly panelKey: string;
  readonly meta?: DetachedPanelMeta | null;
  readonly refreshRevision?: number;
  readonly onClose: () => void;
  readonly onAnnotationsChanged?: (paperId: string) => void;
}) {
  const paper = signal<LiteratureRecord | null>(null);
  const pageHtml = signal<string | undefined>(undefined);
  const annotations = signal<readonly LiteratureAnnotation[]>([]);
  const highlightDraft = signal("");
  const saving = signal(false);
  const isZh = () => language() === "zh";

  let mounted = true;
  effect(() => () => {
    mounted = false;
    pageHtml.set(undefined);
  });

  effect(() => {
    let alive = true;
    const paperId = props.meta?.paperId;
    const _rev = props.refreshRevision ?? 0;
    void _rev;
    void (async () => {
      try {
        const rec = paperId
          ? await props.client.literature.inspect(paperId)
          : (await props.client.literature.list())[0] ?? null;
        if (!alive || !rec) return;
        paper.set(rec);
        const [anns, page] = await Promise.all([
          loadPaperAnnotations(props.client, rec.id).catch(() => []),
          props.client.literature.previewPage?.(rec.id, rec.lastPage ?? 1).catch(() => null) ?? Promise.resolve(null),
        ]);
        if (!alive) return;
        annotations.set(anns);
        if (page?.html) pageHtml.set(page.html);
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  });

  const handleAddHighlight = async () => {
    const rec = paper();
    const quote = highlightDraft().trim();
    if (!rec || !quote || saving()) return;
    saving.set(true);
    try {
      const saved = await createPaperAnnotation(props.client, rec.id, {
        kind: "highlight", color: "yellow", page: rec.lastPage ?? 1, quote, comment: quote, note: quote,
      });
      if (!mounted) return;
      if (saved) annotations.update((list) => [saved, ...list]);
      highlightDraft.set("");
      props.onAnnotationsChanged?.(rec.id);
      droneToast.push({
        title: isZh() ? "批注已同步至主窗口" : "Annotation synced to main window",
        description: rec.title,
        tone: "success",
      });
    } catch {
      if (mounted) {
        droneToast.push({
          title: isZh() ? "批注保存失败，请稍后重试" : "Failed to save annotation",
          tone: "error",
        });
      }
    } finally {
      if (mounted) saving.set(false);
    }
  };

  return (
    <View testID={`tearoff-paper-${props.panelKey}`} style={{ ...surfaceProps("stage"), flex: 1, padding: 10, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink, flex: 1 }}>
          {paper()?.title || resolveDetachedPanelLabel(props.panelKey, props.meta)}
        </Text>
        <MetaTag>{isZh() ? `共享状态 · ${annotations().length} 条批注` : `Synced · ${annotations().length} notes`}</MetaTag>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID={`tearoff-ann-input-${props.panelKey}`}
          value={highlightDraft()}
          placeholder={isZh() ? "添加高亮批注（即时同步主窗 @ 检索）…" : "Add highlight note (syncs immediately)…"}
          onChange={(e) => highlightDraft.set(e.value)}
          style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
        />
        <V2Button
          testID={`tearoff-ann-save-${props.panelKey}`}
          variant="primary"
          size="xs"
          disabled={saving() || !highlightDraft().trim() || !paper()}
          onPress={() => void handleAddHighlight()}
        >
          {isZh() ? "加高亮" : "Highlight"}
        </V2Button>
      </View>
      <If when={Boolean(pageHtml())}>
        <LazyArtifactWebView
          open={true}
          pdfHtml={pageHtml()}
          title={paper()?.title || resolveDetachedPanelLabel(props.panelKey, props.meta)}
          kind={paper()?.previewKind ?? "pdf"}
          onClose={props.onClose}
          hideHeader={true}
          fillHeight={true}
          dragShieldActive={props.registry ? props.registry.isDockDragging() : undefined}
          testID={`tearoff-webview-${props.panelKey}`}
        />
      </If>
    </View>
  );
}

export function DetachedNotePane(props: {
  readonly client: DroneClient;
  readonly registry: WorkbenchWindowRegistry;
  readonly panelKey: string;
  readonly meta?: DetachedPanelMeta | null;
  readonly refreshRevision?: number;
  readonly onNoteSaved?: (notePath: string) => void;
}) {
  const content = signal("");
  const savedSnapshot = signal("");
  const saving = signal(false);
  const isZh = () => language() === "zh";

  let mounted = true;
  effect(() => () => { mounted = false; });

  effect(() => {
    let alive = true;
    const notePath = props.meta?.notePath;
    const _rev = props.refreshRevision ?? 0;
    void _rev;
    if (notePath && !props.registry.isPanelDirty(props.panelKey)) {
      void props.client.knowledge.read(notePath).then((doc) => {
        if (!alive || !doc || props.registry.isPanelDirty(props.panelKey)) return;
        content.set(doc.content);
        savedSnapshot.set(doc.content);
      }).catch(() => {});
    }
    return () => { alive = false; };
  });

  const handleSave = async (): Promise<boolean> => {
    const notePath = props.meta?.notePath;
    if (!notePath || saving()) return !props.registry.isPanelDirty(props.panelKey);
    const draft = content();
    saving.set(true);
    try {
      await props.client.knowledge.applyPatch(notePath, draft);
      if (!mounted) return true;
      savedSnapshot.set(draft);
      props.registry.setPanelDirty(props.panelKey, content() !== draft);
      props.onNoteSaved?.(notePath);
      droneToast.push({
        title: isZh() ? "笔记已保存并同步" : "Note saved and synced",
        description: notePath,
        tone: "success",
      });
      return true;
    } catch {
      if (mounted) {
        droneToast.push({
          title: isZh() ? "保存笔记失败，请稍后重试" : "Failed to save note",
          tone: "error",
        });
      }
      return false;
    } finally {
      if (mounted) saving.set(false);
    }
  };

  effect(() => registerPanelSaveHandler(props.panelKey, handleSave));

  return (
    <View testID={`tearoff-note-${props.panelKey}`} style={{ ...surfaceProps("stage"), flex: 1, padding: 10, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
          <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>
            {resolveDetachedPanelLabel(props.panelKey, props.meta)}
          </Text>
          <If when={props.registry.isPanelDirty(props.panelKey)}>
            <MetaTag>{isZh() ? "未保存" : "Unsaved"}</MetaTag>
          </If>
        </View>
        <V2Button
          testID={`tearoff-note-save-${props.panelKey}`}
          variant="primary"
          size="xs"
          disabled={saving()}
          onPress={() => void handleSave()}
        >
          {isZh() ? "保存" : "Save"}
        </V2Button>
      </View>
      <Scroll style={{ flex: 1 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID={`tearoff-note-input-${props.panelKey}`}
          value={content()}
          multiline={true}
          onChange={(e) => {
            content.set(e.value);
            props.registry.setPanelDirty(props.panelKey, e.value !== savedSnapshot());
          }}
          style={{ ...fieldStyle({ density: "normal" }), minHeight: 260 }}
        />
      </Scroll>
    </View>
  );
}
