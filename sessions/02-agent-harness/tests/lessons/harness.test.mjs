import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

// The live build works without a model key: Pi starts with the flags of `npm run pi` and a scripted
// model (scripted-model.ts), and each part of solution.ts, and each Step 3 block of the runbook, does
// what its step on the deck says. The deck's notes give the same commands and prompts as the runbook.
const here = path.dirname(fileURLToPath(import.meta.url));
const session = path.resolve(here, '../..');
const demo = path.join(session, 'cursus/demos/harness');
const build = path.join(demo, 'live-build');
const cli = path.join(demo, 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');
const scripted = path.join(here, 'scripted-model.ts');
const solution = readFileSync(path.join(build, 'solution.ts'), 'utf8');
const runbook = readFileSync(path.join(build, 'README.md'), 'utf8');
const temporary = [];

before(() => {
  if (!existsSync(cli)) execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: demo, stdio: 'inherit' });
});

after(() => temporary.forEach(dir => rmSync(dir, { recursive: true, force: true })));

function tempDir() {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'harness-')));
  temporary.push(dir);
  return dir;
}

function workspace() {
  const dir = tempDir();
  cpSync(path.join(build, 'workspace/README.md'), path.join(dir, 'README.md'));
  return dir;
}

// The flags `npm run pi` passes to Pi, read from package.json, with its relative paths made absolute.
function flags() {
  const script = JSON.parse(readFileSync(path.join(demo, 'package.json'), 'utf8')).scripts.harness;
  assert.match(script, /^cd live-build\/workspace && pi /);
  return [...script.slice('cd live-build/workspace && pi '.length).matchAll(/"([^"]*)"|(\S+)/g)]
    .map(m => m[1] ?? m[2])
    .map(flag => flag.startsWith('../') ? path.resolve(build, 'workspace', flag) : flag);
}

// The fenced code blocks of `text` in `language` (a regex alternation), without their indent.
function codeBlocks(text, language) {
  return [...text.matchAll(new RegExp(`^( *)\`\`\`(?:${language})\n([\\s\\S]*?)\n\\1\`\`\``, 'gm'))]
    .map(m => m[2].replace(new RegExp(`^${m[1]}`, 'gm'), ''));
}

