import { computed, View } from "nsh";
import { TextView, type TextViewProps } from "nsh/base";
import { createEditorialMarkdownStyles, palette } from "../../theme";
import { splitTables, type TableSource } from "./table-source";
import { WideTable } from "./WideTable";

export interface MarkdownBodyProps extends TextViewProps {
  markdown: string;
  streaming?: boolean;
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
          return (
            <If
              when={block().kind === "table"}
              else={
                <TextView
                  markdown={block().rawMarkdown}
                  selectable={props.selectable ?? true}
                  options={{
                    math: true,
                    links: true,
                    alerts: true,
                    ...props.options,
                    streaming: isTail() && streaming(),
                  }}
                  extensions={props.extensions}
                  classes={props.classes}
                  styles={props.styles ?? createEditorialMarkdownStyles(palette())}
                  searchMatches={props.searchMatches}
                  currentSearchMatch={props.currentSearchMatch}
                  links={props.links}
                  contextMenu={props.contextMenu}
                  codeBlockScrollbar={props.codeBlockScrollbar}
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
