import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { EditorialModal, fieldStyle, InlineCount, inputFocusStyle, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { SidebarProjectGroup } from "./sidebar-projects";
import { shellStr } from "./strings";

export interface SidebarModalsProps {
  readonly renameSessionTarget: SessionSummary | null;
  readonly renameSessionDraft: string;
  readonly onRenameSessionDraftChange: (value: string) => void;
  readonly onCloseRenameSession: () => void;
  readonly onConfirmRenameSession: () => void;

  readonly renameProjectTarget: SidebarProjectGroup | null;
  readonly renameProjectDraft: string;
  readonly onRenameProjectDraftChange: (value: string) => void;
  readonly onCloseRenameProject: () => void;
  readonly onConfirmRenameProject: () => void;

  readonly moveSessionTarget: SessionSummary | null;
  readonly moveTargetGroups: readonly SidebarProjectGroup[];
  readonly onCloseMoveSession: () => void;
  readonly onSelectMoveTarget: (session: SessionSummary, targetCwd: string) => void;

  readonly deleteSessionTarget: SessionSummary | null;
  readonly onCloseDeleteSession: () => void;
  readonly onConfirmDeleteSession: () => void;
}

/** Rename, move, and delete confirmation modals extracted from `SidebarPane`. */
export function SidebarModals(props: SidebarModalsProps) {
  return (
    <>
      <EditorialModal
        testID="sidebar-rename-session-modal"
        open={props.renameSessionTarget !== null}
        size="sm"
        title={shellStr("sidebar.renameSessionTitle")}
        onClose={props.onCloseRenameSession}
        footer={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <V2Button variant="secondary" size="sm" testID="sidebar-rename-session-cancel" onPress={props.onCloseRenameSession}>
              {shellStr("sidebar.modal.cancel")}
            </V2Button>
            <V2Button
              variant="primary"
              size="sm"
              testID="sidebar-rename-session-confirm"
              disabled={props.renameSessionDraft.trim().length === 0}
              onPress={props.onConfirmRenameSession}
            >
              {shellStr("sidebar.modal.confirm")}
            </V2Button>
          </View>
        }
      >
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="sidebar-rename-session-input"
          value={props.renameSessionDraft}
          placeholder={shellStr("sidebar.renameSessionPlaceholder")}
          onChange={(e) => props.onRenameSessionDraftChange(e.value)}
          onSubmit={props.onConfirmRenameSession}
          style={fieldStyle({ density: "compact" })}
        />
      </EditorialModal>

      <EditorialModal
        testID="sidebar-rename-project-modal"
        open={props.renameProjectTarget !== null}
        size="sm"
        title={shellStr("sidebar.project.renameTitle")}
        onClose={props.onCloseRenameProject}
        footer={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <V2Button variant="secondary" size="sm" testID="sidebar-rename-project-cancel" onPress={props.onCloseRenameProject}>
              {shellStr("sidebar.modal.cancel")}
            </V2Button>
            <V2Button
              variant="primary"
              size="sm"
              testID="sidebar-rename-project-confirm"
              disabled={props.renameProjectDraft.trim().length === 0}
              onPress={props.onConfirmRenameProject}
            >
              {shellStr("sidebar.modal.confirm")}
            </V2Button>
          </View>
        }
      >
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="sidebar-rename-project-input"
          value={props.renameProjectDraft}
          placeholder={shellStr("sidebar.project.renamePlaceholder")}
          onChange={(e) => props.onRenameProjectDraftChange(e.value)}
          onSubmit={props.onConfirmRenameProject}
          style={fieldStyle({ density: "compact" })}
        />
      </EditorialModal>

      <EditorialModal
        testID="sidebar-move-session-modal"
        open={props.moveSessionTarget !== null}
        size="sm"
        title={shellStr("sidebar.moveSessionTitle")}
        subtitle={props.moveSessionTarget?.title}
        onClose={props.onCloseMoveSession}
        footer={
          <V2Button variant="secondary" size="sm" testID="sidebar-move-session-cancel" onPress={props.onCloseMoveSession}>
            {shellStr("sidebar.modal.cancel")}
          </V2Button>
        }
      >
        <View style={{ gap: 6 }}>
          <If when={props.moveTargetGroups.length === 0}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {shellStr("sidebar.moveSessionEmpty")}
            </Text>
          </If>
          <Each of={props.moveTargetGroups} key={(g) => g.key}>
            {(targetGroup, targetIdx) => (
              <Button
                testID={`sidebar-move-target-${targetIdx()}`}
                onPress={() => {
                  const session = props.moveSessionTarget;
                  if (session) props.onSelectMoveTarget(session, targetGroup().cwd);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: SPACE.mdOptical,
                  paddingVertical: SPACE.sm,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                  gap: SPACE.sm,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {targetGroup().label}
                  </Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {targetGroup().cwd}
                  </Text>
                </View>
                <InlineCount count={targetGroup().sessions.length} size="dense" />
              </Button>
            )}
          </Each>
        </View>
      </EditorialModal>

      <EditorialModal
        testID="sidebar-delete-session-modal"
        open={props.deleteSessionTarget !== null}
        size="sm"
        tone="danger"
        title={shellStr("sidebar.deleteSessionTitle")}
        subtitle={props.deleteSessionTarget?.title}
        onClose={props.onCloseDeleteSession}
        footer={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <V2Button variant="secondary" size="sm" testID="sidebar-delete-session-cancel" onPress={props.onCloseDeleteSession}>
              {shellStr("sidebar.modal.cancel")}
            </V2Button>
            <V2Button variant="destructive" size="sm" testID="sidebar-delete-session-confirm" onPress={props.onConfirmDeleteSession}>
              {shellStr("sidebar.modal.deleteConfirm")}
            </V2Button>
          </View>
        }
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted, lineHeight: 20 }}>
          {shellStr("sidebar.deleteSessionBody")}
        </Text>
      </EditorialModal>
    </>
  );
}
