import { effect, keymap, signal, Text, untracked, View } from "nsh";
import {
  Editor,
  Input,
  type EditorDecoration,
  type EditorRef,
  type EditorSearchResult,
} from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor } from "../client";
import { language } from "../i18n";
import { fieldStyle, inputFocusStyle, MetaTag, StatusChip, V2Button } from "../primitives";
import { droneFontSize, palette, RADIUS, TYPOGRAPHY } from "../theme";
import { ArtifactCommentSelectionBar, type MarkdownSelectionDraft } from "./ArtifactCommentPopover";
import { ArtifactMarginCommentGutter, type MarginCommentCluster } from "./ArtifactMarginCommentGutter";
import { extractCodeSelection, sanitizeAnchorText } from "./artifact-preview-actions";

export interface CodeEditorLanguageInfo {
  readonly isCode: boolean;
  readonly language: string;
  readonly label: string;
}

const CODE_LANG_MAP: Readonly<Record<string, { language: string; label: string }>> = {
  r: { language: "r", label: "R" },
  py: { language: "python", label: "Python" },
  sh: { language: "bash", label: "Shell" },
  bash: { language: "bash", label: "Bash" },
  zsh: { language: "bash", label: "Zsh" },
  nf: { language: "groovy", label: "Nextflow" },
  smk: { language: "python", label: "Snakemake" },
  ts: { language: "typescript", label: "TypeScript" },
  tsx: { language: "tsx", label: "TSX" },
  js: { language: "javascript", label: "JavaScript" },
  jsx: { language: "jsx", label: "JSX" },
  mjs: { language: "javascript", label: "JavaScript" },
  cjs: { language: "javascript", label: "JavaScript" },
  json: { language: "json", label: "JSON" },
  jsonl: { language: "json", label: "JSONL" },
  ipynb: { language: "json", label: "Jupyter Notebook" },
  yaml: { language: "yaml", label: "YAML" },
  yml: { language: "yaml", label: "YAML" },
  toml: { language: "toml", label: "TOML" },
  sql: { language: "sql", label: "SQL" },
  wdl: { language: "wdl", label: "WDL" },
  cwl: { language: "yaml", label: "CWL" },
  css: { language: "css", label: "CSS" },
  rs: { language: "rust", label: "Rust" },
  go: { language: "go", label: "Go" },
  xml: { language: "xml", label: "XML" },
  jats: { language: "xml", label: "JATS XML" },
  csl: { language: "xml", label: "CSL" },
  tex: { language: "latex", label: "LaTeX" },
  latex: { language: "latex", label: "LaTeX" },
  bib: { language: "bibtex", label: "BibTeX" },
  bibtex: { language: "bibtex", label: "BibTeX" },
  dockerfile: { language: "dockerfile", label: "Dockerfile" },
};

