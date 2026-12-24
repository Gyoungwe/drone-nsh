import { signal, type JSX } from "nsh";
import type { ChatMessage, DroneClient, WorkspaceEntry } from "../client";
import { language } from "../i18n";
import { droneToast } from "../primitives/ToastHost";
import { deriveSessionRecentArtifacts } from "../screens/conversation/turn-deliverables";
import { ArtifactPreviewSlot } from "./ArtifactPreviewSlot";
import { inspectorTargetSessionId } from "./session-focus-helpers";
import { getSessionMessageLru } from "./session-message-lru";
import type { DroneAppController } from "./use-drone-app";
import type { Wave2LinkageController } from "./DroneAppMainStage";

const MAX_TRACKED_SESSIONS = 32;
const recentArtifactsBySessionId = signal<Record<string, readonly WorkspaceEntry[]>>({});

function sameArtifactsList(
  a: readonly WorkspaceEntry[] | undefined,
  b: readonly WorkspaceEntry[],
): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.path !== b[i]!.path || a[i]!.name !== b[i]!.name) return false;
  }
  return true;
}

/** Publish the active session's derived turn deliverables into the reactive inspector map. */
export function publishSessionRecentArtifacts(
  sessionId: string | null | undefined,
  messages: readonly ChatMessage[],
  cwd?: string,
): void {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return;
  const next = deriveSessionRecentArtifacts(messages, cwd);
  const current = recentArtifactsBySessionId();
  if (sameArtifactsList(current[sid], next)) return;

  const updated: Record<string, readonly WorkspaceEntry[]> = { ...current, [sid]: next };
  const keys = Object.keys(updated);
  if (keys.length > MAX_TRACKED_SESSIONS) {
    delete updated[keys[0]!];
  }
  recentArtifactsBySessionId.set(updated);
}

/** Read deduplicated session deliverables for RightInspectorPane `recentArtifacts`. */
export function sessionRecentArtifactsFor(
  sessionId: string | null | undefined,
  client?: DroneClient,
  cwd?: string,
): readonly WorkspaceEntry[] {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return [];
  const published = recentArtifactsBySessionId()[sid];
  if (published) return published;
  if (client) {
    const cached = getSessionMessageLru(client).get(sid);
    if (cached?.messages?.length) {
      return deriveSessionRecentArtifacts(cached.messages, cached.meta?.cwd ?? cwd);
    }
  }
  return [];
}

/** Clear cached session deliverables (useful for deterministic unit tests). */
export function resetSessionRecentArtifacts(): void {
  recentArtifactsBySessionId.set({});
}

/** Render a fully wired right-rail / dock ArtifactPreviewSlot with comments, cite, and save callbacks. */
export function renderWiredArtifactPreviewSlot(opts: {
  readonly app: DroneAppController;
  readonly linkage: Wave2LinkageController;
}): JSX.Element | undefined {
  const { app, linkage } = opts;
  const artifact = app.previewArtifact();
  if (!artifact) return undefined;
  const sessionId = inspectorTargetSessionId(app.focusedSessionId(), app.activeSessionId());
  const isZh = () => language() === "zh";

  const handleSaveFile = async (path: string, content: string) => {
    await app.client().workspace.writeFile(path, content);
    const current = app.previewArtifact();
    if (current && current.path === path) {
      app.previewArtifact.set({ ...current, content });
    }
    droneToast.push({
      title: isZh() ? "已保存文件" : "File saved",
      description: artifact.title,
      tone: "success",
      durationMs: 2000,
    });
  };

  return (
    <ArtifactPreviewSlot
      artifact={artifact}
      onClose={app.closeArtifactPreview}
      onNavigateArtifact={(next) => app.openFilePreview({ name: next.title, path: next.path, kind: "file" })}
      client={app.client()}
      projectCwd={app.activeCwd()}
      sessionId={sessionId}
      onSaveFile={handleSaveFile}
      onCiteSelection={(markdown) =>
        linkage.quoteToChat({
          text: markdown,
          toastTitle: isZh() ? "已引用选区到对话" : "Quoted selection to chat",
          toastDescription: artifact.title,
        })
      }
      onSubmitComments={(items) => linkage.submitCommentsToActiveSession(items, undefined, sessionId)}
      onStageComments={(items) => linkage.stageCommentsToComposer(items, sessionId)}
    />
  );
}
