import { useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import type { Crop } from './photoRecipe';

type Props = {
  crop: Crop;
  /** Size on screen of the whole (uncropped) picture. */
  width: number;
  height: number;
  /** Width over height the box must keep, or null for any shape. In 0-1 units: (w * width) / (h * height). */
  shape: number | null;
  onChange: (crop: Crop) => void;
  onDone: () => void;
};

const SMALLEST = 0.08;
type Grip = 'move' | 'tl' | 'tr' | 'bl' | 'br';

/** The crop box over the picture: drag inside to move it, drag a corner to size it. The rest of the picture is darker. */
export function CropBox({ crop, width, height, shape, onChange, onDone }: Props) {
  const now = useRef({ crop, width, height, shape, onChange, onDone, start: crop });
  Object.assign(now.current, { crop, width, height, shape, onChange, onDone });

  const make = (grip: Grip) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => (now.current.start = now.current.crop),
      onPanResponderMove: (_, g) => {
        const n = now.current;
        const [x, y, w, h] = n.start;
        const dx = g.dx / n.width;
        const dy = g.dy / n.height;
        if (grip === 'move') {
          n.onChange([Math.max(0, Math.min(1 - w, x + dx)), Math.max(0, Math.min(1 - h, y + dy)), w, h]);
          return;
        }
        const left = grip === 'tl' || grip === 'bl';
        const top = grip === 'tl' || grip === 'tr';
        // The corner across stays where it is.
        const ax = left ? x + w : x;
        const ay = top ? y + h : y;
        let nw = Math.max(SMALLEST, left ? w - dx : w + dx);
        let nh = Math.max(SMALLEST, top ? h - dy : h + dy);
        nw = Math.min(nw, left ? ax : 1 - ax);
        nh = Math.min(nh, top ? ay : 1 - ay);
        if (n.shape !== null) {
          const k = n.height / n.width; // 0-1 units to the same screen size
          // Keep the shape: follow the side that moved most, then shrink both to fit.
          if (nw / (nh * k) > n.shape) nh = nw / (n.shape * k);
          else nw = nh * n.shape * k;
          const room = Math.min((left ? ax : 1 - ax) / nw, (top ? ay : 1 - ay) / nh, 1);
          nw *= room;
          nh *= room;
        }
        n.onChange([left ? ax - nw : ax, top ? ay - nh : ay, nw, nh]);
      },
      onPanResponderRelease: () => now.current.onDone(),
      onPanResponderTerminate: () => now.current.onDone(),
    });
  const grips = useRef({ move: make('move'), tl: make('tl'), tr: make('tr'), bl: make('bl'), br: make('br') }).current;

  const [x, y, w, h] = crop;
  const box = { left: x * width, top: y * height, width: w * width, height: h * height };
  return (
    <View style={[StyleSheet.absoluteFill]} pointerEvents="box-none">
      {/* The dark parts around the box. */}
      <View pointerEvents="none" style={[styles.dark, { left: 0, top: 0, right: 0, height: box.top }]} />
      <View pointerEvents="none" style={[styles.dark, { left: 0, top: box.top + box.height, right: 0, bottom: 0 }]} />
      <View pointerEvents="none" style={[styles.dark, { left: 0, top: box.top, width: box.left, height: box.height }]} />
      <View pointerEvents="none" style={[styles.dark, { left: box.left + box.width, top: box.top, right: 0, height: box.height }]} />
      <View {...grips.move.panHandlers} style={[styles.box, box]} accessibilityLabel="Crop box">
        {/* Lines in thirds. */}
        <View pointerEvents="none" style={[styles.line, { left: '33.3%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
        <View pointerEvents="none" style={[styles.line, { left: '66.6%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
        <View pointerEvents="none" style={[styles.line, { top: '33.3%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
        <View pointerEvents="none" style={[styles.line, { top: '66.6%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
        {(['tl', 'tr', 'bl', 'br'] as const).map((g) => (
          <View
            key={g}
            {...grips[g].panHandlers}
            hitSlop={14}
            style={[styles.corner, g[0] === 't' ? { top: -4, borderTopWidth: 4 } : { bottom: -4, borderBottomWidth: 4 }, g[1] === 'l' ? { left: -4, borderLeftWidth: 4 } : { right: -4, borderRightWidth: 4 }]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dark: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  box: { position: 'absolute', borderWidth: 1.5, borderColor: '#fff' },
  line: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.55)' },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: '#fff' },
});
