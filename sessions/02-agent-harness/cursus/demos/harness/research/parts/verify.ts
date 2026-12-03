// Verification. Decide: what can code check about a citation, and what needs someone to read the passage?
// Build: a finish tool. For each DraftClaim, reopen its locator with read() from ./sources.ts, check the quote,
//   and return a Verdict: accept, or a repair request for that claim.
// Show: a wrong locator comes back as a repair. Then a classmate judges an accurate quote under a broader claim.
// Start: as shipped, nothing checks a citation. read_file in ../harness.ts has a tool's shape. finish takes
//   { claims: DraftClaim[] } and answers one verdict per claim. Example eval: evals/verify/check.ts.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Run } from "../contracts.ts";

export default function (pi: ExtensionAPI, run: Run) {
  // Register finish here.
}
