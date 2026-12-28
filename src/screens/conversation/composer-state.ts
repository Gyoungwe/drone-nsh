import { modelHasEmbeddedEffort, modelOptions as availableOptions, modelRef } from "../../client/model-options";
import { computed, effect, type InputRef, keymap, signal } from "nsh";
import { language } from "../../i18n";
import type { ContextUsageSnapshot, DroneClient, ModelInfo, ProjectSpace, SlashCommandInfo, WorkspaceEntry } from "../../client";
import { extractActiveMention, type MentionAssetKind, type MentionReference, useGlobalAssetIndex } from "../../app/use-global-asset-index";
import { BotSelect } from "../home/BotSelect";
import { extractEncodedLiteratureFromText, isValidLocalPdfPath, literatureToMentionReference, type LiteratureDragPayload, useComposerDropZone } from "../../lib/literature-drag";
import { type InsectId } from "../../theme";
import { extractDroppedFilePaths } from "./attachment-format";
import { ComposerModelSelect } from "./ComposerModelSelect";
import { isImageAttachment, openLocalAttachment } from "./files";
import { MentionPickerPopover } from "./MentionPickerPopover";
import { MAX_PENDING_QUEUE } from "./PendingQueueBar";
import { ct } from "./strings";
import { consumeNewSessionComposerFocus, newSessionComposerFocusRequest } from "../shell/reveal-new-stage";


export interface AttachmentChipItem {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "image" | "table" | "code";
  readonly sizeBytes?: number;
}

export interface ConversationComposerProps {
  readonly mode?: "home" | "child";
  /** Session ID owning this composer (isolates auto-focus to the target stage session). */
  readonly sessionId?: string;
  /** Whether the hosting keep-alive screen is currently visible (gates global slash keymap). */
  readonly active?: boolean;
  readonly client?: DroneClient;
  readonly workspaceFiles?: readonly WorkspaceEntry[];
  readonly mentions?: readonly MentionReference[];
  readonly onAddMention?: (ref: MentionReference) => void;
  readonly onRemoveMention?: (id: string) => void;
  readonly onPreviewMention?: (ref: MentionReference) => void;
  readonly slashCommands?: readonly SlashCommandInfo[];
  readonly project?: string;
  readonly projects?: readonly ProjectSpace[];
  readonly selectedProjectId?: string | null;
  readonly onSelectProject?: (project: ProjectSpace | null) => void;
  readonly quote?: string;
  readonly thinking?: string;
  readonly onThinking?: (level: string) => void;
  readonly blocked?:boolean;
  readonly draft: string;
  readonly onDraftChange: (next: string) => void;
  readonly running: boolean;
  readonly queueCount: number;
  readonly attachments: readonly AttachmentChipItem[];
  readonly onAddAttachment?: () => void;
  readonly onDropFiles?: (uris: readonly string[]) => void;
  readonly onDropLiterature?: (payload: LiteratureDragPayload) => void;
  readonly onRemoveAttachment?: (id: string) => void;
  readonly onPreviewAttachment?: (attachment: AttachmentChipItem) => void;
  readonly onSend: () => void;
  readonly onAbort: () => void;
  readonly selectedBot?: InsectId;
  readonly onSelectBot?: (botId: InsectId) => void;
  /** Available models (only entries with `enabled === true` appear in the quick selector). */
  readonly models?: readonly ModelInfo[];
  readonly selectedModelId?: string;
  readonly onSelectModel?: (modelId: string) => void;
  readonly workspacePath?: string;
  /** Optional absolute cwd for `workspace.searchFiles` when `workspacePath` is hidden by displayCwd. */
  readonly searchCwd?: string;
  readonly computeHost?: string;
  readonly todoDone?: number;
  readonly todoTotal?: number;
  readonly contextUsage?: ContextUsageSnapshot;
  readonly onCompact?: () => void;
  readonly testID?: string;
}

const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const names = ["关闭", "最低", "低", "中", "高", "特高", "最大"];
const DEFAULT_PROJECT_VALUE = "__default__";
const MAX_VISIBLE_SLASH_COMMANDS = 12;
const IMMEDIATE_BUILTIN_COMMANDS = new Set(["compact", "reload", "clear", "reset", "help", "status", "new"]);

interface ComposerSlashEntry {
  readonly name: string;
  readonly description: string;
  readonly source: SlashCommandInfo["source"] | "local";
  readonly argumentHint?: string;
  readonly run: () => void;
}

function isImmediateSlashCommand(cmd: SlashCommandInfo): boolean {
  if (cmd.source === "skill" || cmd.name.startsWith("skill:")) return false;
  if (cmd.argumentHint && cmd.argumentHint.trim().length > 0) return false;
  return cmd.source === "builtin" && IMMEDIATE_BUILTIN_COMMANDS.has(cmd.name.toLowerCase());
}

function slashSourceBadge(source: ComposerSlashEntry["source"]): string {
  const zh = language() === "zh";
  const labels = zh
    ? { builtin: "内置", skill: "技能", extension: "扩展", prompt: "模板", local: "快捷" }
    : { builtin: "Built-in", skill: "Skill", extension: "Ext", prompt: "Prompt", local: "Quick" };
  return labels[source];
}

