import { computed, View } from "nsh";
import { TextView, type MarkdownOptions, type TextViewBlock, type TextViewDocument, type TextViewProps } from "nsh/base";
import { createEditorialMarkdownStyles, palette } from "../../theme";
import { splitTables, type TableSource } from "./table-source";
import { WideTable } from "./WideTable";

export interface MarkdownBodyProps extends TextViewProps {
  markdown: string;
  streaming?: boolean;
  /** Wrap all code blocks (including multi-line) instead of horizontal scrolling (ideal for compact 390px mobile viewports). */
  wrapAllCodeBlocks?: boolean;
}

const SINGLE_LINE_WRAP_THRESHOLD = 40;

function wrapCodeBlockTree(blocks: readonly TextViewBlock[], wrapAll = false): TextViewBlock[] {
  let changed = false;
  const next = blocks.map((block): TextViewBlock => {
    if (block.type === "codeBlock") {
      const code = block.code ?? "";
      if (
        block.wrap === undefined &&
        (wrapAll || (!code.includes("\n") && code.trim().length >= SINGLE_LINE_WRAP_THRESHOLD))
      ) {
        changed = true;
        return { ...block, wrap: true };
      }
      return block;
    }
    if (block.type === "blockquote" || block.type === "details") {
      const children = wrapCodeBlockTree(block.children, wrapAll);
      if (children !== block.children) {
        changed = true;
        return { ...block, children };
      }
      return block;
    }
    if (block.type === "list") {
      let listChanged = false;
      const items = block.items.map((item) => {
        const children = wrapCodeBlockTree(item.children, wrapAll);
        if (children !== item.children) {
          listChanged = true;
          return { ...item, children };
        }
        return item;
      });
      if (listChanged) {
        changed = true;
        return { ...block, items };
      }
      return block;
    }
    return block;
  });
  return changed ? next : (blocks as TextViewBlock[]);
}

/** Enable natural wrapping for long single-line code blocks (or all code blocks when `wrapAll` is true). */
export function wrapLongSingleLineCodeBlocks(doc: TextViewDocument, wrapAll = false): TextViewDocument {
  const blocks = wrapCodeBlockTree(doc.blocks, wrapAll);
  return blocks === doc.blocks ? doc : { ...doc, blocks };
}

function parseWrappedDocument(
  rawMarkdown: string,
  options: MarkdownOptions,
  extensions: TextViewProps["extensions"],
  wrapAll = false,
): TextViewDocument | null {
  if (!rawMarkdown.includes("```") && !rawMarkdown.includes("~~~")) return null;
  if (typeof TextView.parse !== "function") return null;
  try {
    const parsed = TextView.parse(rawMarkdown, options, extensions ?? null);
    const wrapped = wrapLongSingleLineCodeBlocks(parsed, wrapAll);
    return wrapped === parsed ? null : wrapped;
  } catch {
    return null;
  }
}

/**
 * Unified Markdown body renderer for assistant & sub-agent messages.
 * Splits top-level GFM tables into interactive `WideTable` cards while keeping
 * surrounding prose, math, code blocks, alerts, footnotes, and entity chips
 * on native `nsh/base` `TextView`.
 */
export function MarkdownBody(props: MarkdownBodyProps) {
  const streaming = () => props.streaming ?? props.options?.streaming ?? false;
  const blocks = computed(() => splitTables(props.markdown, streaming()));

  return (
    <View style={{ minWidth: 0, alignSelf: "stretch" }}>
      <If when={blocks().length === 0 && streaming() && Boolean(props.streamingCaret)}>
        {props.streamingCaret}
      </If>
      <Each of={blocks()} key={(block) => block.key}>
        {(block, index) => {
          const isTail = () => index() === blocks().length - 1;
          const mdOptions = (): MarkdownOptions => ({
            math: true,
            links: true,
            alerts: true,
            ...props.options,
            streaming: isTail() && streaming(),
          });
          const wrappedDoc = computed(() =>
            block().kind === "table"
              ? null
              : parseWrappedDocument(block().rawMarkdown, mdOptions(), props.extensions, Boolean(props.wrapAllCodeBlocks)),
          );
          return (
            <If
              when={block().kind === "table"}
              else={
                <TextView
                  markdown={wrappedDoc() ? undefined : block().rawMarkdown}
                  document={wrappedDoc() ?? undefined}
                  selectable={props.selectable ?? true}
                  options={mdOptions()}
                  extensions={props.extensions}
                  classes={props.classes}
                  styles={props.styles ?? createEditorialMarkdownStyles(palette())}
                  searchMatches={props.searchMatches}
                  currentSearchMatch={props.currentSearchMatch}
                  links={props.links}
                  contextMenu={props.contextMenu}
                  codeBlockScrollbar={props.codeBlockScrollbar ?? true}
                  codeBlockLanguageLabel={props.codeBlockLanguageLabel}
                  tableScrollbar={props.tableScrollbar}
                  streamingCaret={isTail() ? props.streamingCaret : undefined}
                  renderCustom={props.renderCustom}
                  renderCodeBlock={props.renderCodeBlock}
                  renderCodeBlockAction={props.renderCodeBlockAction}
                  codeBlockActions={props.codeBlockActions ?? [{ id: "copy" }]}
                  renderMath={props.renderMath}
                  renderImage={props.renderImage}
                  onLinkPress={props.onLinkPress}
                  onImagePress={props.onImagePress}
                  onTaskPress={props.onTaskPress}
                  onCodeBlockAction={props.onCodeBlockAction}
                  onSelectionChange={props.onSelectionChange}
                  onContextMenuSelect={props.onContextMenuSelect}
                />
              }
            >
              <WideTable table={block() as TableSource} body={props} />
            </If>
          );
        }}
      </Each>
    </View>
  );
}
