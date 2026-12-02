# coding-agent-cursus

A biweekly five-session cursus on working effectively with coding agents, aimed at
optimization and math PhDs. See the [course outline](docs/cursus-narrative.md)
or open the teaching material directly.

- [Session 01 · Fundamentals](sessions/01-fundamentals/index.html)
- [Session 02 · Inside an agent harness](sessions/02-agent-harness/cursus/01-harness.html), then
  [Build a research harness](sessions/02-agent-harness/cursus/02-research-harness.html)

Working conventions for this repo (branching, merging, enforcement) are in
[`AGENTS.md`](AGENTS.md) — read by every coding agent and by humans alike.

## Setup

**Students:** prepare your machine with one command for your platform, from a fresh machine to a
ready course clone: see [`setup/student/README.md`](setup/student/README.md). Session 02 adds one
more command and two logins: see [`setup/session-02-agent-harness.md`](setup/session-02-agent-harness.md).

Repository-wide installation instructions, dependency manifests, setup scripts, and diagnostics live in
[`setup/`](setup/README.md). Start there after cloning, including when configuring a fork.
Setup also configures VS Code when available. Open [`setup/cursus.code-workspace`](setup/cursus.code-workspace)
for the whole course, or open a session folder on its own.

## Turning in homework

Each session ends with homework, done in that session's `exercises/` folder. Turn it in with
`/turn-in <NN>` in Claude Code or `$turn-in <NN>` in Codex (for example `/turn-in 01`), or with
`scripts/turn-in.sh <NN>` from a terminal. You need git and the GitHub CLI, logged in with
`gh auth login`.

It commits only `sessions/<NN>-*/exercises/` to your own branch `homework/s<NN>/<handle>`
(`<handle>` is your GitHub login) and pushes it; homework never goes to `main` or through a PR.
If the session provides `exercises/turn-in-check.sh`, it runs first and a failure stops the
turn-in. Run it again to resubmit: each run adds a commit, and earlier submissions stay in the
history. Without push access to the course repo, it pushes to your fork and prints a compare URL
for the instructor.

**Homework branches are public**, like the rest of this repository: anyone can read what you
turn in. See [ADR 0009](docs/adr/0009-homework-on-per-student-branches.md).

## Implementing issues

Use `/implement <issue>` in Claude Code or `$implement <issue>` in Codex to have the implement
loop work through an epic or an issue: design, acceptance checks written first, implementation,
a cross-vendor review, and a merge only when every gate is green. See
[`tools/implementation-loop/`](tools/implementation-loop/README.md) and
[ADR 0008](docs/adr/0008-implement-loop.md).

## HTML teaching pages

Use `/html-page` in Claude Code or `$html-page` in Codex to create a reading page, deck,
or interactive lab with the shared dark style. Generated HTML opens directly in a browser,
including offline.

See the [shared guide](tools/html-pages/GUIDE.md) for authoring and browser review, and the
[research](tools/html-pages/research.md) for the design and tooling choices.
