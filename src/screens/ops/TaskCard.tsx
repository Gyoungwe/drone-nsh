import { Clipboard, effect, Scroll, signal, Text, View } from "nsh";
import type { ComputeJob, DroneClient } from "../../client";
import { language } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { Fold, InlineBanner, MetaTag, StatusChip, type StatusTone, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { opsT } from "./strings";

type Props = {
  job: ComputeJob;
  ops: DroneClient["ops"];
  projectDir?: string;
  cancel: (id: string) => Promise<ComputeJob | void> | void;
  onDelete?: (id: string) => Promise<void> | void;
  deleting?: boolean;
  result?: (job: ComputeJob, text: string, result: boolean) => void;
  /** Human-readable compute host label (replaces raw hostId like `host-hpc-01`). */
  hostLabel?: string;
  /** Render as a flat hairline row (for ComputeTab single-layer list) instead of a standalone card. */
  flat?: boolean;
  /** Hairline top border when rendered inside a flat list (idx > 0). */
  divided?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
};

const zh = () => language() === "zh";
const missing = () => (zh() ? "未提供" : "Not provided");
const active = (job: ComputeJob) => job.state === "running" || job.state === "queued";
const host = (job: ComputeJob, label?: string) =>
  job.hostId === "local" ? (zh() ? "本机" : "Local") : (label || job.hostId);
const mono = () => ({ fontFamily: "monospace", fontSize: 12, lineHeight: 18, color: palette().ink });
const labelStyle = () => ({ fontSize: 11, fontWeight: "600" as const, color: palette().inkSubtle });
const wellStyle = () => ({
  borderRadius: RADIUS.control,
  borderWidth: 1,
  borderColor: palette().border,
  backgroundColor: palette().canvas,
  paddingHorizontal: 10,
  paddingVertical: 8,
});

function state(job: ComputeJob): [StatusTone, string] {
  switch (job.state) {
    case "running": return ["working", opsT("jobStateRunning")];
    case "succeeded": return ["ok", opsT("jobStateSucceeded")];
    case "failed": return ["err", opsT("jobStateFailed")];
    case "cancelled": return ["warn", opsT("jobStateCancelled")];
    default: return ["idle", opsT("jobStateQueued")];
  }
}

function elapsed(job: ComputeJob, now: number) {
  if (!job.started || (!active(job) && !job.finished)) return job.elapsed;
  const seconds = Math.max(0, Math.floor(((job.finished ?? now) - job.started) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function normalizedProgress(job: ComputeJob): number | undefined {
  if (!active(job) || !Number.isFinite(job.progress) || job.progress <= 0) return undefined;
  const ratio = job.progress > 1 ? job.progress / 100 : job.progress;
  return ratio < 1 ? ratio : undefined;
}

function progressLabel(job: ComputeJob): string | null {
  const ratio = normalizedProgress(job);
  return ratio === undefined ? null : `${Math.round(ratio * 100)}%`;
}

function useOutput(props: Props, expanded: () => boolean) {
  const text = signal("");
  const cursor = signal<string | undefined>(undefined);
  const busy = signal(false);
  const error = signal(false);
  let revision = 0;

  const load = async (id: string, live: boolean, offset?: string) => {
    const request = ++revision;
    busy.set(true);
    error.set(false);
    try {
      const ops = props.ops;
      const logOpts = props.projectDir ? { projectDir: props.projectDir } : undefined;
      const page = !live && ops.getJobPage
        ? await ops.getJobPage(id, offset, logOpts)
        : { text: await ops.getJobLog(id, logOpts), cursor: undefined };
      if (request !== revision) return;
      if (offset) {
        text.set(id.startsWith("direct-") ? `${page.text}${text()}` : `${text()}${page.text}`);
      } else {
        text.set(page.text);
      }
      cursor.set(page.cursor);
    } catch {
      if (request === revision) error.set(true);
    } finally {
      if (request === revision) busy.set(false);
    }
  };

  effect(() => {
    if (!expanded()) return;
    const id = props.job.id;
    const live = active(props.job);
    void props.projectDir;
    text.set(""); cursor.set(undefined);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = async () => {
      await load(id, live);
      if (!stopped && live) timer = setTimeout(follow, 1500);
    };
    void follow();
    return () => {
      stopped = true;
      revision++;
      if (timer !== undefined) clearTimeout(timer);
    };
  });

  return { text, cursor, busy, error, load };
}

function useCopyFlash() {
  const copied = signal(false);
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => () => {
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
  });
  const copy = (value: string) => {
    if (!value) return;
    void Clipboard.writeText(value)
      .then(() => {
        if (disposed) return;
        copied.set(true);
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
          if (!disposed) copied.set(false);
        }, 1800);
      })
      .catch(() => {});
  };
  return { copied, copy };
}

function TaskDetails(props: Props & { expanded: boolean }) {
  const page = useOutput(props, () => props.expanded);
  const cmdCopy = useCopyFlash();
  const outCopy = useCopyFlash();
  const cancelling = signal(false);
  const failed = signal(false);
  let disposed = false;
  effect(() => () => {
    disposed = true;
  });

  const run = async (result: boolean) => {
    if (!result && cancelling()) return;
    failed.set(false);
    if (!result) cancelling.set(true);
    try {
      if (result) {
        const reqJobId = props.job.id, reqProjectDir = props.projectDir;
        const text = await props.ops.getJobResult(reqJobId, reqProjectDir ? { projectDir: reqProjectDir } : undefined);
        if (!disposed && props.job.id === reqJobId && props.projectDir === reqProjectDir) props.result?.(props.job, text, true);
      } else {
        await props.cancel(props.job.id);
      }
    } catch {
      if (!disposed) failed.set(true);
    } finally {
      if (!result && !disposed) cancelling.set(false);
    }
  };

  const displayOutput = () => {
    const raw = page.text();
    if (!raw) return zh() ? "(暂无输出)" : "(No output yet)";
    return active(props.job) ? raw.split("\n").slice(-40).join("\n").slice(-4096) : raw;
  };

  return (
    <View
      testID={"ops-job-log-panel-" + props.job.id}
      style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 10, gap: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted, flex: 1 }}>
          {host(props.job, props.hostLabel) + "  ·  " + (props.job.cwd ?? missing())}
        </Text>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <If when={active(props.job)}>
            <V2Button
              testID={"ops-job-cancel-btn-" + props.job.id}
              variant="secondary"
              size="xs"
              busy={cancelling()}
              disabled={cancelling()}
              onPress={() => void run(false)}
            >
              {cancelling() ? (zh() ? "正在取消…" : "Cancelling…") : opsT("computeCancelJob")}
            </V2Button>
          </If>
          <If when={!!props.result && !!props.job.hasResult && props.job.state === "succeeded"}>
            <V2Button variant="secondary" size="xs" onPress={() => void run(true)}>
              {zh() ? "查看结果" : "View result"}
            </V2Button>
          </If>
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={labelStyle()}>{zh() ? "完整命令" : "Command"}</Text>
          <If when={!!props.job.command}>
            <V2Button
              testID={"ops-job-copy-cmd-" + props.job.id}
              variant="ghost"
              size="xs"
              onPress={() => cmdCopy.copy(props.job.command ?? "")}
            >
              {cmdCopy.copied() ? (zh() ? "已复制" : "Copied") : (zh() ? "复制命令" : "Copy command")}
            </V2Button>
          </If>
        </View>
        <View style={wellStyle()}>
          <Text style={mono()}>
            {props.job.command ?? `${props.job.name} · ${zh() ? "命令未提供" : "Command not provided"}`}
          </Text>
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={labelStyle()}>
            {active(props.job) ? (zh() ? "实时输出 · 自动跟随尾部" : "Live output · auto-follow tail") : (zh() ? "输出" : "Output")}
          </Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <If when={!!page.cursor() && !active(props.job)}>
              <V2Button
                testID={"ops-job-more-btn-" + props.job.id}
                variant="ghost"
                size="xs"
                disabled={page.busy()}
                onPress={() => void page.load(props.job.id, false, page.cursor())}
              >
                {props.job.id.startsWith("direct-") ? (zh() ? "更早输出" : "Earlier output") : (zh() ? "下一段" : "Next page")}
              </V2Button>
            </If>
            <If when={!!page.text()}>
              <V2Button
                testID={"ops-job-copy-out-" + props.job.id}
                variant="ghost"
                size="xs"
                onPress={() => outCopy.copy(page.text())}
              >
                {outCopy.copied() ? (zh() ? "已复制" : "Copied") : (zh() ? "复制输出" : "Copy output")}
              </V2Button>
            </If>
          </View>
        </View>
        <Scroll style={{ ...wellStyle(), maxHeight: 240 }}>
          <Text style={{ ...mono(), color: page.text() ? palette().ink : palette().inkSubtle }}>
            {displayOutput()}
          </Text>
        </Scroll>
      </View>

      <If when={failed() || page.error()}>
        <InlineBanner tone="err">
          {zh() ? "操作失败，请检查连接。" : "Action failed. Check the connection."}
        </InlineBanner>
      </If>
    </View>
  );
}

