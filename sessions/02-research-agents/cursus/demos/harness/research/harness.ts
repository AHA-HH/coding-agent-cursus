// The research harness: four tools, a trace of every run, and the four parts the teams build. PARTS names
// the parts to load, in order: all four by default, none with PARTS=none. As shipped every part is empty,
// so the harness as shipped is the four tools and the trace. A run writes runs/<id>/trace.jsonl and brief.md.
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isToolCallEventType, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { Run } from "./contracts.ts";

const CITE = "Answer from the files in sources/ only. After each claim, cite the line that supports it as [source Lline]: the file name without .md, then the line number, as in [swe-agent L5], or [swe-agent L5-L7] for several lines.";
const SANDBOXED = `[ "$SANDBOX_RUNTIME" = 1 ] || { echo "Not run: the shell's sandbox is off. Install what it needs, as the Session 02 setup shows." >&2; exit 1; }`;
const clip = (text: string) => (text.length > 300 ? `${text.slice(0, 300)}…` : text);
const textOf = (content: unknown) =>
  Array.isArray(content) ? content.filter((part) => part.type === "text").map((part) => part.text).join("\n") : String(content ?? "");

export default async function (pi: ExtensionAPI) {
  const wanted = (process.env.PARTS ?? "sources,notebook,control,verify").split(",").map((name) => name.trim()).filter((name) => name && name !== "none");
  const id = `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}-${randomBytes(2).toString("hex")}`;
  const dir = path.join(import.meta.dirname, "runs", id);
  const loaded: string[] = [], failed: string[] = [];
  let turn = 0, published = false, reply = "", stop = "";
  const save = (file: string, text: string, append = false) => {
    mkdirSync(dir, { recursive: true });
    (append ? appendFileSync : writeFileSync)(path.join(dir, file), text);
  };
  const run: Run = {
    id,
    version: "",
    trace: (event) => save("trace.jsonl", `${JSON.stringify({ run: id, version: run.version, turn, time: new Date().toISOString(), ...event })}\n`, true),
    brief: (markdown) => { published = true; save("brief.md", markdown); },
  };

  // The four tools every part starts from: read and write files, run a shell command, start a sub-agent.
  // The shell is `bash`, from the pi-sandbox package, which `npm run research` loads before this file:
  // each command runs in an OS sandbox, within the rules of workspace/.pi/sandbox.json.
  pi.registerTool({
    name: "read_file",
    label: "Read file",
    description: "Read a text file.",
    parameters: Type.Object({ path: Type.String() }),
    async execute(_id, { path }) {
      return { content: [{ type: "text", text: await readFile(path, "utf8") }], details: undefined };
    },
  });
  pi.registerTool({
    name: "write_file",
    label: "Write file",
    description: "Create or overwrite a text file.",
    parameters: Type.Object({ path: Type.String(), content: Type.String() }),
    async execute(_id, { path, content }) {
      await writeFile(path, content);
      return { content: [{ type: "text", text: `Wrote ${path}` }], details: undefined };
    },
  });
  // When its sandbox cannot start, if bubblewrap is missing say, pi-sandbox runs commands without it.
  // Inside the sandbox SANDBOX_RUNTIME is 1: each command checks it first, and stops outside one.
  pi.on("tool_call", async (event) => {
    if (isToolCallEventType("bash", event)) event.input.command = `${SANDBOXED}\n${event.input.command}`;
  });
  pi.registerTool({
    name: "subagent",
    label: "Sub-agent",
    description: "Start a fresh agent, with an empty conversation, to do one task and report back. Several can run in parallel.",
    parameters: Type.Object({ task: Type.String() }),
    async execute(_id, { task }, signal) {
      const [node, cli, ...flags] = process.argv;
      const run = await pi.exec(node, [
        cli, ...flags,
        "--exclude-tools", "subagent",
        "--append-system-prompt", "Do this one task and report back briefly. Give any file you write a name unique to your task.",
        "--print", "--", task,
      ], { signal });
      return { content: [{ type: "text", text: run.stdout || run.stderr }], details: undefined };
    },
  });

  // The trace: the start, each model reply, each tool call, the end. A part adds its own with run.trace().
  pi.on("before_agent_start", async (event, ctx) => {
    const question = event.messageType === "user" ? event.prompt : textOf(event.message.content);
    run.trace({ part: "harness", action: turn ? "prompt" : "start", details: { question, model: `${ctx.model?.provider}/${ctx.model?.id}`, parts: loaded, failed } });
    published = false;
    return { systemPrompt: `${event.systemPrompt}\n\n${CITE}` };
  });
  pi.on("turn_start", async () => { turn += 1; });
  pi.on("message_end", async ({ message }) => {
    if (message.role !== "assistant") return;
    [reply, stop] = [textOf(message.content), message.stopReason];
    const { input, output, totalTokens: total, cost } = message.usage;
    run.trace({ part: "harness", action: "model", stop, usage: { input, output, total, cost: cost.total }, details: { text: clip(reply) } });
  });
  const args = new Map<string, { source?: string; locator?: string }>();
  pi.on("tool_execution_start", async (event) => { args.set(event.toolCallId, event.args ?? {}); });
  pi.on("tool_execution_end", async ({ toolCallId, toolName, result, isError }) => {
    const { source, locator } = args.get(toolCallId) ?? {};
    const details = { args: clip(JSON.stringify(args.get(toolCallId))), result: clip(textOf(result?.content)) };
    run.trace({ part: "harness", action: toolName, source, locator, check: isError ? "error" : "ok", details });
  });
  pi.on("agent_settled", async ({ aborted }) => {
    if (!published) run.brief(reply);
    run.trace({ part: "harness", action: "end", stop: aborted ? "aborted" : stop });
  });

  // The parts, in PARTS order, after the event handlers above. A part that fails to load is left out.
  for (const name of wanted) {
    try { (await import(`./parts/${name}.ts`)).default(pi, run); loaded.push(name); }
    catch (error) { failed.push(`${name}: ${error instanceof Error ? error.message : error}`); }
  }
  pi.on("session_start", async (_event, ctx) => { if (failed.length) ctx.ui.notify(`These parts did not load:\n${failed.join("\n")}`, "error"); });
  // The version: a hash of this file, of the parts loaded and of their code.
  const code = ["harness.ts", ...loaded.map((name) => `parts/${name}.ts`)].map((file) => readFileSync(path.join(import.meta.dirname, file), "utf8"));
  run.version = createHash("sha256").update([loaded.join(","), ...code].join("\n")).digest("hex").slice(0, 8);
}
