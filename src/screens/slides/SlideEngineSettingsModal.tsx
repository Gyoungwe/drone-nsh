import { Text, View } from "nsh";
import type { SlideRuntimeStatus, SlideTemplateInfo } from "../../client/protocol.generated";
import { EditorialModal, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

export interface SlideEngineSettingsModalProps {
  readonly open: boolean;
  readonly runtime: SlideRuntimeStatus | null;
  readonly templates: readonly SlideTemplateInfo[];
  readonly upgrading: boolean;
  readonly onClose: () => void;
  readonly onCheckUpdates: () => void;
  readonly onUpgradeRuntime: () => void;
  readonly onImportTemplate: () => void;
}

export function SlideEngineSettingsModal(props: SlideEngineSettingsModalProps) {
  return (
    <EditorialModal
      testID="slide-engine-settings-modal"
      closeTestID="slide-engine-settings-modal-close"
      open={props.open}
      title={st("settings.title")}
      size="md"
      onClose={props.onClose}
    >
      <View style={{ gap: 16 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            padding: 12,
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
            borderWidth: 1,
            borderColor: palette().border,
          }}
        >
          <View style={{ gap: SPACE.xs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {st("settings.version")}
            </Text>
            <Text testID="slide-engine-version" style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
              {props.runtime?.skillVersion || props.runtime?.installedCommit?.slice(0, 8) || "v1"}
            </Text>
          </View>
          <StatusChip tone={props.runtime?.updateAvailable ? "warn" : "ok"}>
            {props.runtime?.updateAvailable ? st("settings.status.update") : st("settings.status.ready")}
          </StatusChip>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button testID="slide-engine-check-btn" variant="secondary" size="sm" onPress={props.onCheckUpdates}>
            {st("settings.checkUpdate")}
          </V2Button>
          <V2Button
            testID="slide-engine-upgrade-btn"
            variant="primary"
            size="sm"
            disabled={props.upgrading}
            busy={props.upgrading}
            onPress={props.onUpgradeRuntime}
          >
            {props.upgrading ? st("settings.upgrading") : st("settings.upgrade")}
          </V2Button>
        </View>

        <View style={{ gap: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.md }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
              {st("settings.templatesTitle")}
            </Text>
            <V2Button testID="slide-settings-import-template" variant="secondary" size="xs" icon="upload" onPress={props.onImportTemplate}>
              {st("settings.importTemplate")}
            </V2Button>
          </View>
          <If
            when={props.templates.length > 0}
            else={
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {st("settings.templatesEmpty")}
              </Text>
            }
          >
            <View style={{ gap: 6 }}>
              <Each of={props.templates} key={(tpl) => tpl.id}>
                {(tpl) => (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: RADIUS.control,
                      backgroundColor: palette().surfaceSubtle,
                    }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink }}>{tpl().name}</Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {`${Math.max(1, Math.round(tpl().sizeBytes / 1024))} KB`}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </View>
      </View>
    </EditorialModal>
  );
}
