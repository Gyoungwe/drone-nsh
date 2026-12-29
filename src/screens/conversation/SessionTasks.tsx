import { effect, signal, Text, View } from "nsh";
import { shouldHideBotTextLabel } from "../../app/bot-avatar-store";
import type { ComputeJob, DroneClient, SubagentHandoffSnapshot } from "../../client";
import { language } from "../../i18n";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { ActivityRing, BreathingPulse, IconSwap, isSurfaceActive, isWindowActive, RevealCard } from "../../motion";
import { ActionChip, BloubInsectAvatar, Fold } from "../../primitives";
import { assistantName, CONTROL_HEIGHT, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { TaskCard } from "../ops/TaskCard";

const isActiveJob = (job: ComputeJob) => job.state === "running" || job.state === "queued";
const isActiveBot = (bot: SubagentHandoffSnapshot) =>
  bot.status === "running" || bot.status === "blocked";

function formatClockElapsed(bot: SubagentHandoffSnapshot, nowMs: number): string {
  let elapsedMs: number | undefined;
  if (typeof bot.startedAt === "number" && Number.isFinite(bot.startedAt) && bot.startedAt > 0) {
    elapsedMs = Math.max(0, nowMs - bot.startedAt);
  } else if (typeof bot.durationMs === "number" && Number.isFinite(bot.durationMs) && bot.durationMs >= 0) {
    elapsedMs = bot.durationMs;
  }
  if (elapsedMs === undefined) return "0:00";
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function resolveBotRoleName(bot: SubagentHandoffSnapshot, zh: boolean): string {
  const explicit = bot.roleName?.trim();
  if (explicit && explicit !== "子助手" && explicit.toLowerCase() !== "subagent") {
    return explicit;
  }
  if (bot.botId) {
    const mapped = assistantName(bot.botId, zh);
    if (mapped && mapped !== bot.botId) return mapped;
  }
  return explicit || (zh ? "子助手" : "Subagent");
}

function resolveBotTaskSummary(bot: SubagentHandoffSnapshot, zh: boolean): string {
  const raw = bot.task?.trim() || bot.title?.trim() || "";
  if (raw) {
    for (const line of raw.split(/\r?\n/)) {
      const cleaned = stripInlineMarkdown(line);
      if (cleaned && cleaned !== "子助手" && cleaned.toLowerCase() !== "subagent") return cleaned;
    }
  }
  return zh ? "执行委派任务" : "Running delegated task";
}

function resolveBotCurrentStep(bot: SubagentHandoffSnapshot, zh: boolean): string {
  const direct = stripInlineMarkdown(bot.currentStep ?? "");
  if (direct) return direct;
  if (bot.status === "blocked") {
    return zh ? "等待确认回复…" : "Waiting for reply…";
  }
  const msgs = bot.childMessages ?? [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const steps = msgs[i]?.processSteps;
    if (!steps?.length) continue;
    const runningStep = [...steps].reverse().find((s) => s.status === "running");
    if (runningStep?.label) {
      const cleaned = stripInlineMarkdown(runningStep.label);
      if (cleaned) return cleaned;
    }
    const latestStep = steps[steps.length - 1];
    if (latestStep?.label) {
      const cleaned = stripInlineMarkdown(latestStep.label);
      if (cleaned) return cleaned;
    }
  }
  return "";
}

export interface SessionTasksProps {
  active?: boolean;
  client: DroneClient;
  session: string;
  projectDir?: string;
  activeBots?: readonly SubagentHandoffSnapshot[];
  onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
}

export function SessionTasks(props: SessionTasksProps) {
  const jobs = signal<ComputeJob[]>([]);
  const trayOpen = signal(false);
  const openIds = signal<Record<string, boolean>>({});
  const hasActive = signal(false);
  const trayMounted = signal(false);
  const now = signal(Date.now());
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
    const filter = props.projectDir?.trim()
      ? { sessionId: session, projectDir: props.projectDir.trim() }
      : { sessionId: session };
    void client.ops.listJobs(filter).then(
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
    if (active && !trayMounted()) trayMounted.set(true);
    if (!active && trayOpen()) trayOpen.set(false);
  });

  // Live 1s elapsed timer only while visible, foregrounded, and at least one subagent is actively running
  effect(() => {
    const hasRunningBot = runningBots().some((b) => b.status === "running");
    if (!hasRunningBot || props.active === false || !isWindowActive() || !isSurfaceActive()) return;
    now.set(Date.now());
    const timer = setInterval(() => {
      if (mounted) now.set(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  });

  return (
    <If when={hasActive() || trayMounted()}>
      <RevealCard
        show={hasActive()}
        axis="y"
        distance={6}
        onExited={() => {
          if (!hasActive()) trayMounted.set(false);
        }}
        style={{
          maxWidth: 680,
          width: "100%",
          alignSelf: "center",
          pointerEvents: hasActive() ? "auto" : "none",
        }}
      >
        <View
          testID="session-tasks-tray"
          style={{
            width: "100%",
            alignItems: "center",
            gap: 6,
            paddingVertical: 4,
          }}
        >
        <Fold
          borderless
          hideCaret
          open={trayOpen()}
          onToggle={(next) => trayOpen.set(next)}
          contentStyle={{ width: "100%" }}
        >
          <View testID="session-tasks-list" style={{ width: "100%", gap: 6, paddingBottom: 2 }}>
            <If when={runningBots().length > 0}>
              <View
                testID="session-subagents-compact-tray"
                style={{
                  width: "100%",
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surface,
                  overflow: "hidden",
                }}
              >
                <Each of={runningBots()} key={(bot) => bot.childSessionId}>
                  {(bot, idx) => {
                    const roleName = () => resolveBotRoleName(bot(), zh());
                    const taskSummary = () => resolveBotTaskSummary(bot(), zh());
                    const currentStep = () => resolveBotCurrentStep(bot(), zh());
                    const elapsed = () => formatClockElapsed(bot(), now());

                    return (
                      <View
                        role="button"
                        testID={"active-child-" + bot().childSessionId}
                        onPress={() => props.onOpenSubagent?.(bot())}
                        style={{
                          minHeight: CONTROL_HEIGHT.md,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                          borderTopWidth: idx() === 0 ? 0 : 1,
                          borderTopColor: palette().border,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            minWidth: 0,
                          }}
                        >
                          <BloubInsectAvatar
                            id={bot().botId}
                            size={28}
                            liveEyes={props.active !== false && (bot().status === "running" || bot().status === "blocked")}
                            activityKind={bot().status === "blocked" ? "waiting_user" : "subagent"}
                            accessibilityLabel={roleName()}
                            tooltipLabel={roleName()}
                          />
                          <If when={!shouldHideBotTextLabel("receipt", bot().botId, { displayName: roleName() })}>
                            <Text
                              testID={"active-child-role-" + bot().childSessionId}
                              style={{
                                fontSize: 12,
                                fontWeight: "600",
                                color: palette().ink,
                                flexShrink: 0,
                              }}
                            >
                              {roleName()}
                            </Text>
                          </If>
                          <Text
                            testID={"active-child-task-" + bot().childSessionId}
                            style={{
                              flex: 1,
                              fontSize: 12,
                              color: palette().inkMuted,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {taskSummary()}
                          </Text>
                          <If when={currentStep() !== ""}>
                            <Text
                              testID={"active-child-step-" + bot().childSessionId}
                              style={{
                                maxWidth: 200,
                                fontSize: 11,
                                color: palette().inkSubtle,
                                numberOfLines: 1,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {currentStep()}
                            </Text>
                          </If>
                        </View>

                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            flexShrink: 0,
                          }}
                        >
                          <Text
                            testID={"active-child-timer-" + bot().childSessionId}
                            style={{
                              fontSize: 11,
                              fontFamily: "monospace",
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {elapsed()}
                          </Text>
                          <ActivityRing
                            testID={"active-child-dot-" + bot().childSessionId}
                            kind={bot().status === "blocked" ? "waiting_user" : "subagent"}
                            size={18}
                          />
                        </View>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </If>

            <Each of={runningJobs()} key={(item) => item.id}>
              {(job) => (
                <TaskCard
                  job={job()}
                  ops={props.client.ops}
                  projectDir={props.projectDir}
                  open={Boolean(openIds()[job().id])}
                  onToggle={(next) => openIds.update((map) => ({ ...map, [job().id]: next }))}
                  cancel={async (id) => update(await props.client.ops.cancelJob(id))}
                />
              )}
            </Each>
          </View>
        </Fold>

        <ActionChip
          testID="session-tasks-pill"
          active={trayOpen()}
          label={zh() ? `${totalRunning()} 个运行中` : `${totalRunning()} running`}
          onPress={() => {
            if (!hasActive()) return;
            trayOpen.set(!trayOpen());
          }}
          icon={
            <BreathingPulse
              active={props.active !== false && hasActive() && !hasBlockedBot()}
              color={hasBlockedBot() ? palette().warn : palette().ok}
              size={7}
            />
          }
          trailing={
            <IconSwap swapKey={trayOpen() ? "open" : "closed"} size={14}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {trayOpen() ? "⌄" : "⌃"}
              </Text>
            </IconSwap>
          }
        />
        </View>
      </RevealCard>
    </If>
  );
}
