import type {
  ChatMessage,
  ContextUsageSnapshot,
  DroneClient,
  ModelInfo,
  SessionTodoItem,
  SubagentHandoffSnapshot,
  WorkspaceEntry,
} from "../../client";
import type { OptimisticSessionEntry } from "../../app/optimistic-session";
import type { ConversationMemoryBindings } from "../../app/memory-lifecycle-wiring";
import type { ConversationQuotePayload } from "../../app/wave2-linkage";
import type { InsectId } from "../../theme";
import type { ResearchComposerSubmitPayload } from "../home";
import type { AttachmentChipItem } from "./ConversationComposer";
import type { StreamBatcherMetrics } from "./stream-buffer";
import type { ComputerUseBannerAction } from "./computer-use-banner-parser";

export interface ConversationPerfMetrics {
  readonly batcher: StreamBatcherMetrics;
  readonly messageCount: number;
  readonly stressRenderMs?: number;
}

export interface ConversationScreenProps {
  project?: string;
  workspaceFiles?: readonly WorkspaceEntry[];
  readonly client: DroneClient;
  readonly sessionId: string;
  /** Coalescing window in ms for `StreamDeltaBatcher` (default 50). */
  readonly flushIntervalMs?: number;
  readonly takeFirstTurn?: (id: string) => ResearchComposerSubmitPayload | undefined;
  readonly initialAttachments?: readonly AttachmentChipItem[];
  /** Triggered when the user clicks an attachment chip (e.g. open right-rail preview). */
  readonly onOpenAttachment?: (attachment: AttachmentChipItem) => void;
  /** Triggered when a Markdown link in an assistant message is pressed. */
  readonly onOpenLink?: (url: string) => void;
  /** Triggered after the built-in 200-turn stress dataset is injected. */
  readonly onLoadStress200?: (info: {
    turnCount: number;
    messageCount: number;
    renderMs: number;
  }) => void;
  readonly onMetricsChange?: (metrics: ConversationPerfMetrics) => void;
  /** Monotonic counter to trigger 200-turn stress test externally (e.g. from CommandPalette). */
  readonly stressTrigger?: number;
  /** Optional synthetic turn generator injected by stress-test harnesses. */
  readonly buildStressTurns?: (count: number) => ChatMessage[];
  /** Active insect bot role for on-demand switching in the composer toolbar. */
  readonly selectedBot?: InsectId;
  readonly onSelectBot?: (botId: InsectId) => void;
  /** Available models for the composer quick selector (only `enabled === true` shown). */
  readonly models?: readonly ModelInfo[];
  readonly selectedModelId?: string;
  readonly onSelectModel?: (modelId: string) => void;
  /** Triggered when the user clicks "从此处分叉" in a turn-end metadata row. */
  readonly onForkMessage?: (message: ChatMessage) => void;
  /** Triggered whenever conversation context usage is loaded or refreshed. */
  readonly onContextUsageChange?: (usage: ContextUsageSnapshot) => void;
  /** Triggered whenever session todos are loaded from `sessions.get`. */
  readonly onTodosChange?: (todos: readonly SessionTodoItem[]) => void;
  /** Whether this keep-alive screen is currently active. */
  readonly active?: boolean;
  /** Whether this pane currently owns user focus in multi-pane Dock splits (defaults to true when omitted). */
  readonly focused?: boolean;
  /** Current workspace path & compute host for single-line ComposerContextBar. */
  readonly workspacePath?: string;
  readonly computeHost?: string;
  readonly todoDone?: number;
  readonly todoTotal?: number;
  /** Active optimistic session state while `sessions.create` is in flight or failed. */
  readonly optimisticEntry?: OptimisticSessionEntry | null;
  readonly onRetryOptimistic?: (pendingCreateId: string) => void;
  /** External cross-module quote/@mention injection into the active composer. */
  readonly pendingQuote?: ConversationQuotePayload | null;
  /** Item #650 live memory auto-capture pill & K3 review jump bar bindings. */
  readonly memoryTurnBindings?: ConversationMemoryBindings;
  /** Treat initial `NOT_FOUND` on `sessions.get` as an empty standby conversation (e.g. Slide Studio). */
  readonly allowEmptyMissingSession?: boolean;
  /** Triggered when a computer-use permission/install guidance banner asks to open Settings -> Appearance. */
  readonly onOpenComputerUseSettings?: (action: ComputerUseBannerAction) => void;
  readonly testID?: string;
}

export function isActiveHandoff(
  child?: SubagentHandoffSnapshot | null,
): child is SubagentHandoffSnapshot {
  return Boolean(child && (child.status === "running" || child.status === "blocked"));
}

export function selectActiveChildren(
  messages: readonly ChatMessage[],
): SubagentHandoffSnapshot[] {
  return messages.flatMap((row) => {
    const child = row.subagentHandoff;
    return isActiveHandoff(child) ? [child] : [];
  });
}

export function filterVisibleMessages(
  messages: readonly ChatMessage[],
): readonly ChatMessage[] {
  return messages.filter(
    (row) =>
      !(
        row.role === "assistant" &&
        isActiveHandoff(row.subagentHandoff) &&
        !row.content.trim() &&
        !(row.processSteps && row.processSteps.length > 0) &&
        !row.stage
      ),
  );
}
