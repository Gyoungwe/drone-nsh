import type { ComputeHost, ComputeJob } from "../client";

/**
 * Upsert an incoming `job_updated` payload (including `pi-lab-tools:task.updated/v1`)
 * into the active compute jobs list without losing prior fields on partial updates.
 */
export function upsertComputeJob(
  list: readonly ComputeJob[],
  updated: ComputeJob,
): ComputeJob[] {
  const idx = list.findIndex((j) => j.id === updated.id);
  if (idx < 0) return [updated, ...list];
  const prev = list[idx]!;
  const merged: ComputeJob = {
    ...prev,
    ...updated,
    projectDir: updated.projectDir ?? prev.projectDir,
    sessionId: updated.sessionId ?? prev.sessionId,
    command: updated.command ?? prev.command,
    started: updated.started ?? prev.started,
    logSnippet: updated.logSnippet ?? prev.logSnippet,
  };
  return list.map((j, i) => (i === idx ? merged : j));
}

/**
 * Merge a freshly fetched `ops.listJobs()` snapshot with existing live jobs so
 * live `pi-lab-tools` tasks pushed via event bus are not wiped before host persistence catches up.
 */
export function mergeRefreshedComputeJobs(
  fetched: readonly ComputeJob[],
  existing: readonly ComputeJob[],
): ComputeJob[] {
  const byId = new Map<string, ComputeJob>();
  for (const job of fetched) byId.set(job.id, job);
  const liveOnly: ComputeJob[] = [];
  for (const job of existing) {
    if (!byId.has(job.id) && (job.state === "running" || job.state === "queued")) {
      liveOnly.push(job);
    }
  }
  return [...liveOnly, ...fetched];
}

export function shouldRefreshComputeHostsForJob(
  hosts: readonly ComputeHost[],
  job: ComputeJob,
): boolean {
  const hostId = job.hostId?.trim();
  if (!hostId || hostId === "local") return false;
  return !hosts.some((h) => h.id === hostId || h.label === hostId);
}
