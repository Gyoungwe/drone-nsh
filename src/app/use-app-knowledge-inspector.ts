import { batch, signal } from "nsh";
import type {
  BotSquadronMember,
  ComputeJob,
  KnowledgeProposalPreview,
  MemoryItem,
  ResolveKnowledgeProposalOptions,
  ResolveProposalOptions,
  SkillCatalogEntry,
} from "../client";
import { language } from "../i18n";
import { actionError } from "../i18n/feedback";
import type { InsectId } from "../theme";
import { defaultInspectorOpenForRoute, sameMemoryKey, type DroneAppState } from "./app-helpers";
import { createArtifactPreviewActions } from "./artifact-preview-loader";
import { normalizeScopePath } from "./job-project-scope";
import type { AppClientSync } from "./use-app-client-sync";

export interface ResolveMemoryProposalActionOptions extends ResolveProposalOptions {
  /** Guard against cross-session approval races when invoked from a session-scoped surface. */
  readonly expectedSessionId?: string;
}

export function createAppKnowledgeInspector(state: DroneAppState, sync: AppClientSync) {
  const previewActions = createArtifactPreviewActions(state);
  let botDocRequestSeq = 0;
  const resolvingProposalIds = new Set<string>();
  const resolvingKnowledgeProposalIds = new Set<string>();
  const sessionAcceptedBySessionId = signal<Record<string, readonly string[]>>({});

  const recordSessionAccepted = (
    sessionId: string | null | undefined,
    ids: readonly (string | null | undefined)[],
  ) => {
    const sid = sessionId?.trim() ?? "";
    if (!sid) return;
    const additions = ids.map((x) => x?.trim() ?? "").filter(Boolean);
    if (!additions.length) return;
    sessionAcceptedBySessionId.update((prev) => {
      const existing = prev[sid] ?? [];
      const merged = new Set(existing);
      let changed = false;
      for (const itemId of additions) {
        if (!merged.has(itemId)) {
          merged.add(itemId);
          changed = true;
        }
      }
      return changed ? { ...prev, [sid]: [...merged] } : prev;
    });
  };

  const getSessionAcceptedIds = (sessionId: string | null | undefined): readonly string[] => {
    const sid = sessionId?.trim() ?? "";
    return sid ? (sessionAcceptedBySessionId()[sid] ?? []) : [];
  };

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

  const resolveMemoryProposal = async (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveMemoryProposalActionOptions,
  ): Promise<boolean> => {
    const target = state.memoryProposals().find((p) => p.id === id);
    if (!target || (target.status && target.status !== "pending") || resolvingProposalIds.has(id)) {
      return false;
    }

    const expectedSid = options?.expectedSessionId?.trim() ?? "";
    const targetSid = target.sourceSessionId?.trim() ?? "";
    const isLegacy = Boolean((target as { readonly legacyUnscoped?: boolean }).legacyUnscoped);
    if (expectedSid && (isLegacy || targetSid !== expectedSid)) {
      state.proposalError.set(
        language() === "zh"
          ? "该记忆提案不属于当前会话，已阻止跨会话操作。"
          : "This memory proposal belongs to another session; cross-session action blocked.",
      );
      return false;
    }
    const bucketSessionId = targetSid || expectedSid || "";

    const rawSourceCwd = target.sourceProjectCwd?.trim();
    const normalizedSourceCwd = rawSourceCwd ? normalizeScopePath(rawSourceCwd) : "";
    if (action === "accept_project" && rawSourceCwd && !normalizedSourceCwd) {
      state.proposalError.set(
        language() === "zh"
          ? "来源项目路径无效，已阻止写入。"
          : "Invalid source project path; write blocked.",
      );
      return false;
    }
    const candidateCwd =
      normalizedSourceCwd ||
      normalizeScopePath(options?.projectCwd) ||
      normalizeScopePath(state.activeCwd()) ||
      undefined;
    const resolvedOptions: ResolveProposalOptions = {
      projectCwd: action === "accept_project" ? candidateCwd : undefined,
      ...(expectedSid ? { expectedSessionId: expectedSid } : {}),
      editedTitle: options?.editedTitle,
      editedContent: options?.editedContent,
      suggestedType: options?.suggestedType ?? target.suggestedType,
      host: options?.host ?? target.host,
      idempotencyKey: options?.idempotencyKey ?? `mem-prop:${id}:${action}`,
    };

    const nextScope: "project" | "global" = action === "accept_project" ? "project" : "global";
    const patchResolved = (list: typeof state.memoryProposals extends () => infer T ? T : never) =>
      list.map((p) =>
        p.id === id
          ? {
              ...p,
              status: action === "dismiss" ? ("dismissed" as const) : ("accepted" as const),
              ...(action !== "dismiss"
                ? {
                    title: resolvedOptions.editedTitle ?? p.title,
                    summary: resolvedOptions.editedContent ?? p.summary,
                    suggestedScope: nextScope,
                    suggestedLayer: nextScope,
                  }
                : {}),
            }
          : p,
      );

    state.proposalError.set(null);
    sync.bumpMemoryProposalsSeq();
    const cur = state.client();
    if (cur.memory) {
      resolvingProposalIds.add(id);
      try {
        const created = await cur.memory.resolveProposal(id, action, resolvedOptions);
        if (state.client() !== cur) return false;
        sync.bumpMemoryProposalsSeq();
        batch(() => {
          state.memoryProposals.update(patchResolved);
          if (created) {
            state.memoryItems.update((list) => [
              created,
              ...list.filter((m) => !sameMemoryKey(m, created)),
            ]);
          }
          if (action !== "dismiss") {
            recordSessionAccepted(bucketSessionId, [created?.id, `mem-prop-${id}`]);
            state.memoryRevision.update((n) => n + 1);
          }
        });
        return true;
      } catch (err) {
        if (state.client() !== cur) return false;
        const curRoute = state.route();
        const curFocused = state.focusedSessionId?.()?.trim() ?? "";
        const curSid = curRoute === "conversation" ? (curFocused || state.activeSessionId()?.trim() || "") : curFocused;
        if (expectedSid && (curRoute === "knowledge" || curSid !== expectedSid)) return false;
        state.proposalError.set(
          actionError(
            err,
            "无法处理该记忆提案，请检查目标项目目录和写入权限后重试。",
            "Could not resolve memory proposal. Check the target project path and permissions.",
          ),
        );
        return false;
      } finally {
        resolvingProposalIds.delete(id);
      }
    } else {
      batch(() => {
        state.memoryProposals.update(patchResolved);
        if (action !== "dismiss") {
          const created: MemoryItem = {
            id: `mem-prop-${id}`,
            scope: nextScope,
            title: resolvedOptions.editedTitle ?? target.title,
            content: resolvedOptions.editedContent ?? target.summary,
            projectCwd: nextScope === "project" ? resolvedOptions.projectCwd : undefined,
            updatedAt: Date.now(),
          };
          state.memoryItems.update((list) => [
            created,
            ...list.filter((m) => !sameMemoryKey(m, created)),
          ]);
          recordSessionAccepted(bucketSessionId, [created.id, `mem-prop-${id}`]);
          state.memoryRevision.update((n) => n + 1);
        }
      });
      return true;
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
    if (!target || (target.status && target.status !== "pending") || resolvingKnowledgeProposalIds.has(id)) {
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

  const openBotDocEditor = (bot: BotSquadronMember, docKind: "soul" | "memory") => {
    botDocRequestSeq += 1;
    batch(() => {
      previewActions.invalidateArtifactPreview();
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
      previewActions.invalidateArtifactPreview();
      state.previewArtifact.set(null);
      state.customInspector.set({ kind: "job-log", job, logText, result });
      state.inspectorOpen.set(true);
    });
  };

  const openSkillPreview = (skill: SkillCatalogEntry) => {
    if (state.botDocClosingBlocked()) return;
    batch(() => {
      previewActions.invalidateArtifactPreview();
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
    sessionAcceptedBySessionId,
    getSessionAcceptedIds,
    previewKnowledgeProposal,
    resolveKnowledgeProposal,
    openFilePreview: previewActions.openFilePreview,
    openAttachmentPreview: previewActions.openAttachmentPreview,
    closeArtifactPreview: previewActions.closeArtifactPreview,
    invalidateArtifactPreview: previewActions.invalidateArtifactPreview,
    openBotDocEditor,
    saveBotDoc,
    openJobLogInspector,
    openSkillPreview,
    closeCustomInspector,
    requestCloseCustomInspector,
  };
}
