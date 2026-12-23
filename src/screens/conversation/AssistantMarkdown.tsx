import { View } from "nsh";
import type { DroneClient } from "../../client";
import { createEditorialMarkdownStyles, palette, RADIUS } from "../../theme";
import {
  INLINE_ENTITY_EXTENSIONS,
  type InlineEntityRef,
  renderInlineEntityCustomNode,
} from "./InlineEntityChips";
import { MarkdownBody } from "./MarkdownBody";

export interface AssistantMarkdownProps {
  readonly markdown: string;
  readonly streaming: boolean;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly onOpenEntity?: (entity: InlineEntityRef, resolvedPath?: string) => void;
  readonly onOpenLink?: (url: string) => void;
}

/**
 * Thin shell wiring editorial styles, inline entity chips, code-block actions,
 * and streaming caret into the shared `MarkdownBody` (sole `TextView` owner).
 */
export function AssistantMarkdown(props: AssistantMarkdownProps) {
  return (
    <MarkdownBody
      markdown={props.markdown}
      streaming={props.streaming}
      selectable={true}
      options={{
        math: true,
        alerts: true,
        links: true,
        streaming: props.streaming,
      }}
      extensions={INLINE_ENTITY_EXTENSIONS}
      renderCustom={(node) =>
        renderInlineEntityCustomNode(node, {
          client: props.client,
          cwd: props.cwd,
          onOpenEntity: props.onOpenEntity,
        })
      }
      codeBlockActions={[{ id: "copy" }]}
      streamingCaret={
        props.streaming ? (
          <View
            style={{
              width: 2,
              height: 14,
              backgroundColor: palette().stream.mid,
              borderRadius: RADIUS.none,
            }}
          />
        ) : undefined
      }
      onLinkPress={(e) => props.onOpenLink?.(e.url)}
      styles={createEditorialMarkdownStyles(palette())}
    />
  );
}
