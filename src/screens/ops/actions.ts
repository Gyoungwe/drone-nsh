import type { Signal } from "nsh";
import type { BotSquadronMember, ComputeHost, ComputeJob, DroneClient, ScheduleEntry } from "../../client";
import type { InsectId } from "../../theme";

export function mergeJob(rows: ComputeJob[], job: ComputeJob) {
  return rows.some(row => row.id === job.id)
    ? rows.map(row => row.id === job.id ? { ...row, ...job } : row)
    : [job, ...rows];
}

type Rows<Item> = Signal<Item[]>;

export function createOpsActions(props: { client: DroneClient }, { bots, schedules, jobs, hosts }: {
  bots: Rows<BotSquadronMember>;
  schedules: Rows<ScheduleEntry>;
  jobs: Rows<ComputeJob>;
  hosts: Rows<ComputeHost>;
}) {
  const handleSaveBotDoc = async (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ): Promise<BotSquadronMember> => {
    const updated = await props.client.ops.updateBotDoc(botId, kind, content);
    bots.set(bots().map((b) => (b.id === updated.id ? updated : b)));
    return updated;
  };

  const pending = new Set<string>();
  const handleToggleSchedule = async (id: string, enabled: boolean) => {
    const before = schedules().find(entry => entry.id === id);
    if (!before || pending.has(id)) return;
    const client = props.client;
    const setEnabled = (value: boolean) => schedules.update(rows =>
      rows.map(entry => entry.id === id ? { ...entry, enabled: value } : entry));
    pending.add(id);
    setEnabled(enabled);
    try {
      const updated = await client.ops.updateSchedule(id, { enabled });
      if (client === props.client) setEnabled(updated.enabled);
    } catch (error) {
      if (client === props.client) {
        setEnabled(before.enabled);
        throw error;
      }
    } finally {
      pending.delete(id);
    }
  };

  const handleCreateSchedule = async (input: {
    botId: InsectId;
    title: string;
    rhythm: string;
  }) => {
    const created = await props.client.ops.createSchedule(input);
    schedules.set([...schedules(), created]);
    return created;
  };

  const handleUpdateScheduleRhythm = async (scheduleId: string, rhythm: string) => {
    const updated = await props.client.ops.updateSchedule(scheduleId, { rhythm });
    schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
    return updated;
  };

  const handleTriggerScheduleNow = async (scheduleId: string) => {
    const updated = await props.client.ops.triggerScheduleNow(scheduleId);
    schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
    return updated;
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    await props.client.ops.deleteSchedule(scheduleId);
    schedules.set(schedules().filter((entry) => entry.id !== scheduleId));
  };

  const handleAddHost = async (input: {
    label: string;
    address: string;
    scheduler: "slurm" | "ssh";
  }) => {
    const created = await props.client.ops.addHost(input);
    hosts.set([...hosts(), created]);
    return created;
  };

  const handleCancelJob = async (jobId: string) => {
    const updated = await props.client.ops.cancelJob(jobId);
    jobs.set(jobs().map((j) => (j.id === updated.id ? updated : j)));
    return updated;
  };

  return {
    handleSaveBotDoc,
    handleToggleSchedule,
    handleCreateSchedule,
    handleUpdateScheduleRhythm,
    handleTriggerScheduleNow,
    handleDeleteSchedule,
    handleAddHost,
    handleCancelJob,
  };
}
