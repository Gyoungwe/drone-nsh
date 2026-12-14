export type OpsTabId = "bots" | "projects" | "schedules" | "compute";
export { BotSquadronTab, countDocStats, type BotSquadronTabProps } from "./BotSquadronTab";
export { ComputeTab, type ComputeTabProps, type HostTestResult } from "./ComputeTab";
export {
  SquadronScheduleScreen,
  type SquadronScheduleScreenProps,
  type SquadronTabId,
} from "./SquadronScheduleScreen";
export { SchedulesTab, type SchedulesTabProps } from "./SchedulesTab";
