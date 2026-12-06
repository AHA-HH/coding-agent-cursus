// The model behind the live build. Pi loads this file next to the harness. It is not edited in class.
//
// It registers the course's endpoint as the provider `rhi`, with its model `coursework`. Both the
// address and the key stay outside this repository. The address comes from rhi's own configuration,
// which `rhi login --endpoint` writes. The key comes from `rhi token`, which Pi runs at each request.
//
// The fallback is the ChatGPT login of the Codex CLI (`codex login`), through Pi's built-in provider
// `openai-codex`, which talks to the same backend as Codex: start the build with
// `--model openai-codex/…` (the runbook). Pi gets the access token Codex stored as its key, so it
// needs no login of its own. Only Codex renews that token: it does whenever it runs, and this file
// asks it to when the token has less than a day left. Pi never renews it, so the two never compete
// for the same login.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// The address `rhi login --endpoint` stored: `$XDG_CONFIG_HOME/rhi/config.json`, or `~/.config/rhi/config.json`.
function endpoint(): string | undefined {
  const file = path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "rhi", "config.json");
  try {
    const address = JSON.parse(readFileSync(file, "utf8")).endpoint;
    return typeof address === "string" ? address.replace(/\/+$/, "") : undefined;
  } catch {
    return undefined;
  }
}

// The ChatGPT access token `codex login` stored, `$CODEX_HOME/auth.json` or `~/.codex/auth.json`, and
// when it expires (a token is a JWT: its middle part carries `exp`, in seconds).
function codexLogin(): { token: string; expires: number } | undefined {
  const file = path.join(process.env.CODEX_HOME || path.join(homedir(), ".codex"), "auth.json");
  try {
    const token = JSON.parse(readFileSync(file, "utf8")).tokens.access_token;
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof token === "string" && typeof exp === "number" ? { token, expires: exp * 1000 } : undefined;
  } catch {
    return undefined;
  }
}

// Asks Codex to renew its login, through its app server (`codex app-server`, JSON-RPC, one message
// per line): `account/read` with `refreshToken` renews the token and writes it back. Resolves when
// Codex answers, after 15 seconds, or at once when Codex is not installed.
function renewCodexLogin(): Promise<void> {
  return new Promise((resolve) => {
    const codex = spawn("codex", ["app-server"], { stdio: ["pipe", "pipe", "ignore"] });
    const done = () => {
      clearTimeout(timer);
      codex.kill();
      resolve();
    };
    const timer = setTimeout(done, 15_000);
    codex.on("error", done);
    codex.stdin.on("error", done);
    const send = (message: object) => codex.stdin.write(`${JSON.stringify(message)}\n`);
    createInterface({ input: codex.stdout }).on("line", (line) => {
      let id: unknown;
      try {
        id = JSON.parse(line).id;
      } catch {
        return;
      }
      if (id === 1) {
        send({ method: "initialized" });
        send({ id: 2, method: "account/read", params: { refreshToken: true } });
      } else if (id === 2) {
        done();
      }
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "course-harness", version: "1" } } });
  });
}

export default async function (pi: ExtensionAPI) {
  const address = endpoint();
  if (address) {
    pi.registerProvider("rhi", {
      name: "Course endpoint",
      baseUrl: `${address}/v1`,
      api: "openai-completions",
      apiKey: "!rhi token",
      models: [
        {
          id: "coursework",
          name: "Coursework model",
          reasoning: true,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          // The pool serves 262,144 tokens and caps a reply at 32,000. Prompt plus reply must fit, so Pi
          // is told the window is the difference, and compacts before the engine refuses.
          contextWindow: 230_000,
          maxTokens: 32_000,
        },
      ],
    });
  }

  let codex = codexLogin();
  if (codex && codex.expires - Date.now() < 24 * 60 * 60 * 1000) {
    await renewCodexLogin();
    codex = codexLogin();
  }
  // Only the key changes: the provider keeps its built-in models. A login of Pi's own comes first.
  if (codex) pi.registerProvider("openai-codex", { apiKey: codex.token });
}
