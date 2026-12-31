import { ArrowDownToLine, Ban, Bookmark, Diamond, Droplet, Eye, type LucideIcon, Plus, RotateCcw, ScanFace, Shrink, Sun, Wand2, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Alert, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { type Beauty, BEAUTY_CONTROLS, beautyControls, type BeautyKey, type BeautyValues, isBeautyOn } from '../data/beauty';
import { stepTick } from '../tick';
import { useCameraSettings } from '../../settings/CameraSettings';
import { AnimatedIcon, type IconMotion } from '../../../components/AnimatedIcon';

const ACCENT = '#FF9500';
const BUTTON_BG = 'rgba(40,40,42,0.55)';
const textShadow = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 5 } as const;

export const BEAUTY_ICONS: Record<BeautyKey, { icon: LucideIcon; motion: IconMotion }> = {
  smooth: { icon: Wand2, motion: 'wiggle' },
  tone: { icon: Droplet, motion: 'nod' },
  brighten: { icon: Sun, motion: 'spin' },
  slim: { icon: ScanFace, motion: 'pop' },
  vFace: { icon: Shrink, motion: 'pop' },
  chin: { icon: ArrowDownToLine, motion: 'nod' },
  eyes: { icon: Eye, motion: 'pop' },
  nose: { icon: Diamond, motion: 'wiggle' },
};

const same = (a: BeautyValues, b: BeautyValues) => BEAUTY_CONTROLS.every((c) => a[c.key] === b[c.key]);

