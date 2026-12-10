import test from 'node:test';
import assert from 'node:assert/strict';
import { report, verdict } from './check-links.mjs';

test('only missing pages and websites count as broken', () => {
  assert.equal(verdict(undefined), 'ok');
  assert.equal(verdict({ status: 404 }), 'broken');
  assert.equal(verdict({ status: 410 }), 'broken');
  assert.equal(verdict({ code: 'ENOTFOUND' }), 'broken');
  assert.equal(verdict({ cause: { code: 'ENOTFOUND' } }), 'broken');
  for (const e of [{ status: 403 }, { status: 429 }, { status: 503 }, { name: 'TimeoutError' }, { cause: { code: 'ECONNRESET' } }]) {
    assert.equal(verdict(e), 'unsure');
  }
});

test('reports each broken link with its page', () => {
  const text = report([{ slug: 'old-tool', url: 'https://a.com/x', reason: 'the site answered 404' }]);
  assert.match(text, /\[old-tool\]\(https:\/\/minjarul1\.github\.io\/nexus\/findings\/old-tool\/\): the site answered 404/);
});
