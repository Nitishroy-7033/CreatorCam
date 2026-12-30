// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isDue, megabytes, readRelease } from '../src/features/update/model/release.ts';
import { notesOf } from '../website/tools/notes.mjs';

const good = { version: '1.1.0', code: 2, url: 'https://example.com/a.apk', size: 84_000_000, sha256: 'a'.repeat(64), notes: ['One', 'Two'] };
const read = (more) => readRelease(JSON.stringify({ ...good, ...more }));

test('the update information is read', () => {
  assert.deepEqual(read(), good);
  assert.deepEqual(read({ notes: undefined }).notes, []);
  assert.deepEqual(read({ notes: ['One', 5] }).notes, ['One']);
});

test('update information that is not right is refused', () => {
  for (const bad of ['', 'null', '[]', '<html>']) assert.equal(readRelease(bad), null);
  for (const more of [{ url: 'http://example.com/a.apk' }, { code: '2' }, { code: 0 }, { size: 0 }, { sha256: 'abc' }, { version: 'new' }]) assert.equal(read(more), null);
});

test('the app looks once a day', () => {
  const now = 1_800_000_000_000;
  assert.ok(isDue(0, now));
  assert.ok(isDue(NaN, now));
  assert.ok(!isDue(now - 60_000, now));
  assert.ok(isDue(now - 86_400_000, now));
  assert.ok(isDue(now + 60_000, now)); // the clock was set back
});

test('sizes and notes are easy to read', () => {
  assert.equal(megabytes(84_057_680), '84 MB');
  const text = '# Release notes\r\n\r\n## 1.1.0\r\n- One\r\n- Two\r\n\r\n## 1.0.0\r\n- Old\r\n';
  assert.deepEqual(notesOf(text, '1.1.0'), ['One', 'Two']);
  assert.deepEqual(notesOf(text, '1.0.0'), ['Old']);
  assert.deepEqual(notesOf(text, '1.1'), []);
});
