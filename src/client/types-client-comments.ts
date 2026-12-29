import type {
  ArtifactComment,
  ArtifactCommentAnchor,
  ArtifactCommentAnchorKind,
  ArtifactCommentDeleteInput,
  ArtifactCommentDeleteResult,
  ArtifactCommentDigest,
  ArtifactCommentListInput,
  ArtifactCommentReanchorInput,
  ArtifactCommentReanchorResult,
  ArtifactCommentRef,
  ArtifactCommentResolveInput,
  ArtifactCommentSaveInput,
  ArtifactCommentStatus,
  MemoryProposalListFilter,
  RecentAcceptedMemory,
  RecentAcceptedMemoryFilter,
} from "./protocol.generated";

export type {
  ArtifactComment,
  ArtifactCommentAnchor,
  ArtifactCommentAnchorKind,
  ArtifactCommentDeleteInput,
  ArtifactCommentDeleteResult,
  ArtifactCommentDigest,
  ArtifactCommentListInput,
  ArtifactCommentReanchorInput,
  ArtifactCommentReanchorResult,
  ArtifactCommentRef,
  ArtifactCommentResolveInput,
  ArtifactCommentSaveInput,
  ArtifactCommentStatus,
  MemoryProposalListFilter,
  RecentAcceptedMemory,
  RecentAcceptedMemoryFilter,
};

/** Optional extra config passed to `client.sessions.send`. */
export interface SessionSendConfig {
  readonly thinkingLevel?: string;
  readonly modelRef?: string;
  readonly commentRefs?: readonly ArtifactCommentRef[];
  readonly [key: string]: unknown;
}

/** Client RPC interface for right-rail artifact review comments (`comments.*`). */
export interface DroneCommentsClient {
  list(input: ArtifactCommentListInput): Promise<ArtifactComment[]>;
  save(input: ArtifactCommentSaveInput): Promise<ArtifactComment>;
  delete(input: ArtifactCommentDeleteInput): Promise<ArtifactCommentDeleteResult>;
  resolve(input: ArtifactCommentResolveInput): Promise<ArtifactComment>;
  reanchor(input: ArtifactCommentReanchorInput): Promise<ArtifactCommentReanchorResult>;
}
