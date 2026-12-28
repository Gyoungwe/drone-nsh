import type { ImageAsset } from "nsh";
import type { BotAvatarStyle } from "../../theme/bot-avatar-prefs";
import eyeAnchorsJson from "./eye-anchors.json";

import plushBee from "./plush/bee.png";
import plushDragonfly from "./plush/dragonfly.png";
import plushBeetle from "./plush/beetle.png";
import plushMantis from "./plush/mantis.png";
import plushAnt from "./plush/ant.png";

import eyelessBee from "./plush-eyeless/bee.png";
import eyelessDragonfly from "./plush-eyeless/dragonfly.png";
import eyelessBeetle from "./plush-eyeless/beetle.png";
import eyelessMantis from "./plush-eyeless/mantis.png";
import eyelessAnt from "./plush-eyeless/ant.png";

import flatBee from "./flat/bee.png";
import flatDragonfly from "./flat/dragonfly.png";
import flatBeetle from "./flat/beetle.png";
import flatMantis from "./flat/mantis.png";
import flatAnt from "./flat/ant.png";

import stickerBee from "./sticker/bee.png";
import stickerDragonfly from "./sticker/dragonfly.png";
import stickerBeetle from "./sticker/beetle.png";
import stickerMantis from "./sticker/mantis.png";
import stickerAnt from "./sticker/ant.png";

import ledBee from "./led/bee.png";
import ledDragonfly from "./led/dragonfly.png";
import ledBeetle from "./led/beetle.png";
import ledMantis from "./led/mantis.png";
import ledAnt from "./led/ant.png";

export const INSECT_IDS = ["bee", "dragonfly", "beetle", "mantis", "ant"] as const;
export type CanonicalInsectId = (typeof INSECT_IDS)[number];

export type EyeShape = "pill" | "oval" | "asymmetric-oval" | "angled-almond" | "happy-arc";

export interface EyeAnchor {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly angleDeg: number;
}

export interface InsectEyeAnchors {
  readonly leftEye: EyeAnchor;
  readonly rightEye: EyeAnchor;
  readonly eyeShape: EyeShape;
}

export const EYE_ANCHORS: Readonly<Record<CanonicalInsectId, InsectEyeAnchors>> =
  eyeAnchorsJson as Record<CanonicalInsectId, InsectEyeAnchors>;

const STATIC_ASSETS: Readonly<Record<BotAvatarStyle, Readonly<Record<CanonicalInsectId, ImageAsset>>>> = {
  plush: {
    bee: plushBee,
    dragonfly: plushDragonfly,
    beetle: plushBeetle,
    mantis: plushMantis,
    ant: plushAnt,
  },
  flat: {
    bee: flatBee,
    dragonfly: flatDragonfly,
    beetle: flatBeetle,
    mantis: flatMantis,
    ant: flatAnt,
  },
  sticker: {
    bee: stickerBee,
    dragonfly: stickerDragonfly,
    beetle: stickerBeetle,
    mantis: stickerMantis,
    ant: stickerAnt,
  },
  led: {
    bee: ledBee,
    dragonfly: ledDragonfly,
    beetle: ledBeetle,
    mantis: ledMantis,
    ant: ledAnt,
  },
};

const EYELESS_ASSETS: Readonly<Record<CanonicalInsectId, ImageAsset>> = {
  bee: eyelessBee,
  dragonfly: eyelessDragonfly,
  beetle: eyelessBeetle,
  mantis: eyelessMantis,
  ant: eyelessAnt,
};

const INSECT_ALIASES: Readonly<Record<string, CanonicalInsectId>> = {
  bee: "bee",
  main: "bee",
  scheduler: "bee",
  coordinator: "bee",
  dragonfly: "dragonfly",
  literature: "dragonfly",
  butterfly: "dragonfly",
  beetle: "beetle",
  analysis: "beetle",
  mantis: "mantis",
  review: "mantis",
  ant: "ant",
  knowledge: "ant",
};

/** Normalize any bot ID, role alias, or legacy species name to a canonical 5-insect ID. */
export function normalizeInsectId(id?: string): CanonicalInsectId {
  if (!id) return "bee";
  const key = id.trim().toLowerCase();
  return INSECT_ALIASES[key] ?? "bee";
}

/** Resolve the bundled static PNG asset for a given material style and insect/bot ID. */
export function getInsectStaticAsset(style: BotAvatarStyle, id?: string): ImageAsset {
  return STATIC_ASSETS[style][normalizeInsectId(id)];
}

/** Resolve the eyeless plush PNG asset used as the base layer under `<BloubLiveEyes>`. */
export function getInsectEyelessAsset(id?: string): ImageAsset {
  return EYELESS_ASSETS[normalizeInsectId(id)];
}
