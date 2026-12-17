import { expect, test } from "nsh/test";
import { isMethodMissingError, trimArgs } from "./types-resource-truth";

test("#544 r13: omitted cwd is not sent as a trailing null", () => {
  expect(trimArgs([])).toEqual([]);
  expect(trimArgs([undefined])).toEqual([]);
  expect(trimArgs(["id", true, undefined])).toEqual(["id", true]);
  expect(trimArgs(["id", true, "/p"])).toEqual(["id", true, "/p"]);
});

test("#544 r13: method-missing errors from older hosts are recognised", () => {
  expect(isMethodMissingError(Object.assign(new Error("x"), { code: "METHOD_NOT_FOUND" }))).toBe(true);
  expect(isMethodMissingError(new Error("Unknown method: settings.getMcpStatus"))).toBe(true);
  expect(isMethodMissingError(new Error("INVALID_PATH"))).toBe(false);
});
