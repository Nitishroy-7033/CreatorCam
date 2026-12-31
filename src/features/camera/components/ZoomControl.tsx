import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { stepper } from '../tick';
import type { ZoomStore } from './zoomStore';
import { CurveDial, useCurveSliders } from './CurveDial';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 10;
const LENSES = [1, 2, 3, 5, 10];
const BASE_MM = 27; // focal length shown for 1x, like phone camera apps
const ACCENT = '#FF9500'; // same orange as the rest of the camera
const BUTTON_BG = 'rgba(40,40,42,0.55)';

// The ruler uses a log scale, so 1x-2x gets as much room as 5x-10x. That is how lenses feel.
// It starts at `min`: 1x, or less on a phone with an ultra-wide lens, where the ruler is that much longer.
const RULER_WIDTH = 640;
const LOG_MAX = Math.log(MAX_ZOOM);
const toPos = (level: number, min = MIN_ZOOM) => (Math.log(level / min) / LOG_MAX) * RULER_WIDTH;
const fromPos = (pos: number, min = MIN_ZOOM) => min * Math.exp((Math.min(Math.max(pos, 0), toPos(MAX_ZOOM, min)) / RULER_WIDTH) * LOG_MAX);
const round1 = (level: number) => Math.round(level * 10) / 10;
export const clampZoom = (level: number, max = MAX_ZOOM, min = MIN_ZOOM) => Math.min(max, Math.max(min, level));

/** Fine ticks near 1x, wider steps at high zoom. Below 1x: the widest point of the lens, then every 0.1. */
function buildTicks(max: number, min: number) {
  const ticks: number[] = [];
  if (min < 1) {
    ticks.push(min);
    for (let l = Math.floor(min * 10 + 1.001) / 10; l < 0.999; l += 0.1) ticks.push(Math.round(l * 100) / 100);
  }
  for (let l = 1; l <= max + 0.001; l += l < 2 ? 0.1 : l < 5 ? 0.25 : 0.5) ticks.push(Math.round(l * 100) / 100);
  return ticks;
}

export function formatZoom(level: number) {
  const r = round1(level);
  return `${Number.isInteger(r) ? r : r.toFixed(1)}×`;
}

/**
 * The zoom level for drawing, updated at most once per screen frame. A drag or pinch sends
 * many moves per frame; the lens follows each one natively, but redrawing the ruler for each
 * of them is what made zooming lag, most of all while recording.
 */
function useFrameValue(zoom: ZoomStore) {
  const [value, setValue] = useState(zoom.get);
  useEffect(() => {
    let frame: number | null = null;
    const unsubscribe = zoom.subscribe(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        setValue(zoom.get());
      });
    });
    setValue(zoom.get());
    return () => {
      unsubscribe();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [zoom]);
  return value;
}

