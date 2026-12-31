// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { codeOf, nextVersion, notesFrom } from './next-version.mjs';

test('every release goes one patch up from the newest tag', () => {
  assert.equal(nextVersion({ own: '1.1.4', all: ['v1.1.3', 'v1.1.4'] }), '1.1.5');
  assert.equal(nextVersion({ own: '1.1.4', all: ['v1.1.10', 'v1.1.9', 'other', ''] }), '1.1.11');
  assert.equal(nextVersion({ own: '1.1.4' }), '1.1.4');
});

test('a higher version in app.json wins', () => {
  assert.equal(nextVersion({ own: '1.2.0', all: ['v1.1.9'] }), '1.2.0');
  assert.equal(nextVersion({ own: '1.2.0', all: ['v1.1.9', 'v1.2.0'] }), '1.2.1');
  assert.throws(() => nextVersion({ own: 'new', all: [] }));
});

test('a run that is started again keeps its version', () => {
  assert.equal(nextVersion({ own: '1.1.4', here: ['v1.1.5'], all: ['v1.1.4', 'v1.1.5', 'v1.1.6'] }), '1.1.5');
});

test('the version code always goes up', () => {
  const codes = ['1.1.5', '1.1.6', '1.1.999', '1.2.0', '2.0.0'].map(codeOf);
  assert.deepEqual(codes, [...codes].sort((a, b) => a - b));
  assert.equal(codes[0], 1_001_005);
  assert.ok(codes[0] > 6); // the last code that was set by hand
  assert.throws(() => codeOf('1.1.1000'));
});

test('users read the features and fixes only', () => {
  assert.deepEqual(notesFrom(['docs: a', 'fix(stream): keep the light on', 'feat: add a timer', 'feat(website): new page', 'feat: add a timer', 'Merge x']), ['Keep the light on', 'Add a timer']);
  assert.deepEqual(notesFrom(['chore: x']), ['Small improvements']);
});
