// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchPhotoSize, photoSizesFor } from '../src/features/camera/data/photoSizes.ts';

const labels = (raw) => photoSizesFor(raw, '4:3').map((s) => s.label);

test('the full megapixels of any sensor are shown', () => {
  const full = {
    '6528x4896': '32MP', '6320x4744': '30MP', '8000x6000': '48MP', '8160x6120': '50MP', '8192x6144': '50MP',
    '9248x6936': '64MP', '9280x6960': '65MP', '12000x9000': '108MP', '16320x12240': '200MP',
  };
  for (const [size, label] of Object.entries(full)) {
    const sizes = photoSizesFor(['640x480', '4000x3000', size], '4:3');
    assert.deepEqual(sizes[0], { label, size });
    assert.equal(matchPhotoSize(sizes, 'Max').label, label); // and it is the size of a new install
  }
});

test('a phone without a full size shows its normal sizes', () => {
  assert.deepEqual(labels(['4096x3072', '4032x3024', '3264x2448', '4096x2304']), ['13MP', '12MP', '8MP']);
});

test('the list of a phone that states 50MP', () => {
  assert.deepEqual(labels(['4096x3072', '4032x3024', '3264x2448', '2560x1920', '8192x6144']), ['50MP', '13MP', '12MP', '8MP']);
});
