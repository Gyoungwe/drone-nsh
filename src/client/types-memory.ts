import type {
  MemoryItem as ProtocolMemoryItem,
  MemoryProposal as ProtocolMemoryProposal,
  ResolveProposalOptions as ProtocolResolveProposalOptions,
} from "./protocol.generated";

export type MemoryProposalType = "user" | "feedback" | "project" | "reference";
export type MemoryProposalBasis = "user-stated" | "ask-user-confirmed";
export type MemoryLayer = "project" | "global";
export type MemoryGroomAction = "merge" | "supersede" | "compress";

export interface MemoryItem extends ProtocolMemoryItem {
  readonly type?: MemoryProposalType;
  /** Optional SSH/compute host alias (primarily for `reference` entries). */
  readonly host?: string;
  /** True when protected because the entry was manually edited by the user. */
  readonly editedByUser?: boolean;
}

export interface MemoryProposal extends ProtocolMemoryProposal {
  readonly sourceSessionId?: string;
  readonly sourceProjectCwd?: string;
  readonly basis?: MemoryProposalBasis | (string & {});
  readonly userQuote?: string;
  readonly suggestedLayer?: MemoryLayer;
  readonly suggestedType?: MemoryProposalType;
  readonly host?: string;
}

export interface ResolveProposalOptions extends ProtocolResolveProposalOptions {
  readonly suggestedType?: MemoryProposalType;
  readonly host?: string;
  readonly idempotencyKey?: string;
}

export interface MemoryGroomDiffFile {
  readonly file: string;
  readonly before: string;
  readonly after: string | null;
}

export interface MemoryGroomSuggestion {
  readonly id: string;
  readonly scope: MemoryLayer;
  readonly projectCwd?: string;
  readonly action: MemoryGroomAction;
  readonly title: string;
  readonly reason: string;
  readonly type?: MemoryProposalType;
  readonly host?: string;
  readonly affectedIds: readonly string[];
  readonly affectedFiles: readonly string[];
  readonly before: string;
  readonly after: string;
  readonly diff: readonly MemoryGroomDiffFile[];
  readonly baselineHash: string;
  readonly userProtected: boolean;
}

export interface MemoryGroomPreviewInput {
  readonly scope?: MemoryLayer;
  readonly projectCwd?: string;
  readonly limit?: number;
}

export interface MemoryGroomPreviewResult {
  readonly supported: boolean;
  readonly unsupportedReason?: string;
  readonly suggestions: readonly MemoryGroomSuggestion[];
}

export interface MemoryGroomApplyInput {
  readonly proposalId: string;
  readonly baselineHash: string;
  readonly scope?: MemoryLayer;
  readonly projectCwd?: string;
}

export interface MemoryGroomApplyResult {
  readonly applied: true;
  readonly proposalId: string;
  readonly action: MemoryGroomAction;
  readonly affectedIds: readonly string[];
  readonly revisionIds: readonly number[];
}
