import { batch } from "nsh";
import type {
  BotSquadronMember,
  ComputeJob,
  KnowledgeProposalPreview,
  MemoryItem,
  ResolveKnowledgeProposalOptions,
  ResolveProposalOptions,
  SkillCatalogEntry,
  WorkspaceEntry,
} from "../client";
import { language } from "../i18n";
import { actionError } from "../i18n/feedback";
import type { AttachmentChipItem } from "../screens/conversation";
import { resolveWorkspaceFilePath } from "../screens/projects/project-helpers";
import type { InsectId } from "../theme";
import {
  defaultInspectorOpenForRoute,
  fileExtensionKind,
  sameMemoryKey,
  type DroneAppState,
} from "./app-helpers";
import { detectArtifactFormat } from "./artifact-preview-format";
import type { AppClientSync } from "./use-app-client-sync";

export function createAppKnowledgeInspector(state: DroneAppState, sync: AppClientSync) {
  let artifactPreviewSeq = 0;
  let botDocRequestSeq = 0;
  const resolvingProposalIds = new Set<string>();
  const resolvingKnowledgeProposalIds = new Set<string>();

  const saveMemoryItem = (input: {
    id?: string;
    scope: "project" | "global";
    title: string;
    content: string;
  }) => {
    const cur = state.client();
    const payload = {
      id: input.id,
      scope: input.scope,
      title: input.title,
      content: input.content,
      projectCwd: input.scope === "project" ? state.activeCwd() : undefined,
    };
    if (cur.memory) {
      void cur.memory
        .upsert(payload)
        .then((saved) => {
          if (state.client() !== cur) return;
          state.memoryItems.update((list) => {
            const exists = list.some((m) => sameMemoryKey(m, saved));
            return exists
              ? list.map((m) => (sameMemoryKey(m, saved) ? saved : m))
              : [saved, ...list];
          });
        })
        .catch(() => {});
    } else {
      const saved: MemoryItem = {
        id: input.id ?? `mem-${Date.now()}`,
        scope: input.scope,
        title: input.title,
        content: input.content,
        projectCwd: payload.projectCwd,
        updatedAt: Date.now(),
      };
      state.memoryItems.update((list) => [
        saved,
        ...list.filter((m) => !sameMemoryKey(m, saved)),
      ]);
    }
  };

  const resolveMemoryProposal = (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => {
    const target = state.memoryProposals().find((p) => p.id === id);
    if (!target || target.status !== "pending" || resolvingProposalIds.has(id)) return;

    const targetCwd =
      target.sourceProjectCwd?.trim() ||
      options?.projectCwd?.trim() ||
      state.activeCwd().trim() ||
      undefined;
    const resolvedOptions: ResolveProposalOptions = {
      projectCwd: action === "accept_project" ? targetCwd : undefined,
      editedTitle: options?.editedTitle,
      editedContent: options?.editedContent,
      suggestedType: options?.suggestedType ?? target.suggestedType,
      host: options?.host ?? target.host,
      idempotencyKey: options?.idempotencyKey,
    };

    state.proposalError.set(null);
    const cur = state.client();
    if (cur.memory) {
      resolvingProposalIds.add(id);
      void cur.memory
        .resolveProposal(id, action, resolvedOptions)
        .then((created) => {
          if (state.client() !== cur) return;
          batch(() => {
            state.memoryProposals.update((list) =>
              list.map((p) =>
                p.id === id
                  ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" }
                  : p,
              ),
            );
            if (created) {
              state.memoryItems.update((list) => [
                created,
                ...list.filter((m) => !sameMemoryKey(m, created)),
              ]);
            }
            if (action !== "dismiss") {
              state.memoryRevision.update((n) => n + 1);
            }
          });
        })
        .catch((err) => {
          if (state.client() !== cur) return;
          state.proposalError.set(
            actionError(
              err,
              "无法处理该记忆提案，请检查目标项目目录和写入权限后重试。",
              "Could not resolve memory proposal. Check the target project path and permissions.",
            ),
          );
        })
        .finally(() => {
          resolvingProposalIds.delete(id);
        });
    } else {
      batch(() => {
        state.memoryProposals.update((list) =>
          list.map((p) =>
            p.id === id
              ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" }
              : p,
          ),
        );
        if (action !== "dismiss") {
          const scope = action === "accept_project" ? "project" : "global";
          const created: MemoryItem = {
            id: `mem-prop-${id}`,
            scope,
            title: resolvedOptions.editedTitle ?? target.title,
            content: resolvedOptions.editedContent ?? target.summary,
            projectCwd: scope === "project" ? resolvedOptions.projectCwd : undefined,
            updatedAt: Date.now(),
          };
          state.memoryItems.update((list) => [
            created,
            ...list.filter((m) => !sameMemoryKey(m, created)),
          ]);
          state.memoryRevision.update((n) => n + 1);
        }
      });
    }
  };

  const previewKnowledgeProposal = async (
    id: string,
    projectCwd?: string,
  ): Promise<KnowledgeProposalPreview> => {
    const target = state.knowledgeProposals().find((p) => p.id === id);
    const resolvedCwd = projectCwd?.trim() || target?.sourceProjectCwd?.trim() || undefined;
    return state.client().knowledge.previewProposal(id, resolvedCwd);
  };

  const resolveKnowledgeProposal = async (
    id: string,
    decision: "accept" | "reject",
    options?: ResolveKnowledgeProposalOptions,
  ): Promise<boolean> => {
    const target = state.knowledgeProposals().find((p) => p.id === id);
    if (!target || target.status !== "pending" || resolvingKnowledgeProposalIds.has(id)) {
      return false;
    }

    const proposalHash = options?.proposalHash ?? target.proposalHash;
    const projectCwd = options?.projectCwd?.trim() || target.sourceProjectCwd?.trim() || undefined;
    const resolvedOptions: ResolveKnowledgeProposalOptions = {
      ...(proposalHash ? { proposalHash } : {}),
      ...(projectCwd ? { projectCwd } : {}),
    };

    state.proposalError.set(null);
    const cur = state.client();
    resolvingKnowledgeProposalIds.add(id);
    try {
      const res = await cur.knowledge.resolveProposal(id, decision, resolvedOptions);
      if (state.client() !== cur) return false;
      batch(() => {
        state.knowledgeProposals.update((list) =>
          list.map((p) =>
            p.id === id
              ? { ...p, status: decision === "reject" ? "rejected" : "applied" }
              : p,
          ),
        );
        if (decision === "accept") {
          state.knowledgeFocusPath.set(res.targetPath ?? target.targetPath);
          state.knowledgeRevision.update((n) => n + 1);
        }
      });
      return true;
    } catch (err) {
      if (state.client() !== cur) return false;
      const code = (err as { code?: unknown } | null)?.code;
      const msg = err instanceof Error ? err.message : String(err ?? "");
      const isConflict =
        code === "CONFLICT" || /conflict|hash mismatch|modified externally/i.test(msg);
      state.proposalError.set(
        isConflict
          ? language() === "zh"
            ? "知识提案发生冲突（CONFLICT）：提案已过期或目标笔记已被外部修改，请重新预览确认后再采纳。"
            : "Proposal conflict (CONFLICT): the proposal or target note changed externally. Preview again before accepting."
          : actionError(
              err,
              "无法处理该知识提案，请检查知识库路径与写入权限后重试。",
              "Could not resolve knowledge proposal. Check the knowledge base path and write permissions.",
            ),
      );
      if (isConflict) {
        void sync.refreshKnowledgeProposals(cur);
      }
      return false;
    } finally {
      resolvingKnowledgeProposalIds.delete(id);
    }
  };

  const openArtifactPath = async (info: {
    id: string;
    title: string;
    path: string;
    kind?: string;
    subtitle?: string;
  }) => {
    const seq = ++artifactPreviewSeq;
    const cur = state.client();
    const fmt = detectArtifactFormat(info.path || info.title);
    const displayKind = info.kind ?? fileExtensionKind(info.title || info.path);
    state.inspectorOpen.set(true);

    // Binary, image, and PDF files are rendered directly from their local path (never read as UTF-8 text).
    if (fmt.skipTextRead) {
      state.previewArtifact.set({
        id: info.id,
        title: info.title,
        kind: displayKind,
        subtitle: info.subtitle ?? info.path,
        path: info.path,
        webviewUrl: fmt.kind === "pdf" ? info.path : null,
        webviewKind: fmt.kind === "pdf" ? "pdf" : undefined,
        loading: false,
        error: null,
      });
      return;
    }

    const isHtml = fmt.kind === "html";
    state.previewArtifact.set({
      id: info.id,
      title: info.title,
      kind: displayKind,
      subtitle: info.subtitle ?? info.path,
      path: info.path,
      webviewUrl: isHtml ? info.path : null,
      webviewKind: isHtml ? "html" : undefined,
      loading: true,
      error: null,
    });

    try {
      const content = await cur.workspace.readFile(info.path);
      if (
        seq === artifactPreviewSeq &&
        state.client() === cur &&
        state.previewArtifact()?.id === info.id
      ) {
        state.previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: displayKind,
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          webviewUrl: isHtml ? info.path : null,
          webviewKind: isHtml ? "html" : undefined,
          content,
          loading: false,
          error: null,
        });
      }
    } catch (err) {
      if (
        seq === artifactPreviewSeq &&
        state.client() === cur &&
        state.previewArtifact()?.id === info.id
      ) {
        state.previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: displayKind,
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          webviewUrl: isHtml ? info.path : null,
          webviewKind: isHtml ? "html" : undefined,
          loading: false,
          error: actionError(
            err,
            "无法预览文件，请检查文件是否可用。",
            "Check that the file is available for preview.",
          ),
        });
      }
    }
  };

  const openFilePreview = (entry: WorkspaceEntry) => {
    if (entry.kind === "dir") return;
    void openArtifactPath({
      id: `file:${entry.path}`,
      title: entry.name,
      path: resolveWorkspaceFilePath(state.activeCwd(), entry.path),
      kind: fileExtensionKind(entry.name),
      subtitle: entry.path,
    });
  };

  const openAttachmentPreview = (attachment: AttachmentChipItem) => {
    void openArtifactPath({
      id: `att:${attachment.id}`,
      title: attachment.name,
      path: attachment.path,
      kind: attachment.kind.toUpperCase(),
      subtitle: attachment.path,
    });
  };

  const closeArtifactPreview = () => {
    artifactPreviewSeq += 1;
    state.previewArtifact.set(null);
  };

  const openBotDocEditor = (bot: BotSquadronMember, docKind: "soul" | "memory") => {
    botDocRequestSeq += 1;
    batch(() => {
      artifactPreviewSeq += 1;
      state.previewArtifact.set(null);
      state.customInspector.set({
        kind: "bot-doc",
        bot,
        docKind,
        requestSeq: botDocRequestSeq,
      });
      state.inspectorOpen.set(true);
    });
  };

  const saveBotDoc = async (botId: InsectId, docKind: "soul" | "memory", content: string) => {
    const cur = state.client();
    const updated = await cur.ops.updateBotDoc(botId, docKind, content);
    if (state.client() !== cur) return updated;
    const inspector = state.customInspector();
    if (inspector?.kind === "bot-doc" && inspector.bot.id === updated.id) {
      // Preserve inspector.docKind so an in-flight SOUL save resolving after switching
      // to MEMORY never hijacks the inspector back to SOUL.
      state.customInspector.set({ ...inspector, bot: updated });
    }
    state.squadronRevision.update((n) => n + 1);
    return updated;
  };

  const openJobLogInspector = (job: ComputeJob, logText: string, result = false) => {
    if (state.botDocClosingBlocked()) return;
    batch(() => {
      artifactPreviewSeq += 1;
      state.previewArtifact.set(null);
      state.customInspector.set({ kind: "job-log", job, logText, result });
      state.inspectorOpen.set(true);
    });
  };

  const openSkillPreview = (skill: SkillCatalogEntry) => {
    if (state.botDocClosingBlocked()) return;
    batch(() => {
      artifactPreviewSeq += 1;
      state.previewArtifact.set(null);
      state.customInspector.set({ kind: "skill", skill });
      state.inspectorOpen.set(true);
    });
  };

  const closeCustomInspector = () => {
    batch(() => {
      state.customInspector.set(null);
      if (!defaultInspectorOpenForRoute(state.route())) {
        state.inspectorOpen.set(false);
      }
    });
  };

  const requestCloseCustomInspector = () => {
    if (state.botDocClosingBlocked()) return false;
    closeCustomInspector();
    return true;
  };

  return {
    saveMemoryItem,
    resolveMemoryProposal,
    previewKnowledgeProposal,
    resolveKnowledgeProposal,
    openFilePreview,
    openAttachmentPreview,
    closeArtifactPreview,
    invalidateArtifactPreview: () => {
      artifactPreviewSeq += 1;
    },
    openBotDocEditor,
    saveBotDoc,
    openJobLogInspector,
    openSkillPreview,
    closeCustomInspector,
    requestCloseCustomInspector,
  };
}
