// The presenter's shortcut for the live build. Not a part of the harness: `npm run pi` loads it next to
// scratch.ts, so Pi's header lists it; `npm run solution` does not.
//
// `/step 2` puts Step 2's code in scratch.ts and reloads Pi: what pasting the block, saving and typing
// `/reload` do by hand. `/step` alone opens the list of steps. The code comes from where the runbook
// points: the `// Step N` blocks of solution.ts, and the runbook's two Step 3 blocks (fail, then drop).
//
// In scratch.ts a step's block runs from its `// Step N` comment to the next one or the closing brace.
// /step replaces that block, or adds it in step order. Code with no `// Step` comment above it stays.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// The files next to this one. Pi loads extensions with jiti, which defines `__dirname`.
const file = (name: string) => path.join(__dirname, name);

const STEPS = [
  { name: "1", description: "read_file and write_file" },
  { name: "2", description: "shell" },
  { name: "3-fail", description: "context hook, 1st version: fail over the cap" },
  { name: "3-drop", description: "context hook, 2nd version: drop all but the last message" },
  { name: "3", description: "context hook, last version: summarize" },
  { name: "4", description: "subagent" },
  { name: "5", description: "remember, and memory.md in the system prompt" },
];

type Extension = { head: string; loose: string; blocks: { step: string; text: string }[]; tail: string };

// An extension file: everything up to `export default function (pi…) {`, the code before its first
// `// Step` comment, one block per comment, and the closing brace on its own line.
function parse(source: string, name: string): Extension {
  const start = source.indexOf("\nexport default function");
  const open = source.indexOf("{\n", start) + 2;
  const close = source.lastIndexOf("\n}") + 1;
  if (start < 0 || open < 2 || close < open) throw new Error(`${name}: no \`export default function (pi) {\` … \`}\` found`);
  const body = source.slice(open, close);
  const marks = [...body.matchAll(/^[ \t]*\/\/ Step (\d)\b/gm)];
  const ends = [...marks.slice(1).map((mark) => mark.index), body.length];
  return {
    head: source.slice(0, open),
    loose: body.slice(0, marks[0]?.index ?? body.length).trimEnd(),
    blocks: marks.map((mark, i) => ({ step: mark[1], text: body.slice(mark.index, ends[i]).trimEnd() })),
    tail: source.slice(close),
  };
}

// The code of each step, by name, read from solution.ts and the runbook's Step 3 section.
function stepCode(solution: string, runbook: string): Map<string, string> {
  const code = new Map(parse(solution, "solution.ts").blocks.map(({ step, text }) => [step, text]));
  const section = runbook.split(/^## /m).find((part) => part.startsWith("Step 3")) ?? "";
  const [fail, drop] = [...section.matchAll(/^```ts\n([\s\S]*?)\n```/gm)].map((block) => block[1].trimEnd());
  if (fail) code.set("3-fail", fail);
  if (drop) code.set("3-drop", drop);
  return code;
}

// scratch.ts with that step's code in place of its block, or added in step order.
function putStep(scratch: string, name: string, code: Map<string, string>): string {
  const text = code.get(name);
  if (text === undefined) throw new Error(`no code for step ${name} in solution.ts or the runbook`);
  const step = name.split("-")[0];
  const { head, loose, blocks, tail } = parse(scratch, "scratch.ts");
  const at = blocks.findIndex((block) => block.step === step);
  if (at >= 0) blocks[at] = { step, text };
  else {
    const later = blocks.findIndex((block) => Number(block.step) > Number(step));
    blocks.splice(later < 0 ? blocks.length : later, 0, { step, text });
  }
  const parts = [loose, ...blocks.map((block) => block.text)].filter(Boolean);
  return `${head}${parts.length ? `${parts.join("\n\n")}\n` : ""}${tail}`;
}

// Run in VS Code's terminal, /step moves the editor to the step's first line, so a block added below
// what the editor shows does not change off screen. `code -r` goes to the window that owns the terminal
// and focuses the editor. Elsewhere, and when Pi does not draw on a terminal (the tests), it does nothing.
function reveal(source: string, step: string) {
  if (!process.env.VSCODE_IPC_HOOK_CLI || !process.stdout.isTTY) return;
  const at = source.search(new RegExp(`^[ \\t]*// Step ${step}\\b`, "m"));
  if (at < 0) return;
  const line = source.slice(0, at).split("\n").length;
  spawn("code", ["-r", "-g", `${file("scratch.ts")}:${line}`], { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref();
}

export default function (pi: ExtensionAPI) {
  const names = STEPS.map((step) => step.name).join(", ");
  const labels = STEPS.map((step) => `${step.name.padEnd(6)}  ${step.description}`);

  pi.registerCommand("step", {
    description: `Put a step's code in scratch.ts and reload: ${names}`,
    getArgumentCompletions: (prefix) => {
      const items = STEPS.filter((step) => step.name.startsWith(prefix.trim()));
      return items.length ? items.map((step) => ({ value: step.name, label: step.name, description: step.description })) : null;
    },
    handler: async (args, ctx) => {
      let name = args.trim();
      if (!name) {
        const picked = await ctx.ui.select("Put which step's code in scratch.ts?", labels);
        if (!picked) return;
        name = STEPS[labels.indexOf(picked)].name;
      }
      if (!STEPS.some((step) => step.name === name)) {
        ctx.ui.notify(`There is no step ${name}. The steps: ${names}.`, "error");
        return;
      }
      await ctx.waitForIdle();
      let scratch: string;
      try {
        const code = stepCode(readFileSync(file("solution.ts"), "utf8"), readFileSync(file("README.md"), "utf8"));
        scratch = putStep(readFileSync(file("scratch.ts"), "utf8"), name, code);
        writeFileSync(file("scratch.ts"), scratch);
      } catch (error) {
        ctx.ui.notify(`/step ${name}: ${(error as Error).message}. scratch.ts is unchanged.`, "error");
        return;
      }
      reveal(scratch, name.split("-")[0]);
      // Pi's "Reloaded … extensions …" line confirms it. The ctx is stale after the reload: nothing after it.
      await ctx.reload();
    },
  });
}
