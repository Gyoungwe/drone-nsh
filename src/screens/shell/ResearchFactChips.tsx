import { Text, View } from "nsh";
import type { EvidenceFourFacts, FindingFreshnessEval, SubagentHandoffSnapshot } from "../../client";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ledgerStr } from "./ledger-strings";

export type FactChipTone = "ok" | "warn" | "err" | "idle";
export interface FactChipItem {
  readonly id: "execution" | "artifact" | "domainCheck" | "explanation";
  readonly slotLabel: string;
  readonly valueLabel: string;
  readonly tone: FactChipTone;
}
export interface AxisMicroTag {
  readonly id: "freshness" | "scope";
  readonly label: string;
  readonly tone: FactChipTone;
}

export function resolveFactChipColors(tone: FactChipTone): { readonly fg: string; readonly bg: string } {
  const p = palette();
  if (tone === "ok") return { fg: p.ok, bg: p.okSurface };
  if (tone === "warn") return { fg: p.warn, bg: p.warnSurface };
  if (tone === "err") return { fg: p.destructive, bg: p.destructiveSurface };
  return { fg: p.inkMuted, bg: p.surfaceSubtle };
}

/** Build the 4 physically separated fact chips (`执行` / `产物` / `领域核验` / `归因`). */
export function buildFourFactChipItems(facts: EvidenceFourFacts): readonly FactChipItem[] {
  const execTone: FactChipTone = facts.execution === "passed" ? "ok" : facts.execution === "failed" ? "err" : "idle";
  const artTone: FactChipTone = facts.artifact === "verified" ? "ok" : facts.artifact === "stale" ? "warn" : facts.artifact === "missing" ? "err" : "idle";
  const domTone: FactChipTone = facts.domainCheck === "signal" ? "ok" : facts.domainCheck === "failed" ? "err" : facts.domainCheck === "untested" ? "warn" : "idle";
  const expTone: FactChipTone = facts.explanation === "deferred" ? "idle" : "warn";
  return [
    { id: "execution", slotLabel: ledgerStr("fact.execution"), valueLabel: ledgerStr(`fact.exec.${facts.execution}`), tone: execTone },
    { id: "artifact", slotLabel: ledgerStr("fact.artifact"), valueLabel: ledgerStr(`fact.art.${facts.artifact}`), tone: artTone },
    { id: "domainCheck", slotLabel: ledgerStr("fact.domainCheck"), valueLabel: ledgerStr(`fact.domain.${facts.domainCheck}`), tone: domTone },
    { id: "explanation", slotLabel: ledgerStr("fact.explanation"), valueLabel: ledgerStr(`fact.exp.${facts.explanation}`), tone: expTone },
  ];
}

/** Build orthogonal freshness (`最新`/`文件已变`) and scope (`口径一致`/`口径漂移`/`已豁免`) micro-tags. */
export function buildAxisMicroTags(freshness: FindingFreshnessEval | undefined, waivedVersion?: number): readonly AxisMicroTag[] {
  if (!freshness) return [];
  const tags: AxisMicroTag[] = [];
  if (freshness.fileFreshness !== "untracked") {
    const tone: FactChipTone = freshness.fileFreshness === "fresh" ? "ok" : freshness.fileFreshness === "stale_file" ? "warn" : "err";
    tags.push({ id: "freshness", label: ledgerStr(`axis.${freshness.fileFreshness}`), tone });
  }
  if (freshness.scopeStatus !== "unscoped") {
    const tone: FactChipTone = freshness.scopeStatus === "aligned" ? "ok" : freshness.scopeStatus === "scope_drift" ? "warn" : "idle";
    const baseLabel = ledgerStr(`axis.${freshness.scopeStatus}`);
    tags.push({ id: "scope", label: freshness.scopeStatus === "waived" && waivedVersion ? `${baseLabel} v${waivedVersion}` : baseLabel, tone });
  }
  return tags;
}

/** Derive conservative four-facts summary for a SubBot scientific receipt (reused in SubBotReceiptRow). */
export function deriveReceiptFourFacts(handoff: SubagentHandoffSnapshot): EvidenceFourFacts | null {
  const receipt = handoff.receipt;
  if (!receipt?.scientificVerdict || receipt.scientificVerdict === "not_applicable") return null;
  const execution = receipt.outcome === "succeeded" ? "passed" : receipt.outcome === "failed" || receipt.outcome === "cancelled" ? "failed" : "unknown";
  const artifact = (receipt.artifacts?.length ?? 0) > 0 ? "verified" : "unverified";
  const domainCheck = receipt.scientificVerdict === "signal_detected" ? "signal" : receipt.scientificVerdict === "no_signal_detected" ? "null_or_negative" : "untested";
  return { execution, artifact, domainCheck, explanation: domainCheck === "null_or_negative" ? "deferred" : "draft" };
}

export interface ResearchFactChipsProps {
  readonly facts: EvidenceFourFacts;
  readonly freshness?: FindingFreshnessEval;
  readonly waivedVersion?: number;
  readonly testIDPrefix?: string;
}

/** 4-slot horizontal fact chips + optional orthogonal freshness/scope micro-tags (Warm Alabaster tones, zero cold blue). */
export function ResearchFactChips(props: ResearchFactChipsProps) {
  const chips = () => buildFourFactChipItems(props.facts);
  const axisTags = () => buildAxisMicroTags(props.freshness, props.waivedVersion);
  const prefix = () => props.testIDPrefix ?? "research-fact";
  return (
    <View testID={`${prefix()}-chips`} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs }}>
      <Each of={chips()} key={(item) => item.id}>
        {(item) => {
          const colors = () => resolveFactChipColors(item().tone);
          return (
            <View
              testID={`${prefix()}-${item().id}`}
              accessibilityLabel={`${item().slotLabel}：${item().valueLabel}`}
              style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: colors().bg }}
            >
              <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: colors().fg }} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: colors().fg, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${item().slotLabel} ${item().valueLabel}`}
              </Text>
            </View>
          );
        }}
      </Each>
      <Each of={axisTags()} key={(tag) => tag.id}>
        {(tag) => {
          const colors = () => resolveFactChipColors(tag().tone);
          return (
            <View
              testID={`${prefix()}-axis-${tag().id}`}
              style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, borderWidth: 1, borderColor: palette().border, backgroundColor: colors().bg }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: colors().fg, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {tag().label}
              </Text>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
