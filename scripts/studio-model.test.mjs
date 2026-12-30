// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as m from '../src/features/studio/model/project.ts';
import { computerName, isComputerCode, makeHandoff, makeShot, makeTake, readShootList } from '../src/features/studio/model/handoff.ts';

const video = (seconds, more = {}) => ({ ...m.newClip({ uri: 'file:///a.mp4', kind: 'video', seconds }), ...more });
const project = (...clips) => m.addClips(m.newProject('Test'), clips);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('length and starts take the speed into account', () => {
  const p = project(video(10), video(10, { speed: 2 }), video(4, { speed: 0.5 }));
  near(m.totalLength(p), 23);
  assert.deepEqual(m.clipStarts(p), [0, 10, 15]);
  assert.equal(m.clipIndexAt(p, 9.99), 0);
  assert.equal(m.clipIndexAt(p, 10), 1);
  assert.equal(m.clipIndexAt(p, 99), 2);
  assert.equal(m.clipIndexAt(project(), 0), -1);
});

test('split keeps the whole length and cuts the file at the right place', () => {
  const p = project(video(10), video(10, { speed: 2, start: 2, transition: { kind: 'black', seconds: 0.5 } }));
  const s = m.splitAt(p, 11);
  assert.equal(s.clips.length, 3);
  near(s.clips[1].end, 4);
  near(s.clips[2].start, 4);
  assert.deepEqual(s.clips[1].transition, { kind: 'black', seconds: 0.5 });
  assert.equal(s.clips[2].transition, null);
  near(m.totalLength(s), m.totalLength(p));
  assert.equal(new Set(s.clips.map((c) => c.id)).size, 3);
});

test('split refuses pieces that are too short', () => {
  const p = project(video(10));
  assert.equal(m.splitAt(p, 0.1), null);
  assert.equal(m.splitAt(p, 9.95), null);
  assert.equal(m.splitAt(project(), 1), null);
});

test('trim stays inside the file and never crosses over', () => {
  const p = project(video(10));
  const id = p.clips[0].id;
  assert.equal(m.trimClip(p, id, -5, 10).clips[0].start, 0);
  assert.equal(m.trimClip(p, id, 0, 50).clips[0].end, 10);
  near(m.trimClip(p, id, 20, 10).clips[0].start, 10 - m.SHORTEST);
  near(m.trimClip(p, id, 0, -3).clips[0].end, m.SHORTEST);
});

test('a photo can be made longer than it starts', () => {
  const p = project(m.newClip({ uri: 'x', kind: 'photo', seconds: 0 }));
  near(m.totalLength(p), m.PHOTO_LENGTH);
  near(m.totalLength(m.trimClip(p, p.clips[0].id, 0, 8)), 8);
});

test('move, remove and duplicate', () => {
  const p = project(video(1), video(2), video(3));
  const [a, b, c] = p.clips.map((x) => x.id);
  assert.deepEqual(m.moveClip(p, a, 2).clips.map((x) => x.id), [b, c, a]);
  assert.deepEqual(m.moveClip(p, c, 0).clips.map((x) => x.id), [c, a, b]);
  assert.equal(m.moveClip(p, b, 1), p);
  assert.deepEqual(m.removeItem(p, b).clips.map((x) => x.id), [a, c]);
  const [d, id] = m.duplicateItem(p, a);
  assert.deepEqual(d.clips.map((x) => x.id), [a, id, b, c]);
});

test('undo and redo; a slider drag is one step', () => {
  const p = project(video(10));
  const id = p.clips[0].id;
  let h = m.startHistory(p);
  h = m.step(h, m.updateClip(h.now, id, { volume: 0.8 }), 'volume');
  h = m.step(h, m.updateClip(h.now, id, { volume: 0.3 }), 'volume');
  h = m.step(h, m.updateClip(h.now, id, { speed: 2 }));
  assert.equal(h.past.length, 2);
  h = m.undo(h);
  assert.equal(h.now.clips[0].speed, 1);
  assert.equal(h.now.clips[0].volume, 0.3);
  h = m.undo(h);
  assert.equal(h.now.clips[0].volume, 1);
  assert.equal(m.undo(h), h);
  h = m.redo(m.redo(h));
  assert.equal(h.now.clips[0].speed, 2);
  h = m.step(m.undo(h), m.updateClip(h.now, id, { speed: 3 }));
  assert.equal(h.future.length, 0);
});

