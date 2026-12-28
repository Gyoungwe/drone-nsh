import { language } from "../../i18n";
import { InlineBanner, V2Button } from "../../primitives";
import { requestComputerUseSettingsHighlight } from "../settings/ComputerUseSettingsCard";
import type { ComputerUseBannerAction } from "./computer-use-banner-parser";

export interface ComputerUseGuidanceBannerProps {
  readonly action: ComputerUseBannerAction;
  readonly onOpenSettings?: (action: ComputerUseBannerAction) => void;
  readonly testID?: string;
}

function guidanceCopy(action: ComputerUseBannerAction, zh: boolean): { title: string; body: string; cta: string } {
  switch (action) {
    case "accessibility":
      return zh
        ? {
            title: "需要「辅助功能」权限",
            body: "请前往「设置 → 外观与桌面 → 桌面操控」授权辅助功能，授权后切回 Drone 自动生效。",
            cta: "前往设置授权",
          }
        : {
            title: "Accessibility permission required",
            body: "Open Settings → Appearance & Desktop → Desktop Control to grant Accessibility permission.",
            cta: "Open Settings",
          };
    case "screen-recording":
      return zh
        ? {
            title: "需要「屏幕录制」权限",
            body: "请前往「设置 → 外观与桌面 → 桌面操控」授权屏幕录制，以便捕获后台窗口画面。",
            cta: "前往设置授权",
          }
        : {
            title: "Screen Recording permission required",
            body: "Open Settings → Appearance & Desktop → Desktop Control to grant Screen Recording permission.",
            cta: "Open Settings",
          };
    case "install":
      return zh
        ? {
            title: "桌面操控引擎尚未启用",
            body: "前往「设置 → 外观与桌面 → 桌面操控」一键启用并下载 2.5 MB 验签引擎即可使用。",
            cta: "前往启用桌面操控",
          }
        : {
            title: "Desktop Control engine not enabled",
            body: "Open Settings → Appearance & Desktop → Desktop Control to enable and download the 2.5 MB engine.",
            cta: "Enable Desktop Control",
          };
  }
}

export function ComputerUseGuidanceBanner(props: ComputerUseGuidanceBannerProps) {
  const copy = () => guidanceCopy(props.action, language() === "zh");
  const handlePress = () => {
    requestComputerUseSettingsHighlight(props.action === "install" ? null : props.action);
    props.onOpenSettings?.(props.action);
  };

  return (
    <InlineBanner
      testID={props.testID ?? "conv-computer-use-guidance-banner"}
      tone="warn"
      title={copy().title}
      actions={
        <V2Button
          testID="conv-computer-use-guidance-cta"
          variant="secondary"
          size="xs"
          onPress={handlePress}
        >
          {copy().cta}
        </V2Button>
      }
    >
      {copy().body}
    </InlineBanner>
  );
}
