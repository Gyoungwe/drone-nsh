import { signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { LiteratureAnnotation } from "../../client";
import { InlineBanner, MetaTag, V2Button } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ANNOTATION_COLOR_STYLE } from "./annotations";
import { lt } from "./strings";

export interface LiteratureAnnotationsTabProps {
  annotations: readonly LiteratureAnnotation[];
  currentPage: number;
  savingVault?: boolean;
  vaultBanner?: { tone: "ok" | "warn"; text: string } | null;
  onJumpToPage: (page: number) => void;
  onUpdateNote: (annotation: LiteratureAnnotation, nextNote: string) => void;
  onDelete: (annotationId: string) => void;
  onAddBookmark: () => void;
  onExportToVault: () => void;
}

function kindLabel(kind: LiteratureAnnotation["kind"]): string {
  switch (kind) {
    case "highlight":
      return lt("lit.annKindHighlight");
    case "underline":
      return lt("lit.annKindUnderline");
    case "note":
      return lt("lit.annKindNote");
    case "bookmark":
      return lt("lit.annKindBookmark");
  }
}

export function LiteratureAnnotationsTab(props: LiteratureAnnotationsTabProps) {
  const editingId = signal<string | null>(null);
  const editDraft = signal<string>("");

  const startEdit = (ann: LiteratureAnnotation) => {
    editingId.set(ann.id);
    editDraft.set(ann.note ?? "");
  };

  const commitEdit = (ann: LiteratureAnnotation) => {
    props.onUpdateNote(ann, editDraft().trim());
    editingId.set(null);
    editDraft.set("");
  };

  return (
    <View testID="lit-annotations-tab" style={{ gap: 10 }}>
      {/* Top Action Row: Bookmark current page + Export all notes to Vault */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <V2Button
          testID="lit-annotations-bookmark-btn"
          variant="ghost"
          size="xs"
          onPress={props.onAddBookmark}
        >
          {lt("lit.annBarBookmark")}
        </V2Button>
        <V2Button
          testID="lit-annotations-export-vault"
          variant="secondary"
          size="xs"
          disabled={props.savingVault || props.annotations.length === 0}
          onPress={props.onExportToVault}
        >
          {props.savingVault ? lt("lit.savingToVault") : lt("lit.annExportToVault")}
        </V2Button>
      </View>

      <If when={Boolean(props.vaultBanner)}>
        <InlineBanner
          tone={props.vaultBanner?.tone === "ok" ? "ok" : "warn"}
          testID="lit-annotations-vault-banner"
          title={lt("lit.annExportToVault")}
        >
          {props.vaultBanner?.text ?? ""}
        </InlineBanner>
      </If>

      <If when={props.annotations.length === 0}>
        <Text
          testID="lit-annotations-empty"
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkSubtle,
            lineHeight: 18,
          }}
        >
          {lt("lit.annEmptyHint")}
        </Text>
      </If>

      <If when={props.annotations.length > 0}>
        <View testID="lit-annotations-list" style={{ gap: 8 }}>
          <Each of={props.annotations} key={(a) => a.id}>
            {(ann) => {
              const colorStyle = () =>
                ANNOTATION_COLOR_STYLE[ann().color] ?? ANNOTATION_COLOR_STYLE.yellow;
              const isEditing = () => editingId() === ann().id;
              const isCurrentPage = () => ann().page === props.currentPage;

              return (
                <View
                  testID={`lit-ann-item-${ann().id}`}
                  style={{
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: isCurrentPage() ? palette().borderStrong : palette().border,
                    borderLeftWidth: 3,
                    borderLeftColor: colorStyle().border,
                    backgroundColor: palette().canvas,
                    padding: 10,
                    gap: 6,
                  }}
                >
                  {/* Header: Kind + Page Jump Badge + Actions */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                    }}
                  >
                    <Button
                      testID={`lit-ann-jump-${ann().id}`}
                      onPress={() => props.onJumpToPage(ann().page)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colorStyle().dot,
                        }}
                      />
                      <MetaTag>{kindLabel(ann().kind)}</MetaTag>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                          color: palette().info,
                        }}
                      >
                        {`p.${ann().page}`}
                      </Text>
                    </Button>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <V2Button
                        testID={`lit-ann-edit-${ann().id}`}
                        variant="ghost"
                        size="xs"
                        onPress={() => startEdit(ann())}
                      >
                        {lt("lit.annEditNote")}
                      </V2Button>
                      <V2Button
                        testID={`lit-ann-delete-${ann().id}`}
                        variant="ghost"
                        size="xs"
                        onPress={() => props.onDelete(ann().id)}
                      >
                        {lt("lit.annDelete")}
                      </V2Button>
                    </View>
                  </View>

                  {/* Clickable Quote */}
                  <If when={ann().quote.trim().length > 0}>
                    <Button
                      onPress={() => props.onJumpToPage(ann().page)}
                      style={{ alignItems: "flex-start" }}
                    >
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: palette().ink,
                          lineHeight: 18,
                          numberOfLines: 3,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {ann().quote}
                      </Text>
                    </Button>
                  </If>

                  {/* Note body or inline editor */}
                  <If when={!isEditing() && Boolean(ann().note?.trim())}>
                    <Text
                      testID={`lit-ann-note-text-${ann().id}`}
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        color: palette().inkMuted,
                        lineHeight: 17,
                        paddingTop: 4,
                        borderTopWidth: 1,
                        borderTopColor: palette().border,
                      }}
                    >
                      {ann().note ?? ""}
                    </Text>
                  </If>

                  <If when={isEditing()}>
                    <View style={{ gap: 6, paddingTop: 4 }}>
                      <Input
                        testID={`lit-ann-edit-input-${ann().id}`}
                        value={editDraft()}
                        placeholder={lt("lit.annBarNotePlaceholder")}
                        onChange={(e) => editDraft.set(e.value)}
                        onSubmit={() => commitEdit(ann())}
                        style={{ ...fieldStyle({ density: "compact" }) }}
                      />
                      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
                        <V2Button
                          variant="ghost"
                          size="xs"
                          onPress={() => editingId.set(null)}
                        >
                          {lt("lit.annBarCancel")}
                        </V2Button>
                        <V2Button
                          testID={`lit-ann-edit-save-${ann().id}`}
                          variant="primary"
                          size="xs"
                          onPress={() => commitEdit(ann())}
                        >
                          {lt("lit.annBarSave")}
                        </V2Button>
                      </View>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}
