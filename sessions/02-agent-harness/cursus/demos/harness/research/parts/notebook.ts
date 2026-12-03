// Evidence. Decide: when the window fills, which details would change the conclusion if they disappeared?
// Build: an event handler on context, which Pi calls before each model call with the messages it will send:
//   return a shorter list to cut the conversation. Keep a notebook outside the window: a Note per claim, with
//   its source, locator, assumption and status. Give the Control part the evidence and the open questions.
// Show: with a small limit, the conversation is cut, then a cited passage is reopened from the locator that survived.
// Start: as shipped nothing is kept and nothing is cut. Read the limit, in tokens, from process.env.NOTEBOOK_LIMIT, so
//   a run or an eval can make it small. Pi's docs: extensions.md, "context". Example eval: evals/notebook/check.ts.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Run } from "../contracts.ts";

export default function (pi: ExtensionAPI, run: Run) {
  // pi.on("context", async ({ messages }, ctx) => { …; return { messages: shorter }; });
}
