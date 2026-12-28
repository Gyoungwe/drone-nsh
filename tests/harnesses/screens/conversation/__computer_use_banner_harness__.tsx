import { host, mount, signal, Text, View } from "nsh";
import type { ChatMessage } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { MessageRow } from "../../../../src/screens/conversation/MessageRow";
import { applyDroneTheme, palette, SPACE } from "../../../../src/theme";

export default function ComputerUseBannerHarness() {
  applyDroneTheme();
  const params = (host.params ?? {}) as {
    mode?: "accessibility" | "install" | "invalid";
    language?: Language;
  };
  setLanguage(params.language ?? "zh");
  const mode = params.mode ?? "accessibility";
  const navigated = signal<string>("none");

  const msg: ChatMessage =
    mode === "accessibility"
      ? {
          id: "msg-cu-ax",
          role: "assistant",
          createdAt: Date.now(),
          content:
            "我尝试在后台读取计算器窗口，但当前缺少 macOS 辅助功能权限。[drone:computer-use-action=open-settings:accessibility]",
          processSteps: [
            {
              id: "step-cu-1",
              kind: "tool",
              label: "desktop_snapshot",
              status: "error",
              detail: "ax_not_granted [drone:computer-use-action=open-settings:accessibility]",
            },
          ],
        }
      : mode === "install"
        ? {
            id: "msg-cu-install",
            role: "assistant",
            createdAt: Date.now(),
            content:
              "桌面操控引擎尚未启用，请先完成一键下载。[drone:computer-use-action=open-settings:install]",
          }
        : {
            id: "msg-cu-invalid",
            role: "assistant",
            createdAt: Date.now(),
            content:
              "无效标记不应触发按钮：[drone:computer-use-action=open-settings:javascript:alert(1)]",
          };

  return (
    <View style={{ flex: 1, padding: SPACE.lg, gap: SPACE.md, backgroundColor: palette().canvas }}>
      <MessageRow
        message={() => msg}
        onOpenComputerUseSettings={(action) => navigated.set(`appearance:${action}`)}
      />
      <Text testID="harness-nav-state" style={{ fontSize: 12, color: palette().inkSubtle }}>
        {`nav:${navigated()}`}
      </Text>
    </View>
  );
}

mount(ComputerUseBannerHarness, { title: "ComputerUseBannerHarness", width: 820, height: 520 });
