import { describe, expect, test } from "nsh/test";
import type { MemoryProposal, ResolveProposalOptions } from "../client";
import { createMockFixtureDriver } from "../../tests/mocks";
import { createDroneApp } from "./index";

describe("Memory proposal wiring (sourceProjectCwd lock & metadata passthrough)", () => {
  test("createDroneApp.resolveMemoryProposal locks sourceProjectCwd and preserves suggestedType, host, and idempotencyKey", async () => {
    const client = createMockFixtureDriver();
    const captured: { id: string; action: string; options?: string | ResolveProposalOptions }[] = [];

    const proposal: MemoryProposal = {
      id: "prop-wiring-1",
      sourcePath: "sess-1",
      sourceSessionId: "sess-1",
      sourceProjectCwd: "/research/lung-gut-atlas",
      title: "HPC Conda 环境路径",
      summary: "conda activate /share/envs/scvi-1.1",
      basis: "ask-user-confirmed",
      userQuote: "肺肠图谱在 hpc-a100 上用 /share/envs/scvi-1.1",
      suggestedScope: "project",
      suggestedLayer: "project",
      suggestedType: "reference",
      host: "hpc-a100",
      status: "pending",
    };

    if (client.memory) {
      client.memory.listProposals = async () => [{ ...proposal }];
      client.memory.resolveProposal = async (id, action, opts) => {
        captured.push({ id, action, options: opts });
        return {
          id: "mem-created-1",
          scope: action === "accept_project" ? "project" : "global",
          title: proposal.title,
          content: proposal.summary,
          projectCwd: typeof opts === "object" ? opts.projectCwd : opts,
          type: typeof opts === "object" ? opts.suggestedType : undefined,
          host: typeof opts === "object" ? opts.host : undefined,
          updatedAt: Date.now(),
        };
      };
    }

    const app = createDroneApp({ kind: "custom", client });
    app.memoryProposals.set([{ ...proposal }]);
    // Simulate user switching active workspace to a different project before accepting
    app.activeCwd.set("/research/virome-pipeline");

    app.resolveMemoryProposal("prop-wiring-1", "accept_project", {
      idempotencyKey: "idem-lock-1",
    });

    await new Promise((r) => setTimeout(r, 30));

    expect(captured.length).toBe(1);
    expect(captured[0].id).toBe("prop-wiring-1");
    expect(captured[0].action).toBe("accept_project");
    expect(captured[0].options).toEqual({
      projectCwd: "/research/lung-gut-atlas",
      editedTitle: undefined,
      editedContent: undefined,
      suggestedType: "reference",
      host: "hpc-a100",
      idempotencyKey: "idem-lock-1",
    });
  });
});
