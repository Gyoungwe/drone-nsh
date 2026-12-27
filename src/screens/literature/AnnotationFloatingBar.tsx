import { batch, cleanup, Clipboard, effect, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureAnnotationRect,
} from "../../client";
import { language } from "../../i18n";
import { CloseButton, UiIcon, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { floatingSolid, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { overlayShadow } from "../../theme/overlay";
import { ANNOTATION_COLORS, ANNOTATION_COLOR_STYLE } from "./annotations";
import type { ReaderAnchorPoint } from "./reader-webview-annotations";
import { lt } from "./strings";

export interface PendingAnnotationDraft {
  readonly kind: "highlight" | "area" | "note";
  readonly page: number;
  readonly quote: string;
  readonly rects: readonly LiteratureAnnotationRect[];
  readonly anchor: ReaderAnchorPoint;
}

export interface AnnotationFloatingBarProps {
  readonly draft: PendingAnnotationDraft | null;
  readonly editingAnnotation: LiteratureAnnotation | null;
  readonly editingAnchor?: ReaderAnchorPoint | null;
  readonly activeColor: LiteratureAnnotationColor;
  readonly onCreateWithColor: (color: LiteratureAnnotationColor, comment?: string) => void;
  readonly onAskAi: (quote: string, page: number) => void;
  readonly onUpdateColor: (ann: LiteratureAnnotation, color: LiteratureAnnotationColor) => void;
  readonly onUpdateComment: (ann: LiteratureAnnotation, comment: string) => void;
  readonly onDelete: (annId: string) => void;
  readonly onDismiss: () => void;
}

/**
 * Zotero-style in-stage floating annotation bar & click-to-edit popover.
 * Uses solid floating surface + warm overlay shadow (DESIGN.md §2.3 Glass-Stillness).
 */
export function AnnotationFloatingBar(props: AnnotationFloatingBarProps) {
  const noteOpen = signal<boolean>(false);
  const noteDraft = signal<string>("");
  const copied = signal<boolean>(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let lastEditId: string | null = null;
  let lastDraftKey: string | null = null;
  let syncSeq = 0;

  const isZh = () => language() === "zh";

  effect(() => {
    const ann = props.editingAnnotation;
    const d = props.draft;
    const editId = ann?.id ?? null;
    const draftKey = d ? `${d.kind}:${d.page}:${d.quote}` : null;
    let nextDraft: string | undefined;
    let nextOpen: boolean | undefined;
    if (editId !== lastEditId) {
      lastEditId = editId;
      lastDraftKey = null;
      nextDraft = ann ? (ann.comment ?? ann.note ?? "") : "";
      nextOpen = Boolean(ann);
    } else if (!ann && draftKey !== lastDraftKey) {
      lastDraftKey = draftKey;
      nextDraft = "";
      nextOpen = d?.kind === "note" || d?.kind === "area";
    }
    if (!ann && !d) {
      lastEditId = null;
      lastDraftKey = null;
    }
    if (nextDraft !== undefined && nextOpen !== undefined) {
      const seq = ++syncSeq;
      const dVal = nextDraft;
      const oVal = nextOpen;
      queueMicrotask(() => {
        if (seq !== syncSeq) return;
        batch(() => {
          noteDraft.set(dVal);
          noteOpen.set(oVal);
        });
      });
    }
  });
  cleanup(() => { if (copyTimer) clearTimeout(copyTimer); });

  const handleCopyQuote = (text: string) => {
    if (!text.trim()) return;
    void Clipboard.writeText(text.trim()).catch(() => {});
    copied.set(true);
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied.set(false);
      copyTimer = undefined;
    }, 1200);
  };

  const editing = () => props.editingAnnotation;
  const draft = () => props.draft;
  const isVisible = () => Boolean(draft() || editing());
  const showCommentBox = () => editing() !== null || noteOpen() || draft()?.kind === "note" || draft()?.kind === "area";
  const currentColor = () => (editing() ? editing()!.color : props.activeColor);
  const modeLabel = () =>
    editing()
      ? lt("lit.annEditColor")
      : draft()?.kind === "area"
        ? lt("lit.annKindArea")
        : draft()?.kind === "note"
          ? lt("lit.annKindNote")
          : lt("lit.annBarHighlight");
  const activeQuote = () => (draft()?.quote || editing()?.quote || "").trim();
  const saveDisabled = () => draft()?.kind === "note" && !noteDraft().trim();
  const anchorY = () => draft()?.anchor.clientY ?? props.editingAnchor?.clientY ?? 0;
  // Auto-avoid selection or clicked highlight: dock to bottom when anchor is in upper third, else top
  const dockBottom = () => anchorY() > 0 && anchorY() < 220;

  const submitComment = () => {
    const text = noteDraft().trim();
    const currentEditing = editing();
    if (currentEditing) {
      props.onUpdateComment(currentEditing, text);
      props.onDismiss();
    } else {
      props.onCreateWithColor(props.activeColor, text || undefined);
      noteDraft.set("");
      noteOpen.set(false);
    }
  };

  return (
    <If when={isVisible()}>
      <View
        testID={editing() ? "lit-annotation-edit-popover" : "lit-annotation-floating-bar"}
        style={{
          ...floatingSolid(),
          ...overlayShadow(),
          position: "absolute",
          left: SPACE.md,
          right: SPACE.md,
          ...(dockBottom() ? { bottom: SPACE.md } : { top: SPACE.md }),
          zIndex: 25,
          borderRadius: RADIUS.overlay,
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.sm,
          gap: SPACE.sm,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.sm,
          }}
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
            <Text testID="lit-ann-bar-mode-label" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              {modeLabel()}
            </Text>

            {/* 5 Warm Alabaster Highlighter Color Dots */}
            <Each of={ANNOTATION_COLORS} key={(c) => c}>
              {(color) => (
                <Button
                  testID={editing() ? `lit-ann-edit-color-${color()}` : `lit-ann-hl-${color()}`}
                  accessibilityLabel={`${lt("lit.annBarHighlight")} ${color()}${currentColor() === color() ? " active" : ""}`}
                  focusVisibleStyle={focusRingStyle()}
                  onPress={() => {
                    const currentEditing = editing();
                    if (currentEditing) {
                      props.onUpdateColor(currentEditing, color());
                    } else {
                      props.onCreateWithColor(color(), noteDraft().trim() || undefined);
                      noteDraft.set("");
                      noteOpen.set(false);
                    }
                  }}
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: RADIUS.pill,
                    backgroundColor: ANNOTATION_COLOR_STYLE[color()].dot,
                    borderWidth: currentColor() === color() ? 2 : 1,
                    borderColor: currentColor() === color() ? palette().ink : palette().border,
                  }}
                />
              )}
            </Each>

            <View style={{ width: 1, height: 14, backgroundColor: palette().border }} />

            <If when={!editing() && draft()?.kind !== "note"}>
              <V2Button
                testID="lit-ann-note-toggle"
                variant={noteOpen() ? "secondary" : "ghost"}
                size="xs"
                onPress={() => noteOpen.set(!noteOpen())}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <UiIcon name="message-square" size={12} color={palette().ink} strokeWidth={1.7} />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
                    {lt("lit.annBarNote")}
                  </Text>
                </View>
              </V2Button>
            </If>

            <If when={Boolean(activeQuote())}>
              <V2Button
                testID="lit-ann-copy-quote"
                variant="ghost"
                size="xs"
                onPress={() => handleCopyQuote(activeQuote())}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <UiIcon
                    name={copied() ? "check" : "copy"}
                    size={12}
                    color={copied() ? palette().ok : palette().ink}
                    strokeWidth={1.7}
                  />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: copied() ? palette().ok : palette().ink }}>
                    {copied() ? lt("lit.annCopiedQuote") : lt("lit.annCopyQuote")}
                  </Text>
                </View>
              </V2Button>
            </If>

            <V2Button
              testID="lit-ann-ask-ai"
              variant="ghost"
              size="xs"
              onPress={() => {
                const d = draft();
                const e = editing();
                const q = (d?.quote || e?.quote || e?.comment || "").trim();
                const p = d?.page ?? e?.page ?? 1;
                props.onAskAi(q, p);
                props.onDismiss();
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                <UiIcon name="sparkles" size={12} color={palette().primary} strokeWidth={1.7} />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().primary }}>
                  {lt("lit.annAskAi")}
                </Text>
              </View>
            </V2Button>

            <If when={editing() !== null}>
              <V2Button
                testID="lit-ann-popover-delete"
                variant="ghost"
                size="xs"
                onPress={() => {
                  const e = editing();
                  if (e) props.onDelete(e.id);
                  props.onDismiss();
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <UiIcon name="trash-2" size={12} color={palette().destructive} strokeWidth={1.7} />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>
                    {lt("lit.annDelete")}
                  </Text>
                </View>
              </V2Button>
            </If>
          </View>

          <CloseButton
            testID="lit-ann-bar-close"
            accessibilityLabel={isZh() ? "关闭批注浮条" : "Close annotation bar"}
            onPress={() => {
              noteOpen.set(false);
              noteDraft.set("");
              props.onDismiss();
            }}
          />
        </View>

        {/* Compact comment input (for new note / area comment / editing existing annotation) */}
        <If when={showCommentBox()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <Input
              focusVisibleStyle={inputFocusStyle()}
              testID="lit-ann-note-input"
              value={noteDraft()}
              placeholder={lt("lit.annBarNotePlaceholder")}
              onChange={(e) => noteDraft.set(e.value)}
              onSubmit={submitComment}
              style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
            />
            <V2Button
              testID="lit-ann-note-save"
              variant="primary"
              size="xs"
              disabled={saveDisabled()}
              onPress={submitComment}
            >
              {lt("lit.annBarSave")}
            </V2Button>
          </View>
        </If>
      </View>
    </If>
  );
}
