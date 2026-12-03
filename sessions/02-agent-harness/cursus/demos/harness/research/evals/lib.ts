// What every part's eval shares. Three ways to test a part, from the fastest to the closest to a real run:
//   check(cases)          runs the cases, prints pass or FAIL for each, and fails if any case fails;
//   load(part)            loads a part on a stand-in for Pi: call its tools, fire its event handlers,
//                         read what it traced and published, with no model and no Pi;
//   scripted(prompts)     runs the real harness in Pi on the scripted model and returns the run's trace and
//                         brief: the wiring, with no real model.
// Copy a case from a part's check.ts to start; a part's eval is its own folder's check.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { TraceEvent } from "../contracts.ts";

type Case = [name: string, run: () => unknown];

// Runs each case; a case passes when it throws nothing. From research/: mise exec -- node evals/<part>/check.ts
export async function check(cases: Case[]) {
  let failed = 0;
  for (const [name, run] of cases) {
    try {
      await run();
      console.log(`pass  ${name}`);
    } catch (error) {
      failed += 1;
      const lines = (error instanceof Error ? error.message : String(error)).split("\n").filter((line) => line.trim());
      console.log(`FAIL  ${name}\n${lines.slice(0, 3).map((line) => `      ${line.trim()}`).join("\n")}`);
    }
  }
  console.log(`${cases.length - failed} of ${cases.length} cases pass`);
  process.exitCode = failed ? 1 : 0;
}

type Handler = (event: any, ctx: any) => unknown;
type Tool = { name: string; execute: (id: string, params: any, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<any> };
// What a handler receives as ctx: the course model's window, and a UI that only records what it is told.
const ctx = { model: { provider: "eval", id: "eval", contextWindow: 230_000 }, ui: { notify() {} }, hasUI: false };

// Loads parts/<part>.ts the way harness.ts does, on a stand-in for Pi that records what the part registers.
// Any other Pi method the part calls does nothing here: test those in a scripted run.
export async function load(part: string) {
  const tools = new Map<string, Tool>();
  const handlers = new Map<string, Handler[]>();
  const trace: Omit<TraceEvent, "run" | "version" | "turn" | "time">[] = [];
  let brief: string | undefined;
  const known = {
    registerTool: (tool: Tool) => void tools.set(tool.name, tool),
    on: (event: string, handler: Handler) => void handlers.set(event, [...(handlers.get(event) ?? []), handler]),
  };
  const pi = new Proxy(known, { get: (target, key) => (key in target ? target[key as keyof typeof known] : () => undefined) });
  const run = { id: "eval", version: "eval", trace: (event: (typeof trace)[number]) => void trace.push(event), brief: (markdown: string) => void (brief = markdown) };
  await (await import(`../parts/${part}.ts`)).default(pi, run);
  return {
    trace,
    get brief() { return brief; },
    has: (tool: string) => tools.has(tool),
    // Calls a tool as the model would, and returns the text of its result. An error the tool throws is its result too.
    async call(tool: string, params: unknown): Promise<string> {
      const found = tools.get(tool);
      if (!found) throw new Error(`the part registers no tool named ${tool}`);
      try {
        const result = await found.execute("eval", params, new AbortController().signal, undefined, ctx);
        return (result?.content ?? []).map((part: { text?: string }) => part.text ?? "").join("\n");
      } catch (error) {
        return `Error: ${error instanceof Error ? error.message : error}`;
      }
    },
    // Fires an event as Pi would, and returns what each handler returned. With no handler, the list is empty.
    async fire(event: string, payload: unknown): Promise<unknown[]> {
      const results = [];
      for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, ctx));
      return results;
    },
  };
}

// Runs the harness in Pi on the scripted model, one prompt per turn (`CALL <tool> <json>`, `ECHO`: see
// tests/lessons/scripted-model.ts), with the parts PARTS names, and returns the run's trace and brief.
const research = path.join(import.meta.dirname, "..");
export function scripted(prompts: string[], parts: string, env: Record<string, string> = {}) {
  const runs = path.join(research, "runs");
  const before = new Set(existsSync(runs) ? readdirSync(runs) : []);
  execFileSync("mise", ["exec", "--", "npm", "run", "--silent", "research", "--", "-e", "../../../../../tests/lessons/scripted-model.ts", "--model", "scripted/model", "--print", ...prompts], {
    cwd: path.join(research, ".."),
    env: { ...process.env, PARTS: parts, ...env },
    // Pi reads stdin when it is not a terminal: close it, or Pi waits for it.
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  });
  // A sub-agent writes its own run: take the one that started on our first prompt.
  for (const id of readdirSync(runs).filter((id) => !before.has(id))) {
    const dir = path.join(runs, id);
    const trace: TraceEvent[] = readFileSync(path.join(dir, "trace.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    if ((trace[0]?.details as { question?: string })?.question !== prompts[0]) continue;
    const brief = existsSync(path.join(dir, "brief.md")) ? readFileSync(path.join(dir, "brief.md"), "utf8") : "";
    return { id, trace, brief };
  }
  throw new Error("Pi wrote no run for these prompts");
}