export function TaskCard(props: Props) {
  const internalOpen = signal(false);
  const expanded = () => (props.open !== undefined ? props.open : internalOpen());
  const toggle = () => {
    const next = !expanded();
    if (props.open === undefined) internalOpen.set(next);
    props.onToggle?.(next);
  };
  const now = signal(Date.now());
  effect(() => {
    if (!active(props.job)) return;
    const timer = setInterval(() => now.set(Date.now()), 1000);
    return () => clearInterval(timer);
  });

  const title = () => (props.job.command || props.job.name).split("\n")[0] ?? props.job.name;
  const pct = () => progressLabel(props.job);
  const exitText = () =>
    !active(props.job) && props.job.exitCode !== undefined
      ? (zh() ? `退出码 ${props.job.exitCode}` : `Exit ${props.job.exitCode}`)
      : null;

  return (
    <View
      testID={"ops-job-row-" + props.job.id}
      style={
        props.flat
          ? {
              borderTopWidth: props.divided ? 1 : 0,
              borderTopColor: palette().border,
              backgroundColor: palette().surface,
              paddingHorizontal: 14,
              paddingVertical: 11,
              gap: 8,
            }
          : {
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: active(props.job) ? palette().borderStrong : palette().border,
              backgroundColor: palette().surface,
              paddingHorizontal: 12,
              paddingVertical: 10,
              gap: 8,
            }
      }
    >
      <If when={props.job.state === "running"}>
        <HorizonStreamBar testID={"ops-job-stream-" + props.job.id} active={true} progress={normalizedProgress(props.job)} height={2} />
      </If>
      <Fold
        borderless
        open={expanded()}
        onToggle={toggle}
        triggerTestID={"ops-job-log-btn-" + props.job.id}
        contentStyle={{ paddingTop: 0 }}
        header={
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}>
            <StatusChip tone={state(props.job)[0]}>{state(props.job)[1]}</StatusChip>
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
              {title()}
            </Text>
            <MetaTag>{host(props.job, props.hostLabel)}</MetaTag>
          </View>
        }
        trailing={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <If when={pct() !== null}>
              <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {pct() ?? ""}
              </Text>
            </If>
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {elapsed(props.job, now())}
            </Text>
            <If when={exitText() !== null}>
              <Text
                style={{
                  fontSize: 11,
                  fontFamily: "monospace",
                  color: props.job.exitCode === 0 ? palette().inkSubtle : palette().destructive,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {exitText() ?? ""}
              </Text>
            </If>
            <If when={!active(props.job) && Boolean(props.onDelete)}>
              <V2Button
                testID={"ops-job-delete-btn-" + props.job.id}
                variant="ghost"
                size="xs"
                accessibilityLabel={zh() ? "删除历史记录" : "Delete job record"}
                disabled={Boolean(props.deleting)}
                onPress={() => void props.onDelete?.(props.job.id)}
              >
                <UiIcon name="trash-2" size={14} color={palette().inkMuted} />
              </V2Button>
            </If>
          </View>
        }
      >
        <TaskDetails
          job={props.job} ops={props.ops} projectDir={props.projectDir}
          cancel={props.cancel} result={props.result} hostLabel={props.hostLabel} expanded={expanded()}
        />
      </Fold>
    </View>
  );
}
