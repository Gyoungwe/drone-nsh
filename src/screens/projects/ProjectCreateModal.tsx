import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { language } from "../../i18n";
import { EditorialModal, InlineBanner, Switch, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, TYPOGRAPHY } from "../../theme";

export interface ProjectCreateModalProps {
  open: boolean;
  name: string;
  cwd: string;
  cwdCustomized: boolean;
  background: string;
  trusted: boolean;
  error: string | null;
  creating: boolean;
  choosing: boolean;
  onNameChange: (value: string) => void;
  onCwdChange: (value: string) => void;
  onResetCwd: () => void;
  onBackgroundChange: (value: string) => void;
  onTrustedChange: (value: boolean) => void;
  onPickFolder: () => void;
  onSubmit: () => void;
  onClose: () => void;
}

export function ProjectCreateModal(props: ProjectCreateModalProps) {
  const isZh = () => language() === "zh";

  return (
    <EditorialModal
      open={props.open}
      testID="project-create-modal"
      title={isZh() ? "新建科研项目空间" : "New Research Project"}
      subtitle={
        isZh()
          ? "输入项目名称即可创建，默认自动建在 ~/Documents/Drone/Projects/ 子目录，也可自定义路径。"
          : "Enter a project name to create immediately under ~/Documents/Drone/Projects/, or choose a custom folder."
      }
      onClose={props.onClose}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="project-create-cancel-btn"
            variant="ghost"
            size="sm"
            disabled={props.creating}
            onPress={props.onClose}
          >
            {isZh() ? "取消" : "Cancel"}
          </V2Button>
          <V2Button
            testID="project-create-submit-btn"
            variant="primary"
            size="sm"
            disabled={props.creating}
            busy={props.creating}
            onPress={props.onSubmit}
          >
            {isZh() ? "创建项目" : "Create Project"}
          </V2Button>
        </View>
      }
    >
      <View style={{ gap: 10 }}>
        <If when={props.error !== null}>
          <InlineBanner
            testID="project-create-error"
            tone="err"
            title={props.error ?? ""}
          />
        </If>

        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {isZh() ? "项目名称" : "Project Name"}
          </Text>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="project-create-name-input"
            value={props.name}
            placeholder={isZh() ? "例如：空间转录组肝肺轴队列" : "e.g. Spatial Liver-Lung Atlas"}
            onChange={(e) => props.onNameChange(e.value)}
            style={fieldStyle()}
          />
        </View>

        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {isZh() ? "工作目录路径（绝对路径或 ~/）" : "Workspace Path (absolute or ~/)"}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="project-create-cwd-input"
              value={props.cwd}
              placeholder={
                isZh()
                  ? "~/Documents/Drone/Projects/<项目名称>"
                  : "~/Documents/Drone/Projects/<project-name>"
              }
              onChange={(e) => props.onCwdChange(e.value)}
              style={{ ...fieldStyle(), flex: 1, minWidth: 0, fontFamily: "monospace" }}
            />
            <V2Button
              testID="project-create-pick"
              variant="secondary"
              size="sm"
              disabled={props.choosing}
              onPress={props.onPickFolder}
            >
              {isZh() ? "选择文件夹" : "Select folder"}
            </V2Button>
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <If when={!props.cwdCustomized}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {isZh()
                  ? "提交时将自动创建该子目录"
                  : "This subfolder will be created automatically on submit"}
              </Text>
            </If>
            <If when={props.cwdCustomized}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {isZh() ? "当前使用自定义目录" : "Using custom directory"}
              </Text>
              <V2Button
                testID="project-create-reset-cwd-btn"
                variant="link"
                size="xs"
                disabled={props.creating}
                onPress={props.onResetCwd}
              >
                {isZh() ? "恢复默认目录" : "Reset to default"}
              </V2Button>
            </If>
          </View>
        </View>

        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {isZh() ? "课题背景说明（可选）" : "Research Background (optional)"}
          </Text>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="project-create-bg-input"
            multiline={true}
            value={props.background}
            placeholder={
              isZh()
                ? "简述样本量、测序平台与核心科学问题…"
                : "Briefly describe sample size, sequencing platform, and key questions…"
            }
            onChange={(e) => props.onBackgroundChange(e.value)}
            style={{ ...fieldStyle({ multiline: true }), minHeight: 68 }}
          />
        </View>

        <Switch
          testID="project-create-trusted-switch"
          checked={props.trusted}
          label={isZh() ? "标记为受信任工作区" : "Mark as trusted workspace"}
          onCheckedChange={props.onTrustedChange}
        />
      </View>
    </EditorialModal>
  );
}
