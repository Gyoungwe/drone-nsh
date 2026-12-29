import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSourceFile } from "./check-structure.mjs";
import {
  evaluateDesignRatchets,
  isAllCapsHeadingText,
} from "./check-design-ratchets.mjs";

test("[no-all-caps-heading] flags ALL-CAPS headings & letterSpacing >= 0.4 while allowing acronyms and negative tracking", () => {
  // True positives: ALL-CAPS headings
  assert.equal(isAllCapsHeadingText("GOAL"), true);
  assert.equal(isAllCapsHeadingText("PROJECTS & SESSIONS"), true);
  assert.equal(isAllCapsHeadingText("OFFICIAL PACKS"), true);
  assert.equal(isAllCapsHeadingText("MCP SERVERS"), true);
  assert.equal(isAllCapsHeadingText("FEATURED TASK / EXAMPLE"), true);

  // Non-false-positives: acronyms & sentence case
  for (const acronym of [
    "API", "MCP", "PDF", "URL", "CPU", "MEM", "ID", "UUID", "SSH", "UI", "OS",
    "JSON", "CSV", "DNA", "RNA", "HTML", "PNG", "SVG", "DOI", "PMID", "WASM", "GRPC", "CUDA",
    "NCBI", "FDA", "HTTP", "HTTPS", "SHA", "KB", "MB", "GB", "UTC", "AI", "KPI",
    "API / UUID", "CPU / MEM", "ACP & MCP", "Projects & sessions", "Goal", "Official packs",
  ]) {
    assert.equal(isAllCapsHeadingText(acronym), false, `expected acronym/sentence-case allowed: ${acronym}`);
  }

  const badTsx = `
    export function BadHeadings(props: { zh: boolean; count: number; tag: string }) {
      return (
        <View>
          <Text>GOAL</Text>
          <Text>{props.zh ? "项目与会话" : "PROJECTS & SESSIONS"}</Text>
          <Text>RECENT ACTIVITY ({props.count})</Text>
          <Text>{props.tag} ACTIVE RUNS</Text>
          <SectionHeader label={props.zh ? "官方包" : "OFFICIAL PACKS"} />
          <Text style={{ letterSpacing: 0.4 }}>Tight</Text>
          <Text style={{ letterSpacing: .5 }}>Half</Text>
          <Text style={{ letterSpacing: 1.2 }}>Wide</Text>
        </View>
      );
    }
  `;
  const badRes = analyzeSourceFile("src/screens/demo/BadHeadings.tsx", badTsx);
  assert.equal(badRes.noAllCapsHeadingCount, 8);

  const badStrings = `
    export const STRINGS = {
      featuredTaskExample: ["精选任务", "FEATURED TASK / EXAMPLE"],
      navIntegrations: "ACP & MCP",
    };
  `;
  const badStrRes = analyzeSourceFile("src/screens/demo/strings.ts", badStrings);
  assert.equal(badStrRes.noAllCapsHeadingCount, 1);

  const cleanTsx = `
    // GOAL PROJECTS & SESSIONS letterSpacing: 1.5
    export function CleanHeadings(props: { code: string; status: string }) {
      if (props.code === "CONFLICT" || props.status === "RUNNING") return null;
      return (
        <View>
          <Text style={{ letterSpacing: -0.3 }}>Research projects</Text>
          <Text style={{ letterSpacing: 0.2 }}>API</Text>
          <Text>MCP</Text>
          <Text>PDF</Text>
          <Text>CPU / MEM</Text>
          <SectionHeader title="Official packs" label="DOI" />
          <Text>{props.code === "TIMEOUT" ? "Timed out" : "Ready"}</Text>
        </View>
      );
    }
  `;
  const cleanRes = analyzeSourceFile("src/screens/demo/CleanHeadings.tsx", cleanTsx);
  assert.equal(cleanRes.noAllCapsHeadingCount, 0);

  const violations = evaluateDesignRatchets(
    {
      noAllCapsHeadingFiles: {
        "src/screens/demo/NewBad.tsx": 2,
        "src/screens/demo/Legacy.tsx": 3,
      },
    },
    {
      noAllCapsHeadingFiles: {
        "src/screens/demo/Legacy.tsx": 2,
      },
    },
  );
  assert.equal(violations.length, 2);
  assert.ok(violations[0].includes("[no-all-caps-heading]"));
  assert.ok(violations[1].includes("grew from 2 -> 3"));
});

