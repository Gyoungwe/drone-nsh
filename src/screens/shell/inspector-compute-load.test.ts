import { expect, test } from "nsh/test";
import { formatHostLoad } from "./InspectorComputeTab";

test("host load renders a dash, never NaN%, when a remote host has not reported a value", () => {
  expect(formatHostLoad(41.6, 7.2)).toBe("CPU 42% · MEM 7%");
  expect(formatHostLoad(Number.NaN, Number.NaN)).toBe("CPU — · MEM —");
  expect(formatHostLoad(Number.NaN, 63)).toBe("CPU — · MEM 63%");
  // A payload missing the field entirely arrives as `undefined` despite the declared type.
  expect(formatHostLoad(undefined as unknown as number, Number.POSITIVE_INFINITY)).toBe("CPU — · MEM —");
  expect(formatHostLoad(0, 100)).not.toContain("NaN");
});
