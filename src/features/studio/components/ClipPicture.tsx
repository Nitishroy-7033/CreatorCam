import { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';

import { editFrames } from '../../../../modules/camera-looks/index';
import type { StudioClip } from '../model/project';

/** The address of the first picture of a clip, or null while there is none. */
export function useClipPicture(clip: Pick<StudioClip, 'uri' | 'kind' | 'start'> | undefined): string | null {
  const [picture, setPicture] = useState<string | null>(null);
  const { uri, kind, start } = clip ?? {};
  useEffect(() => {
    if (!uri) return setPicture(null);
    if (kind === 'photo') return setPicture(uri);
    let here = true;
    editFrames(uri).then(
      (f) => here && setPicture(f.pictures[Math.min(f.pictures.length - 1, Math.floor((start ?? 0) / f.step))] || null),
      () => here && setPicture(null),
    );
    return () => {
      here = false;
    };
  }, [uri, kind, start]);
  return picture;
}

export function ClipPicture({ clip }: { clip: StudioClip }) {
  const picture = useClipPicture(clip);
  return picture ? <Image source={{ uri: picture }} resizeMethod="resize" style={StyleSheet.absoluteFill} /> : null;
}