type Props = {
  zoom: ZoomStore;
  /** Strongest zoom of the camera in use; the front one usually has less. */
  max: number;
  /** Widest zoom of the camera in use: 1, or less with an ultra-wide lens, such as 0.6. */
  min: number;
  /** Expanded shows the ruler and lens circles; the parent hides the mode strip meanwhile. */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export function ZoomControl({ zoom, max, min, expanded, onExpandedChange }: Props) {
  const ticks = useMemo(() => buildTicks(max, min), [max, min]);
  const curve = useCurveSliders();
  const value = useFrameValue(zoom);
  // The ultra-wide lens gets its own button, in front of 1x.
  const lenses = useMemo(() => [...(min < 1 ? [min] : []), ...LENSES.filter((l) => l <= max)], [min, max]);
  const maxRef = useRef(max);
  maxRef.current = max;
  const minRef = useRef(min);
  minRef.current = min;
  const [width, setWidth] = useState(0);
  const [idleKey, setIdleKey] = useState(0);
  const offset = useRef(new Animated.Value(-toPos(value, min))).current;
  const reveal = useRef(new Animated.Value(1)).current;
  const dragging = useRef(false);
  const startPos = useRef(0);
  const onExpandedRef = useRef(onExpandedChange);
  onExpandedRef.current = onExpandedChange;

  // Slide the ruler under the fixed centre line. While dragging it follows the finger exactly.
  useEffect(() => {
    if (dragging.current) offset.setValue(-toPos(value, min));
    else Animated.spring(offset, { toValue: -toPos(value, min), useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }, [value, min, offset]);

  // Fade and lift in whenever we switch between the pill and the ruler.
  useEffect(() => {
    reveal.setValue(0);
    Animated.timing(reveal, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [expanded, reveal]);

  // Fold back to the small pill 2.5 s after the last zoom change or touch.
  useEffect(() => {
    if (!expanded || dragging.current) return;
    const t = setTimeout(() => onExpandedRef.current(false), 2500);
    return () => clearTimeout(t);
  }, [expanded, value, idleKey]);

  const dragTick = useMemo(() => stepper(0.1), []); // a click every 0.1x while dragging
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        dragging.current = true;
        startPos.current = toPos(zoom.get(), minRef.current);
        onExpandedRef.current(true);
      },
      onPanResponderMove: (_, g) => {
        const level = Math.round(clampZoom(fromPos(startPos.current - g.dx * 1.2, minRef.current), maxRef.current, minRef.current) * 100) / 100; // fine steps = smooth
        zoom.set(level, true);
        dragTick(level);
      },
      onPanResponderRelease: () => {
        dragging.current = false;
        setIdleKey((k) => k + 1);
      },
      onPanResponderTerminate: () => {
        dragging.current = false;
        setIdleKey((k) => k + 1);
      },
    }),
  ).current;

  function pick(level: number) {
    zoom.set(level);
    if (!expanded) onExpandedChange(true);
    setIdleKey((k) => k + 1);
  }

  const lift = reveal.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  // The small pill: the ultra-wide lens where there is one, then 1x and 2x. The lit one shows the zoom of this moment.
  const chips = min < 1 ? [min, 1, 2] : [1, 2];
  const collapsedOn = (min < 1 && value >= 0.95 ? 1 : 0) + (value < 2 ? 0 : 1);

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...pan.panHandlers}>
      {/* The keys keep the two apart. Without them the pill kept part of the ruler's lift and sat too low. */}
      {expanded ? (
        <Animated.View key="ruler" style={[styles.expanded, { opacity: reveal, transform: [{ translateY: lift }] }]}>
          <Text style={styles.value}>{formatZoom(value)}</Text>
          {curve ? (
            // Curve style: the ticks bend into an arc and slide under the fixed centre needle.
            <CurveDial
              width={width}
              marks={ticks.map((t) => {
                const lens = lenses.includes(t);
                return { key: t, x: toPos(t) - toPos(value), major: lens, label: lens ? `${round1(t)}` : undefined, sub: lens ? `${Math.round(BASE_MM * t)}mm` : undefined };
              })}
            />
          ) : (
          <View style={styles.rulerWindow} pointerEvents="none">
            <Animated.View style={[styles.ruler, { width: toPos(MAX_ZOOM, min), transform: [{ translateX: Animated.add(offset, width / 2) }] }]}>
              {lenses.map((l) => (
                <View key={`l${l}`} style={[styles.labelSlot, { left: toPos(l, min) - 30 }]}>
                  <Text style={styles.lensLabel}>{round1(l)}</Text>
                  <Text style={styles.mmLabel}>{Math.round(BASE_MM * l)}mm</Text>
                </View>
              ))}
              {ticks.map((t) => (
                <View key={t} style={[styles.tick, lenses.includes(t) && styles.tickMajor, { left: toPos(t, min) }]} />
              ))}
            </Animated.View>
            <View style={styles.centerLine} />
          </View>
          )}
          <View style={styles.circles}>
            {lenses.map((l) => {
              const on = Math.abs(value - l) < 0.05;
              return (
                <Pressable key={l} onPress={() => pick(l)} hitSlop={6}>
                  <View style={[styles.circle, on && styles.circleOn]}>
                    <Text style={[styles.circleText, on && styles.circleTextOn]}>{on ? formatZoom(l) : round1(l)}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      ) : (
        <Animated.View key="pill" style={[styles.pill, { opacity: reveal }]}>
          {chips.map((l, i) => {
            const on = i === collapsedOn;
            return (
              <Pressable key={l} onPress={() => pick(on ? value : l)} hitSlop={4}>
                <View style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{on ? formatZoom(value) : round1(l)}</Text>
                </View>
              </Pressable>
            );
          })}
        </Animated.View>
      )}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 4 } as const;

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', alignItems: 'center' },
  expanded: { alignSelf: 'stretch', alignItems: 'center' },
  value: { color: ACCENT, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'], ...shadow },
  rulerWindow: { alignSelf: 'stretch', height: 62, overflow: 'hidden' },
  ruler: { position: 'absolute', top: 0, bottom: 0, left: 0, width: RULER_WIDTH },
  labelSlot: { position: 'absolute', top: 0, width: 60, alignItems: 'center' },
  lensLabel: { color: '#FFF', fontSize: 15, fontWeight: '700', ...shadow },
  mmLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, ...shadow },
  tick: {
    position: 'absolute',
    top: 40,
    width: 1.5,
    height: 10,
    marginLeft: -0.75,
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  tickMajor: { top: 36, height: 18, backgroundColor: '#FFF' },
  centerLine: {
    position: 'absolute',
    top: 32,
    left: '50%',
    width: 3,
    height: 26,
    marginLeft: -1.5,
    borderRadius: 2,
    backgroundColor: ACCENT,
  },
  circles: { flexDirection: 'row', gap: 16, marginTop: 6 },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BUTTON_BG,
  },
  circleOn: { borderWidth: 1.5, borderColor: ACCENT },
  circleText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  circleTextOn: { color: ACCENT, fontWeight: '800' },
  // No bar behind the buttons: each one is its own circle, and the active one is a little bigger.
  pill: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 46 },
  chip: { minWidth: 34, height: 34, paddingHorizontal: 6, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: BUTTON_BG },
  chipOn: { minWidth: 42, height: 42, borderRadius: 21 },
  chipText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: ACCENT, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
