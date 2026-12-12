import { Image, Text, View } from "nsh";
import { Select } from "nsh/base";
import { language } from "../../i18n";
import { homeStr } from "./strings";
import { assistantTheme, palette, RADIUS, type InsectId } from "../../theme";
import bee from "./avatars/bee.png";
import dragonfly from "./avatars/dragonfly.png";
import beetle from "./avatars/beetle.png";
import mantis from "./avatars/mantis.png";
import ant from "./avatars/ant.png";

const portraits = { bee, dragonfly, beetle, mantis, ant };
const backgrounds = { bee: "#FFF1CC", dragonfly: "#DDF3FB", beetle: "#E9E4F7", mantis: "#DDF3E6", ant: "#F8E6DD" };

function title(id: InsectId) {
  return language() === "zh" ? assistantTheme(id).labelZh : assistantTheme(id).labelEn;
}

function Portrait(props: { id: InsectId }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
      <Image testID={`avatar-${props.id}`} src={portraits[props.id]}
        style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: backgrounds[props.id] }} />
      <Text style={{ fontSize: 12, color: palette().ink }}>{title(props.id)}</Text>
    </View>
  );
}

export function BotSelect(props: { value: InsectId; onChange: (id: InsectId) => void }) {
  return (
    <Select testID="composer-bot-select" accessibilityLabel={homeStr("composer.botLabel")} value={props.value}
      items={(Object.keys(portraits) as InsectId[]).map(value => ({ value, title: title(value) }))}
      onChange={event => { if (event.value) props.onChange(event.value as InsectId); }}
      trigger={
        <View style={{ height: 30, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 8,
          borderWidth: 1, borderColor: palette().borderStrong, borderRadius: RADIUS.control, backgroundColor: palette().surface }}>
          <Portrait id={props.value} />
          <Text style={{ fontSize: 10, color: palette().inkSubtle }}>▾</Text>
        </View>
      }
      popupStyle={{ backgroundColor: palette().popover, padding: 4, borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().border }}
      itemStyle={{ paddingHorizontal: 10, paddingVertical: 6 }}
      renderItem={entry => <Portrait id={entry.value as InsectId} />}
    />
  );
}
