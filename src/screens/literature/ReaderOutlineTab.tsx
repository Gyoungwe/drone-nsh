import { Clipboard, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { LiteratureOutlineItem, LiteratureRecord } from "../../client";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatBibTeX, hasValidPaperYear } from "./bibtex";
import { lt } from "./strings";

export interface ReaderOutlineTabProps {
  readonly paper: LiteratureRecord;
  readonly currentPage: number;
  readonly outlineItems: readonly LiteratureOutlineItem[];
  readonly outlineLoading: boolean;
  readonly copyFeedback: string | null;
  readonly onJumpToPage: (page: number) => void;
  readonly onCopyFeedback: (msg: string) => void;
}

export function ReaderOutlineTab(props: ReaderOutlineTabProps) {
  return (
    <View testID="lit-reader-outline-tab" style={{ gap: SPACE.lg }}>
      <View style={{ gap: 8 }}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: "600",
            color: palette().ink,
          }}
        >
          {lt("lit.readerOutlineTitle")}
        </Text>

        <If when={props.outlineLoading}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {lt("lit.loading")}
          </Text>
        </If>

        <If when={!props.outlineLoading && props.outlineItems.length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {lt("lit.readerOutlineEmpty")}
          </Text>
        </If>

        <If when={!props.outlineLoading && props.outlineItems.length > 0}>
          <View testID="lit-reader-outline" style={{ gap: 4 }}>
            <Each of={props.outlineItems} key={(item, i) => `${item.page}-${i}`}>
              {(item, idx) => {
                const active = () => item().page === props.currentPage;
                return (
                  <Button
                    testID={`lit-outline-item-${idx()}`}
                    onPress={() => props.onJumpToPage(item().page)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingVertical: 6,
                      paddingLeft: 10 + item().level * 14,
                      paddingRight: 10,
                      borderRadius: RADIUS.control,
                      backgroundColor: active() ? palette().surfaceHover : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontWeight: active() || item().level === 0 ? "600" : "400",
                        color: active() ? palette().ink : palette().inkMuted,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {item().title}
                    </Text>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                        color: active() ? palette().info : palette().inkSubtle,
                      }}
                    >
                      {`p.${item().page}`}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>
        </If>
      </View>

      {/* Paper Metadata & BibTeX Copy */}
      <View
        style={{
          gap: 8,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: palette().border,
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: "600",
            color: palette().ink,
          }}
        >
          {lt("lit.readerMetaTitle")}
        </Text>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
          {props.paper.title}
        </Text>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
          {props.paper.authors}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <If when={Boolean(props.paper.journal?.trim())}>
            <MetaTag>{props.paper.journal}</MetaTag>
          </If>
          <If when={hasValidPaperYear(props.paper.year)}>
            <MetaTag>{String(props.paper.year)}</MetaTag>
          </If>
          <If when={Boolean(props.paper.doi)}>
            <MetaTag>{`DOI: ${props.paper.doi}`}</MetaTag>
          </If>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 4 }}>
          <V2Button
            variant="secondary"
            size="xs"
            testID="lit-outline-copy-bibtex"
            onPress={() => {
              void Clipboard.writeText(formatBibTeX(props.paper)).catch(() => {});
              props.onCopyFeedback(lt("lit.copiedBibtex"));
            }}
          >
            {lt("lit.btnCopyBibtex")}
          </V2Button>
          <If when={Boolean(props.paper.doi)}>
            <V2Button
              variant="ghost"
              size="xs"
              testID="lit-outline-copy-doi"
              onPress={() => {
                void Clipboard.writeText(props.paper.doi).catch(() => {});
                props.onCopyFeedback(lt("lit.copiedDoi"));
              }}
            >
              {lt("lit.btnCopyDoi")}
            </V2Button>
          </If>
        </View>
        <If when={props.copyFeedback !== null}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok }}>
            {props.copyFeedback ?? ""}
          </Text>
        </If>
      </View>
    </View>
  );
}
