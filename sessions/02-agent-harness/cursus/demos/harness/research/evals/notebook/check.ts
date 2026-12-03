// The Evidence part's eval: an example to start from. From research/: mise exec -- node evals/notebook/check.ts
// The failure it names: a conversation over the limit is sent whole; nothing is cut and nothing says what to keep.
// Replace these cases with your team's, and keep both kinds: one that fails on the part as shipped, one that passes.
import assert from "node:assert/strict";
import { check, load } from "../lib.ts";

// The part reads its limit, in tokens, from NOTEBOOK_LIMIT. Here a token is counted as 4 characters.
process.env.NOTEBOOK_LIMIT = "1000";
const tokens = (messages: unknown[]) => Math.ceil(JSON.stringify(messages).length / 4);

// A conversation: the question, one long read of a source (about 3,000 tokens), an answer, a follow-up.
const long = Array.from({ length: 300 }, (_, i) => `${i + 1}\tfiller sentence ${i}`).join("\n");
const conversation = (read: string) => [
  { role: "user", content: "What pass@1 does SWE-agent reach on SWE-bench?" },
  { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read_file", arguments: { path: "sources/swe-agent.md" } }] },
  { role: "toolResult", toolCallId: "c1", toolName: "read_file", content: [{ type: "text", text: read }] },
  { role: "assistant", content: [{ type: "text", text: "SWE-agent reaches 12.5% pass@1 on SWE-bench [swe-agent L9]." }] },
  { role: "user", content: "Quote the sentence your answer rests on." },
];
// What Pi would send the model: the list a context handler returns, or the list unchanged when none does.
async function sent(messages: unknown[]) {
  const results = (await (await load("notebook")).fire("context", { type: "context", messages })) as ({ messages?: unknown[] } | undefined)[];
  return results.findLast((result) => result?.messages)?.messages ?? messages;
}

await check([
  // Passes as shipped: under the limit, the conversation is sent as it is.
  ["under the limit, nothing is cut", async () => {
    const short = conversation("We evaluate SWE-agent on SWE-bench and HumanEvalFix, achieving a pass@1 rate of 12.5% and 87.7%.");
    assert.deepEqual(await sent(short), short);
  }],
  // Fails as shipped: over the limit, the list must fit under it and still hold the question and the last message.
  ["over the limit, the cut fits and keeps the question and the last message", async () => {
    const out = (await sent(conversation(long))) as { content: unknown }[];
    assert.ok(tokens(out) <= 1000, `still ${tokens(out)} tokens`);
    assert.equal(out[0].content, "What pass@1 does SWE-agent reach on SWE-bench?");
    assert.equal(out.at(-1)!.content, "Quote the sentence your answer rests on.");
  }],
]);
