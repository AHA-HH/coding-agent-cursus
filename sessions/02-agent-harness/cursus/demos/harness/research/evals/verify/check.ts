// The Verification part's eval: an example to start from. From research/: mise exec -- node evals/verify/check.ts
// The failure it names: a claim that cites the wrong line is published, because nothing checks a citation.
// Replace these cases with your team's, and keep both kinds: one that fails on the part as shipped, one that passes.
import assert from "node:assert/strict";
import type { DraftClaim } from "../../contracts.ts";
import { check, load } from "../lib.ts";

// finish takes { claims: DraftClaim[] } and returns a verdict per claim: accept, or repair with what would fix it.
// As shipped there is no finish, and every claim is published as written: that is an accept.
async function finish(claims: DraftClaim[]) {
  const verify = await load("verify");
  return verify.has("finish") ? verify.call("finish", { claims }) : claims.map(({ id }) => `${id} accept`).join("\n");
}

await check([
  // Passes as shipped: an exact citation is accepted.
  ["an exact citation is accepted", async () => {
    const verdicts = await finish([{ id: "C1", text: "Agentless fixed 96 issues of SWE-bench Lite.", source: "agentless", locator: "L10", quote: "96 correct fixes" }]);
    assert.match(verdicts, /C1\W+accept/i);
  }],
  // Fails as shipped: the quote is on L10, not L9. The repair names the line that has it.
  ["a wrong line comes back as a repair that names the right one", async () => {
    const verdicts = await finish([{ id: "C2", text: "Agentless fixed 96 issues of SWE-bench Lite.", source: "agentless", locator: "L9", quote: "96 correct fixes" }]);
    assert.match(verdicts, /C2\W+repair/i);
    assert.match(verdicts, /L10/);
  }],
]);
