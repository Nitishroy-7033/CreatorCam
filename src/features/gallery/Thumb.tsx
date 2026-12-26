import { CircleCheck, Heart, Play } from 'lucide-react-native';
import { memo, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { galleryThumb } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { formatLength, type GalleryItem } from './useGallery';

// Kept while the app runs, so scrolling back does not ask the phone again.
const made = new Map<string, string>();

export function useThumb(item: Pick<GalleryItem, 'uri' | 'changed'> | undefined): string | null {
  const key = item ? `${item.uri}@${item.changed}` : '';
  const [uri, setUri] = useState(() => made.get(key) ?? null);
  useEffect(() => {
    if (!item) return setUri(null);
    const known = made.get(key);
    if (known) return setUri(known);
    let here = true;
    galleryThumb(item.uri, item.changed).then(
      (t) => {
        made.set(key, t);
        if (here) setUri(t);
      },
      () => here && setUri(null),
    );
    return () => {
      here = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return uri;
}

type Props = {
  item: GalleryItem;
  size: number;
  favourite: boolean;
  selecting: boolean;
  selected: boolean;
  onPress: (item: GalleryItem) => void;
  onLongPress: (item: GalleryItem) => void;
};

/** One square of the grid. Videos show their length; favourites a heart. */
export const Thumb = memo(function Thumb({ item, size, favourite, selecting, selected, onPress, onLongPress }: Props) {
  const picture = useThumb(item);
  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onLongPress(item)}
      delayLongPress={300}
      accessibilityRole="imagebutton"
      accessibilityLabel={`${item.type === 'video' ? 'Video' : 'Photo'}, ${new Date(item.takenAt).toLocaleString()}`}
      accessibilityState={{ selected }}
      style={{ width: size, height: size }}
    >
      <View style={[styles.box, selected && styles.chosenBox]}>
        {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} fadeDuration={120} /> : null}
        {item.type === 'video' && (
          <View style={styles.length}>
            <AnimatedIcon icon={Play} size={10} color="#fff" />
            <Text style={styles.lengthText}>{formatLength(item.seconds)}</Text>
          </View>
        )}
        {favourite && (
          <View style={styles.heart}>
            <AnimatedIcon icon={Heart} size={13} color="#fff" />
          </View>
        )}
        {selecting && (
          <View style={[styles.tick, selected ? styles.tickOn : styles.tickOff]}>
            {selected && <AnimatedIcon icon={CircleCheck} size={20} color="#fff" />}
          </View>
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  box: { flex: 1, margin: 1, backgroundColor: '#1A1A1D', overflow: 'hidden' },
  chosenBox: { margin: 6, borderRadius: 10 },
  length: { position: 'absolute', right: 5, bottom: 4, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 8, paddingHorizontal: 5, paddingVertical: 1 },
  lengthText: { color: '#fff', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  heart: { position: 'absolute', left: 5, bottom: 5 },
  tick: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: '#1A82EC' },
  tickOff: { borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', backgroundColor: 'rgba(0,0,0,0.2)' },
});
