// Exercise the installed skill's inspect, for an agent the operator started,
// against a disposable board, locked as a real board is: every call on its own
// port carries the board's agent key, the helper's and this file's alike, and
// only the operator's mark lets a listen through. These calls do not exercise
// either host's skill loader.
const assert: typeof import("node:assert/strict") = require('node:assert/strict');
const { test }: typeof import("node:test") = require('node:test');
const { execFile, spawn }: typeof import("node:child_process") = require('node:child_process');
const http: typeof import("node:http") = require('node:http');
const { once }: typeof import("node:events") = require('node:events');
const fs: typeof import("node:fs/promises") = require('node:fs/promises');
const os: typeof import("node:os") = require('node:os');
const path: typeof import("node:path") = require('node:path');
const { promisify }: typeof import("node:util") = require('node:util');
const { copyBridgeFiles, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require('./fixture-auth.cts');

const exec = promisify(execFile);
// what a ready inspect answers on the Mac: the lane, its port and runbook, and
// the -K and key file the runbook's curl lines take, with the board's address
const READY_KEYS = ['status', 'project', 'port', 'runbook', 'curl', 'base'];
const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || path.join(ROOT, '../data/.venv/bin/python3');

// the board is a clone of its own, outer/board, laid out as the repository
// is: .agents/ at its top beside app/ and data/. The board names that clone as
// its folder, which is what the helper compares with the folder it is in.
// The projects and the home sit beside it, outside every lane but their own.
// The helper runs as for an agent the operator started (env), unless a test
// leaves the mark out (byHand)
async function fixture(laneDirs?: (folders: OnboardingSkillFolders) => OnboardingSkillLane[]) {
  const outer = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'facilitator-onboard-')));
  const clone = path.join(outer, 'board');
  const app = path.join(clone, 'app');
  const home = path.join(outer, 'home');
  await fs.mkdir(app, { recursive: true });
  await fs.mkdir(home);
  const tools = path.join(outer, 'tools');
  await fs.mkdir(tools);
  await fs.writeFile(path.join(tools, 'tailscale'), '#!/bin/sh\nprintf "{}\\n"\n');
  await fs.chmod(path.join(tools, 'tailscale'), 0o755);
  const port = await freePortPair();
  const origin = `http://127.0.0.1:${port}`;
  const source = await fs.readFile(path.join(ROOT, 'server.py'), 'utf8');
  assert.match(source, /PORT = 8877/);
  assert.match(source, /TAILSCALE_APP = "\/Applications\/Tailscale\.app\/Contents\/MacOS\/Tailscale"/);
  // these cases are about the helper, not the typing hold (typing-hold.test.cjs),
  // so a message sent here is free to go out at once
  assert.match(source, /TYPING_HOLD = 3\.5/);
  await fs.writeFile(path.join(app, 'server.py'), source
    .replace('PORT = 8877', "PORT = int(os.environ['FACILITATOR_TEST_PORT'])")
    .replace('TYPING_HOLD = 3.5', 'TYPING_HOLD = 0.0')
    .replace('TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"',
      `TAILSCALE_APP = ${JSON.stringify(path.join(outer, 'no-real-tailscale'))}`));
  copyBridgeFiles(app);
  // the operator's side of the board, so a listen with the operator's mark is let through
  await fs.copyFile(path.join(ROOT, 'operator_link.py'), path.join(app, 'operator_link.py'));
  await fs.cp(path.join(ROOT, '..', '.agents'), path.join(clone, '.agents'), { recursive: true });
  await fs.copyFile(path.join(ROOT, 'RUNBOOK.md'), path.join(app, 'RUNBOOK.md'));
  const project = path.join(outer, 'project');
  const second = path.join(outer, 'second');
  await fs.mkdir(project);
  await fs.mkdir(second);
  const lanes = laneDirs ? laneDirs({ outer, app, project, second }) : [
    { project: 'garden', dir: project }, { project: 'river', dir: second },
  ];
  await fs.writeFile(path.join(dataOf(app), 'run.config.json'), JSON.stringify({ port, lanes }));
  await fs.writeFile(path.join(dataOf(app), 'seed.json'), JSON.stringify({
    title: 'onboarding fixture',
    items: [{ id: '0', bucket: 'meta', title: 'Tool', project: 'facilitator' },
      { id: 'm1', bucket: 'meta', title: 'Project', project: 'garden' },
      { id: 'm2', bucket: 'meta', title: 'Second project card', project: 'garden' }],
  }));
  for (const host of ['.claude', '.agents']) {
    const skillDir = path.join(home, host, 'skills');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.symlink(path.join(clone, '.agents/skills/facilitator'), path.join(skillDir, 'facilitator'));
  }
  const helper = path.join(home, '.agents/skills/facilitator/scripts/onboard.py');
  const byHand: NodeJS.ProcessEnv = { ...process.env, HOME: home, PATH: `${tools}${path.delimiter}${process.env.PATH}`,
    FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(outer, 'logs'), FACILITATOR_TEST_LOCK: '1' };
  delete byHand.FACILITATOR_OPERATOR_AGENT;
  const env = { ...byHand, FACILITATOR_OPERATOR_AGENT: '1' };
  const child = spawn(PYTHON, [path.join(app, 'server.py')], {
    cwd: app, env: byHand, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => { log += chunk; });
  }
  const curl = path.join(dataOf(app), 'agent.curl');
  const keyed = (): Record<string, string> => {
    try { return { Authorization: `Bearer ${require('node:fs').readFileSync(path.join(dataOf(app), 'agent.key'), 'utf8').trim()}` }; }
    catch { return {}; }
  };
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${log}`);
    try {
      if ((await fetch(origin + '/state', { headers: keyed() })).ok) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  if (!(await fetch(origin + '/state', { headers: keyed() })).ok) throw new Error(`fixture server did not start:\n${log}`);
  return {
    outer, app, home, project, second, port, origin, helper, env, byHand, curl, keyed,
    // a GET on the board's own port with its key, as an agent's curl -K makes it
    async get<T = any>(route: string): Promise<T> { return (await fetch(origin + route, { headers: keyed() })).json(); },
    async run(cwd: string, ...args: string[]) {
      const { stdout } = await exec(PYTHON, [helper, ...args], { cwd, env, timeout: 30000 });
      return JSON.parse(stdout.trim());
    },
    async stop() {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await once(child, 'exit');
      }
    },
    async close() {
      await this.stop();
      await fs.rm(outer, { recursive: true, force: true });
    },
  };
}

async function post(f: Awaited<ReturnType<typeof fixture>>, route: string, body = '') {
  const response = await fetch(f.origin + route, { method: 'POST', body, headers: f.keyed() });
  return { status: response.status, body: await response.json() };
}

// one request to the board's own port with exactly these headers
function raw(f: Awaited<ReturnType<typeof fixture>>, method: string, route: string, headers: Record<string, string> = {}, body?: string): Promise<OnboardingSkillRawAnswer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: f.port, method, path: route,
      headers: { Host: `127.0.0.1:${f.port}`, ...headers } }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers,
        text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('personal links resolve one source from another project and select folder, path, board, and worktree', async () => {
  const f = await fixture();
  try {
    for (const host of ['.claude', '.agents']) {
      const text = await fs.readFile(path.join(f.home, host, 'skills/facilitator/SKILL.md'), 'utf8');
      assert.match(text, /^---\nname: facilitator/m);
    }
    const nested = path.join(f.project, 'src', 'deep');
    await fs.mkdir(nested, { recursive: true });
    assert.equal((await f.run(nested, 'inspect')).project, 'garden');
    const explicit = await f.run(f.second, 'inspect', '--path', f.project);
    assert.equal(explicit.project, 'garden');
    assert.equal(explicit.runbook, path.join(f.app, 'RUNBOOK.md'));
    assert.equal((await f.run(f.second, 'inspect', '--board', 'garden')).project, 'garden');
    assert.equal((await f.run(f.second, 'inspect', '--board', 'RIVER')).project, 'river');
    const added = path.join(f.home, 'blue-garden');
    await fs.mkdir(added);
    assert.equal((await post(f, '/project?name=Blue%20Garden', added)).status, 200);
    assert.equal((await f.run(f.second, 'inspect', '--board', 'Blue Garden')).project, 'blue-garden');
    assert.equal((await f.run(added, 'inspect')).project, 'blue-garden');
    const twin = path.join(f.home, 'second-blue-garden');
    await fs.mkdir(twin);
    assert.equal((await post(f, '/project?name=Blue%20Garden', twin)).status, 200);
    assert.equal((await f.run(f.second, 'inspect', '--board', 'Blue Garden')).status, 'ambiguous');

    await exec('git', ['init', '-q', f.project]);
    await exec('git', ['-C', f.project, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture',
      'commit', '--allow-empty', '-qm', 'initial']);
    const worktree = path.join(f.outer, 'project-worktree');
    await exec('git', ['-C', f.project, 'worktree', 'add', '-qb', 'fixture-worktree', worktree]);
    assert.equal((await f.run(worktree, 'inspect')).project, 'garden');
    assert.equal((await f.run(f.outer, 'inspect')).status, 'project_unknown');
    assert.equal((await f.run(f.outer, 'inspect', '--path', path.join(f.outer, 'absent'))).status, 'path_missing');
    assert.equal((await f.run(f.project, 'inspect', '--board', '')).status, 'project_unknown');
    assert.equal((await f.run(f.project, 'inspect', '--path', '')).status, 'path_missing');
  } finally { await f.close(); }
});

test('inspect names the key file for the runbook curl lines, and a curl without it is refused', async () => {
  const f = await fixture();
  try {
    const ready = await f.run(f.project, 'inspect');
    assert.equal(ready.status, 'ready');
    assert.equal(ready.curl, `-K ${f.curl}`);
    assert.equal(ready.base, f.origin);
    assert.equal((await fs.stat(f.curl)).mode & 0o777, 0o600);
    const curl = async (...words: string[]) => (await exec('curl', ['-sS', ...words], { timeout: 30000 })).stdout;
    const route = `${ready.base}/fresh?project=garden`;
    assert.deepEqual(JSON.parse(await curl(...ready.curl.split(' '), route)).messages, []);
    const bare = JSON.parse(await curl(route));
    assert.match(bare.error, /such an agent runs scripts\/onboard\.py inspect and puts -K and the file it names in front of every curl/);
    assert.equal(JSON.parse(await curl(`${ready.base}/unread?project=garden`)).queued, 0);
    // a key file that is not the running board's: the helper says so and claims nothing
    const keyFile = path.join(dataOf(f.app), 'agent.key');
    const kept = await fs.readFile(keyFile, 'utf8');
    await fs.writeFile(keyFile, 'k'.repeat(43) + '\n');
    const refused = await f.run(f.project, 'inspect');
    assert.equal(refused.status, 'key_refused');
    assert.match(refused.detail, /did not take this folder's agent key/);
    await fs.writeFile(keyFile, kept);
    assert.equal((await f.run(f.project, 'inspect')).status, 'ready');
  } finally { await f.close(); }
});

test('the wrapper the skill names runs the helper through the linked skill folder, with the same words', async () => {
  const f = await fixture();
  try {
    const wrapper = path.join(f.home, '.agents/skills/facilitator/scripts/onboard');
    assert.equal((await fs.stat(wrapper)).mode & 0o111, 0o111, 'the wrapper can be run');
    const { stdout } = await exec(wrapper, ['inspect'], { cwd: f.project, env: f.env, timeout: 30000 });
    const said = JSON.parse(stdout.trim());
    assert.equal(said.status, 'ready');
    assert.equal(said.project, 'garden');
    assert.deepEqual(said, await f.run(f.project, 'inspect'), 'the same answer as the helper itself');
    // the helper has no listen and no reply command, through the wrapper or not
    for (const words of [['wait', '--project', 'garden', '--timeout', '1'], ['wait', '--reply', 'm1', '--project', 'garden']]) {
      await assert.rejects(exec(wrapper, words, { cwd: f.project, env: f.env, timeout: 30000 }),
        (error: any) => error.code === 2, words.join(' '));
    }
  } finally { await f.close(); }
});

test('ambiguous paths ask for a project', async () => {
  const f = await fixture(({ project }) => [
    { project: 'garden', dir: project }, { project: 'also-garden', dir: project },
  ]);
  try {
    const ambiguous = await f.run(f.project, 'inspect');
    assert.equal(ambiguous.status, 'ambiguous');
    assert.deepEqual(ambiguous.matches, ['also-garden', 'garden']);
    assert.equal((await f.run(f.project, 'inspect', '--board', 'garden')).project, 'garden');
  } finally { await f.close(); }
});

// the person's first name: the first word of the profile's name as typed,
// read the way the board reads the name, and nothing else of the profile
test('inspect gives the first word of the profile name, and no name for none', async () => {
  const f = await fixture();
  const profile = path.join(dataOf(f.app), 'profile.json');
  const others = { email: 'person@example.invalid', email_yes: true, work: 'garden notes', time_zone: 'Europe/Madrid' };
  const inspect: (fields: Record<string, unknown>) => Promise<any> = async fields => {
    await fs.writeFile(profile, JSON.stringify({ ...others, ...fields }));
    return f.run(f.project, 'inspect');
  };
  try {
    assert.equal((await f.run(f.project, 'inspect')).name, 'Fixture');
    for (const [name, first] of [['Ada', 'Ada'], ['Ada Lovelace', 'Ada'], ['  ada  ', 'ada'],
      ['María José García', 'María'], ['Ада Лавлейс', 'Ада'], ['Ada\tLovelace\n', 'Ada']]) {
      const said = await inspect({ name });
      assert.deepEqual(Object.keys(said), [...READY_KEYS, 'name'], name);
      assert.equal(said.name, first, name);
    }
    // what the board reads as no name: none, blank, not text, a control
    // character, past 200 characters
    for (const fields of [{}, { name: '' }, { name: '   ' }, { name: null }, { name: 42 }, { name: 'A\u0007da' },
      { name: 'A'.repeat(201) }]) {
      const said = await inspect(fields);
      assert.equal(said.status, 'ready');
      assert.deepEqual(Object.keys(said), READY_KEYS, JSON.stringify(fields));
    }
    await fs.rm(profile);
    assert.deepEqual(Object.keys(await f.run(f.project, 'inspect')), READY_KEYS);
    const named = await inspect({ name: 'Ada Lovelace' });
    assert.equal(named.name, 'Ada');
    assert.doesNotMatch(JSON.stringify(named), /Lovelace|person@example|garden notes|Madrid/);
  } finally { await f.close(); }
});

test('only the operator listens: a listen without its mark is refused and claims nothing', async () => {
  const f = await fixture();
  try {
    assert.equal((await post(f, '/send?box=m1', 'First message')).status, 200);
    const refused = await raw(f, 'GET', '/wait?project=garden&timeout=1&agent=opus', f.keyed());
    assert.equal(refused.status, 403);
    assert.match(JSON.parse(refused.text).error, /only Facilitator's operator listens on a lane/);
    assert.equal((await f.get<BoardState>('/state')).busy.garden, null, 'a listen without the mark claimed the card');
    const marked = await raw(f, 'GET', '/wait?project=garden&timeout=1&agent=opus',
      { ...f.keyed(), 'X-Facilitator-Nonce': '0'.repeat(32) });
    assert.equal(marked.status, 200);
    assert.equal(JSON.parse(marked.text).box, 'm1');
    assert.equal((await f.get<BoardState>('/state')).busy.garden, 'm1');
  } finally { await f.close(); }
});

test('an agent the operator did not start is told so, and a stopped board is reported without starting one', async () => {
  const f = await fixture();
  try {
    const { stdout } = await exec(PYTHON, [f.helper, 'inspect'], { cwd: f.project, env: f.byHand, timeout: 30000 });
    const byHand = JSON.parse(stdout.trim());
    assert.equal(byHand.status, 'operator_only');
    assert.match(byHand.detail, /starts each project's agent by itself/);
    assert.equal(Object.hasOwn(byHand, 'curl'), false);
    await f.stop();
    const down = await f.run(f.project, 'inspect');
    assert.equal(down.status, 'down');
    // the words that start it: facilitator run, or the Facilitator app once this
    // checkout's app is installed (its record names a bundle that is there)
    assert.equal(down.start, 'Run facilitator run.');
    const record = path.join(dataOf(f.app), 'desktop-app.json');
    await fs.writeFile(record, JSON.stringify({ engine: 'electron', bundle: path.join(f.outer, 'gone', 'Facilitator.app') }));
    assert.equal((await f.run(f.project, 'inspect')).start, 'Run facilitator run.', 'a bundle that is not there');
    await fs.mkdir(path.join(f.outer, 'Facilitator.app'));
    await fs.writeFile(record, JSON.stringify({ engine: 'electron', bundle: path.join(f.outer, 'Facilitator.app') }));
    const app = await f.run(f.project, 'inspect');
    assert.deepEqual([app.status, app.start], ['down', 'Open the Facilitator app.']);
  } finally { await f.close(); }
});

test('the RUNBOOK says once, in its reply rules, to use the name onboard.py inspect gives sparingly, never in every reply', async () => {
  const runbook = await fs.readFile(path.join(ROOT, 'RUNBOOK.md'), 'utf8');
  const sentence = "Use the person's name, as `onboard.py inspect` gives it, sparingly: only where it reads naturally, such as a greeting or a sentence that needs it, and never by default in every reply. When you were given none, use no name.";
  assert.equal(runbook.split(sentence).length, 2);
  assert.ok(runbook.split('\n## Replies\n')[1].split('\n## ')[0].includes(`\n- ${sentence}\n`));
  assert.doesNotMatch(runbook, /\{name\}/);
  const skill = await fs.readFile(path.join(ROOT, '../.agents/skills/facilitator/SKILL.md'), 'utf8');
  assert.ok(skill.includes("names the lane (`project`), the board's `port` on the Mac, the absolute path of the runbook "
    + "(`runbook`) and, when the profile holds one, the person's first name (`name`)."));
});

test('the skill and the RUNBOOK name no listen or reply command, and post a reply with the two calls', async () => {
  const runbook = await fs.readFile(path.join(ROOT, 'RUNBOOK.md'), 'utf8');
  const skill = await fs.readFile(path.join(ROOT, '../.agents/skills/facilitator/SKILL.md'), 'utf8');
  for (const [name, text] of [['RUNBOOK.md', runbook], ['SKILL.md', skill]]) {
    assert.doesNotMatch(text, /wait --reply|scripts\/onboard"? wait|onboard\.py wait|facilitator onboard/, name);
    assert.doesNotMatch(text, /~\/\.facilitator\/agents\//, name);
    // no instruction starts the helper on a bare python3
    assert.doesNotMatch(text, /python3 "\$HOME\/\.agents\/skills\/facilitator\/scripts\/onboard\.py"/, name);
  }
  assert.match(skill, /writing a message on one of the project's cards on the board starts it/);
  // the two calls an agent the operator started posts a reply with
  assert.ok(runbook.includes('curl -sS -K "$KEY" "http://127.0.0.1:$PORT/fresh?project=YOURLANE"'));
  assert.ok(runbook.includes('curl -sS -K "$KEY" -X POST --data-binary @- "http://127.0.0.1:$PORT/reply?box=ID" <<\'REPLY\''));
  assert.ok(runbook.includes('curl -sS -K ~/.facilitator/operator/lanes/LANE.curl -X POST --data-binary @reply.txt "http://board/reply?box=ID"'));
});
