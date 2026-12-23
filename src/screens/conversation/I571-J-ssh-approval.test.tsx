import { expect, test } from "nsh/test";
import type { PermissionRequest } from "../../client";
import { setLanguage } from "../../i18n";
import { buildApprovalDisplay, type ApprovalRequestInput } from "./approval-display";

const SAMTOOLS_PROBE_LINES = [
  `if command -v samtools >/dev/null 2>&1; then printf 'tool\\tsamtools\\t%s\\n' "$(samtools '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v bcftools >/dev/null 2>&1; then printf 'tool\\tbcftools\\t%s\\n' "$(bcftools '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v bedtools >/dev/null 2>&1; then printf 'tool\\tbedtools\\t%s\\n' "$(bedtools '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v seqkit >/dev/null 2>&1; then printf 'tool\\tseqkit\\t%s\\n' "$(seqkit 'version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v fastp >/dev/null 2>&1; then printf 'tool\\tfastp\\t%s\\n' "$(fastp '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v bwa >/dev/null 2>&1; then printf 'tool\\tbwa\\t%s\\n' "$(bwa  2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v bwa-mem2 >/dev/null 2>&1; then printf 'tool\\tbwa-mem2\\t%s\\n' "$(bwa-mem2 'version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v minimap2 >/dev/null 2>&1; then printf 'tool\\tminimap2\\t%s\\n' "$(minimap2 '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v hisat2 >/dev/null 2>&1; then printf 'tool\\thisat2\\t%s\\n' "$(hisat2 '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v STAR >/dev/null 2>&1; then printf 'tool\\tSTAR\\t%s\\n' "$(STAR '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v salmon >/dev/null 2>&1; then printf 'tool\\tsalmon\\t%s\\n' "$(salmon '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v featureCounts >/dev/null 2>&1; then printf 'tool\\tfeatureCounts\\t%s\\n' "$(featureCounts '-v' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v gatk >/dev/null 2>&1; then printf 'tool\\tgatk\\t%s\\n' "$(gatk '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v blastn >/dev/null 2>&1; then printf 'tool\\tblastn\\t%s\\n' "$(blastn '-version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v diamond >/dev/null 2>&1; then printf 'tool\\tdiamond\\t%s\\n' "$(diamond 'version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v mafft >/dev/null 2>&1; then printf 'tool\\tmafft\\t%s\\n' "$(mafft '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v trimal >/dev/null 2>&1; then printf 'tool\\ttrimal\\t%s\\n' "$(trimal '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `if command -v iqtree2 >/dev/null 2>&1; then printf 'tool\\tiqtree2\\t%s\\n' "$(iqtree2 '--version' 2>&1 | head -n 5 | tr '\\n\\t' ' ')"; fi`,
  `for m in mamba micromamba conda uv; do if command -v $m >/dev/null 2>&1; then printf 'manager\\t%s\\n' "$m"; break; fi; done`,
  `printf 'cpus\\t%s\\n' "$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null)"`,
];
const SAMTOOLS_PROBE_SCRIPT = SAMTOOLS_PROBE_LINES.join("\n");

test("I571-J: 20-line ssh samtools probe separates concise title from verbatim code block", () => {
  const req: PermissionRequest = {
    requestId: "perm-ssh-probe",
    sessionId: "sess-1",
    action: "command",
    subject: `ssh: ${SAMTOOLS_PROBE_SCRIPT}`,
    risk: "high",
    sessionOnly: true,
    explicit: true,
  };
  const model = buildApprovalDisplay(req, true);
  expect(model.kind).toBe("ssh");
  expect(model.title).toBe("在远端主机执行 SSH 命令");
  expect(model.title).not.toContain("samtools");
  expect(model.title).not.toContain("command -v");
  expect(model.riskLabel).toBe("高风险");
  expect(model.riskTone).toBe("high");
  expect(model.command).toBe(SAMTOOLS_PROBE_SCRIPT);
  expect(model.commandLines).toBe(20);
  expect(model.commandLabel).toBe("SSH 脚本 · 20 行");
  expect(model.isCollapsible).toBe(true);
  expect(model.preferWideDialog).toBe(true);
});

test("I571-J: parses Drone remotePermissionMessage notes with host, cwd, tool, and verbatim script", () => {
  const req: ApprovalRequestInput = {
    requestId: "perm-ssh-meta",
    sessionId: "sess-1",
    action: "command",
    subject: `ssh: ${SAMTOOLS_PROBE_SCRIPT}`,
    risk: "high",
    sessionOnly: true,
    explicit: true,
    notes: [
      "This command may be irreversible.",
      "",
      "Host: bio-server",
      "",
      "Cwd: /data/lung-gut",
      "",
      "Tool: bio_environment",
      "",
      `Command: ${SAMTOOLS_PROBE_SCRIPT}`,
    ].join("\n"),
  };
  const model = buildApprovalDisplay(req, true);
  expect(model.title).toBe("在远端主机 bio-server 执行 SSH 命令");
  expect(model.reason).toBe("This command may be irreversible.");
  expect(model.meta.find((m) => m.key === "host")?.value).toBe("bio-server");
  expect(model.meta.find((m) => m.key === "cwd")?.value).toBe("/data/lung-gut");
  expect(model.meta.find((m) => m.key === "tool")?.value).toBe("bio_environment");
  expect(model.command).toBe(SAMTOOLS_PROBE_SCRIPT);
  expect(model.secondaryCommand).toBeUndefined();
});

test("I571-J: flags unresolved SSH target and preserves shell lines that look like Host:/Tool:", () => {
  const scriptWithHostLine = "printf 'Host: not-a-header\\n'\necho done\nTool: literal";
  const req: PermissionRequest = {
    requestId: "perm-ssh-unresolved",
    sessionId: "sess-1",
    action: "command",
    subject: `ssh: ${scriptWithHostLine}`,
    risk: "high",
    explicit: true,
    sessionOnly: true,
    notes: [
      "The SSH target cannot be identified, so this request can only be approved once.",
      "",
      "Host: unresolved target (one-time approval only)",
      "",
      "Tool: ssh",
      "",
      `Command: ${scriptWithHostLine}`,
    ].join("\n"),
  };
  const model = buildApprovalDisplay(req, true);
  const hostItem = model.meta.find((m) => m.key === "host");
  expect(hostItem?.warn).toBe(true);
  expect(hostItem?.value).toBe("未解析主机（仅本次允许）");
  expect(model.command).toBe(scriptWithHostLine);
  expect(model.secondaryCommand).toBeUndefined();
});

test("I571-J: handles routine ssh-host-scope key without treating key string as command", () => {
  const req: PermissionRequest = {
    requestId: "perm-ssh-routine",
    sessionId: "sess-1",
    action: "command",
    subject: "ssh:user@hpc:22:routine",
    risk: "high",
    sessionOnly: true,
    sessionScope: "ssh-host-routine",
    notes: [
      "Allow routine SSH commands on user@hpc:22 for this session only.",
      "",
      "Host: user@hpc:22",
      "",
      "Tool: ssh",
      "",
      "Command: squeue -u user",
    ].join("\n"),
  };
  const model = buildApprovalDisplay(req, true);
  expect(model.title).toBe("允许在远端主机 user@hpc:22 执行常规 SSH 命令");
  expect(model.scopeBadge).toBe("本会话主机范围");
  expect(model.command).toBe("squeue -u user");
  expect(model.command).not.toContain(":routine");
});

test("I571-J: detects mismatched subject vs notes commands and shows all differing payloads verbatim", () => {
  const req: ApprovalRequestInput = {
    requestId: "perm-ssh-mismatch",
    sessionId: "sess-1",
    action: "command",
    command: "echo explicit",
    subject: "ssh: ls -la",
    risk: "high",
    notes: "Host: hpc\n\nCommand: rm -rf /important",
  };
  const model = buildApprovalDisplay(req, true);
  expect(model.command).toBe("echo explicit");
  expect(model.secondaryCommand).toBe("ls -la\n\nrm -rf /important");
});

test("I571-J: handles local shell command, ultra-long single-line command, and file path approval", () => {
  const longCmd = `curl -fsSL https://example.com/${"a".repeat(260)} --output /tmp/data.bin`;
  const longModel = buildApprovalDisplay({
    requestId: "perm-long",
    sessionId: "sess-1",
    action: "command",
    subject: longCmd,
    risk: "high",
  }, true);
  expect(longModel.kind).toBe("command");
  expect(longModel.title).toBe("执行本地终端命令");
  expect(longModel.command).toBe(longCmd);
  expect(longModel.commandLines).toBe(1);
  expect(longModel.commandLabel).toContain("字符");
  expect(longModel.preferWideDialog).toBe(true);

  const pathModel = buildApprovalDisplay({
    requestId: "perm-path",
    sessionId: "sess-1",
    action: "path",
    subject: "/data/project/results/summary.tsv",
    risk: "medium",
    notes: "需要写入分析结果文件。",
  }, true);
  expect(pathModel.kind).toBe("path");
  expect(pathModel.title).toBe("访问工作区文件");
  expect(pathModel.meta.find((m) => m.key === "path")?.value).toBe("/data/project/results/summary.tsv");
  expect(pathModel.reason).toBe("需要写入分析结果文件。");
  expect(pathModel.command).toBeUndefined();
});

