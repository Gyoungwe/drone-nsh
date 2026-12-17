export function taintLabel(tainted: boolean, zh: boolean, frozenSummary?: string): string {
  const state = tainted ? (zh ? "受污染" : "Tainted") : (zh ? "未受污染" : "Untainted");
  if (frozenSummary === undefined) return state;
  return [state, zh ? "已冻结" : "Frozen", frozenSummary].filter(Boolean).join(" · ");
}
