import { expect, test } from "nsh/test";
import type { MemoryProposal } from "../../client/types";
import { proposalDisplayBody } from "./ProposalCard";

test("proposal card body is always a string so the inline preview can slice it", () => {
  // Some hosts send a proposal without a summary despite the protocol type.
  const noSummary = {} as Pick<MemoryProposal, "summary">;
  expect(proposalDisplayBody(noSummary)).toBe("");
  expect(proposalDisplayBody(noSummary).slice(0, 140)).toBe("");
  expect(proposalDisplayBody({ summary: null as unknown as string })).toBe("");
  expect(proposalDisplayBody({ summary: "记住 PBMC 阈值" })).toBe("记住 PBMC 阈值");
  // The edit draft wins, even when it is empty.
  expect(proposalDisplayBody({ summary: "原文" }, "改写")).toBe("改写");
  expect(proposalDisplayBody({ summary: "原文" }, "")).toBe("");
});
