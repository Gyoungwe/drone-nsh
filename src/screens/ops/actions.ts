import type { Signal } from "nsh";
import { botAvatarOverrides, setLocalBotAvatarOverride } from "../../app/bot-avatar-store";
import { normalizeInsectId, type CanonicalInsectId } from "../../assets/insects/registry";
import { isMethodMissingError, type AddComputeHostInput, type BotSquadronMember, type ComputeHost, type ComputeJob, type DroneClient, type ScheduleEntry, type UpdateComputeHostPatch } from "../../client";
import type {
  CalendarItem,
  CreateCalendarItemInput,
  UpdateCalendarItemPatch,
} from "../../client/protocol.generated";
import {
  createCalendarItem as rpcCreateCalendarItem,
  deleteCalendarItem as rpcDeleteCalendarItem,
  updateCalendarItem as rpcUpdateCalendarItem,
} from "../../client/calendar-client";
import type { InsectId } from "../../theme";
import { canonicalBotId } from "./schedule-format";
export { pushScheduleRunToast } from "./rsi-audit-helpers";

export function mergeJob(rows: ComputeJob[], job: ComputeJob) {
  return rows.some(row => row.id === job.id)
    ? rows.map(row => row.id === job.id ? { ...row, ...job } : row)
    : [job, ...rows];
}

type Rows<Item> = Signal<Item[]>;

