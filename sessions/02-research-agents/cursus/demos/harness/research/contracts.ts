// What crosses between the parts. Change a type only with the teams whose parts use it.
// A source is a file in workspace/sources/; its ID is the file name without .md. A locator names its
// lines, counted from 1: L5, or L5-L7. A claim in the brief cites both: [swe-agent L5].

// Sources → every part: the exact text at a locator.
// { source: "harness2", locator: "L4", text: "LLM agents' capabilities depend not only on their underlying models but also on their execution harnesses." }
export interface Passage { source: string; locator: string; text: string }

// Evidence → Control: what a passage supports, when, and whether later evidence qualifies or contradicts it.
// { claim: "One Harness^2 step improved GLM-5", source: "harness2", locator: "L12", assumption: "on three benchmarks", status: "supported" }
export interface Note { claim: string; source: string; locator: string; assumption?: string; status: "supported" | "qualified" | "contradicted" }

// Control → Verification: one sentence of the brief, and the words of the source it rests on.
// { id: "C1", text: "Agentless fixed 96 issues of SWE-bench Lite.", source: "agentless", locator: "L10", quote: "96 correct fixes" }
export interface DraftClaim { id: string; text: string; source: string; locator: string; quote: string }

// Verification → Control: the verdict on one claim. A repair says what failed and what would fix it.
// { claim: "C2", outcome: "repair", reason: "agentless L9 does not contain \"96 correct fixes\"; L10 does" }
export interface Verdict { claim: string; outcome: "accept" | "repair"; reason?: string }

// One line of runs/<id>/trace.jsonl. The harness fills in run, version, turn and time.
// {"run":"20261201-101500-3f2a","version":"9c1e4b7a","turn":3,"time":"…","part":"verify","action":"finish","source":"agentless","locator":"L9","check":"repair"}
export interface TraceEvent {
  run: string;
  version: string; // a hash of the harness's code and of the parts loaded
  turn: number; // model calls so far
  time: string;
  part: string; // who recorded it: harness, or a part's name
  action: string; // start, prompt, model, a tool's name, end, or a part's own
  source?: string;
  locator?: string;
  check?: string; // an outcome: ok, error, accept, repair…
  usage?: { input: number; output: number; total: number; cost: number }; // tokens, and dollars
  stop?: string; // why the model stopped: stop, toolUse, length, error or aborted
  details?: unknown;
}

// The run each part receives: run.trace({ part: "verify", action: "finish", check: "repair" }) adds an
// event to the trace; run.brief(markdown) publishes the brief, which is otherwise the run's last reply.
export interface Run { id: string; version: string; trace(event: Omit<TraceEvent, "run" | "version" | "turn" | "time">): void; brief(markdown: string): void }
