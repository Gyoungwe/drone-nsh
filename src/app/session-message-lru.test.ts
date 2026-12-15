import { expect, test } from "nsh/test";
import type { ChatMessage } from "../client";
import {
  mergeSessionMessages,
  SessionMessageLruCache,
} from "./session-message-lru";

function makeMsg(id: string, role: "user" | "assistant", content: string): ChatMessage {
  return { id, role, content, createdAt: 1000 };
}

test("SessionMessageLruCache enforces capacity 5, O(1) recency refresh on get, invalidate, and clear", () => {
  const lru = new SessionMessageLruCache(5);
  for (let i = 1; i <= 5; i++) {
    lru.set(`s${i}`, { meta: null, messages: [makeMsg(`m${i}`, "user", `q${i}`)], updatedAt: i });
  }
  expect(lru.size()).toBe(5);
  expect(lru.keys()).toEqual(["s1", "s2", "s3", "s4", "s5"]);

  // Touch s1 so s2 becomes the oldest
  const hit1 = lru.get("s1");
  expect(hit1?.messages[0]!.content).toBe("q1");
  expect(lru.keys()).toEqual(["s2", "s3", "s4", "s5", "s1"]);

  // Inserting s6 evicts s2 (least recently used)
  lru.set("s6", { meta: null, messages: [makeMsg("m6", "user", "q6")], updatedAt: 6 });
  expect(lru.size()).toBe(5);
  expect(lru.has("s2")).toBe(false);
  expect(lru.has("s1")).toBe(true);
  expect(lru.keys()).toEqual(["s3", "s4", "s5", "s1", "s6"]);

  expect(lru.invalidate("s4")).toBe(true);
  expect(lru.size()).toBe(4);
  expect(lru.has("s4")).toBe(false);

  lru.clear();
  expect(lru.size()).toBe(0);
});

test("mergeSessionMessages preserves in-flight streaming deltas and optimistic user messages during background refresh", () => {
  const cached: ChatMessage[] = [
    makeMsg("u1", "user", "分析差异基因"),
    { id: "a1", role: "assistant", content: "已完成 DESeq2 差异分析，正在输出火山图...", tokens: 42, createdAt: 1001 },
    makeMsg("local-u-99", "user", "顺便导出显著基因表"),
  ];
  const remote: ChatMessage[] = [
    makeMsg("u1", "user", "分析差异基因"),
    { id: "a1", role: "assistant", content: "已完成 DESeq2", tokens: 12, createdAt: 1001 },
  ];

  // While a1 is streaming, keep longer live delta & unpersisted local-u-99
  const mergedStreaming = mergeSessionMessages(cached, remote, "a1");
  expect(mergedStreaming.length).toBe(3);
  expect(mergedStreaming[1]!.content).toBe("已完成 DESeq2 差异分析，正在输出火山图...");
  expect(mergedStreaming[1]!.tokens).toBe(42);
  expect(mergedStreaming[2]!.id).toBe("local-u-99");

  // When not streaming and remote has authoritative update, adopt remote
  const remoteFinal: ChatMessage[] = [
    makeMsg("u1", "user", "分析差异基因"),
    { id: "a1", role: "assistant", content: "最终完整报告", tokens: 60, createdAt: 1001 },
    makeMsg("u2", "user", "顺便导出显著基因表"),
  ];
  const mergedIdle = mergeSessionMessages(cached, remoteFinal, null);
  expect(mergedIdle.length).toBe(3);
  expect(mergedIdle[1]!.content).toBe("最终完整报告");
  expect(mergedIdle[2]!.id).toBe("u2");
});
