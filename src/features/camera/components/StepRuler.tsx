// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import { ACCENT, BUTTON_BG, textShadow } from '../constants';
import { stepTick } from '../tick';
import { CurveDial, useCurveSliders } from './CurveDial';

/** Curve style: points between two steps on the dial. */
const STEP_PX = 26;

/**
 * A ruler for a list of fixed steps (ISO, shutter, EV, white balance), the same look as the blur ruler.
 * Drag anywhere on it: the value follows the finger one step at a time. "Auto" sits beside it as a button.
 */
export function StepRuler({
  name,
  steps,
  value,
  auto,
  label = (v) => v,
  onChange,
}: {
  name: string;
  /** The values in order, without the automatic one. */
  steps: string[];
  value: string;
  /** The value the Auto button picks ("Auto", or "0.0" for EV). */
  auto: string;
  label?: (v: string) => string;
  onChange: (v: string) => void;
}) {
  const curve = useCurveSliders();
  const curveRef = useRef(curve);
  curveRef.current = curve;
  const [shownWidth, setShownWidth] = useState(1);
  const width = useRef(1);
  const start = useRef(0);
  const latest = useRef({ steps, value, onChange });
  latest.current = { steps, value, onChange };
  const index = steps.indexOf(value);
  const isAuto = value === auto && index < 0;

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the drag: otherwise the mode swipe behind takes it over and changes the mode.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { steps: all, value: now } = latest.current;
        const at = all.indexOf(now);
        // From Auto, the first touch picks the step under the finger (Curve: the one under the needle).
        start.current = at >= 0 ? at : curveRef.current ? Math.floor(all.length / 2) : Math.round((e.nativeEvent.locationX / width.current) * (all.length - 1));
        if (at < 0) pick(start.current);
      },
      onPanResponderMove: (_, g) => {
        const all = latest.current.steps;
        // A step every so many points, so short lists do not jump and long lists still fit one swipe.
        // Curve: the scale moves under the fixed needle, so dragging left brings later steps to the centre.
        if (curveRef.current) {
          pick(Math.round(start.current - g.dx / STEP_PX));
          return;
        }
        const stepWidth = width.current / Math.max(1, all.length - 1);
        pick(Math.round(start.current + g.dx / stepWidth));
      },
    }),
  ).current;

  function pick(i: number) {
    const { steps: all, value: now, onChange: change } = latest.current;
    const next = all[Math.max(0, Math.min(all.length - 1, i))];
    if (next === now) return;
    latest.current.value = next;
    stepTick();
    change(next);
  }

  return (
    <View style={styles.wrap}>
      <Text style={[styles.value, isAuto && styles.valueAuto]}>{isAuto ? 'Auto' : label(value)}</Text>
      <View style={styles.row}>
        <Pressable
          onPress={() => onChange(auto)}
          hitSlop={8}
          style={[styles.auto, value === auto && styles.autoOn]}
          accessibilityRole="button"
          accessibilityLabel={`${name} automatic`}
        >
          <Text style={[styles.autoText, value === auto && styles.autoTextOn]}>Auto</Text>
        </Pressable>
        <View
          style={[styles.ruler, curve && styles.rulerCurve]}
          onLayout={(e) => {
            width.current = e.nativeEvent.layout.width;
            setShownWidth(e.nativeEvent.layout.width);
          }}
          {...pan.panHandlers}
          accessibilityRole="adjustable"
          accessibilityLabel={name}
          accessibilityValue={{ text: isAuto ? 'Auto' : label(value) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => pick((index < 0 ? 0 : index) + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        >
          {curve ? (
            <CurveDial
              width={shownWidth}
              height={52}
              marks={steps.map((s, i) => {
                const major = i === 0 || i === steps.length - 1 || i % 2 === 0;
                return { key: s, x: (i - (index < 0 ? Math.floor(steps.length / 2) : index)) * STEP_PX, major, label: major ? label(s) : undefined };
              })}
            />
          ) : (
          <>
          {steps.map((s, i) => (
            <View key={s} style={[styles.tick, (i === 0 || i === steps.length - 1 || i % 2 === 0) && styles.tickBig, !isAuto && i <= index && styles.tickFilled]} />
          ))}
          {!isAuto && <View pointerEvents="none" style={[styles.needle, { left: `${(index / Math.max(1, steps.length - 1)) * 100}%` }]} />}
          </>
          )}
        </View>
      </View>
      <View style={styles.labels}>
        <Text style={styles.end}>{curve ? '' : label(steps[0])}</Text>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.end}>{curve ? '' : label(steps[steps.length - 1])}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', paddingHorizontal: 16, alignItems: 'center', gap: 4 },
  value: { color: ACCENT, fontSize: 22, fontWeight: '700', ...textShadow },
  valueAuto: { color: '#FFF' },
  row: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 14 },
  auto: { height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center', backgroundColor: BUTTON_BG },
  autoOn: { backgroundColor: ACCENT },
  autoText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  autoTextOn: { color: '#000' },
  ruler: { flex: 1, height: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rulerCurve: { height: 52, alignItems: 'stretch' },
  tick: { width: 2, height: 12, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.55)' },
  tickBig: { height: 20 },
  tickFilled: { backgroundColor: '#FFF' },
  needle: { position: 'absolute', width: 3, height: 32, marginLeft: -1.5, borderRadius: 1.5, backgroundColor: ACCENT },
  labels: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 58 },
  end: { color: 'rgba(255,255,255,0.7)', fontSize: 11, ...textShadow },
  name: { color: '#FFF', fontSize: 13, fontWeight: '600', ...textShadow },
});
