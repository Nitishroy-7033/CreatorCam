import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';

import type { PhotoSize } from '../camera/data/photoSizes';
import type { Shot } from './CameraSettings';

/**
 * Data that lives only while the app is open: shots taken and the photo sizes the lens supports.
 * Kept apart from the saved settings so a new photo does not re-render every settings reader,
 * and a settings change does not re-render the gallery.
 */
type Shots = {
  /** Shots taken in this session, newest first. */
  shots: Shot[];
  addShot: (shot: Shot) => void;
  removeShot: (uri: string) => void;
};

type Sizes = {
  /** Photo sizes the current lens and aspect ratio support. Filled in by the camera. */
  photoSizes: PhotoSize[];
  setPhotoSizes: (sizes: PhotoSize[]) => void;
};

const ShotsCtx = createContext<Shots | null>(null);
const SizesCtx = createContext<Sizes | null>(null);

export function CameraSessionProvider({ children }: { children: ReactNode }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [photoSizes, setPhotoSizes] = useState<PhotoSize[]>([]);

  const shotsValue = useMemo<Shots>(
    () => ({
      shots,
      addShot: (shot) => setShots((list) => [shot, ...list]),
      removeShot: (uri) => setShots((list) => list.filter((s) => s.uri !== uri)),
    }),
    [shots],
  );
  const sizesValue = useMemo<Sizes>(() => ({ photoSizes, setPhotoSizes }), [photoSizes]);

  return (
    <ShotsCtx.Provider value={shotsValue}>
      <SizesCtx.Provider value={sizesValue}>{children}</SizesCtx.Provider>
    </ShotsCtx.Provider>
  );
}

export function useShots() {
  const v = useContext(ShotsCtx);
  if (!v) throw new Error('useShots must be used inside CameraSessionProvider');
  return v;
}

export function usePhotoSizes() {
  const v = useContext(SizesCtx);
  if (!v) throw new Error('usePhotoSizes must be used inside CameraSessionProvider');
  return v;
}
