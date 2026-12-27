import { ChevronsLeftRight } from 'lucide-react-native';
import { useRef } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';

const HANDLE = 40;
/** The line never reaches the very edge, so both sides always show and the handle stays easy to catch. */
const EDGE = 0.08;

/**
 * The before / after line over the picture. Left of it the camera shows as it comes, right of it with the look.
 * `value` is the line's place as a share of the width. The native views draw the two sides; this is only the line.
 */
export function CompareLine({ value, onChange, width, top, height }: { value: number; onChange: (share: number) => void; width: number; top: number; height: number }) {
  const start = useRef(value);
  const now = useRef(value);
  now.current = value;
  const live = useRef({ onChange, width });
  live.current = { onChange, width };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the drag: otherwise the mode swipe behind takes it over and changes the mode.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = now.current;
      },
      onPanResponderMove: (_, g) => {
        const next = Math.min(1 - EDGE, Math.max(EDGE, start.current + g.dx / live.current.width));
        live.current.onChange(Math.round(next * 200) / 200);
      },
    }),
  ).current;

  const x = value * width;
  return (
    <View pointerEvents="box-none" style={[styles.area, { top, height }]}>
      <View pointerEvents="none" style={[styles.line, { left: x - 1 }]} />
      <Text pointerEvents="none" style={[styles.label, { right: width - x + 10 }]}>Before</Text>
      <Text pointerEvents="none" style={[styles.label, { left: x + 10 }]}>After</Text>
      <View
        {...pan.panHandlers}
        hitSlop={14}
        style={[styles.handle, { left: x - HANDLE / 2, top: height * 0.45 - HANDLE / 2 }]}
        accessibilityRole="adjustable"
        accessibilityLabel="Before and after line"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      >
        <AnimatedIcon icon={ChevronsLeftRight} size={22} color="#000" motion="pop" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  line: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: '#FFF', shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 3, elevation: 2 },
  label: { position: 'absolute', top: 12, color: '#FFF', fontSize: 12, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 5 },
  handle: { position: 'absolute', width: HANDLE, height: HANDLE, borderRadius: HANDLE / 2, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center', elevation: 3 },
});
