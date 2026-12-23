import type {
  CalendarDeleteResult,
  CalendarItem,
  CalendarItemsFilter,
  CreateCalendarItemInput,
  UpdateCalendarItemPatch,
} from "./protocol.generated";
import type { DroneClient } from "./types";

export interface CalendarRpcApi {
  listCalendarItems(filter?: CalendarItemsFilter): Promise<CalendarItem[]>;
  createCalendarItem(input: CreateCalendarItemInput): Promise<CalendarItem>;
  updateCalendarItem(id: string, patch: UpdateCalendarItemPatch): Promise<CalendarItem>;
  deleteCalendarItem(id: string): Promise<CalendarDeleteResult>;
}

export interface DroneClientWithCalendar extends DroneClient {
  readonly calendar?: Partial<CalendarRpcApi>;
  readonly ops: DroneClient["ops"] & Partial<CalendarRpcApi>;
}

const METHOD_NOT_FOUND_RE =
  /method\s*not\s*found|unknown\s*(?:rpc\s*)?method|unsupported\s*method|not\s*implemented|no\s*handler|-32601/i;

export function createCalendarRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): CalendarRpcApi {
  return {
    listCalendarItems: (filter) =>
      invoke<CalendarItem[]>("ops.listCalendarItems", filter ? [filter] : []),
    createCalendarItem: (input) =>
      invoke<CalendarItem>("ops.createCalendarItem", [input]),
    updateCalendarItem: (id, patch) =>
      invoke<CalendarItem>("ops.updateCalendarItem", [id, patch]),
    deleteCalendarItem: (id) =>
      invoke<CalendarDeleteResult>("ops.deleteCalendarItem", [id]),
  };
}

function resolveCalendarApi(client: DroneClient): Partial<CalendarRpcApi> {
  const ext = client as DroneClientWithCalendar;
  return {
    listCalendarItems: ext.ops?.listCalendarItems ?? ext.calendar?.listCalendarItems,
    createCalendarItem: ext.ops?.createCalendarItem ?? ext.calendar?.createCalendarItem,
    updateCalendarItem: ext.ops?.updateCalendarItem ?? ext.calendar?.updateCalendarItem,
    deleteCalendarItem: ext.ops?.deleteCalendarItem ?? ext.calendar?.deleteCalendarItem,
  };
}

export function isCalendarApiSupported(client: DroneClient): boolean {
  const api = resolveCalendarApi(client);
  return typeof api.listCalendarItems === "function";
}

export async function listCalendarItems(
  client: DroneClient,
  filter?: CalendarItemsFilter,
): Promise<CalendarItem[]> {
  const fn = resolveCalendarApi(client).listCalendarItems;
  if (!fn) return [];
  try {
    const items = await fn(filter);
    return Array.isArray(items) ? items : [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (METHOD_NOT_FOUND_RE.test(msg)) return [];
    throw err;
  }
}

export async function createCalendarItem(
  client: DroneClient,
  input: CreateCalendarItemInput,
): Promise<CalendarItem> {
  const fn = resolveCalendarApi(client).createCalendarItem;
  if (!fn) {
    throw new Error("Current host does not support calendar items (ops.createCalendarItem).");
  }
  return fn(input);
}

export async function updateCalendarItem(
  client: DroneClient,
  id: string,
  patch: UpdateCalendarItemPatch,
): Promise<CalendarItem> {
  const fn = resolveCalendarApi(client).updateCalendarItem;
  if (!fn) {
    throw new Error("Current host does not support updating calendar items (ops.updateCalendarItem).");
  }
  return fn(id, patch);
}

export async function deleteCalendarItem(
  client: DroneClient,
  id: string,
): Promise<CalendarDeleteResult> {
  const fn = resolveCalendarApi(client).deleteCalendarItem;
  if (!fn) {
    throw new Error("Current host does not support deleting calendar items (ops.deleteCalendarItem).");
  }
  return fn(id);
}
