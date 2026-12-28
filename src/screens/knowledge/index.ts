export {
  computeLineDiff,
  DiffPreviewCard,
  type ComputedDiff,
  type DiffLineRow,
  type DiffPreviewCardProps,
} from "./DiffPreviewCard";
export {
  buildMarkdownDiffModel,
  looksLikeUnifiedDiff,
  MAX_MD_DIFF_BYTES,
  MAX_MD_DIFF_LINES,
  parseUnifiedDiffRows,
  parseUnifiedDiffToMarkdownBlocks,
  type MarkdownDiffBlock,
  type MarkdownDiffBlockKind,
  type MarkdownDiffModel,
} from "./kb-diff-markdown-model";
export {
  KbMarkdownDiffView,
  type KbMarkdownDiffViewProps,
} from "./KbMarkdownDiffView";
export {
  KnowledgeEditor,
  type KnowledgeBannerState,
  type KnowledgeEditorMode,
  type KnowledgeEditorProps,
} from "./KnowledgeEditor";
export {
  KnowledgeScreen,
  type KnowledgeScreenProps,
  type KnowledgeTopTab,
} from "./KnowledgeScreen";
export {
  collectFolderIds,
  countNotes,
  findFirstNotePath,
  KnowledgeTree,
  type KnowledgeTreeProps,
} from "./KnowledgeTree";
export {
  ProposalCard,
  type ProposalAction,
  type ProposalCardProps,
} from "./ProposalCard";
export {
  MemoryGroomModal,
  type MemoryGroomModalProps,
} from "./MemoryGroomModal";
export {
  SharedMemoryPane,
  type SharedMemoryPaneProps,
} from "./SharedMemoryPane";
export { kt, type KnowledgeStringKey } from "./strings";
