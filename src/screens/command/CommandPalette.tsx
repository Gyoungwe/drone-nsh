import { effect, signal, Text, View } from "nsh";
import { Command, type CommandEntry, type CommandGroup } from "nsh/base";
import { EditorialModal } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import {
  buildCommandCatalog,
  type CommandPaletteActions,
  type CommandSpec,
  type ScreenId,
} from "./command-catalog";
import { cmdT } from "./strings";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: CommandPaletteActions;
  activeScreen?: ScreenId;
  activeBotId?: InsectId;
  testID?: string;
}

/**
 * Raycast/Linear-grade Cmd+K Command Palette built on `EditorialModal` + `nsh/base` `<Command>`.
 * Supports bilingual + pinyin alias filtering, full keyboard navigation, and instant auto-close.
 */
export function CommandPalette(props: CommandPaletteProps) {
  const query = signal("");

  effect(() => {
    if (!props.open) {
      query.set("");
    }
  });

  const catalog = (): CommandSpec[] =>
    buildCommandCatalog(props.actions, {
      activeScreen: props.activeScreen,
      activeBotId: props.activeBotId,
    });

  const lookupById = (id: string): CommandSpec | undefined =>
    catalog().find((item) => item.id === id);

  const handleSelect = (event: { id: string }) => {
    const target = lookupById(event.id);
    query.set("");
    props.onClose();
    target?.run();
  };

  const handleCancel = () => {
    query.set("");
    props.onClose();
  };

  const renderGroup = (group: CommandGroup) => (
    <View style={{ paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 }}>
      <Text
        style={{
          fontSize: 10,
          fontWeight: "600",
          color: palette().inkSubtle,
        }}
      >
        {group.heading}
      </Text>
    </View>
  );

  const renderItem = (entry: CommandEntry) => {
    const spec = lookupById(entry.id);
    const insectColor = spec?.insectId ? INSECT_COLORS[spec.insectId] : null;

    return (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          width: "100%",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
          <If when={insectColor !== null}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: RADIUS.pill,
                backgroundColor: insectColor?.fill ?? palette().idle,
                borderWidth: 1,
                borderColor: insectColor?.stroke ?? palette().borderStrong,
              }}
            />
          </If>
          <Text
            style={{
              fontSize: 13,
              fontWeight: entry.checked ? "600" : "400",
              color: palette().ink,
            }}
          >
            {entry.label}
          </Text>
          <If when={entry.checked}>
            <Text style={{ fontSize: 11, color: palette().ok }}>✓</Text>
          </If>
        </View>
        <If when={Boolean(entry.shortcutLabel)}>
          <View
            style={{
              borderRadius: RADIUS.tag,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              paddingHorizontal: 6,
              paddingVertical: 1,
            }}
          >
            <Text
              style={{
                fontSize: 10,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {entry.shortcutLabel ?? ""}
            </Text>
          </View>
        </If>
      </View>
    );
  };

  return (
    <EditorialModal
      open={props.open}
      title={cmdT("modalTitle")}
      badgeText="⌘K"
      size="md"
      testID={props.testID ?? "command-palette-modal"}
      onClose={handleCancel}
    >
      <Command
        testID="command-palette-root"
        items={catalog()}
        query={query()}
        searchable={true}
        filterable={true}
        autoFocus={true}
        separator={true}
        placeholder={cmdT("searchPlaceholder")}
        accessibilityLabel={cmdT("listAria")}
        searchAccessibilityLabel={cmdT("searchAria")}
        onQueryChange={(e) => query.set(e.query)}
        onSelect={handleSelect}
        onCancel={handleCancel}
        renderGroup={renderGroup}
        renderItem={renderItem}
        searchBarStyle={{
          flexDirection: "row",
          alignItems: "center",
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().borderStrong,
          backgroundColor: palette().surfaceSubtle,
          paddingHorizontal: 10,
          minHeight: 36,
          gap: 8,
        }}
        searchPrefix={<Text style={{ fontSize: 12, color: palette().inkSubtle }}>⌘</Text>}
        searchStyle={{
          flex: 1,
          fontSize: 13,
          color: palette().ink,
          placeholderColor: palette().inkSubtle,
          paddingVertical: 6,
        }}
        listStyle={{
          maxHeight: 340,
          marginTop: 8,
        }}
        itemStyle={{
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: RADIUS.control,
          color: palette().ink,
          fontSize: 13,
        }}
        separatorStyle={{
          height: 1,
          backgroundColor: palette().border,
          marginVertical: 4,
        }}
        empty={
          <View
            testID="command-palette-empty"
            style={{ paddingVertical: 20, alignItems: "center", gap: 4 }}
          >
            <Text style={{ fontSize: 13, fontWeight: "500", color: palette().inkMuted }}>
              {cmdT("emptyTitle")}
            </Text>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {cmdT("emptyHint")}
            </Text>
          </View>
        }
        footer={
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {cmdT("footerHints")}
            </Text>
          </View>
        }
      />
    </EditorialModal>
  );
}
