// The Control part's eval: an example to start from. From research/: mise exec -- node evals/control/check.ts
// The failure it names: nothing counts tool calls, so a run past its budget keeps going.
// Replace these cases with your team's, and keep both kinds: one that fails on the part as shipped, one that passes.
import assert from "node:assert/strict";
import { check, load, scripted } from "../lib.ts";

// The part reads its budget, in tool calls, from CONTROL_CALLS.
process.env.CONTROL_CALLS = "3";
const call = (id: number) => ({ type: "tool_call", toolCallId: `c${id}`, toolName: "read_file", input: { path: "sources/swe-agent.md" } });
const blocked = (results: unknown[]) => results.find((result) => (result as { block?: boolean } | undefined)?.block) as { reason?: string } | undefined;

await check([
  // Passes as shipped: a call within the budget goes through.
  ["a call within the budget is allowed", async () => {
    const control = await load("control");
    assert.equal(blocked(await control.fire("tool_call", call(1))), undefined);
  }],
  // Fails as shipped: the fourth call of a budget of three is refused, and the refusal says why.
  ["the call past the budget is refused with its reason", async () => {
    const control = await load("control");
    for (const id of [1, 2, 3]) await control.fire("tool_call", call(id));
    assert.match(blocked(await control.fire("tool_call", call(4)))?.reason ?? "no call refused", /budget/i);
  }],
  // Fails as shipped. The same failure in a real harness run, on the scripted model: with a budget of one call,
  // the second read_file is refused, and the trace shows Control at work.
  ["in a run, the second call of a budget of one is refused and traced", () => {
    const { trace } = scripted(['CALL read_file {"path":"sources/swe-agent.md"}', 'CALL read_file {"path":"sources/agentless.md"}'], "control", { CONTROL_CALLS: "1" });
    assert.deepEqual(trace.filter((event) => event.action === "read_file").map((event) => event.check), ["ok", "error"]);
    assert.ok(trace.some((event) => event.part === "control"), "no event from the control part");
  }],
]);