test('items that overlap go on separate rows', () => {
  const items = [{ a: 0, b: 2 }, { a: 1, b: 3 }, { a: 2, b: 4 }];
  const r = m.rows(items, (i) => i.a, (i) => i.b);
  assert.deepEqual(r.map((x) => x.length), [2, 1]);
});

test('the canvas follows the first picture', () => {
  assert.equal(m.ratioFor(1080, 1920), '9:16');
  assert.equal(m.ratioFor(3840, 2160), '16:9');
  assert.equal(m.ratioFor(1000, 1010), '1:1');
  assert.equal(m.ratioFor(1080, 1350), '4:5');
  assert.equal(m.ratioFor(0, 0), '9:16');
});

const layer = (seconds, at, more = {}) => ({ ...m.asLayer(video(seconds), at, 1), ...more });
const sound = (more) => ({ id: m.newId(), uri: 'file:///s.m4a', kind: 'voice', title: 'S', source: 60, at: 0, start: 0, end: 60, volume: 1, fadeIn: 0, fadeOut: 0, ...more });

test('layers never overlap on one row, and stop at the limit', () => {
  let p = project(video(20));
  for (let i = 0; i < m.MAX_LAYERS; i++) p = m.putLayer(p, layer(4, 2));
  assert.deepEqual(p.layers.map((l) => l.layer), [0, 1, 2]);
  assert.equal(m.putLayer(p, layer(4, 3)), null);
  assert.equal(m.putLayer(p, layer(4, 6)).layers[3].layer, 0); // exactly behind
  const later = m.putLayer(p, layer(2, 10));
  assert.equal(m.updateLayer(later, later.layers[3].id, { at: 4 }), later); // no room: nothing changes
  assert.equal(m.updateLayer(later, later.layers[0].id, { at: 9 }).layers[0].layer, 1); // takes the next free row
});

test('a clip goes to a layer and back', () => {
  const p = project(video(5), video(3, { speed: 2 }), video(4));
  const [up, id] = m.liftClip(p, p.clips[1].id, 1.5);
  assert.equal(up.clips.length, 2);
  near(up.layers[0].at, 5);
  const [down] = m.lowerLayer(up, id);
  assert.equal(down.layers.length, 0);
  assert.deepEqual(down.clips.map((c) => c.speed), [1, 1, 2]);
  assert.equal('at' in down.clips[2], false);
  assert.equal(m.liftClip(project(video(5)), 'x', 1), null);
});

test('the sound of a clip gets its own row at the same time', () => {
  const p = project(video(5), video(10, { start: 2, end: 8, speed: 2 }));
  const [next, id] = m.takeSound(p, p.clips[1].id, 'Clip 2');
  const a = next.audio.find((x) => x.id === id);
  near(a.at, 5);
  near(m.audioLength(a), 3);
  assert.equal(next.clips[1].volume, 0);
  assert.equal(m.filesOf(next).length, 1);
});

test('sync moves the sound for a main clip, so the same moment is heard at the same time', () => {
  const p = { ...project(video(5), video(10, { start: 2 })), audio: [sound({ at: 1 })] };
  // The sound file started 7 s before the clip's file.
  const a = m.syncTo(p, p.clips[1].id, p.audio[0].id, 7).project.audio[0];
  // Clip file second 4 plays at 5 + 2 = 7; in the sound that is second 11.
  near(a.at + (11 - a.start), 7);
  assert.ok(a.at >= 0);
  // The used part misses the clip: the right part is taken.
  const q = { ...p, audio: [sound({ at: 1, start: 50, end: 55 })] };
  const b = m.syncTo(q, q.clips[1].id, q.audio[0].id, 7).project.audio[0];
  near(b.start, 9);
  near(b.at, 5);
  assert.deepEqual(m.syncTo(p, p.clips[1].id, p.audio[0].id, 500), { problem: 'outside' });
});