export function createComposerState(props: ConversationComposerProps) {
  const isComposing = signal(false);
  let inputRef: InputRef | null = null;
  const handleLiteratureDrop = (payload: LiteratureDragPayload) => {
    if (props.onDropLiterature) props.onDropLiterature(payload);
    else if (props.onAddMention) props.onAddMention(literatureToMentionReference(payload));
    else if (isValidLocalPdfPath(payload.pdfPath)) props.onDropFiles?.([payload.pdfPath]);
    inputRef?.focus();
  };
  const drop = useComposerDropZone({
    active: () => props.active !== false,
    onDropFiles: (uris) => props.onDropFiles?.(uris),
    onDropLiterature: handleLiteratureDrop,
  });
  const home = () => props.mode === "home";
  const child = () => props.mode === "child";
  const tryFocusPendingComposer = () => {
    if (!inputRef || props.active === false || home() || child()) return;
    if (!consumeNewSessionComposerFocus(props.sessionId)) return;
    const targetSid = props.sessionId;
    inputRef.focus();
    queueMicrotask(() => {
      if (props.active !== false && !home() && !child() && props.sessionId === targetSid) {
        inputRef?.focus();
      }
    });
  };
  effect(() => {
    void newSessionComposerFocusRequest();
    void props.active;
    void props.sessionId;
    tryFocusPendingComposer();
  });
  const focused = signal(false);
  const mentionDismissed = signal(false);
  const mentionKind = signal<MentionAssetKind | null>(null);
  const activeMention = () => extractActiveMention(props.draft);
  const mentionOpen = computed(() => activeMention() !== null && !mentionDismissed());
  const assetIndex = useGlobalAssetIndex({
    enabled: mentionOpen,
    rawQuery: () => activeMention()?.raw ?? "",
    activeKind: () => mentionKind(),
    client: () => props.client,
    cwd: () => props.searchCwd || props.workspacePath,
    workspaceFiles: () => props.workspaceFiles ?? [],
    projects: () => props.projects ?? [],
  });
  effect(() => { void props.draft; mentionDismissed.set(false); });
  const handleSelectMention = (ref: MentionReference) => {
    const m = activeMention();
    const prefix = m ? props.draft.slice(0, m.start) : props.draft;
    if (props.onAddMention) {
      props.onAddMention(ref);
      props.onDraftChange(prefix.trimEnd() ? `${prefix.trimEnd()} ` : "");
    } else {
      props.onDraftChange(`${prefix}@${ref.path ?? ref.label} `);
    }
    mentionKind.set(null);
    mentionDismissed.set(true);
  };
  const commands = (): readonly ComposerSlashEntry[] => {
    if (!props.draft.startsWith("/")) return [];
    const rawQuery = props.draft.slice(1);
    if (/\s/.test(rawQuery)) return [];
    const query = rawQuery.trim().toLowerCase();

    const localEntries: ComposerSlashEntry[] = [
      ...(props.onAddAttachment
        ? [{
            name: "attach",
            description: language() === "zh" ? "添加附件" : "Attach file",
            source: "local" as const,
            run: () => { props.onDraftChange(""); props.onAddAttachment?.(); },
          }]
        : []),
      ...(props.quote
        ? [{
            name: "quote",
            description: language() === "zh" ? "引用上条回复" : "Quote last reply",
            source: "local" as const,
            run: () => props.onDraftChange("> " + props.quote!.replaceAll("\n", "\n> ") + "\n\n"),
          }]
        : []),
      {
        name: "clear",
        description: language() === "zh" ? "清空草稿" : "Clear draft",
        source: "local" as const,
        run: () => props.onDraftChange(""),
      },
    ];

    const backendEntries: ComposerSlashEntry[] = (props.slashCommands ?? []).map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
      source: cmd.source,
      argumentHint: cmd.argumentHint,
      run: () => {
        if (isImmediateSlashCommand(cmd)) {
          props.onDraftChange("/" + cmd.name);
          if (!home()) props.onSend();
        } else {
          props.onDraftChange("/" + cmd.name + " ");
        }
      },
    }));

    const sourceOrder: Record<ComposerSlashEntry["source"], number> = {
      builtin: 0,
      local: 1,
      extension: 2,
      skill: 3,
      prompt: 4,
    };

    const seen = new Set<string>();
    const merged: ComposerSlashEntry[] = [];
    for (const entry of [...backendEntries, ...localEntries].sort(
      (a, b) => sourceOrder[a.source] - sourceOrder[b.source],
    )) {
      const key = entry.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (
        !query ||
        key.includes(query) ||
        entry.description.toLowerCase().includes(query) ||
        (entry.argumentHint?.toLowerCase().includes(query) ?? false)
      ) {
        merged.push(entry);
      }
    }
    return merged.slice(0, MAX_VISIBLE_SLASH_COMMANDS);
  };
  const selectedSlashIndex = signal(0);
  const slashMenuOpen = computed(() => props.draft.startsWith("/") && commands().length > 0);
  const clampedSlashIndex = () => {
    const len = commands().length;
    if (len === 0) return 0;
    return Math.min(Math.max(0, selectedSlashIndex()), len - 1);
  };

  effect(() => {
    void props.draft;
    selectedSlashIndex.set(0);
  });

  effect(() => {
    if (props.active === false || !slashMenuOpen()) return;
    return keymap.bind(
      {
        tab: () => {
          const list = commands();
          if (list.length === 0) return;
          const cmd = list[clampedSlashIndex()];
          if (cmd) {
            props.onDraftChange("/" + cmd.name + " ");
          }
        },
        down: () => {
          const list = commands();
          if (list.length === 0) return;
          selectedSlashIndex.set((clampedSlashIndex() + 1) % list.length);
        },
        up: () => {
          const list = commands();
          if (list.length === 0) return;
          selectedSlashIndex.set((clampedSlashIndex() - 1 + list.length) % list.length);
        },
      },
      { when: "always", overFocused: true, repeat: true },
    );
  });
  const thinkingOptions = () => levels.map((value, index) => ({
    value, label: language() === "zh" ? "思考 · " + names[index] : "Thinking · " + value,
  }));
  const trimmed = () => props.draft.trim();
  const hasAttachments = () => props.attachments.length > 0 || (props.mentions?.length ?? 0) > 0;
  const canSubmit = () => !props.blocked && (trimmed().length > 0 || hasAttachments()) && !isComposing();
  const isQueueFull = () => props.running && props.queueCount >= MAX_PENDING_QUEUE;

  const modelOptions = () => availableOptions(props.models ?? []);
  const activeModel = (): ModelInfo | undefined => {
    const enabled = (props.models ?? []).filter((m) => m.enabled === true);
    if (enabled.length === 0) return undefined;
    const sel = props.selectedModelId;
    if (sel) {
      const matched = enabled.find((m) => modelRef(m) === sel || m.id === sel);
      if (matched) return matched;
    }
    return enabled[0];
  };
  const effectiveModelId = () => {
    const m = activeModel();
    return m ? modelRef(m) : (modelOptions()[0]?.value ?? "");
  };
  const hasImageAttachment = () => props.attachments.some((att) => isImageAttachment(att));
  const showVisionWarning = () => hasImageAttachment() && activeModel()?.supportsVision === false;
  const showThinkingSelect = () => Boolean(props.onThinking) && !modelHasEmbeddedEffort(activeModel());
  const enqueueLabel = () => {
    const base = ct("conv.enqueue");
    if (isQueueFull()) {
      return language() === "zh"
        ? `${base} (${props.queueCount}/${MAX_PENDING_QUEUE} · 已满)`
        : `${base} (${props.queueCount}/${MAX_PENDING_QUEUE} · Full)`;
    }
    return `${base} (${props.queueCount}/${MAX_PENDING_QUEUE})`;
  };
  const handleDraftInput = (nextValue: string) => {
    const lit = extractEncodedLiteratureFromText(nextValue);
    if (lit.payload) { handleLiteratureDrop(lit.payload); props.onDraftChange(lit.cleanedText); return; }
    if (props.onDropFiles) {
      const { paths, cleanedText } = extractDroppedFilePaths(nextValue);
      if (paths.length > 0) {
        props.onDropFiles(paths);
        props.onDraftChange(cleanedText);
        return;
      }
    }
    props.onDraftChange(nextValue);
  };
  const handleAttachmentPress = (att: AttachmentChipItem) => {
    if (props.onPreviewAttachment) {
      props.onPreviewAttachment(att);
      return;
    }
    void openLocalAttachment(att.path);
  };
  const activeProjects = () => (props.projects ?? []).filter(p => !p.archived);
  const showProjectPicker = () => home() && Boolean(props.onSelectProject) && activeProjects().length > 0;
  const projectOptions = () => {
    const zh = language() === "zh";
    return [
      { value: DEFAULT_PROJECT_VALUE, label: zh ? "默认工作区" : "Default workspace" },
      ...activeProjects().map(p => ({
        value: p.id,
        label: zh ? `项目 · ${p.name}` : `Project · ${p.name}`,
      })),
    ];
  };
  const effectiveProjectValue = () => {
    const id = props.selectedProjectId;
    if (id && activeProjects().some(p => p.id === id)) return id;
    return DEFAULT_PROJECT_VALUE;
  };

  return {
    setInputRef: (ref: InputRef | null) => { inputRef = ref; if (ref) tryFocusPendingComposer(); },
    slashSourceBadge, DEFAULT_PROJECT_VALUE,
    isComposing, drop, home, child,
    focused, mentionDismissed, mentionKind, activeMention,
    mentionOpen, assetIndex, handleSelectMention, commands,
    clampedSlashIndex, thinkingOptions, canSubmit, isQueueFull,
    modelOptions, effectiveModelId, showVisionWarning, showThinkingSelect,
    enqueueLabel, handleDraftInput, handleAttachmentPress, activeProjects,
    showProjectPicker, projectOptions, effectiveProjectValue,
  };
}