test("[no-em-dash-copy] flags em-dash sentence copy while allowing standalone em-dash placeholders and comments", () => {
  const bad = `
    export function BadCopy(props: { n: number; name: string }) {
      const a = "Welcome — start here";
      const b = \`\${props.n} sessions — click to resume\`;
      const c = "Escaped \\u2014 copy";
      return (
        <View>
          <Text>Note changed — conflict</Text>
          <Text>
            Multiline — copy
          </Text>
          <Text>{props.n} items — click to open</Text>
          <Text>Welcome — {props.name}</Text>
        </View>
      );
    }
  `;
  const badRes = analyzeSourceFile("src/screens/demo/BadCopy.tsx", bad);
  assert.equal(badRes.noEmDashCopyCount, 7);

  // Non-JSX comparisons & TS generics containing strings/regexes must never double-count or false-positive
  const nonJsxOps = `
    export function NonJsxOps(a: number, b: number, s: string) {
      const xs: Array<Item> = [];
      const ok = a > 0 && /foo—bar/.test(s) && 1 < b && xs.length < b;
      const once = a > 0 && "foo — bar".length < b;
      return <View>{ok && once ? null : null}</View>;
    }
  `;
  assert.equal(analyzeSourceFile("src/screens/demo/NonJsxOps.tsx", nonJsxOps).noEmDashCopyCount, 1);

  const clean = `
    // Em-dash in comment — never flagged
    /* Block comment — also ignored */
    const NA_RE = /^(?:na|—|-)$/i;
    export function CleanCopy(props: { val?: string; parts: string[] }) {
      const fallback1 = props.val ?? "—";
      const fallback2 = props.val || "\\u2014";
      const joined = props.parts.join(" — ");
      const enDash = "Restarts in 1–2 seconds";
      if (!props.val) return "—";
      return <Text>—</Text>;
    }
  `;
  const cleanRes = analyzeSourceFile("src/screens/demo/CleanCopy.tsx", clean);
  assert.equal(cleanRes.noEmDashCopyCount, 0);

  const violations = evaluateDesignRatchets(
    {
      noEmDashCopyFiles: {
        "src/screens/demo/NewCopy.tsx": 1,
        "src/screens/demo/LegacyCopy.tsx": 4,
      },
    },
    {
      noEmDashCopyFiles: {
        "src/screens/demo/LegacyCopy.tsx": 3,
      },
    },
  );
  assert.equal(violations.length, 2);
  assert.ok(violations[0].includes("[no-em-dash-copy]"));
  assert.ok(violations[1].includes("grew from 3 -> 4"));
});

test("[count-badge-ratchet] counts live <CountBadge> occurrences, ignores comments/strings, and fails on total bump", () => {
  const src = `
    // <CountBadge count={1} />
    export const sample = "<CountBadge count={2} />";
    export function Panel() {
      return (
        <View>
          <CountBadge count={3} tone="warn" />
          <CountBadge count={5} />
        </View>
      );
    }
  `;
  const res = analyzeSourceFile("src/screens/demo/Panel.tsx", src);
  assert.equal(res.countBadgeCount, 2);

  const passViolations = evaluateDesignRatchets(
    { countBadgeTotal: 32 },
    { countBadgeMax: 32 },
  );
  assert.deepEqual(passViolations, []);

  const failViolations = evaluateDesignRatchets(
    { countBadgeTotal: 33 },
    { countBadgeMax: 32 },
  );
  assert.equal(failViolations.length, 1);
  assert.ok(failViolations[0].includes("[count-badge-ratchet]"));
  assert.ok(failViolations[0].includes("32 -> 33"));
});

test("[box-in-box-lint] flags nested bordered boxes inside <CardFrame> while allowing <TrayCard> and 1px hairlines", () => {
  const badBorder = `
    export function BadBox() {
      return (
        <CardFrame title="Outer">
          <View style={{ borderWidth: 1, borderRadius: RADIUS.control }}>
            <Text>Inner box</Text>
          </View>
        </CardFrame>
      );
    }
  `;
  assert.equal(analyzeSourceFile("src/screens/demo/BadBox.tsx", badBorder).boxInBoxCount, 1);

  const badNestedFrame = `
    export function BadNestedFrame() {
      return (
        <View>
          <CardFrame title="Outer">
            <CardFrame density="compact"><Text>Nested frame</Text></CardFrame>
          </CardFrame>
          <CardFrame title="Outer2">
            <TrayCard title="Nested tray"><Text>Bad</Text></TrayCard>
          </CardFrame>
          <TrayCard title="OuterTray">
            <CardFrame><Text>Nested card in tray</Text></CardFrame>
          </TrayCard>
          <TrayCard title="OuterTray2">
            <TrayCard><Text>Nested tray in tray</Text></TrayCard>
          </TrayCard>
          <TrayCard title="OuterTray3">
            <View style={{ borderWidth: 1 }}><Text>Bordered box in tray</Text></View>
          </TrayCard>
        </View>
      );
    }
  `;
  assert.equal(analyzeSourceFile("src/screens/demo/BadNested.tsx", badNestedFrame).boxInBoxCount, 5);

  const clean = `
    // <CardFrame><View style={{ borderWidth: 1 }} /></CardFrame>
    export function GoodCards() {
      return (
        <View>
          <TrayCard title="Concentric tray" count={4}>
            <View style={{ borderTopWidth: 1, borderBottomWidth: 1 }}>
              <Text>Paper content</Text>
            </View>
          </TrayCard>
          <CardFrame title="Hairline only">
            <View style={{ borderTopWidth: 1 }}>
              <Text>Separated by hairline</Text>
            </View>
          </CardFrame>
          <CardFrame title="Sibling card">
            <Text>Sibling is fine</Text>
          </CardFrame>
        </View>
      );
    }
  `;
  assert.equal(analyzeSourceFile("src/screens/demo/GoodCards.tsx", clean).boxInBoxCount, 0);

  const violations = evaluateDesignRatchets(
    {
      boxInBoxFiles: {
        "src/screens/demo/NewBoxInBox.tsx": 1,
        "src/screens/demo/LegacyBox.tsx": 2,
      },
    },
    {
      boxInBoxFiles: {
        "src/screens/demo/LegacyBox.tsx": 1,
      },
    },
  );
  assert.equal(violations.length, 2);
  assert.ok(violations[0].includes("[box-in-box-lint]"));
  assert.ok(violations[1].includes("grew from 1 -> 2"));
});
