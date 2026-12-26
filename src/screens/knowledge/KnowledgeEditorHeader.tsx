import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { KnowledgeDocument } from "../../client";
import { fieldStyle, inputFocusStyle, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { formatKnowledgeUpdatedAt, KnowledgeOutlinePopover } from "./KnowledgeOutlinePopover";
import type { NoteContext } from "./notes";
import { kt } from "./strings";

export interface KnowledgeEditorHeaderProps {
  readonly document: KnowledgeDocument | null;
  readonly noteContext?: NoteContext | null;
  readonly docStats: { readonly lines: number; readonly chars: number };
  readonly isDirty: boolean;
  readonly mutatingNote?: boolean;
  readonly outlineOpen: boolean;
  readonly onOutlineOpenChange: (next: boolean) => void;
  readonly renaming: boolean;
  readonly renameDraft: string;
  readonly confirmingDelete: boolean;
  readonly onStartRename: () => void;
  readonly onRenameDraftChange: (v: string) => void;
  readonly onCancelRename: () => void;
  readonly onSubmitRename: () => void;
  readonly onStartDelete: () => void;
  readonly onCancelDelete: () => void;
  readonly onConfirmDelete: () => void;
  readonly onRenameNote?: (newRelPath: string) => void;
  readonly onDeleteNote?: () => void;
  readonly onOpenInConversation?: (doc: KnowledgeDocument) => void;
}

export function KnowledgeEditorHeader(props: KnowledgeEditorHeaderProps) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
          <Text testID="knowledge-doc-title" style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
            {props.document?.title ?? ""}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <Text testID="knowledge-doc-path" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
              {props.document?.path ?? ""}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
              {kt("kb.updatedAt", { time: formatKnowledgeUpdatedAt(props.document?.updatedAt ?? Date.now()) })}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <StatusChip tone={props.isDirty ? "warn" : "ok"} testID="knowledge-dirty-chip">
            {props.isDirty ? kt("kb.statusDirty") : kt("kb.statusSynced")}
          </StatusChip>
          <KnowledgeOutlinePopover
            open={props.outlineOpen}
            onOpenChange={props.onOutlineOpenChange}
            document={props.document}
            noteContext={props.noteContext}
            docStats={props.docStats}
          />
          <If when={Boolean(props.onOpenInConversation)}>
            <V2Button
              testID="knowledge-open-chat-btn"
              variant="secondary"
              size="xs"
              onPress={() => {
                if (props.document) props.onOpenInConversation?.(props.document);
              }}
            >
              {kt("kb.btnOpenChat")}
            </V2Button>
          </If>
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, flex: 1 }}>
          <Each of={props.document?.tags ?? []} key={(tag) => tag}>
            {(tag) => <MetaTag tone="accent">{tag()}</MetaTag>}
          </Each>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <If when={Boolean(props.onRenameNote) && !props.renaming && !props.confirmingDelete}>
            <V2Button testID="knowledge-rename-btn" variant="ghost" size="xs" disabled={props.mutatingNote || props.isDirty} onPress={props.onStartRename}>
              {kt("kb.rename")}
            </V2Button>
          </If>
          <If when={Boolean(props.onDeleteNote) && !props.renaming && !props.confirmingDelete}>
            <V2Button testID="knowledge-delete-btn" variant="ghost" size="xs" disabled={props.mutatingNote} onPress={props.onStartDelete}>
              {kt("kb.deleteNote")}
            </V2Button>
          </If>
          <If when={props.confirmingDelete}>
            <View testID="knowledge-delete-confirm-bar" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <V2Button testID="knowledge-delete-confirm-btn" variant="destructive" size="xs" disabled={props.mutatingNote} busy={props.mutatingNote} onPress={props.onConfirmDelete}>
                {kt("kb.confirmDeleteNote")}
              </V2Button>
              <V2Button testID="knowledge-delete-cancel-btn" variant="ghost" size="xs" onPress={props.onCancelDelete}>
                {kt("kb.cancel")}
              </V2Button>
            </View>
          </If>
        </View>
      </View>

      <If when={props.renaming}>
        <View testID="knowledge-rename-bar" style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 4 }}>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="knowledge-rename-input"
            value={props.renameDraft}
            placeholder="folder/new-name.md"
            onChange={(e) => props.onRenameDraftChange(e.value)}
            style={{ ...fieldStyle({ density: "compact" }), fontFamily: "monospace", flex: 1 }}
          />
          <V2Button testID="knowledge-rename-save-btn" variant="primary" size="xs" disabled={props.mutatingNote || !props.renameDraft.trim()} busy={props.mutatingNote} onPress={props.onSubmitRename}>
            {kt("kb.btnApply")}
          </V2Button>
          <V2Button testID="knowledge-rename-cancel-btn" variant="ghost" size="xs" onPress={props.onCancelRename}>
            {kt("kb.cancel")}
          </V2Button>
        </View>
      </If>
    </View>
  );
}
