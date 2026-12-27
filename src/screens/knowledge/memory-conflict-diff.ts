export interface ConflictDiffSpan {
  readonly text: string;
  readonly kind: "same" | "removed" | "added";
}

export interface ConflictWordDiff {
  readonly existingSpans: readonly ConflictDiffSpan[];
  readonly candidateSpans: readonly ConflictDiffSpan[];
}

const TOKEN_RE = /[A-Za-z0-9._:/-]+|\s+|[\s\S]/g;
const MAX_LCS_TOKENS = 180;

function mergeSpans(spans: ConflictDiffSpan[]): ConflictDiffSpan[] {
  const out: ConflictDiffSpan[] = [];
  for (const s of spans) {
    if (!s.text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.kind === s.kind) out[out.length - 1] = { text: prev.text + s.text, kind: prev.kind };
    else out.push(s);
  }
  return out;
}

/** Lightweight word/character diff for L3 memory conflict cards (CJK + ASCII tokens). */
export function computeConflictWordDiff(existing: string, candidate: string): ConflictWordDiff {
  if (existing === candidate) {
    const same: ConflictDiffSpan[] = existing ? [{ text: existing, kind: "same" }] : [];
    return { existingSpans: same, candidateSpans: same };
  }
  const a = existing.match(TOKEN_RE) ?? [];
  const b = candidate.match(TOKEN_RE) ?? [];
  const m = a.length;
  const n = b.length;

  if (m === 0 || n === 0 || m > MAX_LCS_TOKENS || n > MAX_LCS_TOKENS) {
    let p = 0;
    while (p < m && p < n && a[p] === b[p]) p++;
    let s = 0;
    while (s < m - p && s < n - p && a[m - 1 - s] === b[n - 1 - s]) s++;
    const head = a.slice(0, p).join("");
    const tail = s > 0 ? a.slice(m - s).join("") : "";
    return {
      existingSpans: mergeSpans([{ text: head, kind: "same" }, { text: a.slice(p, m - s).join(""), kind: "removed" }, { text: tail, kind: "same" }]),
      candidateSpans: mergeSpans([{ text: head, kind: "same" }, { text: b.slice(p, n - s).join(""), kind: "added" }, { text: tail, kind: "same" }]),
    };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const existingRaw: ConflictDiffSpan[] = [];
  const candidateRaw: ConflictDiffSpan[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { existingRaw.push({ text: a[i]!, kind: "same" }); candidateRaw.push({ text: b[j]!, kind: "same" }); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) existingRaw.push({ text: a[i++]!, kind: "removed" });
    else candidateRaw.push({ text: b[j++]!, kind: "added" });
  }
  while (i < m) existingRaw.push({ text: a[i++]!, kind: "removed" });
  while (j < n) candidateRaw.push({ text: b[j++]!, kind: "added" });
  return { existingSpans: mergeSpans(existingRaw), candidateSpans: mergeSpans(candidateRaw) };
}
