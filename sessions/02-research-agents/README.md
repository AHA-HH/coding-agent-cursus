# Session 02 · Inside an agent harness

Start from [the deck](cursus/01-harness.html). It opens on two recent results, then directs a
live build in [Pi](https://pi.dev): a model alone, then file tools, a shell, context, sub-agents
and memory, one step at a time.

In Part 2, [the second deck](cursus/02-research-harness.html) sets up a team exercise: each team
adds one of four parts to a small research harness, from the starter in
[`cursus/demos/harness/research/`](cursus/demos/harness/research/README.md).

| Path | What it is |
| --- | --- |
| `cursus/01-harness.html` | The deck. Each step slide's notes hold the exact commands and prompts. |
| `cursus/demos/harness/` | The live build: [runbook](cursus/demos/harness/README.md), `scratch.ts` (edited live), `solution.ts` (finished), `presenter.ts` (the `/step` shortcut), `backend.ts` (the model), `workspace/` (where the agent works). |
| `cursus/02-research-harness.html` | Part 2's deck, five slides: the exercise, the four parts, building a part eval first, keeping a part, picking one. Its notes hold the commands. |
| `cursus/demos/harness/research/` | Part 2's starter: [guide](cursus/demos/harness/research/README.md), `harness.ts` (four tools and the trace), one empty file per part in `parts/`, `contracts.ts`, and the question with its sources. |
| `tests/lessons/research.test.mjs` | Runs the starter in Pi with a scripted model: the tools, the trace, the brief, `PARTS`, `research:run`, the sources' provenance, the deck's commands. It tests no part itself. |
| `tests/lessons/harness.test.mjs` | Runs `solution.ts` and `/step` in Pi with a scripted model, and checks the deck's commands against the runbook. |

## Setup

Install Node and Pi with the [Session 02 setup](../../setup/README.md#session-02-inside-an-agent-harness).
The live build runs on the course's endpoint, through `rhi`, while a session of its `coursework`
pool is booked. Its fallback is a ChatGPT subscription through Pi's `openai-codex` provider. The
tests need neither.

## Tests

From the repository root:

```sh
node tools/html-pages/tests/run-suite.mjs sessions/02-research-agents/tests/lessons/harness.test.mjs
node tools/html-pages/check-page.mjs sessions/02-research-agents/cursus/01-harness.html
node tools/html-pages/tests/run-suite.mjs sessions/02-research-agents/tests/lessons/research.test.mjs
node tools/html-pages/check-page.mjs sessions/02-research-agents/cursus/02-research-harness.html
```

The suite installs Pi in `cursus/demos/harness/` with `npm ci` when it is missing.