const runbookSection = heading => runbook.split(/^## /m).find(part => part.startsWith(heading));

// solution.ts with its Step 3 block replaced, as the instructor types it live.
function withStep3(block) {
  const start = solution.indexOf('  // Step 3');
  const end = solution.indexOf('  // Step 4');
  assert.ok(start > 0 && end > start, 'solution.ts marks Step 3 and Step 4');
  const file = path.join(tempDir(), 'step3.ts');
  writeFileSync(file, `${solution.slice(0, start)}${block}\n\n${solution.slice(end)}`);
  return file;
}

// One Pi run in print mode. Prompts go on the command line; `stdin` is read as the only prompt, which
// keeps it out of the flags a sub-agent copies.
function pi(cwd, extension, { prompts = [], stdin = '', model = ['-e', scripted, '--model', 'scripted/model'], env = {} } = {}) {
  return new Promise(resolve => {
    const args = [cli, ...flags(), ...model, '-e', extension];
    if (prompts.length) args.push('--print', ...prompts);
    const child = spawn(process.execPath, args, {
      cwd, env: { ...process.env, PI_CODING_AGENT_DIR: tempDir(), XDG_CONFIG_HOME: tempDir(), CODEX_HOME: tempDir(), ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', code => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

async function echo(cwd, extension, history = []) {
  const run = await pi(cwd, extension, { prompts: [...history, 'ECHO'] });
  assert.equal(run.code, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split('\n').at(-1));
}

// One Pi session in RPC mode, as `npm run pi` runs it but with the scripted model, to type commands
// into one after the other. `prompt` resolves once a command is handled or a run has settled;
// `notices` collects what the extensions notify.
function rpc(cwd, extensions) {
  const child = spawn(process.execPath, [cli, ...flags(), '-e', scripted, '--model', 'scripted/model', ...extensions.flatMap(file => ['-e', file]), '--mode', 'rpc'], {
    cwd, env: { ...process.env, PI_CODING_AGENT_DIR: tempDir(), XDG_CONFIG_HOME: tempDir(), CODEX_HOME: tempDir() },
  });
  const notices = [];
  const pending = new Map();
  let settled = () => {};
  let stderr = '';
  let ids = 0;
  child.stderr.on('data', chunk => { stderr += chunk; });
  createInterface({ input: child.stdout }).on('line', line => {
    const record = JSON.parse(line);
    if (record.type === 'extension_ui_request' && record.method === 'notify') notices.push({ type: record.notifyType, message: record.message });
    if (record.type === 'response') pending.get(record.id)?.(record);
    if (record.type === 'agent_settled') settled();
  });
  const exited = new Promise(resolve => child.on('close', code => {
    pending.forEach(resolve => resolve({ success: false, error: `Pi exited (${code}): ${stderr}` }));
    settled();
    resolve(code);
  }));
  const send = command => new Promise(resolve => {
    const id = `c${++ids}`;
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ id, ...command })}\n`);
  });
  const session = {
    notices,
    async prompt(message) {
      const run = new Promise(resolve => { settled = resolve; });
      const response = await send({ type: 'prompt', message });
      assert.ok(response.success, response.error);
      if (response.data.disposition !== 'handled') await run;
    },
    async echo() {
      await session.prompt('ECHO');
      return JSON.parse((await send({ type: 'get_last_assistant_text' })).data.text);
    },
    close: () => { child.stdin.end(); return exited; },
  };
  return session;
}

test('backend.ts sends the build to the address `rhi login` stored, with the key `rhi token` prints', async () => {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      requests.push({ url: request.url, authorization: request.headers.authorization, body: JSON.parse(body) });
      const chunk = data => response.write(`data: ${JSON.stringify(data)}\n\n`);
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      chunk({ id: 'c', object: 'chat.completion.chunk', model: 'coursework', choices: [{ index: 0, delta: { role: 'assistant', content: 'pong' }, finish_reason: null }] });
      chunk({ id: 'c', object: 'chat.completion.chunk', model: 'coursework', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
      response.end('data: [DONE]\n\n');
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const config = tempDir();
    mkdirSync(path.join(config, 'rhi'));
    writeFileSync(path.join(config, 'rhi/config.json'), JSON.stringify({ endpoint: `http://127.0.0.1:${server.address().port}` }));
    const bin = tempDir();
    writeFileSync(path.join(bin, 'rhi'), '#!/bin/sh\n[ "$1" = token ] && echo rhi_test_key\n', { mode: 0o755 });

    const run = await pi(workspace(), path.join(build, 'scratch.ts'), {
      prompts: ['ping'], model: [], env: { XDG_CONFIG_HOME: config, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
    });
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout.trim(), 'pong');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, '/v1/chat/completions');
    assert.equal(requests[0].authorization, 'Bearer rhi_test_key');
    assert.equal(requests[0].body.model, 'coursework');
  } finally {
    server.close();
  }
});

test('backend.ts runs the fallback on the ChatGPT login `codex login` stored, and has Codex renew it near expiry', async () => {
  const requests = [];
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      // Pi compresses the body with zstd, as the Codex backend accepts, when its Node can.
      // A body it cannot read is an error Pi reports, instead of a request left waiting.
      try {
        const body = Buffer.concat(chunks);
        const json = request.headers['content-encoding'] === 'zstd' ? zlib.zstdDecompressSync(body) : body;
        requests.push({ url: request.url, authorization: request.headers.authorization, account: request.headers['chatgpt-account-id'], model: JSON.parse(json).model });
      } catch (error) {
        response.writeHead(500).end(String(error));
        return;
      }
      const event = data => response.write(`data: ${JSON.stringify(data)}\n\n`);
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      event({ type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'm', role: 'assistant', content: [{ type: 'output_text', text: 'pong' }] } });
      event({ type: 'response.completed', response: { id: 'r', status: 'completed', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
      response.end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    // An access token as ChatGPT issues it: a JWT whose middle part holds its expiry and its account,
    // here in standard base64, which Pi and backend.ts both decode.
    const token = (days, account) => [{ alg: 'none' }, { exp: Math.floor(Date.now() / 1000 + days * 86_400), 'https://api.openai.com/auth': { chatgpt_account_id: account } }]
      .map(part => Buffer.from(JSON.stringify(part)).toString('base64').replace(/=+$/, '')).join('.') + '.signature';
    const login = access => JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: access } });
    const renewed = token(10, 'account-renewed');

    // Codex, as far as backend.ts uses it: `codex app-server` answers `initialize`, then, once told
    // `initialized`, renews the login on `account/read` with `refreshToken`, and notes the renewal.
    const bin = tempDir();
    writeFileSync(path.join(bin, 'app-server.mjs'), `
      import { appendFileSync, writeFileSync } from 'node:fs';
      import { createInterface } from 'node:readline';
      const reply = id => process.stdout.write(JSON.stringify({ id, result: {} }) + '\\n');
      let initialized = false;
      createInterface({ input: process.stdin }).on('line', line => {
        const message = JSON.parse(line);
        if (message.method === 'initialize') reply(message.id);
        if (message.method === 'initialized') initialized = true;
        if (message.method === 'account/read' && initialized && message.params.refreshToken) {
          writeFileSync(process.env.CODEX_HOME + '/auth.json', ${JSON.stringify(login(renewed))});
          appendFileSync(process.env.CODEX_HOME + '/renewals', 'renewed\\n');
          reply(message.id);
        }
      });
    `);
    writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\n[ "$1" = app-server ] && exec "${process.execPath}" "${path.join(bin, 'app-server.mjs')}"\nexit 1\n`, { mode: 0o755 });

    // One run of the fallback command on a Codex login holding `access`. Pi has no login of its own,
    // and its settings send openai-codex to the stub server, over SSE. Returns how many times Codex
    // renewed the login.
    const run = async access => {
      const home = tempDir();
      writeFileSync(path.join(home, 'auth.json'), login(access));
      const agent = tempDir();
      writeFileSync(path.join(agent, 'models.json'), JSON.stringify({ providers: { 'openai-codex': { baseUrl: `http://127.0.0.1:${server.address().port}` } } }));
      writeFileSync(path.join(agent, 'settings.json'), JSON.stringify({ transport: 'sse' }));
      const result = await pi(workspace(), path.join(build, 'scratch.ts'), {
        prompts: ['ping'], model: ['--model', 'openai-codex/gpt-6-luna'],
        env: { CODEX_HOME: home, PI_CODING_AGENT_DIR: agent, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
      });
      assert.equal(result.code, 0, result.stderr);
      assert.equal(result.stdout.trim(), 'pong');
      const renewals = path.join(home, 'renewals');
      return existsSync(renewals) ? readFileSync(renewals, 'utf8').trim().split('\n').length : 0;
    };

    // Five days left: Pi sends Codex's token as it is, and Codex is not asked to renew it.
    const current = token(5, 'account-current');
    assert.equal(await run(current), 0);
    assert.deepEqual(requests.at(-1), { url: '/codex/responses', authorization: `Bearer ${current}`, account: 'account-current', model: 'gpt-6-luna' });

    // An hour left: Codex renews it first, once, and Pi sends the renewed token.
    assert.equal(await run(token(1 / 24, 'account-expiring')), 1);
    assert.deepEqual(requests.at(-1), { url: '/codex/responses', authorization: `Bearer ${renewed}`, account: 'account-renewed', model: 'gpt-6-luna' });
    assert.equal(requests.length, 2);
  } finally {
    server.close();
  }
});

test('scratch.ts starts as the model alone, with every import the steps use', async () => {
  const imports = text => text.split('\n').filter(line => line.startsWith('import '));
  assert.deepEqual(imports(readFileSync(path.join(build, 'scratch.ts'), 'utf8')), imports(solution));
  const seen = await echo(workspace(), path.join(build, 'scratch.ts'));
  assert.deepEqual(seen.tools, []);
  assert.match(seen.system, /^You are a research assistant\. Be concise\./);
  assert.deepEqual(seen.messages, [['user', 'ECHO']]);
});

test('Step 1: read_file and write_file work in the folder Pi runs in', async () => {
  const dir = workspace();
  const run = await pi(dir, path.join(build, 'solution.ts'), {
    prompts: ['CALL write_file {"path":"notes.md","content":"hello"}', 'CALL read_file {"path":"README.md"}'],
  });
  assert.equal(run.code, 0, run.stderr);
  assert.equal(readFileSync(path.join(dir, 'notes.md'), 'utf8'), 'hello');
  assert.match(run.stdout, /RESULT # Prime counts/);
});

test('Step 2: shell runs a command there and returns its output', async () => {
  const dir = workspace();
  const run = await pi(dir, path.join(build, 'solution.ts'), { prompts: ['CALL shell {"command":"pwd; echo $((6*7))"}'] });
  assert.equal(run.code, 0, run.stderr);
  assert.ok(run.stdout.includes(`exit code 0\n${dir}\n42`), run.stdout);
});

test('Step 3: the runbook’s overflow prompt is over the cap on its own', () => {
  const [, n] = runbook.match(/^Print the primes below ([\d,]+)\.$/m);
  const limit = Number(solution.match(/const LIMIT = ([\d_]+);/)[1].replace(/_/g, ''));
  const below = Number(n.replace(/,/g, ''));
  const sieve = new Uint8Array(below).fill(1, 2);
  for (let i = 2; i * i < below; i++) if (sieve[i]) for (let j = i * i; j < below; j += i) sieve[j] = 0;
  const output = [...sieve.keys()].filter(i => sieve[i]).join('\n');
  assert.ok(output.length / 4 > limit, `the primes below ${n} are about ${Math.round(output.length / 4)} tokens`);
});

test('Step 3: under the cap the history is sent as is; over it, fail, drop and summarize', async () => {
  const [fail, drop] = codeBlocks(runbookSection('Step 3'), 'ts');
  assert.ok(fail.includes('ctx.abort()') && drop.includes('messages.slice(last)'), 'the runbook gives the fail and drop blocks');
  const fact = 'Our deadline is 12 December.';
  const long = 'CALL shell {"command":"seq 1 3000"}';

  const seen = await echo(workspace(), path.join(build, 'solution.ts'), [fact]);
  assert.deepEqual(seen.messages, [['user', fact], ['assistant', `OK ${fact}`], ['user', 'ECHO']]);

  const failed = await pi(workspace(), withStep3(fail), { prompts: [fact, long, 'ECHO'] });
  assert.notEqual(failed.code, 0);
  assert.match(failed.stdout + failed.stderr, /aborted/i);

  // Over the cap in the middle of a tool call, then on the next question. The scripted model, like
  // OpenAI, rejects a tool result sent without its tool call, so each run passing shows the cut keeps them together.
  const dropped = await echo(workspace(), withStep3(drop), [fact, long]);
  assert.deepEqual(dropped.messages, [['user', 'ECHO']]);

  const summarized = await echo(workspace(), path.join(build, 'solution.ts'), [fact, long]);
  assert.deepEqual(summarized.messages, [['user', `Summary of the conversation so far:\nSUMMARY ${fact}`], ['user', 'ECHO']]);
});

test('Step 4: a sub-agent is a fresh Pi with one task and no subagent tool, and two run at once', async () => {
  const dir = workspace();
  const child = await pi(dir, path.join(build, 'solution.ts'), { stdin: 'CALL subagent {"task":"ECHO"}' });
  assert.equal(child.code, 0, child.stderr);
  const seen = JSON.parse(child.stdout.trim().slice('RESULT '.length));
  assert.deepEqual(seen.messages, [['user', 'ECHO']]);
  assert.ok(seen.tools.includes('shell') && !seen.tools.includes('subagent'), seen.tools.join(', '));
  assert.match(seen.system, /Do this one task and report back briefly\./);

  // Each sub-agent waits for the other to start: both see each other only if they run at the same time.
  const task = (me, other) => JSON.stringify({ task: `CALL shell ${JSON.stringify({
    command: `touch ${me}; for i in $(seq 100); do [ -f ${other} ] && break; sleep 0.1; done; [ -f ${other} ] && echo ${me} saw ${other}`,
  })}` });
  const both = await pi(dir, path.join(build, 'solution.ts'), { stdin: `CALL subagent ${task('one', 'two')} ;; subagent ${task('two', 'one')}` });
  assert.equal(both.code, 0, both.stderr);
  assert.match(both.stdout, /one saw two[\s\S]*\|[\s\S]*two saw one/);
});

test('Step 5: remember writes memory.md, and the next session’s system prompt carries it', async () => {
  const dir = workspace();
  const run = await pi(dir, path.join(build, 'solution.ts'), { prompts: ['CALL remember {"fact":"Our deadline is 12 December."}'] });
  assert.equal(run.code, 0, run.stderr);
  assert.equal(readFileSync(path.join(dir, 'memory.md'), 'utf8'), '- Our deadline is 12 December.\n');
  const seen = await echo(dir, path.join(build, 'solution.ts'));
  assert.match(seen.system, /What you remember from earlier sessions:\n- Our deadline is 12 December\./);
});

test('/step puts each step’s code in scratch.ts, in the runbook’s order, and reloads Pi', async () => {
  // `npm run pi` loads scratch.ts and the presenter's extension; the copies here read and write only this folder.
  const script = JSON.parse(readFileSync(path.join(demo, 'package.json'), 'utf8')).scripts.pi;
  const loaded = [...script.matchAll(/-e \.\.\/(\S+)/g)].map(m => m[1]);
  assert.ok(loaded.includes('scratch.ts') && loaded.length > 1, script);
  const dir = tempDir();
  for (const name of [...loaded, 'solution.ts', 'README.md']) cpSync(path.join(build, name), path.join(dir, name));
  const scratch = path.join(dir, 'scratch.ts');
  const read = () => readFileSync(scratch, 'utf8');
  const start = read();
  const [fail, drop] = codeBlocks(runbookSection('Step 3'), 'ts');

  const session = rpc(workspace(), loaded.map(name => path.join(dir, name)));
  try {
    await session.prompt('/step 6');
    assert.equal(read(), start);
    assert.equal(session.notices.at(-1)?.type, 'error');
    assert.match(session.notices.at(-1).message, /3-fail, 3-drop/);

    // Each reload keeps the conversation and loads the new code: the next request carries the new tools.
    await session.prompt('/step 1');
    await session.prompt('/step 2');
    const seen = await session.echo();
    assert.deepEqual(seen.tools, ['read_file', 'write_file', 'shell']);
    assert.deepEqual(seen.messages, [['user', 'ECHO']]);

    await session.prompt('/step 3-fail');
    assert.ok(read().includes(fail), read());
    await session.prompt('/step 3-drop');
    assert.ok(read().includes(drop) && !read().includes(fail), read());
    for (const step of ['3', '4', '5']) await session.prompt(`/step ${step}`);
    assert.equal(read(), solution);
    const all = await session.echo();
    assert.deepEqual(all.tools, ['read_file', 'write_file', 'shell', 'subagent', 'remember']);
    assert.equal(all.messages.length, 3);

    // Code typed without a `// Step` comment above it stays where it is.
    writeFileSync(scratch, start.replace('{\n}', '{\n  const typed = "by hand";\n}'));
    await session.prompt('/step 2');
    assert.match(read(), /\{\n {2}const typed = "by hand";\n\n {2}\/\/ Step 2 /);
  } finally {
    await session.close();
  }
});

test('the deck’s notes give the runbook’s commands and prompts', () => {
  const unescape = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const deck = readFileSync(path.join(session, 'cursus/01-harness.html'), 'utf8');
  const notes = [...deck.matchAll(/<pre id="[^"]+">([\s\S]*?)<\/pre>/g)].map(m => unescape(m[1]));
  const blocks = new Set(codeBlocks(runbook, 'sh|text'));
  assert.ok(notes.length >= 15, `found ${notes.length} commands in the notes`);
  for (const line of notes) assert.ok(blocks.has(line), `the runbook has no block for: ${line}`);
});
