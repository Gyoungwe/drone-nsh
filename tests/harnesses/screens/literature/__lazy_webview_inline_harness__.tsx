import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { LazyArtifactWebView } from "../../../../src/screens/literature/LazyArtifactWebView";
import { applyDroneTheme } from "../../../../src/theme";

applyDroneTheme();

const SAMPLE_SVG_HTML =
  '<!doctype html><html><head><meta charset="utf-8"></head><body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><text x="80" y="120">Slide Title</text></svg></body></html>';

function LazyWebViewInlineHarness() {
  const open = signal(true);
  const pickerActive = signal(false);
  const unrelatedTick = signal(0);
  const readyCount = signal(0);
  const bridgeVersion = signal(1);
  const html = () => {
    void unrelatedTick();
    return SAMPLE_SVG_HTML;
  };

  return (
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button testID="harness-bump-tick" onPress={() => unrelatedTick.set(unrelatedTick() + 1)}>
          <Text>bump:{unrelatedTick()}</Text>
        </Button>
        <Button testID="harness-toggle-picker" onPress={() => pickerActive.set(!pickerActive())}>
          <Text>picker:{pickerActive() ? "on" : "off"}</Text>
        </Button>
        <Button testID="harness-bump-bridge" onPress={() => bridgeVersion.set(bridgeVersion() + 1)}>
          <Text>bridge:{bridgeVersion()}</Text>
        </Button>
        <Text testID="harness-ready-count">ready:{readyCount()}</Text>
      </View>
      <LazyArtifactWebView
        testID="inline-svg-webview"
        open={open()}
        kind="html"
        title="Slide 01"
        pdfHtml={html()}
        extraBridgeJs={`window.__bridgeV=${bridgeVersion()};`}
        onReady={() => readyCount.set(readyCount() + 1)}
        height={320}
        enableElementPicker={true}
        elementPickerActive={pickerActive()}
        onClose={() => open.set(false)}
      />
    </View>
  );
}

mount(LazyWebViewInlineHarness);
export default LazyWebViewInlineHarness;
