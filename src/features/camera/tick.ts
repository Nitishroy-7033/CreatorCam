import { tick as nativeTick } from '../../../modules/camera-looks';

let last = 0;

/** A tiny click and buzz, like a dial notch. Quick drags would click too often, so at most one every 35 ms. */
export function stepTick() {
  const now = Date.now();
  if (now - last < 35) return;
  last = now;
  nativeTick();
}

/** Returns a function to call with a changing value: it clicks each time the value enters a new step. */
export function stepper(step: number) {
  let previous: number | null = null;
  return (value: number) => {
    const current = Math.round(value / step);
    if (previous !== null && current !== previous) stepTick();
    previous = current;
  };
}
