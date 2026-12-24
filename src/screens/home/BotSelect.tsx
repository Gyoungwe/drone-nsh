import { popupStart, popupEnd, popupTransition } from "../../motion/popup";
import { popupPaper } from "../../theme/overlay";
import { Image, Text, View } from "nsh";
import { Select } from "nsh/base";
import { language } from "../../i18n";
import { UiIcon } from "../../primitives";
import { homeStr } from "./strings";
import { avatarBackgrounds, assistantInsect, assistantTheme, palette, RADIUS, type InsectId } from "../../theme";
import bee from "./avatars/bee.png";
import dragonfly from "./avatars/dragonfly.png";
import beetle from "./avatars/beetle.png";
import mantis from "./avatars/mantis.png";
import ant from "./avatars/ant.png";

const portraits = { bee, dragonfly, beetle, mantis, ant };

function title(id: InsectId) {
  return language() === "zh" ? assistantTheme(id).labelZh : assistantTheme(id).labelEn;
}

export function BotAvatar(props: { id?: string; size?: number; testID?: string }) {
  const id = () => assistantInsect(props.id ?? "bee");
  const size = () => props.size ?? 24;
  return <Image testID={props.testID ?? "avatar-" + id()} src={portraits[id()]}
    style={{ width: size(), height: size(), borderRadius: RADIUS.avatar, backgroundColor: avatarBackgrounds[id()] }} />;
}

function Portrait(props: { id: InsectId }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
      <BotAvatar id={props.id} />
      <Text style={{ fontSize: 12, color: palette().ink }}>{title(props.id)}</Text>
    </View>
  );
}

export function BotSelect(props: { testID?: string; value: InsectId; onChange: (id: InsectId) => void }) {
  return (
    <Select testID={props.testID ?? "composer-bot-select"} accessibilityLabel={homeStr("composer.botLabel")} value={assistantInsect(props.value)}
      items={(Object.keys(portraits) as InsectId[]).map(value => ({ value, title: title(value) }))}
      onChange={event => { if (event.value) props.onChange(event.value as InsectId); }}
      trigger={
        <View style={{ height: 30, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 8,
          borderWidth: 1, borderColor: palette().borderStrong, borderRadius: RADIUS.control, backgroundColor: palette().surface }}>
          <Portrait id={assistantInsect(props.value)} />
          <UiIcon name="chevron-down" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
        </View>
      }
      popupStartingStyle={popupStart()}
      popupEndingStyle={popupEnd()}
      popupStyle={{ ...popupPaper(), ...popupTransition(), padding: 4, borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().border }}
      itemStyle={{ paddingHorizontal: 10, paddingVertical: 6 }}
      renderItem={entry => <Portrait id={entry.value as InsectId} />}
    />
  );
}
