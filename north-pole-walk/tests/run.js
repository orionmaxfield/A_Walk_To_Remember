// `npm test`: build a throwaway local D1 (tests/.state, git-ignored) from schema.sql +
// tests/seed.sql, start `wrangler pages dev` on a spare port, run tests/steps.test.js,
// then stop the server. Nothing here touches a real database.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(__dirname, '.state');
const PORT = Number(process.env.STROLL_TEST_PORT || 8797);
const wrangler = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
const env = { ...process.env, CI: '1' };

function sql(file) {
  const r = spawnSync(wrangler, ['d1', 'execute', 'north-pole-walk', '--local', '--persist-to', STATE, '--file', file], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env });
  if (r.status !== 0) { process.stderr.write(String(r.stdout) + String(r.stderr)); throw new Error('could not apply ' + file); }
}

(async () => {
  fs.rmSync(STATE, { recursive: true, force: true });
  sql(path.join(ROOT, 'schema.sql'));
  sql(path.join(__dirname, 'seed.sql'));
  const dev = spawn(wrangler, ['pages', 'dev', 'public', '--port', String(PORT), '--persist-to', STATE, '--log-level', 'error'], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], env });
  let code = 1;
  try {
    const until = Date.now() + 60000;
    for (;;) {
      try { if ((await fetch(`http://localhost:${PORT}/api/config`)).ok) break; } catch (e) { /* not up yet */ }
      if (Date.now() > until) throw new Error('server did not start');
      await new Promise((r) => setTimeout(r, 400));
    }
    const t = spawn(process.execPath, ['--test', path.join(__dirname, 'steps.test.js')], { stdio: 'inherit', env: { ...process.env, STROLL_TEST_URL: `http://localhost:${PORT}` } });
    code = await new Promise((r) => t.on('exit', r));
  } finally {
    dev.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
  }
  process.exit(code);
})().catch((e) => { console.error(e.message); process.exit(1); });
