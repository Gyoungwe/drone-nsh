import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSourceFile } from "./check-structure.mjs";

test("comments and strings cannot bypass <Input> fieldStyle guard or create false positives", () => {
  const bypassed = `
    // fieldStyle is used elsewhere
    export function Bad() {
      const note = "fieldStyle";
      return <Input value="x" style={{ height: 30 }} />;
    }
  `;
  const badRes = analyzeSourceFile("src/screens/demo/Bad.tsx", bypassed);
  assert.ok(badRes.violations.some((v) => v.includes("Raw <Input without fieldStyle")));

  const commentsOnly = `
    // <Button /> <Input /> borderRadius: 4 fontSize: 10.5 boxShadow: "none"
    /* <Dialog /> <WebView /> <Collapsible /> */
    export const doc = "<Button /> borderRadius: 6 fontSize: 9";
  `;
  const cleanRes = analyzeSourceFile("src/screens/demo/Docs.tsx", commentsOnly);
  assert.deepEqual(cleanRes.violations, []);
  assert.equal(cleanRes.rawButtonCount, 0);
  assert.equal(cleanRes.hardcodedFontSizeCount, 0);
  assert.equal(cleanRes.halfCount, 0);
  assert.equal(cleanRes.sub11Count, 0);
});

test("per-<Input> fieldStyle guard catches a second unstyled <Input> even when another uses fieldStyle", () => {
  const mixed = `
    import { fieldStyle } from "../../primitives";
    export function Mixed() {
      return (
        <>
          <Input
            value="a"
            onChange={(e) => console.log(e.value)}
            style={fieldStyle({ density: "compact" })}
          />
          <Input
            value="b"
            onChange={(e) => console.log(e.value)}
            style={{ height: 30 }}
          />
        </>
      );
    }
  `;
  const res = analyzeSourceFile("src/screens/demo/Mixed.tsx", mixed);
  assert.ok(res.violations.some((v) => v.includes("Raw <Input without fieldStyle")));
});

test("per-<Input> fieldStyle guard accepts local fieldStyle helper wrappers and aliased imports", () => {
  const wrapped = `
    import { fieldStyle as fs } from "../../primitives";
    const control = () => fs({ tone: "surface" });
    export function Good() {
      return (
        <>
          <Input value="a" onChange={(e) => e.value} style={control()} />
          <Input value="b" style={{ ...fs({ density: "compact" }), flex: 1 }} />
        </>
      );
    }
  `;
  const res = analyzeSourceFile("src/screens/demo/Good.tsx", wrapped);
  assert.deepEqual(res.violations, []);
});

test("non-token borderRadius and fontSize ratchets catch literals while allowing 0/999/9999", () => {
  const src = `
    export const s1 = { borderRadius: 0, borderTopLeftRadius: 999, borderBottomRightRadius: 4 };
    export const s2 = { fontSize: 10.5, lineHeight: 16 };
    export const s3 = { fontSize: 12 };
  `;
  const res = analyzeSourceFile("src/screens/demo/Styles.tsx", src);
  assert.equal(res.violations.length, 1);
  assert.ok(res.violations[0].includes("Forbidden numeric borderRadius (4)"));
  assert.equal(res.hardcodedFontSizeCount, 2);
  assert.equal(res.halfCount, 1);
  assert.equal(res.sub11Count, 1);
});

test("[a11y-guard] flags icon-only buttons, empty labels, and icon-prop-only buttons without false positives", () => {
  const missingIconChild = `
    export function Bad1() {
      return (
        <PressableRow
          onPress={() => {}}
          tooltip={<View accessibilityLabel="nested prop does not count" />}
        >
          <UiIcon name="x" />
        </PressableRow>
      );
    }
  `;
  assert.ok(
    analyzeSourceFile("src/screens/demo/Bad1.tsx", missingIconChild).violations.some((v) =>
      v.includes("[a11y-guard] Icon-only <PressableRow>"),
    ),
  );

  const emptyLabel = `
    export function Bad2() {
      return <V2Button iconOnly accessibilityLabel="   "><UiIcon name="x" /></V2Button>;
    }
  `;
  assert.ok(
    analyzeSourceFile("src/screens/demo/Bad2.tsx", emptyLabel).violations.some((v) =>
      v.includes("[a11y-guard] Icon-only <V2Button>"),
    ),
  );

  const selfClosingIconProp = `
    export function Bad3() {
      return <V2Button variant="ghost" size="xs" icon="x" onPress={() => {}} />;
    }
  `;
  assert.ok(
    analyzeSourceFile("src/screens/demo/Bad3.tsx", selfClosingIconProp).violations.some((v) =>
      v.includes("[a11y-guard] Icon-only <V2Button>"),
    ),
  );

  const validCases = `
    // <V2Button iconOnly><UiIcon name="x" /></V2Button>
    export const sample = "<PressableRow><UiIcon name='x' /></PressableRow>";
    export function Good(props: { label: () => string }) {
      return (
        <>
          <V2Button iconOnly={false} icon="pencil" onPress={() => {}}>Rename</V2Button>
          <V2Button iconOnly accessibilityLabel={props.label()} onPress={() => {}}>
            <UiIcon name="x" />
          </V2Button>
          <PressableRow onPress={() => {}}>
            <UiIcon name="folder" />
            <Text>Open</Text>
          </PressableRow>
        </>
      );
    }
  `;
  assert.deepEqual(analyzeSourceFile("src/screens/demo/Good.tsx", validCases).violations, []);
});
