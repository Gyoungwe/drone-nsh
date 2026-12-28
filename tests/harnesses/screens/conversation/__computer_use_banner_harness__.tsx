import { host, mount, signal, Text, View } from "nsh";
import type { ChatMessage, DroneEvent } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { MessageRow } from "../../../../src/screens/conversation/MessageRow";
import { upsertTrace } from "../../../../src/screens/conversation/turn";
import { applyDroneTheme, palette, SPACE } from "../../../../src/theme";

export default function ComputerUseBannerHarness() {
  applyDroneTheme();
  const params = (host.params ?? {}) as {
    mode?: "live-event-no-prose" | "install-structured" | "history-replay" | "dedup-steps" | "success-no-banner" | "invalid";
    language?: Language;
  };
  setLanguage(params.language ?? "zh");
  const mode = params.mode ?? "live-event-no-prose";
  const navigated = signal<string>("none");

  const initialMessages: ChatMessage[] =
    mode === "live-event-no-prose"
      ? [{ id: "msg-live", role: "assistant", createdAt: Date.now(), content: "我暂时无法读取该窗口。" }]
      : mode === "install-structured"
        ? [{
            id: "msg-install",
            role: "assistant",
            createdAt: Date.now(),
            content: "当前尚未启用桌面操控引擎。",
            processSteps: [
              { id: "st-inst", kind: "tool", label: "desktop_snapshot", status: "error", detail: "桌面操控引擎未安装", computerUseAction: "install" },
            ],
          }]
        : mode === "history-replay"
          ? [{
              id: "msg-replay",
              role: "assistant",
              createdAt: Date.now(),
              content: "已暂停桌面截屏。",
              processSteps: [
                { id: "st-sc", kind: "tool", label: "desktop_screenshot", status: "error", detail: "缺少屏幕录制权限", computerUseAction: "screen-recording" },
              ],
            }]
          : mode === "dedup-steps"
            ? [{
                id: "msg-dedup",
                role: "assistant",
                createdAt: Date.now(),
                content: "需要辅助功能权限。[drone:computer-use-action=open-settings:accessibility]",
                processSteps: [
                  { id: "st-d1", kind: "tool", label: "desktop_snapshot", status: "error", computerUseAction: "accessibility" },
                  { id: "st-d2", kind: "tool", label: "desktop_list_windows", status: "error", computerUseAction: "accessibility" },
                ],
              }]
            : mode === "success-no-banner"
              ? [{
                  id: "msg-ok",
                  role: "assistant",
                  createdAt: Date.now(),
                  content: "已读取窗口列表，普通对话提到辅助功能或 ax_not_granted 不应触发横幅。",
                  processSteps: [
                    { id: "st-ok", kind: "tool", label: "desktop_snapshot", status: "done", detail: "ok: 12 elements" },
                  ],
                }]
              : [{
                  id: "msg-invalid",
                  role: "assistant",
                  createdAt: Date.now(),
                  content: "无效标记不应触发按钮：[drone:computer-use-action=open-settings:javascript:alert(1)]",
                }];

  const rows = signal<readonly ChatMessage[]>(initialMessages);

  const pushLiveToolStage = () => {
    const ev: Extract<DroneEvent, { type: "tool_stage" }> = {
      type: "tool_stage",
      sessionId: "sess-1",
      messageId: "msg-live",
      stage: "desktop_snapshot",
      phase: "error",
      steps: [
        {
          id: "live-step-1",
          kind: "tool",
          label: "desktop_snapshot",
          status: "error",
          detail: "缺少 macOS 辅助功能权限",
          computerUseAction: "accessibility",
        },
      ],
    };
    rows.set(upsertTrace(rows(), ev));
  };

  return (
    <View style={{ flex: 1, padding: SPACE.lg, gap: SPACE.md, backgroundColor: palette().canvas }}>
      <MessageRow
        message={() => rows()[0]!}
        onOpenComputerUseSettings={(action) => navigated.set(`appearance:${action}`)}
      />
      <Text testID="harness-nav-state" style={{ fontSize: 12, color: palette().inkSubtle }}>
        {`nav:${navigated()}`}
      </Text>
      <V2Button testID="harness-emit-live-tool-stage" size="xs" variant="ghost" onPress={pushLiveToolStage}>
        emit-live-tool-stage
      </V2Button>
    </View>
  );
}

mount(ComputerUseBannerHarness, { title: "ComputerUseBannerHarness", width: 820, height: 520 });