test('sync moves a clip on a layer, and cuts what is before the start', () => {
  const p = { ...m.putLayer(project(video(30)), layer(10, 20, { start: 1 })), audio: [sound({ at: 2, start: 5 })] };
  const id = p.layers[0].id;
  near(m.syncTo(p, id, p.audio[0].id, 9).project.layers[0].at, 2 + 1 + 9 - 5);
  const cut = m.syncTo(p, id, p.audio[0].id, 0).project.layers[0];
  near(cut.at, 0);
  near(cut.start, 3); // sound second 3 would play at 0
  near(m.syncTo(p, id, p.clips[0].id, 6).project.layers[0].at, 7);
  assert.deepEqual(m.syncTo(m.updateLayer(p, id, { speed: 2 }), id, p.audio[0].id, 9), { problem: 'speed' });
});

test('clips of a vlog come in the order they were filmed', () => {
  const clips = [{ uri: 'c', taken: 30 }, { uri: 'x' }, { uri: 'a', taken: 10 }, { uri: 'y' }, { uri: 'b', taken: 20 }];
  assert.deepEqual(m.byTime(clips).map((c) => c.uri), ['x', 'y', 'a', 'b', 'c']);
  assert.equal(clips[0].uri, 'c'); // the folder itself keeps its order
});

test('a project for OneClick has each file once, its looks and its Adjust values', () => {
  const p = project(video(5, { look: 'Warm' }), video(5, { look: '/luts/a.lut', adjust: { brightness: 1 } }), video(5, { look: '/luts/a.lut' }));
  const probe = { uri: 'file:///a.mp4', name: 'a', kind: 'video', seconds: 5, width: 1080, height: 1920 };
  const { json, files, luts } = makeHandoff(p, m.filesOf(p).map(() => probe), 'Hello there. ', { matrixOf: () => [1], adjustOf: (a) => (a.brightness ? [2] : null), isLut: (l) => l.endsWith('.lut'), nameOf: () => 'Mine' });
  const pack = JSON.parse(json);
  assert.deepEqual(files, ['file:///a.mp4']);
  assert.deepEqual(luts, ['/luts/a.lut']);
  assert.deepEqual(pack.looks, { Warm: { name: 'Warm', matrix: [1] }, '/luts/a.lut': { name: 'Mine', file: 0 } });
  assert.deepEqual(pack.adjusts, { [p.clips[1].id]: [2] });
  assert.equal(pack.files[0].name, 'a.mp4');
  assert.equal(pack.script, 'Hello there.');
});

test('the code of OneClick is known and tells the name of the computer', () => {
  assert.ok(isComputerCode('creatorcamera://oneclick?h=1.2.3.4&p=1&k=x&n=My%20PC'));
  assert.ok(!isComputerCode('https://example.com/creatorcamera://oneclick?'));
  assert.equal(computerName('creatorcamera://oneclick?h=1&n=My%20PC'), 'My PC');
  assert.equal(computerName('creatorcamera://oneclick?n=%E0%A4%A'), 'your computer');
});

test('a new clip for the shoot list of OneClick', () => {
  assert.equal(readShootList('null'), null);
  assert.equal(readShootList('[]'), null);
  const list = readShootList('{"project":{"id":"p","name":"Trip"},"shots":[{"id":"s","text":"What is it? / Tell","seconds":2},{"text":"no id"}]}');
  assert.equal(list.shots.length, 1);
  const made = JSON.parse(makeShot(list, list.shots[0], { uri: 'file:///a.mp4', name: 'x', kind: 'video', seconds: 5, width: 1080, height: 1920 }));
  assert.deepEqual(made.shot, { id: 's', project: 'p' });
  assert.equal(made.files[0].name, 'What is it Tell.mp4');
});

test('a recording that was made live goes to its place in OneClick', () => {
  const take = { id: 't', project: 'p', device: 'phone', after: 0, more: false };
  const made = JSON.parse(makeTake(take, 'Phone 10-15', { uri: 'file:///a.mp4', name: 'x', kind: 'video', seconds: 5, width: 1080, height: 1920 }));
  assert.equal(made.app, 'creatorcam');
  assert.deepEqual(made.take, take);
  assert.equal(made.files[0].name, 'Phone 10-15.mp4');
});
