import { Scroll, Text, View } from "nsh";
import type { KnowledgeDocument } from "../../client";
import { language } from "../../i18n";
import { MetaTag, PopoverCard, PressableRow, V2Button } from "../../primitives";
import { formatClock } from "../../text";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import type { NoteContext } from "./notes";
import { kt } from "./strings";

export interface KnowledgeOutlinePopoverProps {
  readonly open: boolean;
  readonly onOpenChange: (next: boolean) => void;
  readonly document: KnowledgeDocument | null;
  readonly noteContext?: NoteContext | null;
  readonly docStats: { readonly lines: number; readonly chars: number };
}

export function formatKnowledgeUpdatedAt(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${formatClock(ts)}`;
}

export function KnowledgeOutlinePopover(props: KnowledgeOutlinePopoverProps) {
  const isZh = () => language() === "zh";
  const outlineItems = () => props.noteContext?.outline ?? [];
  const backlinkItems = () => props.noteContext?.backlinks ?? [];
  const relatedItems = () => props.noteContext?.related ?? [];
  const relationCount = () => outlineItems().length + backlinkItems().length + relatedItems().length;

  return (
    <PopoverCard
      open={props.open}
      onOpenChange={props.onOpenChange}
      placement="bottom"
      testID="knowledge-outline-popover"
      trigger={
        <V2Button
          testID="knowledge-outline-popover-btn"
          variant={props.open ? "secondary" : "ghost"}
          size="xs"
        >
          {relationCount() > 0
            ? `${kt("kb.outlineAndRelations")} (${relationCount()})`
            : kt("kb.outlineAndRelations")}
        </V2Button>
      }
    >
      <View style={{ width: 252, maxHeight: 360, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
            {kt("kb.outlineAndRelations")}
          </Text>
          <V2Button
            testID="knowledge-outline-popover-close"
            variant="ghost"
            size="xs"
            onPress={() => props.onOpenChange(false)}
          >
            {isZh() ? "关闭" : "Close"}
          </V2Button>
        </View>

        <Scroll style={{ maxHeight: 310 }} contentStyle={{ gap: 10 }}>
          <If when={outlineItems().length > 0}>
            <View testID="knowledge-popover-outline" style={{ gap: 4 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                {kt("kb.outlineSection")}
              </Text>
              <Each of={outlineItems()} key={(_, i) => i}>
                {(item, idx) => (
                  <PressableRow
                    testID={`knowledge-popover-outline-${idx()}`}
                    radius={RADIUS.control}
                    onPress={() => {
                      props.onOpenChange(false);
                      item().jump();
                    }}
                    style={{
                      paddingVertical: 4,
                      paddingHorizontal: 6,
                      paddingLeft: 6 + Math.max(0, item().depth - 1) * 10,
                    }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {item().title}
                    </Text>
                  </PressableRow>
                )}
              </Each>
            </View>
          </If>

          <If when={backlinkItems().length > 0}>
            <View
              testID="knowledge-popover-backlinks"
              style={{
                gap: 4,
                paddingTop: outlineItems().length > 0 ? 8 : 0,
                borderTopWidth: outlineItems().length > 0 ? 1 : 0,
                borderTopColor: palette().border,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                {kt("kb.backlinksSection")}
              </Text>
              <Each of={backlinkItems()} key={(n) => n.path}>
                {(note, idx) => (
                  <PressableRow
                    testID={`knowledge-popover-backlink-${idx()}`}
                    radius={RADIUS.control}
                    onPress={() => {
                      props.onOpenChange(false);
                      props.noteContext?.open(note().path);
                    }}
                    style={{ paddingVertical: 4, paddingHorizontal: 6 }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {`← ${note().title}`}
                    </Text>
                  </PressableRow>
                )}
              </Each>
            </View>
          </If>

          <If when={relatedItems().length > 0}>
            <View
              testID="knowledge-popover-related"
              style={{
                gap: 4,
                paddingTop: outlineItems().length > 0 || backlinkItems().length > 0 ? 8 : 0,
                borderTopWidth: outlineItems().length > 0 || backlinkItems().length > 0 ? 1 : 0,
                borderTopColor: palette().border,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                {kt("kb.relatedSection")}
              </Text>
              <Each of={relatedItems()} key={(n) => n.path}>
                {(note, idx) => (
                  <PressableRow
                    testID={`knowledge-popover-related-${idx()}`}
                    radius={RADIUS.control}
                    onPress={() => {
                      props.onOpenChange(false);
                      props.noteContext?.open(note().path);
                    }}
                    style={{ paddingVertical: 4, paddingHorizontal: 6 }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {`↗ ${note().title}`}
                    </Text>
                  </PressableRow>
                )}
              </Each>
            </View>
          </If>

          <View
            testID="knowledge-popover-properties"
            style={{
              gap: 4,
              paddingTop: relationCount() > 0 ? 8 : 0,
              borderTopWidth: relationCount() > 0 ? 1 : 0,
              borderTopColor: palette().border,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
              {kt("kb.docPropertiesSection")}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkMuted }}>
              {props.document?.path ?? ""}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
              {isZh()
                ? `${props.docStats.lines} 行 · ${props.docStats.chars} 字 · ${kt("kb.updatedAt", { time: formatKnowledgeUpdatedAt(props.document?.updatedAt ?? Date.now()) })}`
                : `${props.docStats.lines} lines · ${props.docStats.chars} chars · ${kt("kb.updatedAt", { time: formatKnowledgeUpdatedAt(props.document?.updatedAt ?? Date.now()) })}`}
            </Text>
            <If when={(props.document?.tags.length ?? 0) > 0}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, paddingTop: 2 }}>
                <Each of={props.document?.tags ?? []} key={(tag) => tag}>
                  {(tag) => <MetaTag tone="accent">{tag()}</MetaTag>}
                </Each>
              </View>
            </If>
          </View>
        </Scroll>
      </View>
    </PopoverCard>
  );
}
