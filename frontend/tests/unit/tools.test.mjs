// The test tools (seed.mjs, shot.mjs) must at least parse; they need a running server to do more.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
for (const f of ['seed.mjs', 'shot.mjs']) {
  test(f + ' parses', () => {
    const r = spawnSync(process.execPath, ['--check', path.join(dir, '..', 'e2e', f)], {encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
  });
}
test('seed.mjs refuses a data folder outside the night scratch folder', () => {
  const r = spawnSync(process.execPath, [path.join(dir, '..', 'e2e', 'seed.mjs'), '--data-dir', '/tmp/x'], {encoding: 'utf8'});
  assert.equal(r.status, 2);
  assert.match(r.stderr, /must be inside/);
});
