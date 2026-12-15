import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, Window } from "nsh/desktop";
import type { DroneClient, LiteratureAnnotation, LiteratureRecord } from "../client";
import { language } from "../i18n";
import { MetaTag, UiIcon, V2Button } from "../primitives";
import { fieldStyle } from "../primitives/fields";
import { droneToast } from "../primitives/ToastHost";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { palette, RADIUS, scaledFontSize, surfaceProps } from "../theme";

export type TearOffWindowKind = "literature" | "knowledge" | "terminal" | "inspector";
export interface TearOffWindowSpec {
  readonly id: string;
  readonly kind: TearOffWindowKind;
  readonly title: string;
  readonly paperId?: string;
  readonly notePath?: string;
  readonly position?: { readonly x: number; readonly y: number } | null;
}
export interface TearOffWindowsHostProps {
  readonly client: DroneClient;
  readonly windows?: readonly TearOffWindowSpec[];
  readonly onCloseWindow?: (id: string) => void;
  readonly onAnnotationsChanged?: (paperId: string) => void;
  readonly onNoteSaved?: (notePath: string) => void;
  readonly testID?: string;
}

const openWindowsSignal = signal<readonly TearOffWindowSpec[]>([]);
let litTearOffHandler: ((paperId?: string) => void) | null = null;
export const tearOffWindows = () => openWindowsSignal();

export function buildTearOffWindowId(kind: TearOffWindowKind, target?: string): string {
  const safe = (target ?? "default").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64) || "default";
  return `tearoff-${kind}-${safe}`;
}

export function openTearOffWindow(input: Omit<TearOffWindowSpec, "id"> & { readonly id?: string }): TearOffWindowSpec {
  const id = input.id ?? buildTearOffWindowId(input.kind, input.paperId ?? input.notePath ?? input.kind);
  const spec: TearOffWindowSpec = { ...input, id };
  openWindowsSignal.update((list) => {
    const idx = list.findIndex((w) => w.id === id);
    return idx >= 0 ? list.map((w, i) => (i === idx ? spec : w)) : [...list, spec];
  });
  return spec;
}

export function closeTearOffWindow(id: string): void {
  openWindowsSignal.update((list) => list.filter((w) => w.id !== id));
}
export function closeAllTearOffWindows(): void {
  openWindowsSignal.set([]);
}
export function registerLiteratureTearOffListener(handler: (paperId?: string) => void): () => void {
  litTearOffHandler = handler;
  return () => { if (litTearOffHandler === handler) litTearOffHandler = null; };
}
export function requestLiteratureTearOff(paperId?: string): void {
  if (litTearOffHandler) { litTearOffHandler(paperId); return; }
  openTearOffWindow({ kind: "literature", title: language() === "zh" ? "文献独立阅读窗" : "Literature Window", paperId });
}

