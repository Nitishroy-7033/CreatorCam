import { LockKeyhole, Sun, Thermometer } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { useCurveSliders } from './CurveDial';
import { StepRuler } from './StepRuler';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { stepTick } from '../tick';

const YELLOW = '#FFD60A';
const RING = 72;
/** How far the sun moves from the middle to the top or bottom of its line. */
export const SUN_TRAVEL = 56;

/** Every white balance choice, warmest light first. The camera makes the picture bluer for warm light. */
export const WHITES = [
  { value: '2800K', name: 'Bulb', tint: '#7FB2FF' },
  { value: '3200K', name: 'Warm light', tint: '#A9C8FF' },
  { value: '4000K', name: 'Tube light', tint: '#D7E3FF' },
  { value: '5500K', name: 'Sunny', tint: '#FFF4DC' },
  { value: '6500K', name: 'Cloudy', tint: '#FFD59A' },
  { value: '7500K', name: 'Shade', tint: '#FFB45C' },
];
export const WHITE_VALUES = ['Auto', ...WHITES.map((w) => w.value)];

export function whiteName(value: string) {
  const white = WHITES.find((w) => w.value === value);
  return white ? `${white.value} · ${white.name}` : 'Auto';
}

type RingProps = {
  x: number;
  y: number;
  id: number;
  /** 0 gone, 1 fully shown. */
  shown: Animated.Value;
  /** -1 to 1. */
  brightness: number;
  showSun: boolean;
  locked: boolean;
  white: string;
  onWhitePress: () => void;
  /** Circle, Square, Corners or Dot. */
  shape: string;
  /** The mark's colour, as #RRGGBB. */
  color: string;
};

