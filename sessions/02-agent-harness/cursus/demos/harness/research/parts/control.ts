// Control. Decide: when should the agent look elsewhere, delegate a subquestion, or write a qualified answer?
// Build: the route of a run: the next open question, another source after a repeated hit, a turn and tool budget,
//   a short brief from the notebook, repairs after the Verification part's verdicts, then run.brief().
// Show: when the search budget runs out, the brief reports the open question instead of guessing.
// Start: as shipped, the model stops when it wants, with no budget. Useful events for your handlers: before_agent_start
//   (add to the system prompt), tool_call (refuse a call), turn_end (ask for one more turn). Pi's docs: extensions.md.
//   Read the budget, in tool calls, from process.env.CONTROL_CALLS. Example eval: evals/control/check.ts.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Run } from "../contracts.ts";

export default function (pi: ExtensionAPI, run: Run) {
  // Your route goes here.
}
