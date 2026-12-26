import { useEffect, useRef } from 'react';

import { catchVolumeKeys, watchVolumeKeys } from '../../../modules/camera-looks/index';

/** Calls `onPress` for the volume buttons while `on`. `held` is true for the repeats of a button kept down. */
export function useVolumeKeys(on: boolean, onPress: (up: boolean, held: boolean) => void) {
  const latest = useRef(onPress);
  latest.current = onPress;
  useEffect(() => {
    if (!on) return;
    try {
      const stop = watchVolumeKeys((up, held) => latest.current(up, held));
      catchVolumeKeys(true);
      return () => {
        catchVolumeKeys(false);
        stop();
      };
    } catch {
      return; // an app built before this existed
    }
  }, [on]);
}