/** Detects whether a path/filename should open in the native `<Editor>` and maps its language. */
export function detectCodeEditorLanguage(pathOrTitle: string): CodeEditorLanguageInfo {
  const clean = pathOrTitle.trim().split(/[?#]/, 1)[0] ?? "";
  const base = clean.slice(Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\")) + 1);
  const lower = base.toLowerCase();
  if (lower === "dockerfile") return { isCode: true, language: "dockerfile", label: "Dockerfile" };
  if (lower === "snakefile") return { isCode: true, language: "python", label: "Snakemake" };
  const dot = lower.lastIndexOf(".");
  if (dot > 0 && dot < lower.length - 1) {
    const ext = lower.slice(dot + 1);
    const hit = CODE_LANG_MAP[ext];
    if (hit) return { isCode: true, ...hit };
  }
  return { isCode: false, language: "text", label: "Text" };
}

export interface ArtifactCodeEditorProps {
  readonly path: string;
  readonly content: string;
  readonly language?: string;
  readonly readOnly?: boolean;
  readonly height?: number;
  readonly fontScale?: number;
  readonly active?: boolean;
  /** When true, parent owns draft/save chrome (e.g. KnowledgeEditor). */
  readonly embedded?: boolean;
  readonly onChange?: (next: string) => void;
  readonly onSave?: (next: string) => Promise<void> | void;
  readonly comments?: readonly ArtifactComment[];
  readonly selection?: MarkdownSelectionDraft | null;
  readonly activeCommentId?: string | null;
  readonly activeCommentLine?: number | null;
  readonly hasPendingDraft?: boolean;
  readonly pendingTopY?: number;
  readonly onRequestNewAnchor?: (anchor: ArtifactCommentAnchor, topY?: number) => void;
  readonly onSelectCommentCluster?: (cluster: MarginCommentCluster) => void;
  readonly onQuoteSelection?: (selection: MarkdownSelectionDraft) => void;
  readonly onSelectionChange?: (selection: MarkdownSelectionDraft | null) => void;
  readonly onSaveComment?: (input: { readonly anchor: ArtifactCommentAnchor; readonly body: string; readonly id?: string }) => Promise<void> | void;
  readonly onResolveComment?: (id: string, resolved: boolean) => Promise<void> | void;
  readonly onDeleteComment?: (id: string) => Promise<void> | void;
  readonly onStageComment?: (comment: ArtifactComment) => void;
  readonly onCodeContextMenu?: (info: { readonly line1: number; readonly pagePosition: { readonly x: number; readonly y: number }; readonly copySelection: () => void }) => void;
  readonly testID?: string;
}

/**
 * Native `<Editor>` wrapper for scripts & source code (`.R`, `.py`, `.sh`, `.nf`, `.smk`, `.ts`, `.wdl`, `.cwl`, ...).
 * Provides syntax highlighting, line numbers, folding, find & replace, floating dual-button selection bar
 * (`评论 C` | `引用 ⌘L`), soft commented-line highlights, and right-margin circular comment bubble gutter.
 */
export function ArtifactCodeEditor(props: ArtifactCodeEditorProps) {
  const isZh = () => language() === "zh";
  const detected = () => detectCodeEditorLanguage(props.path);
  const editorLang = () => props.language || detected().language;

  const draft = signal(props.content);
  const savedSnapshot = signal(props.content);
  const saving = signal(false);
  const saveError = signal<string | null>(null);
  const savedFlash = signal(false);
  const showFind = signal(false);
  const findQuery = signal("");
  const replaceText = signal("");
  const searchResult = signal<EditorSearchResult | null>(null);
  const codeSelection = signal<MarkdownSelectionDraft | null>(null);
  let editorRef: EditorRef | undefined;
  let lastPath = props.path;
  let fileGen = 0;
  let mounted = true;
  let savedFlashTimer: ReturnType<typeof setTimeout> | null = null;

  const clearSavedFlashTimer = () => {
    if (savedFlashTimer !== null) {
      clearTimeout(savedFlashTimer);
      savedFlashTimer = null;
    }
  };

  effect(() => () => {
    mounted = false;
    clearSavedFlashTimer();
  });

  effect(() => {
    const currentPath = props.path;
    const next = props.content;
    const pathChanged = currentPath !== lastPath;
    if (pathChanged) {
      lastPath = currentPath;
      fileGen += 1;
      clearSavedFlashTimer();
    }
    if (props.embedded) {
      untracked(() => {
        if (draft() !== next) draft.set(next);
      });
      return;
    }
    if (pathChanged) {
      draft.set(next);
      savedSnapshot.set(next);
      saving.set(false);
      saveError.set(null);
      savedFlash.set(false);
      codeSelection.set(null);
      return;
    }
    untracked(() => {
      if (draft() === savedSnapshot()) draft.set(next);
      savedSnapshot.set(next);
    });
  });

  const isDirty = () => !props.embedded && draft() !== savedSnapshot();

  const handleSave = async () => {
    if (props.readOnly || saving() || !props.onSave) return;
    if (!props.embedded && !isDirty()) return;
    const saveGen = fileGen;
    const value = draft();
    saving.set(true);
    saveError.set(null);
    try {
      await props.onSave(value);
      if (!mounted || saveGen !== fileGen) return;
      savedSnapshot.set(value);
      savedFlash.set(true);
      clearSavedFlashTimer();
      savedFlashTimer = setTimeout(() => {
        savedFlashTimer = null;
        if (mounted && saveGen === fileGen) savedFlash.set(false);
      }, 1600);
    } catch (err) {
      if (!mounted || saveGen !== fileGen) return;
      saveError.set(err instanceof Error ? err.message : String(err ?? (isZh() ? "保存失败" : "Save failed")));
    } finally {
      if (mounted && saveGen === fileGen) saving.set(false);
    }
  };

  effect(() => {
    if (props.active === false) return;
    return keymap.bind({
      "mod+f": () => showFind.set(true),
      ...(props.embedded || !props.onSave ? {} : { "mod+s": () => { void handleSave(); } }),
    });
  });

  const totalLines = () => Math.max(1, draft().split("\n").length);
  const maxLine0 = () => Math.max(0, totalLines() - 1);
  const activeComments = () => (props.comments ?? []).filter((c) => c.status !== "outdated" && !c.archivedHistory);

  const commentDecorations = (): EditorDecoration[] => {
    const p = palette();
    const limit = maxLine0();
    const seen = new Set<number>();
    const out: EditorDecoration[] = [];
    for (const c of activeComments()) {
      const line0 = Math.min(limit, Math.max(0, (c.anchor.startLine ?? 1) - 1));
      if (seen.has(line0)) continue;
      seen.add(line0);
      out.push({
        range: { start: { line: line0, column: 0 }, end: { line: line0, column: 0 } },
        gutter: { placement: "lines", style: { backgroundColor: p.primary, borderRadius: RADIUS.swatch } },
        lineStyle: { backgroundColor: p.infoSurface },
      });
    }
    return out;
  };

  const editorHeight = () => props.height ?? 380;
  const estimateLineY = (line1: number) =>
    Math.round(12 + ((Math.max(1, line1) - 1) / Math.max(1, totalLines())) * Math.max(80, editorHeight() - 80));

  const requestLineComment = (line1: number, endLine1 = line1, exactOverride?: string) => {
    const lines = draft().split("\n");
    const lineText = sanitizeAnchorText(exactOverride ?? lines[Math.max(0, Math.min(lines.length - 1, line1 - 1))]);
    props.onRequestNewAnchor?.(
      { kind: "lines", startLine: line1, endLine: endLine1, exact: lineText },
      estimateLineY(line1),
    );
  };

  const fontSize = () => Math.max(11, Math.round(Math.max(11, droneFontSize() - 1) * (props.fontScale ?? 1)));
  const lineHeight = () => Math.round(fontSize() * 1.52);

  const activeSelection = () => (props.selection !== undefined ? props.selection : codeSelection());
  const supportsSelectionActions = () => Boolean(props.onRequestNewAnchor || props.onQuoteSelection);

  return (
    <View testID={props.testID ?? "artifact-code-editor"} style={{ width: "100%", flexDirection: "row", alignItems: "stretch", gap: 4, position: "relative" }}>
      <View style={{ flex: 1, minWidth: 0, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().stageCard, overflow: "hidden", height: editorHeight() }}>
        <View testID="artifact-code-editor-toolbar" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <MetaTag testID="artifact-code-lang-badge">{detected().label}</MetaTag>
            <If when={!props.embedded && isDirty()}>
              <StatusChip tone="warn" testID="artifact-code-dirty-chip">{isZh() ? "未保存" : "Unsaved"}</StatusChip>
            </If>
            <If when={!props.embedded && savedFlash()}>
              <StatusChip tone="ok" testID="artifact-code-saved-chip">{isZh() ? "已保存" : "Saved"}</StatusChip>
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <V2Button testID="artifact-code-find-toggle" variant={showFind() ? "secondary" : "ghost"} size="xs" onPress={() => showFind.set(!showFind())}>
              {isZh() ? "查找替换" : "Find"}
            </V2Button>
            <If when={!props.embedded && Boolean(props.onSave) && !props.readOnly}>
              <V2Button testID="artifact-code-save-btn" variant="primary" size="xs" busy={saving()} disabled={!isDirty() || saving()} onPress={() => void handleSave()}>
                {isZh() ? "保存 ⌘S" : "Save ⌘S"}
              </V2Button>
            </If>
          </View>
        </View>

        <If when={showFind()}>
          <View testID="artifact-code-find-bar" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle }}>
            <Input focusVisibleStyle={inputFocusStyle()} testID="artifact-code-find-input" value={findQuery()} placeholder={isZh() ? "查找…" : "Find…"} onChange={(e) => findQuery.set(e.value)} onSubmit={() => editorRef?.run("findNext")} style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 110 }} />
            <If when={!props.readOnly}>
              <Input focusVisibleStyle={inputFocusStyle()} testID="artifact-code-replace-input" value={replaceText()} placeholder={isZh() ? "替换为…" : "Replace…"} onChange={(e) => replaceText.set(e.value)} style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 110 }} />
            </If>
            <If when={Boolean(findQuery()) && searchResult() !== null}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${(searchResult()?.current ?? -1) + 1}/${searchResult()?.count ?? 0}`}
              </Text>
            </If>
            <V2Button testID="artifact-code-find-prev" variant="ghost" size="xs" onPress={() => editorRef?.run("findPrevious")}>↑</V2Button>
            <V2Button testID="artifact-code-find-next" variant="ghost" size="xs" onPress={() => editorRef?.run("findNext")}>↓</V2Button>
            <If when={!props.readOnly}>
              <V2Button testID="artifact-code-replace-all" variant="secondary" size="xs" onPress={() => void editorRef?.replaceAll(replaceText())}>{isZh() ? "全部替换" : "Replace All"}</V2Button>
            </If>
          </View>
        </If>

        <If when={saveError() !== null}>
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, backgroundColor: palette().destructiveSurface }}>
            <Text testID="artifact-code-save-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>{saveError() ?? ""}</Text>
          </View>
        </If>

        <Editor
          ref={(r) => { editorRef = r; }}
          testID="artifact-code-native-editor"
          value={draft()}
          language={editorLang()}
          readOnly={Boolean(props.readOnly)}
          lineNumbers={true} folding={true} autoClose={true} autoIndent={true} activeLine={true} indentGuides={true}
          fontSize={fontSize()} lineHeight={lineHeight()}
          decorations={commentDecorations()}
          onSelectionChange={(e) => {
            const sel = extractCodeSelection(draft(), e.selections);
            const next: MarkdownSelectionDraft | null = sel
              ? { text: sel.text, startLine: sel.startLine, endLine: sel.endLine, bounds: { x: 0, y: estimateLineY(sel.startLine), width: 120, height: lineHeight() } }
              : null;
            codeSelection.set(next);
            props.onSelectionChange?.(next);
          }}
          onLineNumberPress={props.onRequestNewAnchor ? (e) => requestLineComment(e.line + 1) : undefined}
          onContextMenu={props.onCodeContextMenu ? (e) => {
            props.onCodeContextMenu?.({
              line1: Math.max(1, (e.position?.line ?? 0) + 1),
              pagePosition: { x: e.x, y: e.y },
              copySelection: () => { editorRef?.run("copy"); },
            });
          } : undefined}
          search={findQuery() ? { query: findQuery() } : null}
          onSearchChange={(e) => searchResult.set(e.result)}
          onFindWithSelection={(e) => { showFind.set(true); findQuery.set(e.query); }}
          onChange={(e) => { draft.set(e.value); props.onChange?.(e.value); }}
          styles={{
            gutter: { backgroundColor: palette().surface, color: palette().inkSubtle },
            lineNumber: { color: palette().inkSubtle },
            activeLineNumber: { color: palette().ink },
            activeLine: { backgroundColor: palette().surfaceSubtle },
            content: { backgroundColor: palette().stageCard, color: palette().ink },
          }}
          style={{ flex: 1, width: "100%", minHeight: 160 }}
        />
      </View>

      <ArtifactMarginCommentGutter
        comments={props.comments ?? []}
        activeCommentId={props.activeCommentId}
        plainText={draft()}
        totalLines={totalLines()}
        containerHeight={editorHeight()}
        hasPendingDraft={props.hasPendingDraft}
        pendingTopY={props.pendingTopY}
        onSelectCluster={(cluster) => props.onSelectCommentCluster?.(cluster)}
      />

      <ArtifactCommentSelectionBar
        selection={supportsSelectionActions() ? activeSelection() : null}
        containerHeight={editorHeight()}
        rightOffset={activeComments().length > 0 || props.hasPendingDraft ? 42 : 14}
        onAddComment={(sel) => {
          requestLineComment(sel.startLine ?? 1, sel.endLine ?? sel.startLine ?? 1, sel.text);
          codeSelection.set(null);
          props.onSelectionChange?.(null);
        }}
        onQuoteSelection={(sel) => {
          props.onQuoteSelection?.(sel);
          codeSelection.set(null);
          props.onSelectionChange?.(null);
        }}
        onDismiss={() => {
          codeSelection.set(null);
          props.onSelectionChange?.(null);
        }}
      />
    </View>
  );
}