function DetachedPaperPane(props: {
  readonly client: DroneClient;
  readonly spec: TearOffWindowSpec;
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
    const paperId = props.spec.paperId;
    void (async () => {
      try {
        const rec = paperId
          ? await props.client.literature.inspect(paperId)
          : (await props.client.literature.list())[0] ?? null;
        if (!alive || !rec) return;
        paper.set(rec);
        const [anns, page] = await Promise.all([
          props.client.literature.listAnnotations?.(rec.id).catch(() => []) ?? Promise.resolve([]),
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
      const saved = await props.client.literature.saveAnnotation?.(rec.id, {
        kind: "highlight", color: "yellow", page: rec.lastPage ?? 1, quote, note: quote,
      });
      if (!mounted) return;
      if (saved) annotations.update((list) => [saved, ...list]);
      highlightDraft.set("");
      props.onAnnotationsChanged?.(rec.id);
      droneToast.push({ title: isZh() ? "批注已同步至主窗口" : "Annotation synced to main window", description: rec.title, tone: "success", durationMs: 2200 });
    } catch {
      if (mounted) {
        droneToast.push({ title: isZh() ? "批注保存失败，请稍后重试" : "Failed to save annotation", tone: "error", durationMs: 2600 });
      }
    } finally {
      if (mounted) saving.set(false);
    }
  };

  return (
    <View testID={`tearoff-paper-${props.spec.id}`} style={{ ...surfaceProps("stage"), flex: 1, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>{paper()?.title || props.spec.title}</Text>
          <MetaTag>{isZh() ? `共享状态 · ${annotations().length} 条批注` : `Synced · ${annotations().length} notes`}</MetaTag>
        </View>
        <V2Button testID={`tearoff-close-${props.spec.id}`} variant="secondary" size="xs" onPress={props.onClose}>
          {isZh() ? "关闭并回流" : "Close & Re-dock"}
        </V2Button>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input
          testID={`tearoff-ann-input-${props.spec.id}`}
          value={highlightDraft()}
          placeholder={isZh() ? "添加高亮批注（即时同步主窗 @ 检索）…" : "Add highlight note (syncs immediately)…"}
          onChange={(e) => highlightDraft.set(e.value)}
          style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
        />
        <V2Button
          testID={`tearoff-ann-save-${props.spec.id}`}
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
          annotations={annotations()}
          title={paper()?.title || props.spec.title}
          kind={paper()?.previewKind ?? "pdf"}
          onClose={props.onClose}
          hideHeader={true}
          fillHeight={true}
          testID={`tearoff-webview-${props.spec.id}`}
        />
      </If>
    </View>
  );
}

function DetachedNotePane(props: {
  readonly client: DroneClient;
  readonly spec: TearOffWindowSpec;
  readonly onClose: () => void;
  readonly onNoteSaved?: (notePath: string) => void;
}) {
  const content = signal("");
  const saving = signal(false);
  const isZh = () => language() === "zh";

  let mounted = true;
  effect(() => () => { mounted = false; });

  effect(() => {
    let alive = true;
    const notePath = props.spec.notePath;
    if (notePath) {
      void props.client.knowledge.read(notePath).then((doc) => { if (alive && doc) content.set(doc.content); }).catch(() => {});
    }
    return () => { alive = false; };
  });

  const handleSave = async () => {
    const notePath = props.spec.notePath;
    if (!notePath || saving()) return;
    saving.set(true);
    try {
      await props.client.knowledge.applyPatch(notePath, content());
      if (!mounted) return;
      props.onNoteSaved?.(notePath);
      droneToast.push({ title: isZh() ? "笔记已保存并同步" : "Note saved and synced", description: notePath, tone: "success", durationMs: 2200 });
    } catch {
      if (mounted) {
        droneToast.push({ title: isZh() ? "保存笔记失败，请稍后重试" : "Failed to save note", tone: "error", durationMs: 2600 });
      }
    } finally {
      if (mounted) saving.set(false);
    }
  };

  return (
    <View testID={`tearoff-note-${props.spec.id}`} style={{ ...surfaceProps("stage"), flex: 1, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>{props.spec.title}</Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <V2Button testID={`tearoff-note-save-${props.spec.id}`} variant="primary" size="xs" disabled={saving()} onPress={() => void handleSave()}>
            {isZh() ? "保存" : "Save"}
          </V2Button>
          <V2Button testID={`tearoff-close-${props.spec.id}`} variant="secondary" size="xs" onPress={props.onClose}>
            {isZh() ? "关闭" : "Close"}
          </V2Button>
        </View>
      </View>
      <Scroll style={{ flex: 1 }}>
        <Input testID={`tearoff-note-input-${props.spec.id}`} value={content()} multiline={true} onChange={(e) => content.set(e.value)} style={{ ...fieldStyle({ density: "normal" }), minHeight: 260 }} />
      </Scroll>
    </View>
  );
}

/** Multi-`<Window>` tear-off host sharing `DroneClient` & theme signals. Guarantees 0 idle WebViews on close. */
export function TearOffWindowsHost(props: TearOffWindowsHostProps) {
  const list = () => props.windows ?? tearOffWindows();
  const handleClose = (id: string) => { if (props.onCloseWindow) props.onCloseWindow(id); else closeTearOffWindow(id); };
  const isZh = () => language() === "zh";

  const renderBody = (spec: TearOffWindowSpec) => {
    if (spec.kind === "literature") {
      return <DetachedPaperPane client={props.client} spec={spec} onClose={() => handleClose(spec.id)} onAnnotationsChanged={props.onAnnotationsChanged} />;
    }
    if (spec.kind === "knowledge") {
      return <DetachedNotePane client={props.client} spec={spec} onClose={() => handleClose(spec.id)} onNoteSaved={props.onNoteSaved} />;
    }
    return (
      <View testID={`tearoff-panel-${spec.id}`} style={{ ...surfaceProps("stage"), flex: 1, padding: 14, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <UiIcon name="external-link" size={13} color={palette().primary} strokeWidth={1.7} />
            <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>{spec.title}</Text>
          </View>
          <V2Button testID={`tearoff-close-${spec.id}`} variant="secondary" size="xs" onPress={() => handleClose(spec.id)}>
            {isZh() ? "回流主窗" : "Re-dock"}
          </V2Button>
        </View>
        <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>
          {isZh() ? "独立对照窗口与主窗共享同一 DroneClient 会话与主题状态。" : "Detached window shares the live DroneClient state and theme."}
        </Text>
      </View>
    );
  };

  return (
    <View testID={props.testID ?? "tearoff-windows-host"}>
      <Each of={list()} key={(item) => item.id}>
        {(item) => {
          if (isAvailable) {
            return (
              <Window
                id={item().id}
                open={true}
                title={item().title}
                defaultSize={{ width: 780, height: 640 }}
                defaultPosition={item().position ?? "center"}
                minSize={{ width: 420, height: 360 }}
                onOpenChange={(ev) => { if (!ev.open) handleClose(item().id); }}
              >
                {renderBody(item())}
              </Window>
            );
          }
          return (
            <View testID={`tearoff-window-${item().id}`} style={{ borderRadius: RADIUS.panel, overflow: "hidden" }}>
              {renderBody(item())}
            </View>
          );
        }}
      </Each>
    </View>
  );
}
