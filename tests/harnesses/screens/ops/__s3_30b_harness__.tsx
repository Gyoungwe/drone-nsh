import { createMockFixtureDriver } from "../../../mocks";
import { host, mount, signal, View } from "nsh";
import { createDroneClient, type BotSquadronMember } from "../../../../src/client";
import { BotDocEditorSlot } from "../../../../src/app/InspectorCustomSlots";
import { setLanguage } from "../../../../src/i18n";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { SquadronScheduleScreen, type SquadronTabId } from "../../../../src/screens/ops/SquadronScheduleScreen";

/**
 * Isolated harness for S3-30b Squadron, Schedules & Compute regression tests
 * (supports injecting save/addHost failures and mounting BotDocEditorSlot coplanarly).
 */
export function SquadronS330bHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const client = createMockFixtureDriver();
  const failDocSave = signal(false);
  const failAddHost = signal(false);
  let docSaveDelayMs = 0;
  let holdDocSave = false;
  let pendingDocSaveResolvers: Array<() => void> = [];

  const origUpdateBotDoc = client.ops.updateBotDoc.bind(client.ops);
  client.ops.updateBotDoc = async (botId, kind, content) => {
    if (holdDocSave) {
      await new Promise<void>((resolve) => {
        pendingDocSaveResolvers.push(resolve);
      });
    } else if (docSaveDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, docSaveDelayMs));
    }
    if (failDocSave()) throw new Error("Simulated save failure");
    return origUpdateBotDoc(botId, kind, content);
  };

  const origAddHost = client.ops.addHost.bind(client.ops);
  client.ops.addHost = async (input) => {
    if (failAddHost()) throw new Error("Invalid SSH host address");
    return origAddHost(input);
  };

  const tab = signal<SquadronTabId>("bots");
  const revision = signal(0);
  let docSeq = 0;
  const editingDoc = signal<{ bot: BotSquadronMember; kind: "soul" | "memory"; seq: number } | null>(null);

  host.on("set_fail_doc_save", (flag: unknown) => {
    failDocSave.set(Boolean(flag));
  });
  host.on("set_doc_save_delay", (ms: unknown) => {
    docSaveDelayMs = typeof ms === "number" && ms > 0 ? ms : 0;
  });
  host.on("hold_doc_save", () => {
    holdDocSave = true;
  });
  host.on("release_doc_save", () => {
    holdDocSave = false;
    const list = pendingDocSaveResolvers;
    pendingDocSaveResolvers = [];
    for (const resolve of list) resolve();
  });
  host.on("set_fail_add_host", (flag: unknown) => {
    failAddHost.set(Boolean(flag));
  });

  const handleSaveDoc = async (
    botId: BotSquadronMember["id"],
    kind: "soul" | "memory",
    content: string,
  ) => {
    const updated = await client.ops.updateBotDoc(botId, kind, content);
    const cur = editingDoc();
    if (cur && cur.bot.id === botId) {
      editingDoc.set({ ...cur, bot: updated });
    }
    revision.update((n) => n + 1);
    return updated;
  };

  return (
    <View style={{ flex: 1, flexDirection: "row", width: "100%", height: "100%", backgroundColor: palette().canvas }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <SquadronScheduleScreen
          client={client}
          activeTab={tab()}
          onTabChange={(next) => tab.set(next)}
          onEditBotDoc={(bot, kind) => {
            docSeq += 1;
            editingDoc.set({ bot, kind, seq: docSeq });
          }}
          revision={revision()}
        />
      </View>
      <If when={editingDoc() !== null}>
        <View style={{ width: 340, padding: 12 }}>
          <BotDocEditorSlot
            bot={editingDoc()!.bot}
            kind={editingDoc()!.kind}
            requestSeq={editingDoc()!.seq}
            onSave={handleSaveDoc}
            onClose={() => editingDoc.set(null)}
          />
        </View>
      </If>
    </View>
  );
}

mount(() => <SquadronS330bHarness />);
