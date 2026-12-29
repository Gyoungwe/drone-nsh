import { Text, View, type JSX } from "nsh";
import type { ArtifactPreviewState } from "../../app/app-helpers";
import { ArtifactPreviewSlot } from "../../app/ArtifactPreviewSlot";
import type { DroneClient } from "../../client";
import { CloseButton, InsetScrollArea, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";
import { DOCK_TAB_BAR_HEIGHT } from "./workbench-dock-styles";

export interface ArtifactPreviewInfo {
  id: string;
  title: string;
  kind?: string;
  subtitle?: string;
}

export interface InspectorArtifactPreviewProps {
  readonly activePreview: ArtifactPreviewInfo;
  readonly previewArtifact?: ArtifactPreviewInfo | null;
  readonly artifactPreviewSlot?: JSX.Element;
  readonly localRemotePreview: ArtifactPreviewState | null;
  readonly localLinkPreviewBody?: string | null;
  readonly client?: DroneClient;
  readonly projectCwd: string;
  readonly sessionId?: string | null;
  readonly onClose: () => void;
}

/** Full-pane artifact / remote file / linked-item preview overlay for RightInspectorPane. */
export function InspectorArtifactPreview(props: InspectorArtifactPreviewProps) {
  return (
    <View testID="inspector-artifact-preview" style={{ flex: 1, backgroundColor: palette().surface }}>
      <View
        style={{
          minHeight: DOCK_TAB_BAR_HEIGHT,
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.smOptical,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0 }}>
          <Text
            testID="inspector-artifact-title"
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().ink,
              flexShrink: 1,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.activePreview.title}
          </Text>
          <If when={!props.artifactPreviewSlot && !props.localRemotePreview && Boolean(props.activePreview.kind)}>
            <MetaTag>{props.activePreview.kind ?? ""}</MetaTag>
          </If>
        </View>
        <View desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
          <V2Button
            testID="inspector-artifact-back"
            variant="ghost"
            size="xs"
            desktop={{ windowDrag: false }}
            accessibilityLabel={shellStr("inspector.previewClose")}
            onPress={props.onClose}
          >
            {shellStr("inspector.back")}
          </V2Button>
          <CloseButton
            testID="inspector-artifact-close"
            accessibilityLabel={shellStr("inspector.previewClose")}
            onPress={props.onClose}
          />
        </View>
      </View>
      <InsetScrollArea contentStyle={{ padding: SPACE.md, gap: SPACE.sm }}>
        <If when={!props.artifactPreviewSlot && Boolean(props.activePreview.subtitle)}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
            {props.activePreview.subtitle ?? ""}
          </Text>
        </If>
        <If when={Boolean(props.previewArtifact) && Boolean(props.artifactPreviewSlot)}>
          <View testID="inspector-artifact-slot">{props.artifactPreviewSlot}</View>
        </If>
        <If when={!props.previewArtifact && Boolean(props.localRemotePreview)}>
          <View testID="inspector-remote-preview-slot">
            <ArtifactPreviewSlot
              artifact={props.localRemotePreview!}
              onClose={props.onClose}
              client={props.client}
              projectCwd={props.projectCwd}
              sessionId={props.sessionId}
            />
          </View>
        </If>
        <If when={!props.previewArtifact && !props.localRemotePreview && Boolean(props.localLinkPreviewBody)}>
          <View
            testID="inspector-link-preview-body"
            style={{
              ...surfaceProps("card"),
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              padding: SPACE.mdOptical,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 19, color: palette().ink }}>
              {props.localLinkPreviewBody ?? ""}
            </Text>
          </View>
        </If>
      </InsetScrollArea>
    </View>
  );
}
