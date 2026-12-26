import { useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Stroke } from './photoRecipe';

type Props = {
  strokes: Stroke[];
  width: number;
  height: number;
  /** When set, a finger draws with this pen. */
  pen: { color: string; size: number } | null;
  onStroke: (stroke: Stroke) => void;
};

const pathOf = (s: Stroke, w: number, h: number) => {
  let d = '';
  for (let i = 0; i + 1 < s.points.length; i += 2) d += `${i ? 'L' : 'M'}${(s.points[i] * w).toFixed(1)} ${(s.points[i + 1] * h).toFixed(1)} `;
  if (s.points.length === 2) d += `L${(s.points[0] * w + 0.1).toFixed(1)} ${(s.points[1] * h).toFixed(1)}`;
  return d;
};

/** The drawing on the photo. Lines are kept in 0-1 units and in a share of the short side, like PhotoEdit.kt draws them. */
export function DrawLayer({ strokes, width, height, pen, onStroke }: Props) {
  const [live, setLive] = useState<Stroke | null>(null);
  const now = useRef({ width, height, pen, onStroke, live: null as Stroke | null });
  Object.assign(now.current, { width, height, pen, onStroke });

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => now.current.pen !== null,
      onMoveShouldSetPanResponder: () => now.current.pen !== null,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = now.current;
        if (!n.pen) return;
        n.live = { ...n.pen, points: [e.nativeEvent.locationX / n.width, e.nativeEvent.locationY / n.height] };
        setLive(n.live);
      },
      onPanResponderMove: (e) => {
        const n = now.current;
        if (!n.live) return;
        n.live = { ...n.live, points: [...n.live.points, e.nativeEvent.locationX / n.width, e.nativeEvent.locationY / n.height] };
        setLive(n.live);
      },
      onPanResponderRelease: () => {
        const n = now.current;
        if (n.live) n.onStroke(n.live);
        n.live = null;
        setLive(null);
      },
    }),
  ).current;

  const short = Math.min(width, height);
  const all = live ? [...strokes, live] : strokes;
  return (
    <View {...pan.panHandlers} style={StyleSheet.absoluteFill} pointerEvents={pen ? 'auto' : 'none'}>
      <Svg width={width} height={height}>
        {all.map((s, i) => (
          <Path key={i} d={pathOf(s, width, height)} stroke={s.color} strokeWidth={s.size * short} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
      </Svg>
    </View>
  );
}
