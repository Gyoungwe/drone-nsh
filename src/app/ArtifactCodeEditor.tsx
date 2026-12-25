import { effect, keymap, signal, Text, untracked, View } from "nsh";
import {
  Editor,
  Input,
  type EditorBlock,
  type EditorDecoration,
  type EditorRef,
  type EditorSearchResult,
} from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor } from "../client";
import { language } from "../i18n";
import { fieldStyle, MetaTag, StatusChip, V2Button } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { droneFontSize, palette, RADIUS, TYPOGRAPHY } from "../theme";
import { sanitizeAnchorText } from "./artifact-preview-actions";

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
  readonly activeCommentLine?: number | null;
  readonly onSaveComment?: (input: { readonly anchor: ArtifactCommentAnchor; readonly body: string; readonly id?: string }) => Promise<void> | void;
  readonly onResolveComment?: (id: string, resolved: boolean) => Promise<void> | void;
  readonly onDeleteComment?: (id: string) => Promise<void> | void;
  readonly onStageComment?: (comment: ArtifactComment) => void;
  readonly onCodeContextMenu?: (info: { readonly line1: number; readonly pagePosition: { readonly x: number; readonly y: number }; readonly copySelection: () => void }) => void;
  readonly testID?: string;
}

/**
 * Native `<Editor>` wrapper for scripts & source code (`.R`, `.py`, `.sh`, `.nf`, `.smk`, `.ts`, `.wdl`, `.cwl`, ...).
 * Provides syntax highlighting, line numbers, folding, find & replace, `droneFontSize()` scaling,
 * dirty status tracking, and `Cmd+S` save.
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
  const openCommentLine = signal<number | null>(null);
  const inlineCommentBody = signal("");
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
      openCommentLine.set(null);
      inlineCommentBody.set("");
      return;
    }
    // Same file updated externally (e.g. parent echoing saved content): preserve unsaved mid-save edits.
    untracked(() => {
      if (draft() === savedSnapshot()) {
        draft.set(next);
      }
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
      ...(props.embedded || !props.onSave
        ? {}
        : { "mod+s": () => { void handleSave(); } }),
    });
  });

  const maxLine0 = () => Math.max(0, draft().split("\n").length - 1);

  effect(() => {
    const line1 = props.activeCommentLine;
    if (typeof line1 === "number" && line1 > 0) {
      openCommentLine.set(Math.min(maxLine0(), line1 - 1));
    }
  });

  const activeComments = () => (props.comments ?? []).filter((c) => c.status !== "outdated");

  const commentsByLine0 = (): Map<number, ArtifactComment[]> => {
    const map = new Map<number, ArtifactComment[]>();
    const limit = maxLine0();
    for (const c of activeComments()) {
      const line1 = c.anchor.startLine ?? 1;
      const line0 = Math.min(limit, Math.max(0, line1 - 1));
      const list = map.get(line0) ?? [];
      list.push(c);
      map.set(line0, list);
    }
    return map;
  };

  const commentDecorations = (): EditorDecoration[] => {
    const p = palette();
    return [...commentsByLine0()].map(([line0, list]) => ({
      range: { start: { line: line0, column: 0 }, end: { line: line0, column: 0 } },
      gutter: { placement: "lines", style: { backgroundColor: p.primary, borderRadius: RADIUS.swatch } },
      lineStyle: { backgroundColor: p.infoSurface },
      label: list.length > 1 ? ` 💬 ${list.length}` : " 💬",
      labelStyle: { backgroundColor: p.infoSurface, borderRadius: RADIUS.tag, paddingHorizontal: 4 },
    }));
  };

  const commentBlocks = (): EditorBlock[] => {
    const byLine = commentsByLine0();
    const targetLines = new Set<number>();
    const open = openCommentLine();
    if (open !== null) targetLines.add(open);
    for (const [line0, list] of byLine) {
      if (list.some((c) => c.status === "draft")) targetLines.add(line0);
    }
    return [...targetLines].sort((a, b) => a - b).map((line0) => {
      const count = byLine.get(line0)?.length ?? 0;
      const hasForm = open === line0 && Boolean(props.onSaveComment);
      return { id: `comment-line-${line0}`, line: line0, placement: "below", height: count * 76 + (hasForm ? 104 : 0) + 18 };
    });
  };

  const handleSaveInlineComment = async (line0: number) => {
    const text = inlineCommentBody().trim();
    if (!text || !props.onSaveComment) return;
    const lineText = sanitizeAnchorText(draft().split("\n")[line0]);
    try {
      saveError.set(null);
      await props.onSaveComment({ anchor: { kind: "lines", startLine: line0 + 1, endLine: line0 + 1, exact: lineText }, body: text });
      inlineCommentBody.set("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? (isZh() ? "保存批注失败" : "Failed to save comment"));
      saveError.set(msg);
      droneToast.push({ title: isZh() ? "保存批注失败" : "Failed to save comment", description: msg, tone: "error", kind: "error" });
    }
  };

  const renderCommentBlock = (block: EditorBlock) => {
    const line0 = block.line;
    const line1 = line0 + 1;
    const list = commentsByLine0().get(line0) ?? [];
    const showComposer = openCommentLine() === line0 && Boolean(props.onSaveComment);
    return (
      <View testID={`editor-inline-comment-block-${line1}`} style={{ marginHorizontal: 8, marginVertical: 4, padding: 8, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().surface, gap: 6 }}>
        <Each of={list} key={(item) => item.id}>
          {(item) => {
            const isResolved = () => item().status === "resolved";
            return (
              <View testID={`editor-inline-comment-${item().id}`} style={{ gap: 4, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <MetaTag>{`L${line1}`}</MetaTag>
                    <If when={Boolean(item().reanchored)}><MetaTag tone="accent">{isZh() ? "已自动跟进" : "Re-anchored"}</MetaTag></If>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                    <If when={Boolean(props.onStageComment)}><V2Button testID={`editor-inline-stage-${item().id}`} variant="ghost" size="xs" onPress={() => props.onStageComment?.(item())}>{isZh() ? "引用" : "Quote"}</V2Button></If>
                    <If when={Boolean(props.onResolveComment)}><V2Button testID={`editor-inline-resolve-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onResolveComment?.(item().id, !isResolved())}>{isResolved() ? (isZh() ? "重开" : "Reopen") : (isZh() ? "解决" : "Resolve")}</V2Button></If>
                    <If when={Boolean(props.onDeleteComment)}><V2Button testID={`editor-inline-delete-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onDeleteComment?.(item().id)}>{isZh() ? "删" : "Del"}</V2Button></If>
                  </View>
                </View>
                <Text style={{ fontSize: 12, color: isResolved() ? palette().inkSubtle : palette().ink, lineHeight: 17 }}>{item().body}</Text>
              </View>
            );
          }}
        </Each>
        <If when={showComposer}>
          <View testID={`editor-inline-composer-${line1}`} style={{ gap: 4 }}>
            <Input testID={`editor-inline-comment-input-${line1}`} value={inlineCommentBody()} placeholder={isZh() ? `在第 ${line1} 行添加批注…` : `Comment on line ${line1}…`} onChange={(e) => inlineCommentBody.set(e.value)} onSubmit={() => void handleSaveInlineComment(line0)} style={{ ...fieldStyle({ density: "compact" }), width: "100%" }} />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 4 }}>
              <V2Button testID={`editor-inline-cancel-${line1}`} variant="ghost" size="xs" onPress={() => { openCommentLine.set(null); inlineCommentBody.set(""); }}>{isZh() ? "取消" : "Cancel"}</V2Button>
              <V2Button testID={`editor-inline-save-${line1}`} variant="primary" size="xs" disabled={!inlineCommentBody().trim()} onPress={() => void handleSaveInlineComment(line0)}>{isZh() ? "添加批注" : "Add"}</V2Button>
            </View>
          </View>
        </If>
      </View>
    );
  };

  const fontSize = () => Math.max(10, Math.round(Math.max(11, droneFontSize() - 1) * (props.fontScale ?? 1)));
  const lineHeight = () => Math.round(fontSize() * 1.52);

  return (
    <View testID={props.testID ?? "artifact-code-editor"} style={{ width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().stageCard, overflow: "hidden", height: props.height ?? 380 }}>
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
          <Input testID="artifact-code-find-input" value={findQuery()} placeholder={isZh() ? "查找…" : "Find…"} onChange={(e) => findQuery.set(e.value)} onSubmit={() => editorRef?.run("findNext")} style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 110 }} />
          <If when={!props.readOnly}>
            <Input testID="artifact-code-replace-input" value={replaceText()} placeholder={isZh() ? "替换为…" : "Replace…"} onChange={(e) => replaceText.set(e.value)} style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 110 }} />
          </If>
          <If when={Boolean(findQuery()) && searchResult() !== null}>
            <Text style={{ fontSize: 11, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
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
          <Text testID="artifact-code-save-error" style={{ fontSize: 11, color: palette().destructive }}>{saveError() ?? ""}</Text>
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
        blocks={commentBlocks()}
        renderBlock={renderCommentBlock}
        onLineNumberPress={props.onSaveComment ? (e) => { openCommentLine.set(openCommentLine() === e.line ? null : e.line); inlineCommentBody.set(""); } : undefined}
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
  );
}
