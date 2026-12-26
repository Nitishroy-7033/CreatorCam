import { StyleSheet, Text, View } from 'react-native';

import { useCameraSettings } from '../../settings/CameraSettings';

const ACCENT = '#FF9500';

/** True when Settings > Slider Style is Curve (the default). Every ruler in the app follows it. */
export function useCurveSliders() {
  return useCameraSettings().sliderStyle !== 'Flat';
}

export type DialMark = {
  key: string | number;
  /** Points from the centre needle along the ruler: negative is left. */
  x: number;
  major?: boolean;
  label?: string;
  /** A second, smaller line under the label, like "54mm". */
  sub?: string;
};

/**
 * The Curve look of a ruler: marks bent into an arc that slide under a fixed orange needle in the centre.
 * Whatever sits under the needle is the value. Only draws; the parent handles the drag.
 */
export function CurveDial({ width, marks, height = 62 }: { width: number; marks: DialMark[]; height?: number }) {
  const R = Math.max(1, width * 0.95);
  return (
    <View pointerEvents="none" style={[styles.box, { height }]}>
      {marks.map((m) => {
        if (Math.abs(m.x) > width / 2 + 4) return null;
        const angle = m.x / R;
        const x = width / 2 + R * Math.sin(angle);
        const y = R * (1 - Math.cos(angle));
        const fade = 1 - Math.min(1, Math.abs(m.x) / (width / 2)) * 0.7;
        return (
          <View key={m.key} style={{ opacity: fade }}>
            <View style={[styles.tick, m.major && styles.major, { left: x - 1, top: 6 + y, transform: [{ rotate: `${angle}rad` }] }]} />
            {m.label !== undefined && (
              <View style={[styles.labelSlot, { left: x - 30, top: 28 + y }]}>
                <Text style={styles.label}>{m.label}</Text>
                {m.sub && <Text style={styles.sub}>{m.sub}</Text>}
              </View>
            )}
          </View>
        );
      })}
      <View style={[styles.needle, { left: width / 2 - 1.5 }]} />
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 5 } as const;

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', overflow: 'hidden' },
  tick: { position: 'absolute', width: 2, height: 10, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.55)' },
  major: { height: 18, backgroundColor: '#FFF' },
  labelSlot: { position: 'absolute', width: 60, alignItems: 'center' },
  label: { color: '#EEE', fontSize: 11, fontWeight: '600', ...shadow },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 9, ...shadow },
  needle: { position: 'absolute', top: 2, width: 3, height: 26, borderRadius: 2, backgroundColor: ACCENT },
});
