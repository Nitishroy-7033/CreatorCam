import { useEffect, useMemo, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { watchTilt } from '../../../../modules/camera-looks/index';

const GREEN = '#4CD964';
const STRAIGHT = 1; // degrees that still count as straight
const LEAVE = 1.5; // a little more before it turns white again, so it does not flicker

/** A line across the middle that stays level with the ground. Green when the phone is straight. */
export function LevelLine() {
  const turn = useMemo(() => new Animated.Value(0), []);
  // Which way the phone is held: 0 upright, 90 or -90 on its side. Null while it lies flat.
  const [side, setSide] = useState<number | null>(null);
  const [straight, setStraight] = useState(false);

  useEffect(
    () =>
      watchTilt((degrees) => {
        if (degrees === null) {
          setSide(null);
          return;
        }
        const nearest = Math.round(degrees / 90) * 90;
        const off = Math.abs(degrees - nearest);
        turn.setValue(-degrees);
        setSide(nearest);
        setStraight((was) => off <= (was ? LEAVE : STRAIGHT));
      }),
    [turn],
  );

  if (side === null) return null;
  const color = straight ? GREEN : '#FFF';
  const rotate = turn.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
      {/* The two short marks show where the line should end up. */}
      <View style={[styles.marks, { transform: [{ rotate: `${-side}deg` }] }]}>
        <View style={[styles.mark, { backgroundColor: color }]} />
        <View style={[styles.mark, { backgroundColor: color }]} />
      </View>
      <Animated.View style={[styles.line, { backgroundColor: color, transform: [{ rotate }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  marks: { position: 'absolute', width: 176, flexDirection: 'row', justifyContent: 'space-between' },
  mark: { width: 20, height: 2, borderRadius: 1, opacity: 0.8 },
  line: { position: 'absolute', width: 120, height: 2, borderRadius: 1 },
});
