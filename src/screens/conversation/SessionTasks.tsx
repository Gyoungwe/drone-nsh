import { effect, signal, Text, View } from "nsh";
import { Collapsible } from "nsh/base";
import type { ComputeJob, DroneClient, SubagentHandoffSnapshot } from "../../client";
import { language } from "../../i18n";
import { HorizonStreamBar, MOTION_TOKENS } from "../../motion";
import { StatusChip } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { BotAvatar } from "../home/BotSelect";
import { TaskCard } from "../ops/TaskCard";

const isActiveJob = (job: ComputeJob) => job.state === "running" || job.state === "queued";
const isActiveBot = (bot: SubagentHandoffSnapshot) =>
  bot.status === "running" || bot.status === "blocked";

function formatBotDuration(ms?: number, isZh = true): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return "";
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  return isZh ? `${mins}分钟` : `${mins}m`;
}

export interface SessionTasksProps {
  client: DroneClient;
  session: string;
  activeBots?: readonly SubagentHandoffSnapshot[];
  onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
}

export function SessionTasks(props: SessionTasksProps) {
  const jobs = signal<ComputeJob[]>([]);
  const trayOpen = signal(false);
  const openIds = signal<Record<string, boolean>>({});
  const hasActive = signal(false);
  const zh = () => language() === "zh";

  let mounted = true;
  effect(() => () => {
    mounted = false;
  });

  const update = (job: ComputeJob) => {
    if (!mounted || !props.session || job.sessionId !== props.session) return;
    jobs.update((items) => {
      if (!isActiveJob(job)) return items.filter((item) => item.id !== job.id);
      return items.some((item) => item.id === job.id)
        ? items.map((item) => (item.id === job.id ? job : item))
        : [...items, job];
    });
  };

  effect(() => {
    const session = props.session;
    const client = props.client;
    jobs.set([]);
    trayOpen.set(false);
    openIds.set({});
    if (!session) return;
    let disposed = false;
    const changed = new Set<string>();
    const unsubscribe = client.events.subscribe((event) => {
      if (event.type !== "job_updated") return;
      changed.add(event.job.id);
      update(event.job);
    });
    void client.ops.listJobs().then(
      (list) => {
        if (!disposed) {
          for (const job of list) if (!changed.has(job.id)) update(job);
        }
      },
      () => undefined,
    );
    return () => {
      disposed = true;
      unsubscribe();
    };
  });

  const runningJobs = () => jobs().filter(isActiveJob);
  const runningBots = () => (props.activeBots ?? []).filter(isActiveBot);
  const totalRunning = () => runningJobs().length + runningBots().length;
  const hasBlockedBot = () => runningBots().some((b) => b.status === "blocked");

  effect(() => {
    const active = totalRunning() > 0;
    if (hasActive() !== active) hasActive.set(active);
    if (!active && trayOpen()) trayOpen.set(false);
  });

  return (
    <If when={hasActive()}>
      <View
        testID="session-tasks-tray"
        style={{
          maxWidth: 1040,
          width: "100%",
          alignSelf: "center",
          alignItems: "center",
          gap: 8,
          paddingVertical: 6,
        }}
      >
        <Collapsible
          open={trayOpen()}
          reveal={true}
          revealSpring={MOTION_TOKENS.editorial}
          style={{ width: "100%" }}
          content={
            <View testID="session-tasks-list" style={{ width: "100%", gap: 8, paddingBottom: 4 }}>
              <Each of={runningBots()} key={(bot) => bot.childSessionId}>
                {(bot) => (
                  <View
                    role="button"
                    testID={"active-child-" + bot().childSessionId}
                    onPress={() => props.onOpenSubagent?.(bot())}
                    style={{
                      borderRadius: RADIUS.overlay,
                      borderWidth: 1,
                      borderColor: palette().borderStrong,
                      backgroundColor: palette().surface,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      gap: 8,
                    }}
                  >
                    <If when={bot().status === "running"}>
                      <HorizonStreamBar active={true} height={2} />
                    </If>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}>
                        <BotAvatar id={bot().botId} />
                        <StatusChip tone={bot().status === "blocked" ? "warn" : "working"}>
                          {bot().status === "blocked"
                            ? (zh() ? "待回复" : "Waiting")
                            : (zh() ? "运行中" : "Running")}
                        </StatusChip>
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 12,
                            fontWeight: "600",
                            color: palette().ink,
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {bot().task || bot().title}
                        </Text>
                      </View>
                      <If when={formatBotDuration(bot().durationMs, zh()) !== ""}>
                        <Text
                          style={{
                            fontSize: 11,
                            fontFamily: "monospace",
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {formatBotDuration(bot().durationMs, zh())}
                        </Text>
                      </If>
                    </View>
                  </View>
                )}
              </Each>

              <Each of={runningJobs()} key={(item) => item.id}>
                {(job) => (
                  <TaskCard
                    job={job()}
                    ops={props.client.ops}
                    open={Boolean(openIds()[job().id])}
                    onToggle={(next) => openIds.update((map) => ({ ...map, [job().id]: next }))}
                    cancel={async (id) => update(await props.client.ops.cancelJob(id))}
                  />
                )}
              </Each>
            </View>
          }
        >
          <View />
        </Collapsible>

        <View
          role="button"
          testID="session-tasks-pill"
          accessibilityState={{ expanded: trayOpen() }}
          onPress={() => trayOpen.set(!trayOpen())}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            borderRadius: RADIUS.pill,
            borderWidth: 1,
            borderColor: trayOpen() ? palette().ink : palette().borderStrong,
            backgroundColor: palette().surface,
            paddingHorizontal: 14,
            paddingVertical: 6,
          }}
        >
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: RADIUS.pill,
              backgroundColor: hasBlockedBot() ? palette().warn : palette().ok,
            }}
          />
          <Text
            style={{
              fontSize: 12,
              fontWeight: "500",
              color: palette().ink,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {zh() ? `${totalRunning()} 个运行中` : `${totalRunning()} running`}
          </Text>
          <Text style={{ fontSize: 12, color: palette().inkMuted }}>
            {trayOpen() ? "⌄" : "⌃"}
          </Text>
        </View>
      </View>
    </If>
  );
}
