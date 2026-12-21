/**
 * Pi resource-truth helpers (Item #544). The wire types (`DiscoveredExtensionEntry`,
 * `McpStatusSnapshot`, `SessionLoadedResources`, `LoadedResourceFile`) come from
 * `protocol.generated.ts`; client-side compositions live in `types-client.ts`.
 */

/** True when an error means "this host does not know the method" (old host → degrade quietly). */
export function isMethodMissingError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "METHOD_NOT_FOUND" || code === "UNSUPPORTED_METHOD" || code === "UNKNOWN_METHOD") return true;
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /method not found|unknown method|unsupported method|not implemented/i.test(message);
}

/** Drops trailing `undefined` args so an omitted `cwd` is not sent as `null` to the host. */
export function trimArgs(args: readonly unknown[]): unknown[] {
  const out = [...args];
  while (out.length > 0 && out[out.length - 1] === undefined) out.pop();
  return out;
}
