// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exportSize, fitSettings, FULL_PHONE, modeWorks, proKeys, readPhone, sideOf, videoRates, videoSizes, wideOf } from '../src/features/settings/phoneFit.ts';

const SIZES = ['4K', '1440p', '1080p', '720p'];
const RATES = ['Auto', '10', '20', '35', '50', '80', '100'];
const best = {
  videoResolution: '4K', videoFps: 30, streamFps: 30, videoBitrate: '100', videoFormat: 'H.265', photoFormat: 'HEIC', startMode: 'Pro', lastMode: 'Dual Video', other: 1,
};
const weak = {
  ...FULL_PHONE, videoBack: [1080, 720], videoFront: [720], encode: [1080, 720], maxRate: 40, hevc: false, heic: false,
  dual: false, manualBack: false, manualFront: false, macro: false, flashFront: false,
};
const fit = (s, phone, fps = [30]) => fitSettings(s, phone, SIZES, fps, RATES);

test('a phone that can do everything keeps every choice', () => {
  assert.deepEqual(fit(best, FULL_PHONE), best);
});

test('a weaker phone gets the best choice it has', () => {
  assert.deepEqual(fit(best, weak), {
    videoResolution: '1080p', videoFps: 30, streamFps: 30, videoBitrate: '35', videoFormat: 'H.264', photoFormat: 'JPEG', startMode: 'Pro', lastMode: 'Photo', other: 1,
  });
});

test('a phone that stops at 1440p gets 1440p', () => {
  // The numbers of a real phone: its encoders stop at 2560x1440 and 60 Mbit/s, and its two cameras cannot run together.
  const middle = { ...FULL_PHONE, videoBack: [1440, 1080, 720], videoFront: [1440, 1080, 720], encode: [1440, 1080, 720], maxRate: 60, dual: false, flashFront: false };
  assert.deepEqual(videoSizes(SIZES, middle), ['1440p', '1080p', '720p']);
  assert.deepEqual(fit(best, middle), { ...best, videoResolution: '1440p', videoBitrate: '50', lastMode: 'Photo' });
  assert.equal(sideOf('4K'), 2160);
  assert.equal(sideOf('1440p'), 1440);
});

test('a start mode that does not work becomes Photo', () => {
  for (const name of ['Macro', 'Light Trails', 'Dual Video']) {
    assert.equal(fit({ ...best, startMode: name }, weak).startMode, 'Photo');
    assert.equal(fit({ ...best, startMode: name }, FULL_PHONE).startMode, name);
  }
});

test('a small choice that works is not made bigger', () => {
  assert.equal(fit({ ...best, videoResolution: '720p' }, weak).videoResolution, '720p');
  assert.equal(fit({ ...best, videoResolution: '720p' }, { ...weak, videoBack: [1080], videoFront: [1080] }).videoResolution, '1080p');
  assert.equal(fit({ ...best, videoBitrate: '20' }, weak).videoBitrate, '20');
  assert.equal(fit({ ...best, videoBitrate: 'Auto' }, weak).videoBitrate, 'Auto');
});

test('a speed the phone does not have becomes 30', () => {
  const slow = fit({ ...best, videoFps: 24, streamFps: 25 }, weak, [30, 25]);
  assert.equal(slow.videoFps, 30);
  assert.equal(slow.streamFps, 25);
});

test('each camera offers only its own sizes', () => {
  assert.deepEqual(videoSizes(SIZES, weak), ['1080p', '720p']);
  assert.deepEqual(videoSizes(SIZES, weak, false), ['1080p', '720p']);
  assert.deepEqual(videoSizes(SIZES, weak, true), ['720p']);
  assert.deepEqual(videoSizes(SIZES, { ...weak, videoFront: [480] }, true), ['720p']); // never empty
});

test('only bitrates that an encoder takes are offered', () => {
  assert.deepEqual(videoRates(RATES, weak), ['Auto', '10', '20', '35']);
  assert.deepEqual(videoRates(RATES, FULL_PHONE), RATES);
  // A phone that takes very little offers Auto only, and a high choice becomes Auto.
  assert.deepEqual(videoRates(RATES, { ...weak, maxRate: 8 }), ['Auto']);
  assert.equal(fit(best, { ...weak, maxRate: 8 }).videoBitrate, 'Auto');
});

test('only modes that work are offered', () => {
  for (const name of ['Dual Video', 'Light Trails', 'Macro']) {
    assert.equal(modeWorks(name, weak), false);
    assert.equal(modeWorks(name, FULL_PHONE), true);
  }
  for (const name of ['Photo', 'Video', 'Pro', 'Panorama', 'Not a mode']) assert.equal(modeWorks(name, weak), true);
  assert.equal(modeWorks('Dual Video', { ...FULL_PHONE, front: false }), false);
  assert.equal(modeWorks('Dual Video', { ...FULL_PHONE, back: false }), false);
  // Light Trails uses the back camera, so the front camera does not decide.
  assert.equal(modeWorks('Light Trails', { ...FULL_PHONE, manualFront: false }), true);
});

test('Pro keeps brightness and white on a camera without manual control', () => {
  assert.deepEqual(proKeys(['ISO', 'S', 'EV', 'WB'], false), ['EV', 'WB']);
  assert.deepEqual(proKeys(['ISO', 'S', 'EV', 'WB'], true), ['ISO', 'S', 'EV', 'WB']);
});

test('an answer the phone did not give, or gave wrongly, shows the feature', () => {
  assert.deepEqual(readPhone(undefined), FULL_PHONE);
  assert.deepEqual(readPhone({ hevc: 'no', videoBack: [], encode: ['4K'], maxRate: 0, dual: false, more: 1 }), { ...FULL_PHONE, dual: false });
  assert.deepEqual(readPhone(weak), weak);
});

test('the ultra-wide lens is used only with an answer that makes sense', () => {
  assert.equal(wideOf(0.6), 0.6);
  assert.equal(wideOf(0.5999), 0.6);
  // The two ends: 0.3 is the widest lens that counts, and from 0.95 on it is the main lens.
  assert.equal(wideOf(0.3), 0.3);
  assert.equal(wideOf(0.94), 0.94);
  assert.equal(wideOf(0.95), 1);
  for (const bad of [1, 0.97, 0.1, 0, -1, NaN, undefined, '0.6']) assert.equal(wideOf(bad), 1);
});

test('a ready-made export choice gets the largest size that the phone can pack', () => {
  const middle = { ...FULL_PHONE, encode: [1440, 1080, 720] };
  assert.equal(exportSize(2160, FULL_PHONE), 2160);
  assert.equal(exportSize(1440, FULL_PHONE), 1440);
  // "Best quality" asks for 4K. On a phone that stops at 1440p it is 1440p, and 1080p where that is the most.
  assert.equal(exportSize(2160, middle), 1440);
  assert.equal(exportSize(2160, weak), 1080);
  assert.equal(exportSize(1080, middle), 1080);
  assert.equal(exportSize(720, middle), 720);
  // No size at or below the wanted one: the smallest that works.
  assert.equal(exportSize(720, { ...FULL_PHONE, encode: [2160, 1080] }), 1080);
  assert.equal(exportSize(2160, { ...FULL_PHONE, encode: [720] }), 720);
});
