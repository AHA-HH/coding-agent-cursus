// The Sources part's eval: an example to start from. From research/: mise exec -- node evals/sources/check.ts
// The failure it names: a locator that names no line reopens an empty passage, so a wrong citation looks valid.
// Replace these cases with your team's, and keep both kinds: one that fails on the part as shipped, one that passes.
import assert from "node:assert/strict";
import { read } from "../../parts/sources.ts";
import { check, load } from "../lib.ts";

await check([
  // Passes as shipped: a right locator reopens its exact line.
  ["read() reopens the line a locator names", () => assert.match(read("swe-agent", "L9").text, /pass@1 rate of 12\.5%/)],
  // Fails as shipped: swe-agent has 10 lines, and read() returns an empty passage for L40 instead of an error.
  ["a locator past the end is an error that names the last line", () => assert.throws(() => read("swe-agent", "L40"), /L10/)],
  // Fails as shipped: there is no search tool. A hit carries the citation that reopens it.
  ["a search hit names its source and line", async () => {
    const sources = await load("sources");
    assert.match(await sources.call("search", { query: "pass@1" }), /swe-agent L9/);
  }],
]);
