import { host, mount, signal, Text, View } from "nsh";
import type {
  ComputeHost,
  ComputeJob,
  KnowledgeProposal,
  MemoryItem,
  MemoryProposal,
  WorkspaceEntry,
} from "../../../../src/client/types";
import { applyDroneTheme, palette } from "../../../../src/theme";
import {
  RightInspectorPane,
  type ArtifactPreviewInfo,
  type InspectorTabId,
} from "../../../../src/screens/shell/RightInspectorPane";

applyDroneTheme();

const SAMPLE_FILES: readonly WorkspaceEntry[] = [
  { path: "/research/lung/scripts", name: "scripts", kind: "dir" },
  { path: "/research/lung/deseq2.R", name: "deseq2.R", kind: "file", size: 3_240 },
];

const SAMPLE_HOSTS: readonly ComputeHost[] = [
  {
    id: "hpc-slurm-1",
    label: "BioHPC Slurm",
    address: "login.biohpc.edu",
    scheduler: "slurm",
    online: true,
    cpuUsage: 42,
    memUsage: 68,
  },
];

const SAMPLE_JOBS: readonly ComputeJob[] = [
  {
    id: "job-4091",
    hostId: "hpc-slurm-1",
    projectDir: "/research/lung",
    name: "scvi_train_gpu",
    state: "failed",
    progress: 74,
    elapsed: "18m 12s",
    exitCode: 137,
    command: "python scripts/run_scvi.py --epochs 400",
    logSnippet:
      "Epoch 296/400: loss=412.5\nCUDA out of memory. Tried to allocate 2.40 GiB\nslurmstepd: error: Detected 1 oom_kill event",
  },
  {
    id: "job-4092",
    hostId: "hpc-slurm-1",
    projectDir: "/research/lung",
    name: "harmony_align",
    state: "running",
    progress: 55,
    elapsed: "06m 04s",
    logSnippet: "Iteration 12 converged",
  },
  {
    id: "job-other-proj",
    hostId: "hpc-slurm-1",
    projectDir: "/research/other",
    name: "other_project_secret_job",
    state: "failed",
    progress: 20,
    elapsed: "02m 01s",
    logSnippet: "OTHER_PROJECT_LOG_LEAK",
  },
  {
    id: "job-unscoped",
    hostId: "hpc-slurm-1",
    name: "legacy_unscoped_job",
    state: "running",
    progress: 10,
    elapsed: "01m 00s",
    cwd: "/scratch/remote/dir",
    logSnippet: "UNSCOPED_REMOTE_LOG",
  },
];

const SAMPLE_MEMORIES: readonly MemoryItem[] = [
  {
    id: "mem-1",
    scope: "project",
    title: "scVI 潜空间维度",
    content: "使用 n_latent=30 且 gene_likelihood='nb' 保持稀有细胞亚群召回率。",
    updatedAt: 1_765_500_000_000,
  },
];

const SAMPLE_KNOWLEDGE_PROPOSALS: readonly KnowledgeProposal[] = [
  {
    id: "kp-1",
    proposalHash: "hash-kp-1",
    kind: "update",
    targetPath: "protocols/scvi-integration.md",
    title: "更新 scVI 批次校正参数",
    summary: "补充 OOM 降 batch_size 建议",
    status: "pending",
    createdAt: "2026-12-16T00:00:00Z",
  },
];

const SAMPLE_MEMORY_PROPOSALS: readonly MemoryProposal[] = [
  {
    id: "mp-1",
    sourcePath: "sessions/lung-01",
    sourceSessionId: "sess-lung",
    sourceProjectCwd: "/research/lung",
    title: "默认使用 Harmony + scVI 双基准",
    summary: "每次单细胞整合对比 iLISI/cLISI",
    suggestedScope: "project",
    status: "pending",
  },
];

function Wave2InspectorHarness() {
  const params = (host.params ?? {}) as { defaultTab?: InspectorTabId };
  const previewArtifact = signal<ArtifactPreviewInfo | null>(null);
  const compactCount = signal(0);
  const linkSelected = signal("");
  const troubleshootLog = signal("");
  const mentionedLog = signal("");

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().canvas }}>
      <View style={{ flex: 1, padding: 12, gap: 6 }}>
        <Text testID="diag-compact" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {`compact:${compactCount()}`}
        </Text>
        <Text testID="diag-link" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {`link:${linkSelected()}`}
        </Text>
        <Text testID="diag-troubleshoot" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {`troubleshoot:${troubleshootLog()}`}
        </Text>
        <Text testID="diag-mention" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {`mention:${mentionedLog()}`}
        </Text>
      </View>
      <RightInspectorPane
        mode="conversation"
        defaultTab={params.defaultTab ?? "overview"}
        sessionId="sess-lung"
        activeProjectCwd="/research/lung"
        workspaceFiles={SAMPLE_FILES}
        workspacePath="/research/lung"
        onSelectFile={(entry) =>
          previewArtifact.set({
            id: entry.path,
            title: entry.name,
            kind: entry.kind,
            subtitle: entry.path,
          })
        }
        onMentionFile={(entry) => mentionedLog.set(entry.path)}
        contextUsage={{ usedTokens: 48_000, maxTokens: 200_000, ratio: 0.24 }}
        onCompactContext={() => compactCount.set(compactCount() + 1)}
        isRunning={true}
        stageSummary="执行肺肠轴单细胞整合"
        todos={[
          { id: "t1", label: "质控过滤", done: true, status: "completed" },
          { id: "t2", label: "scVI 批次校正", done: false, status: "in_progress" },
          { id: "t3", label: "差异表达分析", done: false, status: "pending" },
        ]}
        subagents={[
          { id: "sub-1", name: "分析助手", status: "running", summary: "检查 OOM 日志" },
        ]}
        linkedNotes={[
          {
            id: "note-1",
            path: "protocols/deseq2-wald.md",
            title: "DESeq2 Wald 检验手册",
            summary: "批次效应作为协变量纳入设计矩阵 ~ batch + condition",
            backlinkCount: 4,
          },
        ]}
        matchedMemories={SAMPLE_MEMORIES}
        linkedPapers={[
          {
            id: "paper-1",
            title: "Benchmarking atlas-level data integration",
            authors: "Luecken et al.",
            year: 2022,
            doi: "10.1038/s41592-021-01336-8",
            annotationCount: 3,
          },
        ]}
        knowledgeProposals={SAMPLE_KNOWLEDGE_PROPOSALS}
        memoryProposals={SAMPLE_MEMORY_PROPOSALS}
        onSelectLink={(target) => linkSelected.set(`${target.kind}:${target.id}`)}
        computeHosts={SAMPLE_HOSTS}
        computeJobs={SAMPLE_JOBS}
        onSendJobToAssistant={(payload) =>
          troubleshootLog.set(`${payload.jobId}|${payload.hostLabel}|${payload.state}|${payload.logTail}`)
        }
        previewArtifact={previewArtifact()}
        artifactPreviewSlot={
          <Text testID="external-artifact-slot" style={{ fontSize: 12, color: palette().ink }}>
            {`ExternalSlot:${previewArtifact()?.title ?? ""}`}
          </Text>
        }
        onCloseArtifactPreview={() => previewArtifact.set(null)}
      />
    </View>
  );
}

mount(Wave2InspectorHarness);
export default Wave2InspectorHarness;
