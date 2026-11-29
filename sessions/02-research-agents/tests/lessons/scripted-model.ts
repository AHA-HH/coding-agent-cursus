// A Pi extension for tests: registers `scripted/model`, which answers from the request instead of an API.
//   CALL <tool> <json> [ ;; <tool> <json> ]   calls those tools, in one reply
//   ECHO                                      replies with what it received: system prompt, tools, messages
//   Summarize…                                (the context step's summary request) keeps the user's facts
// After tool results it replies "RESULT " and their texts, joined by " | ". Like OpenAI, it rejects a
// tool result whose tool call is not in the request.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createFauxCore, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";

type Part = { type: string; text?: string; id?: string };
type Message = { role: string; content?: string | Part[]; toolCallId?: string; sections?: Record<string, string>; toolsAdded?: { name: string }[] };

const text = (content: Message["content"]) =>
  typeof content === "string" ? content : (content ?? []).filter((part) => part.type === "text").map((part) => part.text).join("\n");

function reply(context: { messages: Message[] }) {
  const messages = context.messages;
  const calls = new Set(messages.flatMap((message) => (Array.isArray(message.content) ? message.content : []).filter((part) => part.type === "toolCall").map((part) => part.id)));
  if (messages.some((message) => message.role === "toolResult" && !calls.has(message.toolCallId))) throw new Error("tool result without its tool call");
  const last = messages[messages.length - 1];
  if (last.role === "toolResult") {
    const results: string[] = [];
    for (let i = messages.length - 1; i >= 0 && messages[i].role === "toolResult"; i--) results.unshift(text(messages[i].content));
    return fauxAssistantMessage(`RESULT ${results.join(" | ")}`);
  }
  const said = text(last.content);
  if (said.startsWith("CALL ")) {
    const calls = said.slice(5).split(" ;; ").map((call) => {
      const space = call.indexOf(" ");
      return fauxToolCall(call.slice(0, space), JSON.parse(call.slice(space + 1)));
    });
    return fauxAssistantMessage(calls, { stopReason: "toolUse" });
  }
  if (said.startsWith("Summarize")) return fauxAssistantMessage(`SUMMARY ${said.match(/Our deadline is [^.]*\./)?.[0] ?? "no facts"}`);
  if (said === "ECHO") {
    const system = messages.filter((message) => message.role === "system");
    return fauxAssistantMessage(JSON.stringify({
      system: system.map((message) => text(message.content) || Object.values(message.sections ?? {}).join("\n\n")).join("\n"),
      tools: system.flatMap((message) => (message.toolsAdded ?? []).map((tool) => tool.name)),
      messages: messages.filter((message) => message.role !== "system").map((message) => [message.role, text(message.content)]),
    }));
  }
  return fauxAssistantMessage(`OK ${said.slice(0, 40)}`);
}

export default function (pi: ExtensionAPI) {
  const core = createFauxCore({ provider: "scripted", api: "scripted", models: [{ id: "model", contextWindow: 400_000, maxTokens: 4096 }] });
  core.setResponses(Array.from({ length: 1000 }, () => reply as never));
  pi.registerProvider("scripted", {
    api: core.api,
    baseUrl: "http://scripted.invalid",
    apiKey: "scripted",
    models: [{ id: "model", name: "model", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 400_000, maxTokens: 4096 }],
    streamSimple: core.streamSimple,
  } as never);
}
