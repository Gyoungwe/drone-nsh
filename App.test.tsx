import { expect, open, test } from "nsh/test";

test("renders Foundation Showcase with theme & bilingual switching", async () => {
  const app = await open("./App.tsx");

  expect(app.texts()).toContain("Drone NSH 原生底座");
  expect(app.texts()).toContain("已连接");

  // Switch language to English
  await app.press("EN");
  expect(app.texts()).toContain("Drone NSH Foundation");
  expect(app.texts()).toContain("Connected");

  // Switch back to Chinese
  await app.press("中文");
  expect(app.texts()).toContain("Drone NSH 原生底座");

  // Switch theme to dark & light
  await app.press("午夜暗");
  expect(app.texts()).toContain("Quiet Monochrome v2 (dark)");
  await app.press("纸墨亮");
  expect(app.texts()).toContain("Quiet Monochrome v2 (light)");
});

test("interacts with 12 shared primitives including Modal, Sheet, FilterPills, and Fold", async () => {
  const app = await open("./App.tsx");

  // Open & close EditorialModal
  await app.press("打开居中弹窗");
  expect(app.texts()).toContain("等待操作审批");
  await app.press("仅这一次");

  // Open & close EditorialSheet
  await app.press("打开侧边抽屉");
  expect(app.texts()).toContain("系统设置");
  await app.press("关闭");

  // Toggle filter pill and fold
  await app.press("scVI");
  expect(app.texts()).toContain("5 昆虫编队色板 / Insect Squadron");
});

test("renders 120fps motion primitives and advances bioinformatics stream", async () => {
  const app = await open("./App.tsx");

  // Switch to 120fps Motion tab
  await app.press("120fps 动效");
  expect(app.texts()).toContain("42,680 tok");
  await app.press("+1,280 Tokens");
  expect(app.texts()).toContain("43,960 tok");

  // Switch to Bio Stream tab and trigger live mock stream
  await app.press("生信流式预览");
  await app.press("推进演示流");
  await new Promise((resolve) => setTimeout(resolve, 90));
  const joined = app.texts().join("\n");
  expect(joined).toContain("IL17A");
});
