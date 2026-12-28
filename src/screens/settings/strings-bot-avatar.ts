import { language } from "../../i18n";
import type { BotAvatarStyle } from "../../theme/bot-avatar-prefs";

const STRINGS = {
  zh: {
    cardTitle: "助手形象材质",
    cardSubtitle: "统一切换全局五昆虫助手的视觉质感，即时生效无需重启。",
    stylePlushTitle: "毛绒质感",
    stylePlushDesc: "柔和绒毛，支持活体眼",
    styleFlatTitle: "极简扁平",
    styleFlatDesc: "哑光纯色，高密度清晰",
    styleStickerTitle: "镭射贴纸",
    styleStickerDesc: "白边模切，轻全息反光",
    styleLedTitle: "点阵屏",
    styleLedDesc: "暗屏发光，极客像素感",
    liveEyesTitle: "动态活眼",
    liveEyesDescActive: "毛绒助手会自然眨眼，并随思考、检索、分析与完成状态切换眼神。",
    liveEyesDescStatic: "当前材质为静态样式，切回「毛绒质感」后生效。",
    liveEyesDescReduced: "已随「减少动态效果」设置自动暂停，保证界面静止低干扰。",
    pickerTitle: "昆虫形象",
    pickerReset: "恢复默认",
    pickerMaterialPrefix: "材质：",
    pickerHintBuiltin: "内置助手在会话与输入栏直接以放大昆虫图标展示，悬停可查看名称。",
    pickerHintCustom: "自定义助手在会话与输入栏将展示所选昆虫图标与自定义名称。",
  },
  en: {
    cardTitle: "Assistant Avatar Style",
    cardSubtitle: "Switch the global 5-insect visual material with zero restart.",
    stylePlushTitle: "Plush",
    stylePlushDesc: "Soft tactile plush with live eyes",
    styleFlatTitle: "Minimal Flat",
    styleFlatDesc: "Matte flat color for dense layouts",
    styleStickerTitle: "Holo Sticker",
    styleStickerDesc: "Die-cut border with subtle sheen",
    styleLedTitle: "LED Matrix",
    styleLedDesc: "Crisp illuminated pixel grid",
    liveEyesTitle: "Live Eyes",
    liveEyesDescActive: "Plush assistants blink naturally and shift gaze across thinking, searching, working, and done.",
    liveEyesDescStatic: "Static material selected; switch back to Plush to enable live eyes.",
    liveEyesDescReduced: "Paused automatically while Reduce Motion is active.",
    pickerTitle: "Insect Avatar",
    pickerReset: "Reset default",
    pickerMaterialPrefix: "Style: ",
    pickerHintBuiltin: "Built-in assistants display as enlarged insect icons in chat and composer; hover for name.",
    pickerHintCustom: "Custom assistants display the chosen insect icon alongside their custom name.",
  },
} as const;

export type BotAvatarStringKey = keyof (typeof STRINGS)["zh"];

export function botAvatarT(key: BotAvatarStringKey): string {
  return STRINGS[language()][key];
}

export function botAvatarStyleTitle(style: BotAvatarStyle): string {
  switch (style) {
    case "plush":
      return botAvatarT("stylePlushTitle");
    case "flat":
      return botAvatarT("styleFlatTitle");
    case "sticker":
      return botAvatarT("styleStickerTitle");
    case "led":
      return botAvatarT("styleLedTitle");
  }
}

export function botAvatarStyleDesc(style: BotAvatarStyle): string {
  switch (style) {
    case "plush":
      return botAvatarT("stylePlushDesc");
    case "flat":
      return botAvatarT("styleFlatDesc");
    case "sticker":
      return botAvatarT("styleStickerDesc");
    case "led":
      return botAvatarT("styleLedDesc");
  }
}