/** The colour with some see-through: 0 invisible, 1 solid. */
export function seeThrough(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${amount})`;
}

/** The mark where the picture is focused, with the brightness sun and the white balance button. */
export function FocusRing({ x, y, id, shown, brightness, showSun, locked, white, onWhitePress, shape, color }: RingProps) {
  const scale = shown.interpolate({ inputRange: [0, 1], outputRange: [1.45, 1], extrapolate: 'clamp' });
  // A small squeeze once the mark lands, like the lens finding focus.
  const hunt = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    hunt.setValue(1);
    Animated.sequence([
      Animated.delay(180),
      Animated.timing(hunt, { toValue: 0.9, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(hunt, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
    ]).start();
  }, [id, hunt]);

  const line = seeThrough(color, locked ? 0.75 : 0.5);
  const sunY = -brightness * SUN_TRAVEL;
  const changed = Math.abs(brightness) > 0.02;
  const whiteOn = white !== 'Auto';
  return (
    <Animated.View pointerEvents="box-none" style={[styles.ring, { left: x - RING / 2, top: y - RING / 2, opacity: shown }]}>
      <Animated.View pointerEvents="none" style={[styles.mark, { transform: [{ scale }, { scale: hunt }] }]}>
        {shape === 'Square' && <View style={[styles.fill, styles.square, { borderColor: line }]} />}
        {shape === 'Corners' &&
          CORNERS.map((c) => <View key={c} style={[styles.corner, cornerStyles[c], { borderColor: line }]} />)}
        {shape === 'Dot' && (
          <>
            <View style={[styles.fill, styles.circle, styles.thin, { borderColor: seeThrough(color, 0.25) }]} />
            <View style={[styles.dot, { backgroundColor: seeThrough(color, locked ? 0.8 : 0.6) }]} />
          </>
        )}
        {shape !== 'Square' && shape !== 'Corners' && shape !== 'Dot' && <View style={[styles.fill, styles.circle, { borderColor: line }]} />}
      </Animated.View>

      {showSun && (
        <View pointerEvents="none" style={styles.sunColumn}>
          {/* The line only shows once the brightness has been moved, like a slider coming out of the sun. */}
          {changed && <View style={[styles.sunLine, { backgroundColor: seeThrough(color, 0.45) }]} />}
          <View style={[styles.sun, { transform: [{ translateY: sunY }] }]}>
            <AnimatedIcon icon={Sun} size={20} color={seeThrough(color, 0.9)} strokeWidth={2} motion="spin" trigger={id} />
          </View>
        </View>
      )}

      <Pressable
        accessibilityLabel={`White balance, ${whiteName(white)}`}
        onPress={onWhitePress}
        hitSlop={10}
        style={[styles.whiteButton, { borderColor: seeThrough(color, 0.45) }, whiteOn && { backgroundColor: color, borderColor: color }]}
      >
        <AnimatedIcon icon={Thermometer} size={15} color={whiteOn ? '#000' : seeThrough(color, 0.9)} strokeWidth={2.2} motion="wiggle" trigger={id} />
      </Pressable>
    </Animated.View>
  );
}

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

/** "AE/AF LOCK" at the top of the picture while focus, brightness and white are locked. */
export function LockTag({ top, id, color }: { top: number; id: number; color: string }) {
  const show = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    show.setValue(0);
    Animated.spring(show, { toValue: 1, friction: 7, tension: 90, useNativeDriver: true }).start();
  }, [id, show]);
  const slide = show.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.lockTag, { top, borderColor: seeThrough(color, 0.35), opacity: show, transform: [{ translateY: slide }] }]}
    >
      <AnimatedIcon icon={LockKeyhole} size={11} color={seeThrough(color, 0.95)} strokeWidth={2.2} motion="pop" trigger={id} />
      <Text style={[styles.lockText, { color: seeThrough(color, 0.95) }]}>AE/AF LOCK</Text>
    </Animated.View>
  );
}

type BarProps = {
  value: string;
  onChange: (value: string) => void;
  bottom: number;
  width: number;
};

/** A warm-to-cool slider for the white balance, with Auto on its left. Drag along it or tap a stop. */
export function WhiteBalanceBar(props: BarProps) {
  const curve = useCurveSliders();
  if (!curve) return <FlatWhiteBalanceBar {...props} />;
  const { value, onChange, bottom, width } = props;
  // Curve style: the same dial as every other ruler, warm to cool, with Auto beside it.
  return (
    <View style={[styles.bar, { bottom, width: Math.min(width - 32, 380) }]}>
      <StepRuler name="White balance" steps={WHITES.map((w) => w.value)} value={value} auto="Auto" label={whiteName} onChange={onChange} />
    </View>
  );
}

function FlatWhiteBalanceBar({ value, onChange, bottom, width }: BarProps) {
  const barWidth = Math.min(width - 32, 380);
  const trackWidth = barWidth - 28 - 64 - 10; // padding, Auto button and gap
  const stopWidth = trackWidth / WHITES.length;
  const index = WHITES.findIndex((w) => w.value === value);
  const latest = useRef({ onChange, value, stopWidth });
  latest.current = { onChange, value, stopWidth };

  const pick = (locationX: number) => {
    const { stopWidth: w, onChange: change, value: now } = latest.current;
    const next = WHITES[Math.max(0, Math.min(WHITES.length - 1, Math.floor(locationX / w)))].value;
    if (next !== now) {
      stepTick();
      change(next);
    }
  };
  const slide = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => pick(e.nativeEvent.locationX),
      onPanResponderMove: (e) => pick(e.nativeEvent.locationX),
    }),
  ).current;

  return (
    <View style={[styles.bar, { bottom, width: barWidth }]}>
      <View style={styles.barHead}>
        <Text style={styles.barTitle}>White balance</Text>
        <Text style={styles.barValue}>{whiteName(value)}</Text>
      </View>
      <View style={styles.barRow}>
        <Pressable onPress={() => onChange('Auto')} style={[styles.auto, value === 'Auto' && styles.autoOn]} hitSlop={6}>
          <Text style={[styles.autoText, value === 'Auto' && styles.autoTextOn]}>AUTO</Text>
        </Pressable>
        <View style={[styles.track, { width: trackWidth }]} {...slide.panHandlers}>
          <View pointerEvents="none" style={styles.trackColours}>
            {WHITES.map((w) => (
              <View key={w.value} style={[styles.trackPart, { backgroundColor: w.tint }]} />
            ))}
          </View>
          {WHITES.map((w, i) => (
            <View key={w.value} pointerEvents="none" style={[styles.tick, { left: stopWidth * (i + 0.5) - 1 }]} />
          ))}
          {index >= 0 && <View pointerEvents="none" style={[styles.thumb, { left: stopWidth * (index + 0.5) - 11 }]} />}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', width: RING, height: RING },
  mark: { position: 'absolute', top: 0, left: 0, width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  circle: { borderRadius: RING / 2, borderWidth: 1.2 },
  thin: { borderWidth: 1 },
  square: { borderRadius: 8, borderWidth: 1.2 },
  corner: { position: 'absolute', width: 16, height: 16 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  lockTag: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderWidth: StyleSheet.hairlineWidth,
  },
  lockText: { fontSize: 10, fontWeight: '500', letterSpacing: 1 },
  sunColumn: { position: 'absolute', left: RING + 8, top: RING / 2 - SUN_TRAVEL, height: SUN_TRAVEL * 2, width: 24, alignItems: 'center', justifyContent: 'center' },
  sunLine: { position: 'absolute', top: 0, bottom: 0, width: 1.5, borderRadius: 1 },
  sun: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.18)' },
  whiteButton: {
    position: 'absolute',
    right: RING + 8,
    top: RING / 2 - 14,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderWidth: 1,
  },
  bar: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    borderRadius: 20,
    backgroundColor: 'rgba(24,24,27,0.9)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  barTitle: { color: 'rgba(235,235,245,0.7)', fontSize: 12, fontWeight: '600', letterSpacing: 0.3 },
  barValue: { color: YELLOW, fontSize: 13, fontWeight: '700' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  auto: { width: 64, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  autoOn: { backgroundColor: YELLOW, borderColor: YELLOW },
  autoText: { color: '#FFF', fontSize: 11.5, fontWeight: '700', letterSpacing: 0.6 },
  autoTextOn: { color: '#000' },
  track: { height: 30, justifyContent: 'center' },
  trackColours: { height: 6, borderRadius: 3, overflow: 'hidden', flexDirection: 'row' },
  trackPart: { flex: 1 },
  tick: { position: 'absolute', top: 6, width: 2, height: 4, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.5)' },
  thumb: {
    position: 'absolute',
    top: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderColor: YELLOW,
  },
});

const T = 1.5; // corner line width
const cornerStyles = StyleSheet.create({
  tl: { top: 0, left: 0, borderTopWidth: T, borderLeftWidth: T, borderTopLeftRadius: 4 },
  tr: { top: 0, right: 0, borderTopWidth: T, borderRightWidth: T, borderTopRightRadius: 4 },
  bl: { bottom: 0, left: 0, borderBottomWidth: T, borderLeftWidth: T, borderBottomLeftRadius: 4 },
  br: { bottom: 0, right: 0, borderBottomWidth: T, borderRightWidth: T, borderBottomRightRadius: 4 },
});
