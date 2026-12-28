import { droneThemePreset } from "./presets";
import type { SemanticPalette } from "./tokens";

export type AttachmentDocumentToneKey = "pdf" | "data" | "bioCode" | "generic";

export interface AttachmentBadgeTone {
  readonly bg: string;
  readonly fg: string;
  readonly border: string;
}

export interface AttachmentRemoveScrimTone {
  readonly bg: string;
  readonly bgHover: string;
  readonly fg: string;
  readonly border: string;
}

export interface AttachmentDocRemoveTone {
  readonly bg: string;
  readonly bgHover: string;
  readonly fg: string;
  readonly fgHover: string;
  readonly border: string;
  readonly borderHover: string;
}

export interface AttachmentToneSet {
  readonly pdf: AttachmentBadgeTone;
  readonly data: AttachmentBadgeTone;
  readonly bioCode: AttachmentBadgeTone;
  readonly generic: AttachmentBadgeTone;
  readonly imageRemoveScrim: AttachmentRemoveScrimTone;
  readonly docRemoveButton: AttachmentDocRemoveTone;
  readonly cardBg: string;
}

const WARM_ALABASTER_BADGES: Readonly<Record<AttachmentDocumentToneKey, AttachmentBadgeTone>> = {
  pdf: { bg: "#F4E7E1", fg: "#A64A32", border: "#E8CFC3" },
  data: { bg: "#E6F0EE", fg: "#2F6655", border: "#CBE0DA" },
  bioCode: { bg: "#EEEAF3", fg: "#5C4D7D", border: "#DAD2E6" },
  generic: { bg: "#ECE9E0", fg: "#5A574E", border: "#DDD9CE" },
};

const LIGHT_GLASS_BADGES: Readonly<Record<AttachmentDocumentToneKey, AttachmentBadgeTone>> = {
  pdf: { bg: "rgba(244, 231, 225, 0.88)", fg: "#A64A32", border: "rgba(232, 207, 195, 0.85)" },
  data: { bg: "rgba(230, 240, 238, 0.88)", fg: "#2F6655", border: "rgba(203, 224, 218, 0.85)" },
  bioCode: { bg: "rgba(238, 234, 243, 0.88)", fg: "#5C4D7D", border: "rgba(218, 210, 230, 0.85)" },
  generic: { bg: "rgba(236, 233, 224, 0.86)", fg: "#5A574E", border: "rgba(221, 217, 206, 0.82)" },
};

const IMAGE_REMOVE_SCRIM: AttachmentRemoveScrimTone = {
  bg: "rgba(31, 30, 26, 0.72)",
  bgHover: "rgba(31, 30, 26, 0.88)",
  fg: "#FAF8F3",
  border: "rgba(250, 248, 243, 0.24)",
};

/**
 * Low-saturation paper-and-ink semantic badge & control tones for attachment cards.
 * Adapts to Warm Alabaster and Soft Light Glass presets with zero cold SaaS blues.
 */
export function attachmentTones(p: SemanticPalette): AttachmentToneSet {
  const isGlass = droneThemePreset() === "light-glass";
  const badges = isGlass ? LIGHT_GLASS_BADGES : WARM_ALABASTER_BADGES;
  return {
    ...badges,
    imageRemoveScrim: IMAGE_REMOVE_SCRIM,
    docRemoveButton: {
      bg: p.surfaceSubtle,
      bgHover: p.destructiveSurface,
      fg: p.inkMuted,
      fgHover: p.destructive,
      border: p.border,
      borderHover: p.destructive,
    },
    cardBg: isGlass ? p.surface : p.canvas,
  };
}
