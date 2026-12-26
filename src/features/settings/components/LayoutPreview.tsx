import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Scene } from './Previews';

const PHONE_W = 58;
const PHONE_H = 120;
const BORDER = 2;
const INNER_W = PHONE_W - BORDER * 2;
const INNER_H = PHONE_H - BORDER * 2;
const TOP = 12; // the top row of buttons
const CONTROLS = 30; // zoom, modes and shutter

/**
 * A small phone showing a camera layout. Classic: a 4:3 picture centred between the top row and the controls,
 * with black above and below. Full View: the picture from the very top down to the controls, buttons on it.
 */
export function LayoutPreview({ full, corners }: { full: boolean; corners: [number, number, number, number] }) {
  const { width } = useWindowDimensions();
  const free = INNER_H - TOP - CONTROLS;
  const pictureH = full ? INNER_H - CONTROLS : INNER_W * (4 / 3);
  const pictureTop = full ? 0 : TOP + (free - pictureH) / 2;
  // The camera rounds each corner by value × 0.4 points on a picture as wide as the screen; shrink that to this phone.
  const [tl, tr, bl, br] = corners.map((v) => v * 0.4 * (INNER_W / width));
  const round = { borderTopLeftRadius: tl, borderTopRightRadius: tr, borderBottomLeftRadius: bl, borderBottomRightRadius: br };
  return (
    <View style={styles.phone}>
      <View style={[styles.picture, round, { top: pictureTop, height: pictureH }]}>
        <Scene />
      </View>
      {/* Top row: three buttons, floating on the picture in Full View */}
      <View style={[styles.topRow, { height: TOP }]}>
        <View style={styles.dot} />
        <View style={styles.dot} />
        <View style={styles.dot} />
      </View>
      {/* Controls: always on black */}
      <View style={[styles.controls, { height: CONTROLS }]}>
        <View style={styles.modeLine} />
        <View style={styles.shutter} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  phone: {
    width: PHONE_W,
    height: PHONE_H,
    borderRadius: 10,
    borderWidth: BORDER,
    borderColor: '#555',
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  picture: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, paddingTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.85)' },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 4 },
  modeLine: { width: 22, height: 2, borderRadius: 1, backgroundColor: '#FF9500' },
  shutter: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5, borderColor: '#FFF' },
});
