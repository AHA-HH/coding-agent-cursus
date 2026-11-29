import { appendFile, readFile, writeFile } from "node:fs/promises";
import { convertToLlm, estimateTokens, serializeConversation, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
  // Step 1 · Tools: read and write files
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

  // Step 2 · Tools: a shell
  pi.registerTool({
    name: "shell",
    label: "Shell",
    description: "Run a bash command and return its output.",
    parameters: Type.Object({ command: Type.String() }),
    async execute(_id, { command }, signal) {
      const run = await pi.exec("bash", ["-c", command], { signal });
      return { content: [{ type: "text", text: `exit code ${run.code}\n${run.stdout}${run.stderr}` }], details: undefined };
    },
  });

  // Step 3 · Context: a hook that runs before every model call
  const LIMIT = 2_000;
  const size = (messages: AgentMessage[]) => messages.reduce((sum, message) => sum + estimateTokens(message), 0);

  pi.on("context", async ({ messages }, ctx) => {
    ctx.ui.setStatus("context", `context ${size(messages)} / ${LIMIT} tokens`);
    if (size(messages) <= LIMIT) return;

    const last = messages.findLastIndex((message) => message.role === "user");
    const prompt = `Summarize this conversation. Keep every fact the user gave.\n\n${serializeConversation(convertToLlm(messages.slice(0, last)))}`;
    const reply = await ctx.modelRegistry.complete(ctx.model!, { messages: [{ role: "user", content: prompt, timestamp: Date.now() }] }, { signal: ctx.signal });
    if (reply.stopReason === "error") throw new Error(reply.errorMessage);
    const summary = reply.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
    ctx.ui.notify(summary, "info");

    const kept = [{ role: "user" as const, content: `Summary of the conversation so far:\n${summary}`, timestamp: Date.now() }, ...messages.slice(last)];
    ctx.ui.setStatus("context", `context ${size(kept)} / ${LIMIT} tokens (summarized from ${size(messages)})`);
    return { messages: kept };
  });

  // Step 4 · Sub-agents: a tool that starts another copy of this harness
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

  // Step 5 · Memory: a file read back into every system prompt
  pi.registerTool({
    name: "remember",
    label: "Remember",
    description: "Save a fact for future sessions.",
    parameters: Type.Object({ fact: Type.String() }),
    async execute(_id, { fact }) {
      await appendFile("memory.md", `- ${fact}\n`);
      return { content: [{ type: "text", text: "Saved." }], details: undefined };
    },
  });

  pi.on("before_agent_start", async ({ systemPrompt }) => {
    const memory = await readFile("memory.md", "utf8").catch(() => "");
    if (memory) return { systemPrompt: `${systemPrompt}\n\nWhat you remember from earlier sessions:\n${memory}` };
  });
}
