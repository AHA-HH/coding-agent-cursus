// Sources. Decide: what must a search hit contain so a reader can reopen the exact evidence?
// Build: tools search(query) and read(source, locator) over workspace/sources/, each returning a bounded Passage.
// Show: reopen one hit's exact passage from its locator; an invalid locator returns an error the model can act on.
// Start: read_file in ../harness.ts has a tool's shape. The Verification part's finish calls read() below: keep its signature,
//   and throw an Error that says what would work when a locator names no line. Example eval: evals/sources/check.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Passage, Run } from "../contracts.ts";

// The lines a locator names, as in read("swe-agent", "L5"). As shipped it checks nothing.
export function read(source: string, locator: string): Passage {
  const [from, to = from] = (locator.match(/\d+/g) ?? []).map(Number);
  const lines = readFileSync(path.join(import.meta.dirname, "../workspace/sources", `${source}.md`), "utf8").split("\n");
  return { source, locator, text: lines.slice(from - 1, to).join("\n") };
}

export default function (pi: ExtensionAPI, run: Run) {
  // Register search and read here.
}
