// SPDX-License-Identifier: MIT
import { StyleSheet, View } from 'react-native';

import { type DualChoice, placeDual } from './dualLayout';

const W = 54;
const H = 96;
const FRONT = '#F5A524';
const BACK = '#4A90E2';

/** A small drawing of a Dual Video layout: blue is the back camera, orange the front one. */
export function DualPreview({ choice }: { choice: DualChoice }) {
  const { box, back, boxFront } = placeDual(choice);
  const draw = (a: number[], color: string) => {
    const w = a[2] * W;
    const h = a[3] * H;
    return { position: 'absolute' as const, left: a[0] * W - w / 2, top: a[1] * H - h / 2, width: w, height: h, borderRadius: (a[4] * Math.min(w, h)) / 2, backgroundColor: color };
  };
  return (
    <View style={styles.frame}>
      <View style={draw(back, boxFront ? BACK : FRONT)} />
      <View style={[draw(box, boxFront ? FRONT : BACK), styles.edge]} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: W, height: H, borderRadius: 6, backgroundColor: '#000', overflow: 'hidden' },
  edge: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' },
});
