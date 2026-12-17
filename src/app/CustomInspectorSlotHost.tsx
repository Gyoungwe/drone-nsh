import { View } from "nsh";
import { UsageGovernanceInspector } from "../screens/settings/UsageGovernanceInspector";
import type { DroneAppController } from "./DroneAppMainStage";
import { BotDocEditorSlot, JobLogPreviewSlot, SkillPreviewSlot, type CustomInspectorState } from "./index";

/** Right-inspector custom slot router (bot docs, job logs, skill preview, capability governance). */
export function CustomInspectorSlotHost(props: { readonly app: DroneAppController }) {
  const custom = () => props.app.customInspector();
  const botDoc = () => (custom()?.kind === "bot-doc" ? (custom() as Extract<CustomInspectorState, { kind: "bot-doc" }>) : null);
  return (
    <View>
      <If when={botDoc() !== null}>
        <BotDocEditorSlot
          bot={botDoc()?.bot ?? { id: "bee", nameZh: "", nameEn: "", role: "", status: "idle", progressText: "", soulContent: "", memoryContent: "" }}
          kind={botDoc()?.docKind ?? "soul"}
          requestSeq={botDoc()?.requestSeq ?? 0}
          registerCloseGuard={props.app.registerBotDocGuard}
          onSave={props.app.saveBotDoc}
          onClose={props.app.closeCustomInspector}
        />
      </If>
      <If when={custom()?.kind === "job-log"}>
        <JobLogPreviewSlot
          job={(custom() as Extract<CustomInspectorState, { kind: "job-log" }>).job}
          result={(custom() as Extract<CustomInspectorState, { kind: "job-log" }>).result}
          logText={(custom() as Extract<CustomInspectorState, { kind: "job-log" }>).logText}
          onClose={props.app.closeCustomInspector}
        />
      </If>
      <If when={custom()?.kind === "governance"}>
        <UsageGovernanceInspector
          client={props.app.client()}
          onChanged={(custom() as Extract<CustomInspectorState, { kind: "governance" }> | null)?.onChanged}
          onClose={props.app.closeCustomInspector}
        />
      </If>
      <If when={custom()?.kind === "skill"}>
        <SkillPreviewSlot
          skill={(custom() as Extract<CustomInspectorState, { kind: "skill" }>).skill}
          onClose={props.app.closeCustomInspector}
        />
      </If>
    </View>
  );
}
