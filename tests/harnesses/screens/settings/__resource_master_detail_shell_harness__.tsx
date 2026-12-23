import { effect, mount, signal, Text, View } from "nsh";
import { V2Button } from "../../../../src/primitives";
import { ResourceMasterDetailShell, useSyncedSelection } from "../../../../src/screens/settings/ResourceMasterDetailShell";
import { ShelfListHeader } from "../../../../src/screens/settings/ShelfListHeader";
import { applyDroneTheme, palette } from "../../../../src/theme";

interface DemoItem {
  readonly id: string;
  readonly label: string;
}

const INITIAL_ITEMS: readonly DemoItem[] = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta" },
];

function HeaderMountProbe(props: { readonly onMount: () => void; readonly onUnmount: () => void }) {
  props.onMount();
  effect(() => () => props.onUnmount());
  return <Text testID="md-header-probe">probe</Text>;
}

export default function ResourceMasterDetailShellHarness() {
  applyDroneTheme();
  const items = signal<readonly DemoItem[]>(INITIAL_ITEMS);
  const narrow = signal(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  let rawMounts = 0;
  let rawUnmounts = 0;
  const lifecycleLabel = signal("mounts=0 unmounts=0");
  const syncLifecycle = () => lifecycleLabel.set(`mounts=${rawMounts} unmounts=${rawUnmounts}`);
  const { selectedKey, selected } = useSyncedSelection(items, (x) => x.id);

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
      <View style={{ flexDirection: "row", gap: 6, padding: 8 }}>
        <V2Button testID="harness-select-b" size="xs" onPress={() => selectedKey.set("b")}>Select B</V2Button>
        <V2Button testID="harness-drop-b" size="xs" onPress={() => items.set([{ id: "c", label: "Gamma" }, { id: "d", label: "Delta" }])}>Drop B</V2Button>
        <V2Button testID="harness-clear" size="xs" onPress={() => items.set([])}>Clear</V2Button>
        <V2Button testID="harness-notice" size="xs" onPress={() => notice.set({ tone: "ok", text: "Saved" })}>Notice</V2Button>
        <V2Button testID="harness-clear-notice" size="xs" onPress={() => notice.set(null)}>Clear Notice</V2Button>
        <V2Button testID="harness-narrow" size="xs" onPress={() => narrow.set(!narrow())}>Narrow</V2Button>
        <Text testID="harness-header-lifecycle">{lifecycleLabel()}</Text>
      </View>
      <ResourceMasterDetailShell
        testID="md-shell"
        narrow={narrow()}
        notice={notice()}
        noticeTestID="md-notice"
        header={
          <>
            <ShelfListHeader testID="md-header" label="DEMO ITEMS" count={items().length} />
            <HeaderMountProbe
              onMount={() => { rawMounts += 1; syncLifecycle(); }}
              onUnmount={() => { rawUnmounts += 1; syncLifecycle(); }}
            />
          </>
        }
        isEmpty={items().length === 0}
        emptyText="No demo items"
        emptyTestID="md-empty"
        inspector={
          <View testID="md-inspector" style={{ width: narrow() ? "100%" : 240, padding: 12 }}>
            <Text testID="md-selected">{selected()?.label ?? "NONE"}</Text>
          </View>
        }
      >
        <View style={{ gap: 4 }}>
          <Each of={items()} key={(i) => i.id}>
            {(item) => <Text testID={`md-row-${item().id}`}>{item().label}</Text>}
          </Each>
        </View>
      </ResourceMasterDetailShell>
    </View>
  );
}

mount(() => <ResourceMasterDetailShellHarness />);
