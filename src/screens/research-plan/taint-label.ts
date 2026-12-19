export function taintLabel(tainted: boolean, zh: boolean, frozenSummary?: string): string {
  const state = tainted
    ? (zh ? "含外部未确认输入" : "Unverified External Input")
    : (zh ? "参数已核实" : "Verified Input");
  if (frozenSummary === undefined) return state;
  return [state, zh ? "已锁定" : "Locked", frozenSummary].filter(Boolean).join(" · ");
}
