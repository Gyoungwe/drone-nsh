import { View } from "nsh";
import type { DroneClient, SubagentHandoffSnapshot } from "../../client";
import { SessionTasks } from "./SessionTasks";

/**
 * Bottom-of-stream session task strip (active subagents & compute jobs).
 * Memory proposals were migrated into the right inspector "关联 / Links" tab
 * so they never interrupt reading or vanish when starting the next turn.
 */
export function TurnProposals(props: {
  client: DroneClient;
  session: string;
  cwd?: string;
  running?: boolean;
  activeBots?: readonly SubagentHandoffSnapshot[];
  onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
}) {
  return (
    <View>
      <SessionTasks
        session={props.session}
        client={props.client}
        projectDir={props.cwd}
        activeBots={props.activeBots}
        onOpenSubagent={props.onOpenSubagent}
      />
    </View>
  );
}
