import { expect, open, test } from "nsh/test";

test("RightInspectorPane splits tools and skills breakdown segments and toggles item details", async () => {
  const app = await open("../../../tests/harnesses/screens/shell/__test_harness.tsx", {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", idleInspector: true, withTodos: false },
    },
  });

  expect(app.shows("id:context-breakdown-tools")).toBe(true);
  expect(app.shows("id:context-breakdown-skills")).toBe(true);
  expect(app.shows("id:context-breakdown-items-tools")).toBe(false);
  expect(app.shows("id:context-breakdown-items-skills")).toBe(false);

  // Expand tools breakdown
  await app.press("id:context-breakdown-toggle-tools");
  expect(app.shows("id:context-breakdown-items-tools")).toBe(true);
  const toolsText = app.texts().join("\n");
  expect(toolsText).toContain("bash");
  expect(toolsText).toContain("2,100 tok");
  expect(toolsText).toContain("codemode");

  // Expand skills breakdown
  await app.press("id:context-breakdown-toggle-skills");
  expect(app.shows("id:context-breakdown-items-skills")).toBe(true);
  const skillsText = app.texts().join("\n");
  expect(skillsText).toContain("research-lookup");
  expect(skillsText).toContain("720 tok");
  expect(skillsText).toContain("main-delegate");

  // Collapse tools breakdown again
  await app.press("id:context-breakdown-toggle-tools");
  expect(app.shows("id:context-breakdown-items-tools")).toBe(false);
  expect(app.shows("id:context-breakdown-items-skills")).toBe(true);
});
