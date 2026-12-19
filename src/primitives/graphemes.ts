/**
 * Grapheme-cluster helpers: split and truncate user text without tearing
 * emoji ZWJ sequences, flags, skin tones or combining marks apart.
 *
 * NSH's QuickJS ships no `Intl.Segmenter`, so clusters are joined here from
 * code points: marks / variation selectors / skin-tone modifiers / tag
 * characters extend the previous cluster, ZWJ glues the next code point on,
 * and regional indicators pair into flags.
 */
const EXTENDER_RE = /^[\p{M}‍\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]$/u;
const REGIONAL_INDICATOR_RE = /^[\u{1F1E6}-\u{1F1FF}]$/u;

export function splitGraphemes(input: string): string[] {
  const clusters: string[] = [];
  let openFlag = false;
  for (const cp of input) {
    const last = clusters.length - 1;
    if (last >= 0 && (EXTENDER_RE.test(cp) || clusters[last]!.endsWith("‍"))) {
      clusters[last] += cp;
      openFlag = false;
      continue;
    }
    const isRegional = REGIONAL_INDICATOR_RE.test(cp);
    if (isRegional && openFlag) {
      clusters[last] += cp;
      openFlag = false;
      continue;
    }
    clusters.push(cp);
    openFlag = isRegional;
  }
  return clusters;
}

/** Keeps at most `max` grapheme clusters, ending in `…` when anything was cut. */
export function truncateGraphemes(input: string, max: number): string {
  const clusters = splitGraphemes(input);
  if (clusters.length <= max) return input;
  return `${clusters.slice(0, Math.max(1, max - 1)).join("")}…`;
}