/** The bottom strip: presets first, then one round button per control. */
export function BeautyPanel({
  beauty,
  selected,
  onSelect,
  onClose,
  full,
}: {
  beauty: Beauty;
  selected: BeautyKey | null;
  onSelect: (key: BeautyKey | null) => void;
  onClose: () => void;
  /** False where only colours can be seen live. Then the skin, the face shape and the presets are left out. */
  full: boolean;
}) {
  const controls = beautyControls(full);
  const anyOn = isBeautyOn(beauty.values, full);
  const [naming, setNaming] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [name, setName] = useState('');
  const [taps, setTaps] = useState<Record<string, number>>({});
  const tap = (k: string) => setTaps((t) => ({ ...t, [k]: (t[k] ?? 0) + 1 }));

  const saveNamed = () => {
    const clean = name.trim();
    if (!clean) return;
    beauty.savePreset(clean);
    setName('');
    setNaming(false);
  };

  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <Pressable hitSlop={12} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close beauty">
          <AnimatedIcon icon={X} size={22} motion="spin" />
        </Pressable>
        <Text style={styles.title}>Beauty</Text>
        <Pressable
          hitSlop={12}
          onPress={() => {
            beauty.reset();
            onSelect(null);
          }}
          accessibilityRole="button"
          accessibilityLabel="Reset beauty"
        >
          <AnimatedIcon icon={RotateCcw} size={20} motion="spin" color={anyOn ? '#FFF' : '#777'} />
        </Pressable>
      </View>

      {naming ? (
        <View style={styles.nameRow}>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            onSubmitEditing={saveNamed}
            placeholder="Preset name"
            placeholderTextColor="#888"
            maxLength={20}
            style={styles.nameInput}
          />
          <Pressable onPress={saveNamed} style={[styles.chip, styles.chipOn]}>
            <Text style={[styles.chipText, { color: '#000' }]}>Save</Text>
          </Pressable>
          <Pressable onPress={() => setNaming(false)} style={styles.chip}>
            <Text style={styles.chipText}>Cancel</Text>
          </Pressable>
        </View>
      ) : selected && controls.some((c) => c.key === selected) ? (
        <BeautySlider
          name={BEAUTY_CONTROLS.find((c) => c.key === selected)?.name ?? ''}
          value={beauty.values[selected]}
          onChange={(v) => beauty.set(selected, v)}
        />
      ) : showPresets && full ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {beauty.presets.map((p) => {
            const on = same(p.values, beauty.values);
            return (
              <Pressable
                key={p.name}
                onPress={() => beauty.apply(p)}
                onLongPress={() =>
                  !p.builtIn &&
                  Alert.alert(`Delete "${p.name}"?`, undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => beauty.deletePreset(p.name) },
                  ])
                }
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && { color: '#000' }]}>{p.name}</Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => {
              tap('add');
              setNaming(true);
            }}
            style={[styles.chip, styles.addChip]}
            accessibilityLabel="Save current look as a preset"
          >
            <AnimatedIcon icon={Plus} size={14} color={ACCENT} motion="spin" trigger={taps.add} />
            <Text style={[styles.chipText, { color: ACCENT }]}>Save</Text>
          </Pressable>
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.controls}>
        {/* Original: no beauty at all. Lit while nothing is on. */}
        <Pressable
          onPress={() => {
            tap('original');
            beauty.reset();
            setShowPresets(false);
            onSelect(null);
          }}
          style={styles.control}
          accessibilityRole="button"
          accessibilityLabel="Original, no beauty"
          accessibilityState={{ selected: !anyOn }}
        >
          <View style={[styles.circle, !anyOn && styles.circleOn]}>
            <AnimatedIcon icon={Ban} size={22} color={anyOn ? '#FFF' : ACCENT} motion="spin" trigger={taps.original} />
          </View>
          <Text numberOfLines={1} style={[styles.controlName, !anyOn && { color: ACCENT }]}>
            Original
          </Text>
        </Pressable>
        {/* Presets: opens the preset row above; picking a control closes it again. */}
        {full && (
        <Pressable
          onPress={() => {
            tap('presets');
            setShowPresets((v) => !v);
            onSelect(null);
          }}
          style={styles.control}
          accessibilityRole="button"
          accessibilityLabel="Presets"
          accessibilityState={{ expanded: showPresets }}
        >
          <View style={[styles.circle, showPresets && styles.circleOn]}>
            <AnimatedIcon icon={Bookmark} size={22} color={showPresets ? ACCENT : '#FFF'} motion="nod" trigger={taps.presets} />
          </View>
          <Text numberOfLines={1} style={[styles.controlName, showPresets && { color: ACCENT }]}>
            Presets
          </Text>
        </Pressable>
        )}
        {controls.map((c) => {
          const on = selected === c.key;
          const used = beauty.values[c.key] > 0;
          const { icon, motion } = BEAUTY_ICONS[c.key];
          return (
            <Pressable
              key={c.key}
              onPress={() => {
                tap(c.key);
                setShowPresets(false);
                onSelect(on ? null : c.key);
              }}
              style={styles.control}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, ${beauty.values[c.key]}`}
            >
              <View style={[styles.circle, used && styles.circleUsed, on && styles.circleOn]}>
                <AnimatedIcon icon={icon} size={22} color={on ? ACCENT : '#FFF'} motion={motion} trigger={taps[c.key]} />
              </View>
              <Text numberOfLines={1} style={[styles.controlName, on && { color: ACCENT }]}>
                {c.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const TICKS = 21; // one every 5% of the range
/** Curve style shows this share of the whole range across the ruler; the rest scrolls in from the sides. */
const CURVE_SHOWN = 0.6;
const CURVE_TICKS = 41; // one every 2.5%

type SliderProps = {
  name: string;
  value: number;
  onChange: (v: number) => void;
  /** Lowest value. 0 unless the slider runs both ways, like -50 to 50. */
  min?: number;
  max?: number;
};

/**
 * The slider shown while a value is picked: name, value and a ruler to drag. Settings > Slider Style picks the
 * look: Curve bends the ruler into an arc like a dial, Flat keeps it straight. Dragging works the same in both.
 */
export function BeautySlider({ name, value, onChange, min = 0, max = 100 }: SliderProps) {
  const curve = useCameraSettings().sliderStyle !== 'Flat';
  const [width, setWidth] = useState(1);
  const widthRef = useRef(1);
  const start = useRef(0);
  const latest = useRef(onChange);
  latest.current = onChange;
  const current = useRef(value);
  current.current = value;
  const range = useRef({ min, max, curve });
  range.current = { min, max, curve };

  // Drag anywhere: the value follows the finger, like turning a dial.
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the drag: otherwise the mode swipe behind takes it over and changes the mode.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = current.current;
      },
      onPanResponderMove: (_, g) => {
        const { min: lo, max: hi, curve: dial } = range.current;
        // Flat: the needle follows the finger. Curve: the scale moves under a fixed centre needle, so dragging
        // left brings higher numbers to the centre. Whole steps only: each one clicks, like a dial.
        const moved = dial ? -g.dx / (widthRef.current * CURVE_SHOWN) : g.dx / widthRef.current;
        const next = Math.round(Math.min(hi, Math.max(lo, start.current + moved * (hi - lo))));
        if (next === current.current) return;
        current.current = next;
        stepTick();
        latest.current(next);
      },
    }),
  ).current;

  const share = (value - min) / (max - min || 1);
  const step = (max - min) / (TICKS - 1);
  const mid = min < 0 && max > 0;
  const label = (v: number) => (v > 0 && mid ? `+${Math.round(v)}` : `${Math.round(v)}`);
  // Where a share (0 to 1) of the ruler sits on the arc, and how much it leans.
  const R = width * 0.95;
  const place = (f: number) => {
    const x = (f - 0.5) * width;
    if (!curve) return { x, y: 0, angle: 0 };
    const angle = x / R;
    return { x: R * Math.sin(angle), y: R * (1 - Math.cos(angle)), angle };
  };
  const at = (f: number, h: number) => {
    const p = place(f);
    return { left: width / 2 + p.x - 1, top: 6 + p.y, height: h, transform: [{ rotate: `${p.angle}rad` }] };
  };
  const filledTo = (f: number) => (mid ? (f - 0.5) * (share - 0.5) >= 0 && Math.abs(f - 0.5) <= Math.abs(share - 0.5) : f <= share);

  return (
    <View style={styles.slider}>
      <Text style={styles.sliderValue}>{label(value)}</Text>
      <View
        style={[styles.ruler, curve && styles.rulerCurve]}
        onLayout={(e) => {
          widthRef.current = e.nativeEvent.layout.width;
          setWidth(e.nativeEvent.layout.width);
        }}
        {...pan.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={name}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? 1 : -1) * step)))}
      >
        {curve ? (
          <>
            {Array.from({ length: CURVE_TICKS }, (_, i) => {
              const f = i / (CURVE_TICKS - 1);
              // Where this tick sits on the ruler: the value in the centre is at 0.5.
              const pos = 0.5 + (f - share) / CURVE_SHOWN;
              if (pos < -0.02 || pos > 1.02) return null;
              const big = i % 10 === 0;
              const p = place(pos);
              const fade = 1 - Math.min(1, Math.abs(pos - 0.5) * 2) * 0.7;
              return (
                <View key={i} pointerEvents="none" style={{ opacity: fade }}>
                  <View style={[styles.tick, big && styles.tickFilled, at(pos, big ? 18 : 10)]} />
                  {big && <Text style={[styles.tickLabel, { left: width / 2 + p.x - 20, top: 30 + p.y }]}>{label(min + f * (max - min))}</Text>}
                </View>
              );
            })}
            <View pointerEvents="none" style={[styles.needle, at(0.5, 26), { top: 2 }]} />
          </>
        ) : (
          <>
        {Array.from({ length: TICKS }, (_, i) => {
          const f = i / (TICKS - 1);
          const big = i % 5 === 0;
          return (
            <View key={i} pointerEvents="none">
              <View style={[styles.tick, filledTo(f) && styles.tickFilled, at(f, big ? 18 : 10)]} />
            </View>
          );
        })}
        <View pointerEvents="none" style={[styles.needle, at(share, 26)]} />
          </>
        )}
      </View>
      <View style={styles.sliderLabels}>
        {curve ? <View /> : <Text style={styles.sliderEnd}>{label(min)}</Text>}
        <Text style={styles.sliderName}>{name}</Text>
        {curve ? <View /> : <Text style={styles.sliderEnd}>{label(max)}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignSelf: 'stretch', gap: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 },
  title: { color: '#FFF', fontSize: 15, fontWeight: '600', ...textShadow },
  row: { gap: 8, paddingHorizontal: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, height: 30, borderRadius: 15, backgroundColor: BUTTON_BG },
  chipOn: { backgroundColor: ACCENT },
  addChip: { borderWidth: 1, borderColor: ACCENT, backgroundColor: 'transparent' },
  chipText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  nameRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, alignItems: 'center' },
  nameInput: { flex: 1, height: 34, borderRadius: 17, paddingHorizontal: 14, color: '#FFF', backgroundColor: BUTTON_BG },
  controls: { gap: 14, paddingHorizontal: 16 },
  control: { alignItems: 'center', width: 62, gap: 6 },
  circle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: BUTTON_BG },
  circleUsed: { borderWidth: 1, borderColor: 'rgba(255,149,0,0.5)' },
  circleOn: { borderWidth: 2, borderColor: ACCENT },
  controlName: { color: '#FFF', fontSize: 11, ...textShadow },
  slider: { alignSelf: 'center', width: '82%', alignItems: 'center', gap: 4 },
  sliderValue: { color: ACCENT, fontSize: 22, fontWeight: '700', ...textShadow },
  ruler: { alignSelf: 'stretch', height: 36 },
  rulerCurve: { height: 58 },
  tick: { position: 'absolute', width: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.55)' },
  tickFilled: { backgroundColor: '#FFF' },
  tickLabel: { position: 'absolute', width: 40, textAlign: 'center', color: '#DDD', fontSize: 11, ...textShadow },
  needle: { position: 'absolute', width: 3, marginLeft: -0.5, borderRadius: 2, backgroundColor: ACCENT },
  sliderLabels: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between' },
  sliderEnd: { color: '#CCC', fontSize: 11, ...textShadow },
  sliderName: { color: '#FFF', fontSize: 13, fontWeight: '600', ...textShadow },
});
