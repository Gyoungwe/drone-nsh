import { language } from "../../i18n";

const OPS_ZH = {
  drawerTitle: "运维与算力",
  tabsAria: "运维页签",
  tabBots: "编队",
  tabProjects: "项目",
  tabSchedules: "日程",
  tabCompute: "算力",
  botStatusRunning: "运行中",
  botStatusCompleted: "已完成",
  botStatusBlocked: "待审批",
  botStatusIdle: "待命",
  botSwitchAction: "切换视角",
  botEmpty: "暂无编队成员",
  projectTrusted: "受信任",
  projectUntrusted: "未验证",
  projectSessions: "{count} 会话",
  projectSelectAction: "设为工作区",
  projectEmpty: "暂无项目空间",
  scheduleNextRun: "下次：{time}",
  scheduleOutcomePass: "通过",
  scheduleOutcomeIssue: "异常",
  scheduleOutcomeBlocked: "阻塞",
  scheduleEnabled: "已启用",
  schedulePaused: "已暂停",
  scheduleEmpty: "暂无定时日程",
  computeHostsHeading: "算力主机",
  computePlotTitle: "主机资源占用 (%)",
  computeCpu: "CPU",
  computeMem: "内存",
  computeOnline: "在线",
  computeOffline: "离线",
  computeJobsHeading: "作业队列",
  computeEmptyHosts: "暂无算力主机",
  computeEmptyJobs: "暂无运行作业",
  jobStateQueued: "排队中",
  jobStateRunning: "运行中",
  jobStateSucceeded: "已完成",
  jobStateFailed: "失败",
  jobStateCancelled: "已取消",
  loading: "加载中…",
} as const;

type OpsStringKey = keyof typeof OPS_ZH;

const OPS_EN: Record<OpsStringKey, string> = {
  drawerTitle: "Ops & Compute",
  tabsAria: "Operations tabs",
  tabBots: "Bots",
  tabProjects: "Projects",
  tabSchedules: "Schedules",
  tabCompute: "Compute",
  botStatusRunning: "Running",
  botStatusCompleted: "Completed",
  botStatusBlocked: "Blocked",
  botStatusIdle: "Idle",
  botSwitchAction: "Focus",
  botEmpty: "No squadron bots available",
  projectTrusted: "Trusted",
  projectUntrusted: "Untrusted",
  projectSessions: "{count} sessions",
  projectSelectAction: "Set cwd",
  projectEmpty: "No project spaces",
  scheduleNextRun: "Next: {time}",
  scheduleOutcomePass: "Pass",
  scheduleOutcomeIssue: "Issue",
  scheduleOutcomeBlocked: "Blocked",
  scheduleEnabled: "Enabled",
  schedulePaused: "Paused",
  scheduleEmpty: "No schedules configured",
  computeHostsHeading: "Compute Hosts",
  computePlotTitle: "Host Utilization (%)",
  computeCpu: "CPU",
  computeMem: "MEM",
  computeOnline: "Online",
  computeOffline: "Offline",
  computeJobsHeading: "Job Queue",
  computeEmptyHosts: "No compute hosts",
  computeEmptyJobs: "No active jobs",
  jobStateQueued: "Queued",
  jobStateRunning: "Running",
  jobStateSucceeded: "Succeeded",
  jobStateFailed: "Failed",
  jobStateCancelled: "Cancelled",
  loading: "Loading…",
};

export function opsT(
  key: OpsStringKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const dict = language() === "zh" ? OPS_ZH : OPS_EN;
  const template = dict[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const val = vars[name];
    return val === undefined ? `{${name}}` : String(val);
  });
}
