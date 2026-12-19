import { expect, test } from "nsh/test";
import { splitGraphemes, truncateGraphemes } from "./graphemes";
import { formatBadgeCount } from "./Indicators";

test("splitGraphemes keeps ZWJ, flag and combining sequences whole", () => {
  expect(splitGraphemes("👩‍🏽‍💻ab")).toEqual(["👩‍🏽‍💻", "a", "b"]);
  expect(splitGraphemes("🇨🇳🇺🇸x")).toEqual(["🇨🇳", "🇺🇸", "x"]);
  expect(splitGraphemes("é")).toEqual(["é"]);
  expect(splitGraphemes("")).toEqual([]);
});

test("truncateGraphemes cuts on cluster boundaries with a trailing ellipsis", () => {
  expect(truncateGraphemes("short", 26)).toBe("short");
  expect(truncateGraphemes("👩‍🏽‍💻👩‍🏽‍💻👩‍🏽‍💻👩‍🏽‍💻", 3)).toBe("👩‍🏽‍💻👩‍🏽‍💻…");
  expect(truncateGraphemes("Konstantin Oberhauser-Wettstein — 跨洲际多中心临床单细胞队列", 26).length).toBeLessThan(40);
});

test("formatBadgeCount caps at 999+ and treats NaN / negatives / Infinity as 0", () => {
  expect(formatBadgeCount(0)).toEqual({ display: "0", full: "0" });
  expect(formatBadgeCount(7.9)).toEqual({ display: "7", full: "7" });
  expect(formatBadgeCount(999)).toEqual({ display: "999", full: "999" });
  expect(formatBadgeCount(1_000_000)).toEqual({ display: "999+", full: "1,000,000" });
  expect(formatBadgeCount(Number.NaN).display).toBe("0");
  expect(formatBadgeCount(-3).display).toBe("0");
  expect(formatBadgeCount(Number.POSITIVE_INFINITY).display).toBe("0");
});
