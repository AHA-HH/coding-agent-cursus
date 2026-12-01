# Session 02 · Inside an agent harness

[Part 1 deck](../../sessions/02-research-agents/cursus/01-harness.html) ·
[Live build runbook](../../sessions/02-research-agents/cursus/demos/harness/live-build/README.md) ·
[Part 2 deck](../../sessions/02-research-agents/cursus/02-research-harness.html) ·
[Research harness guide](../../sessions/02-research-agents/cursus/demos/harness/research/README.md)

The deck opens on two recent results: the Riemann hypothesis proved in Lean with Claude, and
Google's Harness², which improves a frozen model by rewriting its harness. Then the instructor
builds a harness live in Pi: the model alone, then file tools, a shell, context compaction,
sub-agents and memory. Each step shows the failure first, then the part that fixes it.

The build follows the first part of Steve Sanderson's talk at NDC Oslo 2026,
[Build your own self evolving dev tools](https://www.youtube.com/watch?v=yDLnn9OAHbE), up to the
point where every capability turns out to be a tool.

## Part 2 · Build a research harness

Five slides, then the students build. Each team adds one of four parts to the same harness:
sources, evidence, control and verification. Form the teams in class: two teams can take the same
part. Issue #226 is the specification. Together the teams answer one question with a brief whose
claims cite their lines; at the end, the class compares runs with and without each part and keeps
only the parts the runs justify. The deck and the starter stand on their own, without Part 1.

The starter is `research/` next to the live build, on the same Pi and model. Every part ships empty,
so the harness as shipped is four tools and a trace. The shell, `bash`, is not written in the
harness: it comes from pi-sandbox, a package from Pi's gallery, and runs each command in an OS
sandbox that reads and writes only the starter's workspace, with no network. No eval is provided for
any part: each team writes its own. The question asks whether changing only a harness improves an
agent, and how to decide whether to keep a change. Its sources are four arXiv abstracts (Harness²,
Shah and Kathrotia, SWE-agent, Agentless), copied verbatim from arXiv's metadata, which is CC0 1.0,
one sentence per line. A class can bring its own question and sources instead.

Before class, have the students install the sandbox's programs and run its check, as the
[setup](../../setup/README.md#the-research-harnesss-sandbox) shows: without them the shell runs no
command. Book the `coursework` pool as for Part 1. The whole class shares it, so teams check
their wiring with the scripted model. In class, run the harness as shipped once (slide 1's notes)
and keep the run for the final comparison.
