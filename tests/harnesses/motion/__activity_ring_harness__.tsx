import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import {
  ingestDroneActivityEvent,
  resetSessionActivities,
} from "../../../src/app/session-activity-store";
import type { SessionActivityKind, SessionSummary } from "../../../src/client";
import { ActivityRing } from "../../../src/motion";
import { ProcessHeader } from "../../../src/screens/conversation/ProcessHeader";
import { InspectorTaskCard } from "../../../src/screens/shell/InspectorTaskCard";
import { PaneTabCapsule } from "../../../src/screens/shell/PaneTabCapsule";
import { SidebarIconRail } from "../../../src/screens/shell/SidebarIconRail";
import { SidebarSessionRow } from "../../../src/screens/shell/SidebarSessionRow";

function ActivityRingHarness() {
  const kind = signal<SessionActivityKind>("thinking");
  const size = signal<18 | 22>(22);
  const running = signal(true);

  const sessions: SessionSummary[] = [
    {
      id: "sess-main",
      title: "单细胞差异表达分析",
      cwd: "/research/hemangioma",
      updatedAt: Date.now(),
      botId: "bee",
      messageCount: 2,
      running: true,
    },
    {
      id: "sess-bg",
      title: "PubMed 文献核验",
      cwd: "/research/lung",
      updatedAt: Date.now(),
      botId: "dragonfly",
      messageCount: 1,
      running: true,
      liveActivity: { kind: "compute", label: "远端集群执行" },
    },
  ];

  const applyKind = (next: SessionActivityKind) => {
    kind.set(next);
    if (next === "waiting_user") {
      ingestDroneActivityEvent(
        {
          type: "permission_request",
          request: {
            requestId: "perm-1",
            sessionId: "sess-main",
            action: "write_file",
            subject: "results.csv",
            risk: "medium",
          },
        },
        "sess-main",
      );
    } else if (next === "error") {
      ingestDroneActivityEvent(
        {
          type: "tool_stage",
          sessionId: "sess-main",
          messageId: "m1",
          stage: "python",
          phase: "error",
          activityLabel: "脚本执行失败",
        },
        "sess-main",
      );
    } else if (next === "done") {
      ingestDroneActivityEvent(
        { type: "stream_delta", sessionId: "sess-main", messageId: "m1", delta: "", done: true },
        "other-session",
      );
    } else {
      resetSessionActivities();
      ingestDroneActivityEvent(
        {
          type: "tool_stage",
          sessionId: "sess-main",
          messageId: "m1",
          stage: next,
          phase: "running",
          activityKind: next,
          activityLabel: next === "python" ? "运行 Python 分析" : next === "thinking" ? "深度思考中" : `执行 ${next}`,
        },
        "sess-main",
      );
    }
  };

  return (
    <View style={{ flex: 1, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Button testID="btn-thinking" onPress={() => applyKind("thinking")}>thinking</Button>
        <Button testID="btn-python" onPress={() => applyKind("python")}>python</Button>
        <Button testID="btn-r" onPress={() => applyKind("r_lang")}>r</Button>
        <Button testID="btn-wait" onPress={() => applyKind("waiting_user")}>wait</Button>
        <Button testID="btn-done" onPress={() => applyKind("done")}>done</Button>
        <Button testID="btn-error" onPress={() => applyKind("error")}>error</Button>
        <Button testID="btn-size-18" onPress={() => size.set(18)}>18</Button>
        <Button testID="btn-size-22" onPress={() => size.set(22)}>22</Button>
        <Button testID="btn-stop" onPress={() => running.set(false)}>stop</Button>
      </View>

      <View testID="ring-host" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ActivityRing testID="solo-ring" kind={kind()} size={size()} />
      </View>

      <View style={{ width: 260 }}>
        <SidebarSessionRow
          session={sessions[0]!}
          selected={true}
          showCwdSubtitle={true}
          onSelect={() => {}}
          onArchive={() => {}}
        />
      </View>

      <View style={{ width: 52, height: 320 }}>
        <SidebarIconRail
          route="conversation"
          onRouteChange={() => {}}
          onNewSession={() => {}}
          sessions={sessions}
        />
      </View>

      <PaneTabCapsule
        testID="demo-tab"
        label="单细胞差异表达分析"
        selected={true}
        variant="dock-multi"
        closable={true}
        closeLabel="关闭"
        activityKind={kind()}
        activityLabel="当前任务"
      />

      <PaneTabCapsule
        testID="demo-single-tab"
        label="单细胞差异表达分析"
        selected={true}
        variant="dock-single"
        closable={true}
        closeLabel="关闭"
        activityKind={kind()}
        activityLabel="当前任务"
      />

      <ProcessHeader
        messageId="m-demo"
        sessionId="sess-main"
        open={false}
        running={running()}
        error={kind() === "error"}
        summary="分析亚群差异基因"
        items={[]}
      />

      <ProcessHeader
        messageId="m-history"
        sessionId="sess-main"
        open={false}
        running={false}
        error={false}
        summary="历史已完成回合"
        items={[]}
      />

      <View style={{ width: 280 }}>
        <InspectorTaskCard
          sessionId="sess-main"
          isRunning={running()}
          stageSummary="运行差异表达检验"
          todos={[
            { id: "t1", label: "质控过滤", status: "completed", done: true },
            { id: "t2", label: "差异表达分析", status: "in_progress", done: false },
          ]}
        />
      </View>
    </View>
  );
}

mount(() => <ActivityRingHarness />);
