import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { resetBotAvatarStoreForTest } from "../../../src/app/bot-avatar-store";
import {
  ingestDroneActivityEvent,
  resetSessionActivities,
} from "../../../src/app/session-activity-store";
import type { BotSquadronMember, ChatMessage } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { MessageAuthorHeader } from "../../../src/screens/conversation/MessageAuthorHeader";
import { MessageRow } from "../../../src/screens/conversation/MessageRow";
import { BotSelect } from "../../../src/screens/home/BotSelect";
import { EditorialClock } from "../../../src/screens/home/EditorialClock";
import { BotAvatarPickerRow } from "../../../src/screens/ops/BotAvatarPickerRow";
import { MemberCapsule } from "../../../src/screens/research-plan/MemberCapsule";
import { BotAvatarStyleCard } from "../../../src/screens/settings/BotAvatarStyleCard";
import {
  resetBotAvatarPrefsForTest,
  type InsectId,
} from "../../../src/theme";

function BloubWave2Harness() {
  setLanguage("zh");
  resetBotAvatarPrefsForTest("plush", true);
  resetBotAvatarStoreForTest();
  resetSessionActivities();

  const selectedBot = signal<InsectId>("bee");
  const appearanceOpened = signal(0);
  const savedAvatar = signal<string>("none");

  const mainBot = {
    id: "bee",
    nameZh: "主助手",
    nameEn: "Main Assistant",
    role: "统筹派工与最终交付",
    status: "idle",
    progressText: "",
    avatar: "bee",
  } as BotSquadronMember;

  const historicalMsg: ChatMessage = {
    id: "hist-tail-1",
    role: "assistant",
    botId: "bee",
    content: "历史第一轮回复。",
    createdAt: Date.now() - 60_000,
  };
  const latestMsg: ChatMessage = {
    id: "latest-msg-2",
    role: "assistant",
    botId: "bee",
    content: "最新一轮纯文本回复。",
    createdAt: Date.now(),
  };

  return (
    <View style={{ padding: 12, flexDirection: "row", gap: 16 }}>
      <View style={{ flex: 1, gap: 10 }}>
        {/* Home companion */}
        <EditorialClock
          now={new Date("2026-12-28T10:30:00")}
          companionBot={selectedBot()}
        />

        {/* Composer BotSelect */}
        <BotSelect
          testID="wave2-bot-select"
          value={selectedBot()}
          onChange={(id) => selectedBot.set(id)}
        />

        {/* Built-in vs custom MessageAuthorHeader */}
        <MessageAuthorHeader
          testID="wave2-msg-builtin"
          botId="main"
          createdAt={Date.now()}
          liveEyes={true}
          activityKind="literature"
        />
        <MessageAuthorHeader
          testID="wave2-msg-custom"
          botId="custom-omics"
          displayName="组学专员"
          isBuiltin={false}
          createdAt={Date.now()}
        />

        {/* Swarm MemberCapsule: lead vs ephemeral */}
        <MemberCapsule testID="wave2-swarm-lead" memberId="scheduler" />
        <MemberCapsule
          testID="wave2-swarm-ephemeral"
          memberId="@hic-scaffold"
          presetBotId="analysis"
          ephemeral={true}
          size="md"
          liveEyes={true}
          activityKind="subagent"
        />

        {/* Historical turn tail (must never activate live eyes on done) vs latest assistant (text-only, activates on done) */}
        <MessageRow
          session="sess-w2"
          message={() => historicalMsg}
          isTurnTail={true}
          isLatestAssistant={false}
        />
        <MessageRow
          session="sess-w2"
          message={() => latestMsg}
          isTurnTail={false}
          isLatestAssistant={true}
        />
      </View>

      <View style={{ flex: 1, gap: 10 }}>
        {/* Settings Appearance Card */}
        <BotAvatarStyleCard testID="wave2-style-card" />

        {/* Ops BotAvatarPickerRow */}
        <BotAvatarPickerRow
          testID="wave2-picker-row"
          bot={mainBot}
          onSaveAvatar={(_id, next) => savedAvatar.set(next ?? "reset")}
          onOpenAppearanceSettings={() => appearanceOpened.update((n) => n + 1)}
        />

        <Button
          testID="wave2-trigger-done"
          onPress={() => {
            ingestDroneActivityEvent(
              { type: "tool_stage", sessionId: "sess-w2", stage: "done", phase: "done", activityKind: "done" },
              "sess-other",
            );
          }}
        >
          TriggerDone
        </Button>
        <View testID="wave2-meta"><Text>{`${appearanceOpened()}:${savedAvatar()}`}</Text></View>
      </View>
    </View>
  );
}

mount(BloubWave2Harness);
