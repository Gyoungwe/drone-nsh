import { createMockFixtureDriver } from "../../../mocks";
import { mount } from "nsh";

import { TurnProposals } from "../../../../src/screens/conversation/TurnProposals";

mount(() => {
  const client = createMockFixtureDriver();
  const memory = client.memory!;
  const list = memory.listProposals;
  memory.listProposals = async () => (await list()).map((item, index) => ({
    ...item, sourcePath: index === 0 ? "active" : "other",
  }));
  return <TurnProposals client={client} session="active" cwd="/research/lung-gut-atlas" running={false} />;
});
