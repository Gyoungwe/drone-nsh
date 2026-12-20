import type { ResearchParamCardView as ProtocolResearchParamCardView, ResearchTicketSnapshot as ProtocolResearchTicketSnapshot } from './protocol.generated';
export type ResearchParamCardView = ProtocolResearchParamCardView & { readonly domain?: string };
export type ResearchTicketSnapshot = ProtocolResearchTicketSnapshot & { readonly invalidatedBy?: string; readonly createdAt?: string; readonly summary?: string };
