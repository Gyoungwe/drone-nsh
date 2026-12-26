import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSourceFile } from "./check-structure.mjs";
import { evaluateDesignRatchets } from "./check-design-ratchets.mjs";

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

test("[spacing-ratchet] catches forbidden non-4px spacing literals while ignoring comments, strings, and 4px/optical values", () => {
  const bad = `
    export const s = {
      padding: 14,
      paddingHorizontal: 7,
      gap: 5,
      marginTop: 3,
      paddingBottom: 6, // allowed optical
      marginLeft: 12,   // allowed 4px
    };
  `;
  const badRes = analyzeSourceFile("src/screens/demo/BadSpacing.tsx", bad);
  assert.equal(badRes.forbiddenSpacingCount, 4);

  const clean = `
    // padding: 14, gap: 5, marginTop: 3
    export const doc = "padding: 7 gap: 11";
    export const ok = {
      padding: 16,
      paddingHorizontal: 10,
      gap: 6,
      rowGap: 8,
      marginTop: 2,
      marginBottom: 0,
    };
  `;
  const cleanRes = analyzeSourceFile("src/screens/demo/GoodSpacing.tsx", clean);
  assert.equal(cleanRes.forbiddenSpacingCount, 0);

  const ratchetViolations = evaluateDesignRatchets(
    {
      forbiddenSpacingFiles: {
        "src/screens/demo/NewBad.tsx": 1,
        "src/screens/demo/Legacy.tsx": 3,
      },
    },
    {
      forbiddenSpacingFiles: {
        "src/screens/demo/Legacy.tsx": 2,
      },
    },
  );
  assert.equal(ratchetViolations.length, 2);
  assert.ok(ratchetViolations[0].includes("[spacing-ratchet]"));
  assert.ok(ratchetViolations[1].includes("grew from 2 -> 3"));
});

test("[focus-ratchet] catches <Input> missing focusVisibleStyle/focusStyle and allows compliant or primitive <Input>", () => {
  const bad = `
    import { fieldStyle } from "../../primitives";
    export function Form() {
      return (
        <>
          <Input value="a" style={fieldStyle()} focusVisibleStyle={inputFocusStyle()} />
          <Input value="b" style={fieldStyle()} />
        </>
      );
    }
  `;
  const badRes = analyzeSourceFile("src/screens/demo/BadFocus.tsx", bad);
  assert.equal(badRes.inputMissingFocusCount, 1);

  const good = `
    import { fieldStyle } from "../../primitives";
    export function Form() {
      return (
        <>
          <Input value="a" style={fieldStyle()} focusVisibleStyle={inputFocusStyle()} />
          <Input value="b" style={fieldStyle()} focusStyle={{ borderColor: "#2F6655" }} />
        </>
      );
    }
  `;
  const goodRes = analyzeSourceFile("src/screens/demo/GoodFocus.tsx", good);
  assert.equal(goodRes.inputMissingFocusCount, 0);

  const primitiveRes = analyzeSourceFile("src/primitives/WrappedInput.tsx", bad);
  assert.equal(primitiveRes.inputMissingFocusCount, 0);

  const violations = evaluateDesignRatchets(
    { inputMissingFocusFiles: { "src/screens/demo/NewForm.tsx": 1 } },
    { inputMissingFocusFiles: {} },
  );
  assert.equal(violations.length, 1);
  assert.ok(violations[0].includes("[focus-ratchet]"));
});

test("[breakpoint-ratchet] catches raw windowSize().width thresholds in src/screens/ while allowing breakpoints.ts helpers", () => {
  const bad = `
    export function Screen() {
      const compact = windowSize().width < 720;
      const wide = windowSize().width >= 1080;
      return compact || wide;
    }
  `;
  const badRes = analyzeSourceFile("src/screens/demo/RawBp.tsx", bad);
  assert.equal(badRes.rawBreakpointCount, 2);

  const good = `
    import { isCompactWindow, isExpandedOrLarger } from "../../theme/breakpoints";
    // windowSize().width < 720
    export function Screen() {
      const w = windowSize().width;
      return isCompactWindow(w) || isExpandedOrLarger(w);
    }
  `;
  const goodRes = analyzeSourceFile("src/screens/demo/GoodBp.tsx", good);
  assert.equal(goodRes.rawBreakpointCount, 0);

  const violations = evaluateDesignRatchets(
    { rawBreakpointFiles: { "src/screens/demo/RawBp.tsx": 2 } },
    { rawBreakpointFiles: {} },
  );
  assert.equal(violations.length, 1);
  assert.ok(violations[0].includes("[breakpoint-ratchet]"));
});