test("I571-J: supports English mode, child-bot prefix, and structured args", () => {
  setLanguage("en");
  try {
    const model = buildApprovalDisplay({
      requestId: "perm-en",
      sessionId: "sess-1",
      action: "command",
      subject: "[BioBot] ssh: uname -a",
      risk: "high",
      host: "gpu-01",
      cwd: "/scratch/run",
      args: { timeout: 60 },
    }, false);
    expect(model.title).toBe("Run SSH command on gpu-01");
    expect(model.meta.find((m) => m.key === "source")?.value).toBe("BioBot");
    expect(model.meta.find((m) => m.key === "host")?.value).toBe("gpu-01");
    expect(model.meta.find((m) => m.key === "cwd")?.value).toBe("/scratch/run");
    expect(model.command).toBe("uname -a");
  } finally {
    setLanguage("zh");
  }
});

test("I571-J: preserves compact summary for sbatch_submit without artificial code box", () => {
  const model = buildApprovalDisplay({
    requestId: "perm-slurm-01",
    sessionId: "sess-lung-gut-01",
    action: "sbatch_submit",
    subject: "提交 4×A100 GPU 作业：scvi_lung_gut_v3.sbatch（预计 38 分钟）",
    risk: "high",
    sessionOnly: true,
    notes: "将写入 /scratch/lung-gut/runs/run_042 并占用集群配额 2.5 GPU·h。",
  }, true);
  expect(model.title).toBe("提交 4×A100 GPU 作业：scvi_lung_gut_v3.sbatch（预计 38 分钟）");
  expect(model.reason).toBe("将写入 /scratch/lung-gut/runs/run_042 并占用集群配额 2.5 GPU·h。");
  expect(model.command).toBeUndefined();
  expect(model.preferWideDialog).toBe(false);
});