export function createOpsActions(props: { client: DroneClient; epoch?: () => number }, { bots, schedules, calendarItems, jobs, hosts, epoch, onCalendarMutated, onRoutineMutated }: {
  bots: Rows<BotSquadronMember>;
  schedules: Rows<ScheduleEntry>;
  calendarItems?: Rows<CalendarItem>;
  jobs: Rows<ComputeJob>;
  hosts: Rows<ComputeHost>;
  epoch?: () => number;
  onCalendarMutated?: () => void;
  onRoutineMutated?: () => void;
}) {
  const readEpoch = () => (epoch ?? props.epoch)?.();
  const begin = () => {
    const client = props.client;
    const start = readEpoch();
    return {
      client,
      start,
      isCurrent: () => client === props.client && readEpoch() === start,
    };
  };

  const handleSaveBotDoc = async (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ): Promise<BotSquadronMember> => {
    const { client, isCurrent } = begin();
    const updated = await client.ops.updateBotDoc(botId, kind, content);
    if (isCurrent()) bots.update((rows) => rows.map((b) => (b.id === updated.id ? updated : b)));
    return updated;
  };

  const handleSaveBotAvatar = async (
    botId: InsectId,
    avatar: CanonicalInsectId | null,
  ): Promise<void> => {
    const { client, isCurrent } = begin();
    const key = botId.trim().toLowerCase();
    const prevOverride = botAvatarOverrides()[key] ?? null;
    const prevBot = bots().find((b) => b.id === botId);
    const optimisticAvatar = avatar ?? normalizeInsectId(botId);
    setLocalBotAvatarOverride(botId, avatar);
    bots.update((rows) =>
      rows.map((b) => (b.id === botId ? ({ ...b, avatar: optimisticAvatar } as BotSquadronMember) : b)),
    );
    const opsWithAvatar = client.ops as typeof client.ops & {
      readonly setBotAvatar?: (id: InsectId, next: string | null) => Promise<BotSquadronMember>;
    };
    if (!opsWithAvatar.setBotAvatar) return;
    try {
      const updated = await opsWithAvatar.setBotAvatar(botId, avatar);
      if (isCurrent() && updated) {
        const persistedAvatar = (updated as { avatar?: string | null }).avatar ?? null;
        setLocalBotAvatarOverride(updated.id, persistedAvatar);
        bots.update((rows) => rows.map((b) => (b.id === updated.id ? updated : b)));
      }
    } catch (err) {
      if (isMethodMissingError(err)) return;
      if (isCurrent()) {
        setLocalBotAvatarOverride(botId, prevOverride);
        if (prevBot) {
          bots.update((rows) => rows.map((b) => (b.id === botId ? prevBot : b)));
        }
      }
    }
  };

  const pending = new Map<string, { client: DroneClient; start: number | undefined; token: symbol }>();
  const handleToggleSchedule = async (id: string, enabled: boolean) => {
    const before = schedules().find(entry => entry.id === id);
    const { client, start, isCurrent } = begin();
    const active = pending.get(id);
    if (!before || (active && active.client === client && active.start === start)) return;
    const token = Symbol(id);
    const setEnabled = (value: boolean) => schedules.update(rows =>
      rows.map(entry => entry.id === id ? { ...entry, enabled: value } : entry));
    pending.set(id, { client, start, token });
    setEnabled(enabled);
    try {
      const updated = await client.ops.updateSchedule(id, { enabled });
      if (isCurrent()) {
        onRoutineMutated?.();
        schedules.update((rows) => rows.map((entry) => (entry.id === id ? updated : entry)));
      }
    } catch (error) {
      if (isCurrent()) {
        setEnabled(before.enabled);
        throw error;
      }
    } finally {
      if (pending.get(id)?.token === token) pending.delete(id);
    }
  };

  const handleCreateSchedule = async (input: {
    botId: InsectId | (string & {});
    title: string;
    task?: string;
    rhythm: string;
  }) => {
    const { client, isCurrent } = begin();
    const created = await client.ops.createSchedule({ ...input, botId: canonicalBotId(input.botId) });
    if (isCurrent()) { onRoutineMutated?.(); schedules.update((rows) => [...rows, created]); }
    return created;
  };

  const handleUpdateSchedule = async (
    scheduleId: string,
    patch: { title?: string; task?: string; rhythm?: string; enabled?: boolean },
  ) => {
    const { client, isCurrent } = begin();
    const updated = await client.ops.updateSchedule(scheduleId, patch);
    if (isCurrent()) { onRoutineMutated?.(); schedules.update((rows) => rows.map((entry) => (entry.id === scheduleId ? updated : entry))); }
    return updated;
  };

  const handleUpdateScheduleRhythm = async (scheduleId: string, rhythm: string) =>
    handleUpdateSchedule(scheduleId, { rhythm });

  const handleTriggerScheduleNow = async (scheduleId: string) => {
    const { client, isCurrent } = begin();
    const updated = await client.ops.triggerScheduleNow(scheduleId);
    if (isCurrent()) { onRoutineMutated?.(); schedules.update((rows) => rows.map((entry) => (entry.id === updated.id ? updated : entry))); }
    return updated;
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    const { client, isCurrent } = begin();
    await client.ops.deleteSchedule(scheduleId);
    if (isCurrent()) { onRoutineMutated?.(); schedules.update((rows) => rows.filter((entry) => entry.id !== scheduleId)); }
  };

  const handleCreateCalendarItem = async (input: CreateCalendarItemInput) => {
    const { client, isCurrent } = begin();
    const created = await rpcCreateCalendarItem(client, input);
    if (isCurrent() && calendarItems) {
      onCalendarMutated?.();
      calendarItems.update((rows) => [...rows.filter((r) => r.id !== created.id), created]);
    }
    return created;
  };

  const handleUpdateCalendarItem = async (id: string, patch: UpdateCalendarItemPatch) => {
    const { client, isCurrent } = begin();
    const updated = await rpcUpdateCalendarItem(client, id, patch);
    if (isCurrent() && calendarItems) {
      onCalendarMutated?.();
      calendarItems.update((rows) => rows.map((r) => (r.id === id ? updated : r)));
    }
    return updated;
  };

  const handleDeleteCalendarItem = async (id: string) => {
    const { client, isCurrent } = begin();
    await rpcDeleteCalendarItem(client, id);
    if (isCurrent() && calendarItems) {
      onCalendarMutated?.();
      calendarItems.update((rows) => rows.filter((r) => r.id !== id));
    }
  };

  const handleAddHost = async (input: AddComputeHostInput) => {
    const { client, isCurrent } = begin();
    const created = await client.ops.addHost(input);
    if (isCurrent()) hosts.update((rows) => [...rows, created]);
    return created;
  };

  const handleUpdateHost = async (
    hostId: string,
    patch: UpdateComputeHostPatch,
  ) => {
    const { client, isCurrent } = begin();
    if (!client.ops.updateHost) {
      throw new Error("Current host does not support editing compute hosts");
    }
    const updated = await client.ops.updateHost(hostId, patch);
    if (isCurrent()) hosts.update((rows) => rows.map((h) => (h.id === hostId ? updated : h)));
    return updated;
  };

  const handleDeleteHost = async (hostId: string) => {
    const { client, isCurrent } = begin();
    if (!client.ops.deleteHost) {
      throw new Error("Current host does not support deleting compute hosts");
    }
    await client.ops.deleteHost(hostId);
    if (isCurrent()) hosts.update((rows) => rows.filter((h) => h.id !== hostId));
  };

  const handleCancelJob = async (jobId: string) => {
    const { client, isCurrent } = begin();
    const updated = await client.ops.cancelJob(jobId);
    if (isCurrent()) jobs.update((rows) => rows.map((j) => (j.id === updated.id ? updated : j)));
    return updated;
  };

  const handleDeleteJob = async (jobId: string) => {
    const { client, isCurrent } = begin();
    if (!client.ops.deleteJob) {
      throw new Error("Current host does not support deleting jobs");
    }
    const res = await client.ops.deleteJob(jobId);
    if (isCurrent() && res.deleted) {
      jobs.update((rows) => rows.filter((j) => j.id !== jobId));
    }
    return res;
  };

  const handleClearFinishedJobs = async () => {
    const { client, isCurrent } = begin();
    if (!client.ops.clearFinishedJobs) {
      throw new Error("Current host does not support clearing finished jobs");
    }
    const res = await client.ops.clearFinishedJobs();
    if (isCurrent()) {
      try {
        const next = await client.ops.listJobs();
        if (isCurrent()) jobs.set(next);
      } catch {
        const removed = new Set(res.deletedIds);
        jobs.update((rows) => rows.filter((j) => !removed.has(j.id)));
      }
    }
    return res;
  };

  return {
    handleSaveBotDoc,
    handleSaveBotAvatar,
    handleToggleSchedule,
    handleCreateSchedule,
    handleUpdateSchedule,
    handleUpdateScheduleRhythm,
    handleTriggerScheduleNow,
    handleDeleteSchedule,
    handleCreateCalendarItem,
    handleUpdateCalendarItem,
    handleDeleteCalendarItem,
    handleAddHost,
    handleUpdateHost,
    handleDeleteHost,
    handleCancelJob,
    handleDeleteJob,
    handleClearFinishedJobs,
  };
}
