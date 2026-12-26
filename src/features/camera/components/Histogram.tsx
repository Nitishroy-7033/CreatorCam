import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// The counts arrive about 8 times a second. They go straight to this chart, so the camera screen does not re-render.
let latest: number[] | null = null;
const listeners = new Set<(bins: number[]) => void>();

/** Called with each new set of 64 counts from the camera. */
export function pushHistogram(bins: number[]) {
  latest = bins;
  listeners.forEach((l) => l(bins));
}

const W = 128;
const H = 56;

/** How bright the picture is: dark on the left, bright on the right. A tall wall at the right edge means lost highlights. */
export function Histogram({ top, right }: { top: number; right: number }) {
  const [bins, setBins] = useState(latest);
  useEffect(() => {
    listeners.add(setBins);
    return () => {
      listeners.delete(setBins);
    };
  }, []);

  let d = '';
  if (bins?.length) {
    // The square root keeps small counts visible next to one huge peak.
    const most = Math.sqrt(Math.max(...bins, 1));
    const step = W / (bins.length - 1);
    d = `M0 ${H}` + bins.map((n, i) => ` L${(i * step).toFixed(1)} ${(H - (Math.sqrt(n) / most) * (H - 2)).toFixed(1)}`).join('') + ` L${W} ${H} Z`;
  }
  const clipped = !!bins && bins[bins.length - 1] > bins.reduce((a, b) => a + b, 0) * 0.02;

  return (
    <View pointerEvents="none" style={[styles.box, { top, right }]} accessibilityLabel="Histogram">
      <Svg width={W} height={H}>
        {[0.25, 0.5, 0.75].map((f) => (
          <Path key={f} d={`M${W * f} 0 V${H}`} stroke="rgba(255,255,255,0.15)" strokeWidth={1} />
        ))}
        {!!d && <Path d={d} fill="rgba(255,255,255,0.75)" />}
        {clipped && <Path d={`M${W - 1.5} 0 V${H}`} stroke="#FF3B30" strokeWidth={3} />}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', padding: 6, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.5)' },
});
