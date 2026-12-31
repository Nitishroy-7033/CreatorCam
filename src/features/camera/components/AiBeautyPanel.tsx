import { Ban, Camera, RotateCcw, SquareSplitHorizontal, Video } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { ACCENT } from '../constants';
import { type Beauty, BEAUTY_CONTROLS, type BeautyKey, type BeautyValues, isBeautyOn, SHAPE_KEYS } from '../data/beauty';
import { BLUSH_COLOURS, BLUSH_STYLES, isMakeupOn, LIP_COLOURS, LIP_FINISHES, type Makeup } from '../data/makeup';
import { BEAUTY_ICONS, BeautySlider } from './BeautyPanel';

const BUTTON_BG = 'rgba(40,40,42,0.55)';
const textShadow = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 5 } as const;

type Tab = 'Looks' | 'Skin' | 'Reshape' | 'Makeup';
const TABS: Tab[] = ['Looks', 'Skin', 'Reshape', 'Makeup'];
type Kind = 'Lipstick' | 'Blusher';
const KINDS: Kind[] = ['Lipstick', 'Blusher'];
const isShape = (key: BeautyKey) => (SHAPE_KEYS as readonly string[]).includes(key);
const CONTROLS: Record<'Skin' | 'Reshape', typeof BEAUTY_CONTROLS> = {
  Skin: BEAUTY_CONTROLS.filter((c) => !isShape(c.key)),
  Reshape: BEAUTY_CONTROLS.filter((c) => isShape(c.key)),
};
const same = (a: BeautyValues, b: BeautyValues) => BEAUTY_CONTROLS.every((c) => a[c.key] === b[c.key]);

/**
 * The panel of AI Beauty mode. It is always there in that mode: tabs for ready looks, skin, face shape and makeup, a door to
 * the filters, the photo / video switch and the before / after line.
 */
export function AiBeautyPanel({
  beauty,
  makeup,
  selected,
  onSelect,
  video,
  onVideo,
  recording,
  comparing,
  onCompare,
  filterOn,
  onFilters,
  photos,
}: {
  beauty: Beauty;
  makeup: Makeup;
  /** The control whose slider shows. */
  selected: BeautyKey | null;
  onSelect: (key: BeautyKey | null) => void;
  video: boolean;
  onVideo: (video: boolean) => void;
  /** A clip is running: the camera cannot change between photo and video now. */
  recording: boolean;
  comparing: boolean;
  onCompare: () => void;
  filterOn: boolean;
  onFilters: () => void;
  /** False when this phone can show the beauty live only in video. Then there is nothing to switch. */
  photos: boolean;
}) {
  const [tab, setTab] = useState<Tab>('Skin');
  const [taps, setTaps] = useState<Record<string, number>>({});
  const tap = (k: string) => setTaps((t) => ({ ...t, [k]: (t[k] ?? 0) + 1 }));
  const [kind, setKind] = useState<Kind>('Lipstick');
  const paint = makeup.values;
  const paintOn = isMakeupOn(paint);
  const anyOn = isBeautyOn(beauty.values) || paintOn;
  const used = (t: Tab) => (t === 'Makeup' ? paintOn : t !== 'Looks' && CONTROLS[t].some((c) => beauty.values[c.key] > 0));
  // What the Makeup tab shows for the kind that is open.
  const lips = kind === 'Lipstick';
  const colours = lips ? LIP_COLOURS : BLUSH_COLOURS;
  const styles_ = lips ? LIP_FINISHES : BLUSH_STYLES;
  const colour = lips ? paint.lip : paint.blush;
  const style = lips ? paint.lipFinish : paint.blushStyle;
  const amount = lips ? paint.lipAmount : paint.blushAmount;
  const setColour = (name: string | null) => makeup.set(lips ? { lip: name } : { blush: name });
  const setStyle = (i: number) => makeup.set(lips ? { lipFinish: i } : { blushStyle: i });
  const setAmount = (v: number) => makeup.set(lips ? { lipAmount: Math.round(v) } : { blushAmount: Math.round(v) });

  return (
    <View style={styles.panel}>
      {tab === 'Makeup' && colour !== null && <BeautySlider name={kind} value={amount} onChange={setAmount} />}
      {tab !== 'Makeup' && selected && (
        <BeautySlider
          name={BEAUTY_CONTROLS.find((c) => c.key === selected)?.name ?? ''}
          value={beauty.values[selected]}
          onChange={(v) => beauty.set(selected, v)}
        />
      )}

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable
            key={t}
            hitSlop={8}
            onPress={() => {
              setTab(t);
              onSelect(null);
            }}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
          >
            <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{t}</Text>
            <View style={[styles.dot, used(t) && styles.dotOn]} />
          </Pressable>
        ))}
        <Pressable hitSlop={8} onPress={onFilters} style={styles.tab} accessibilityRole="button" accessibilityLabel="Filters">
          <Text style={styles.tabText}>Filters</Text>
          <View style={[styles.dot, filterOn && styles.dotOn]} />
        </Pressable>
      </View>

      {tab === 'Makeup' ? (
        <View style={styles.makeup}>
          {/* The kind of makeup, then its styles. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.kinds}>
            {KINDS.map((k) => {
              const on = kind === k;
              const inUse = k === 'Lipstick' ? paint.lip !== null : paint.blush !== null;
              return (
                <Pressable key={k} onPress={() => setKind(k)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{k}</Text>
                  {inUse && <View style={[styles.inUse, on && { backgroundColor: '#000' }]} />}
                </Pressable>
              );
            })}
            <View style={styles.bar} />
            {styles_.map((name, i) => {
              const on = style === i;
              return (
                <Pressable key={name} onPress={() => setStyle(i)} style={[styles.chip, styles.styleChip, on && styles.styleOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <Text style={[styles.chipText, on && { color: ACCENT }]}>{name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {/* None, then the colours. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colours}>
            <Pressable
              onPress={() => {
                tap('none');
                setColour(null);
              }}
              style={[styles.swatch, styles.none, colour === null && styles.swatchOn]}
              accessibilityRole="button"
              accessibilityLabel={`No ${kind.toLowerCase()}`}
              accessibilityState={{ selected: colour === null }}
            >
              <AnimatedIcon icon={Ban} size={18} color="#FFF" motion="spin" trigger={taps.none} />
            </Pressable>
            {colours.map((c) => {
              const on = colour === c.name;
              return (
                <Pressable key={c.name} onPress={() => setColour(c.name)} style={[styles.swatch, on && styles.swatchOn]} accessibilityRole="button" accessibilityLabel={`${kind} ${c.name}`} accessibilityState={{ selected: on }}>
                  <View style={[styles.swatchFill, { backgroundColor: c.hex }]} />
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : tab === 'Looks' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.looks}>
          <Pressable
            onPress={() => {
              beauty.reset();
              makeup.reset();
            }}
            style={[styles.chip, !anyOn && styles.chipOn]} accessibilityRole="button" accessibilityLabel="No look">
            <AnimatedIcon icon={Ban} size={14} color={anyOn ? '#FFF' : '#000'} motion="spin" trigger={anyOn} />
            <Text style={[styles.chipText, !anyOn && styles.chipTextOn]}>None</Text>
          </Pressable>
          {beauty.presets.map((p) => {
            const on = same(p.values, beauty.values);
            return (
              <Pressable key={p.name} onPress={() => beauty.apply(p)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{p.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.controls}>
          {CONTROLS[tab].map((c) => {
            const on = selected === c.key;
            const { icon, motion } = BEAUTY_ICONS[c.key];
            return (
              <Pressable
                key={c.key}
                onPress={() => {
                  tap(c.key);
                  onSelect(on ? null : c.key);
                }}
                style={styles.control}
                accessibilityRole="button"
                accessibilityLabel={`${c.name}, ${beauty.values[c.key]}`}
              >
                <View style={[styles.circle, beauty.values[c.key] > 0 && styles.circleUsed, on && styles.circleOn]}>
                  <AnimatedIcon icon={icon} size={22} color={on ? ACCENT : '#FFF'} motion={motion} trigger={taps[c.key]} />
                </View>
                <Text numberOfLines={1} style={[styles.controlName, on && { color: ACCENT }]}>
                  {c.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <View style={styles.actions}>
        <Pressable
          hitSlop={10}
          onPress={() => {
            tap('reset');
            beauty.reset();
            makeup.reset();
            onSelect(null);
          }}
          style={styles.action}
          accessibilityRole="button"
          accessibilityLabel="Reset beauty"
        >
          <AnimatedIcon icon={RotateCcw} size={18} color={anyOn ? '#FFF' : '#888'} motion="spin" trigger={taps.reset} />
          <Text style={[styles.actionText, !anyOn && { color: '#888' }]}>Reset</Text>
        </Pressable>

        {/* Photo or video. The camera restarts for the other one, so not while a clip runs. */}
        {photos && (
        <View style={[styles.switch, recording && styles.dim]}>
          {[false, true].map((v) => {
            const on = video === v;
            return (
              <Pressable
                key={String(v)}
                disabled={recording}
                onPress={() => {
                  tap(v ? 'video' : 'photo');
                  onVideo(v);
                }}
                style={[styles.switchSide, on && styles.switchOn]}
                accessibilityRole="button"
                accessibilityLabel={v ? 'Video' : 'Photo'}
                accessibilityState={{ selected: on, disabled: recording }}
              >
                <AnimatedIcon icon={v ? Video : Camera} size={15} color={on ? '#000' : '#FFF'} motion="pop" trigger={taps[v ? 'video' : 'photo']} />
                <Text style={[styles.switchText, on && { color: '#000' }]}>{v ? 'Video' : 'Photo'}</Text>
              </Pressable>
            );
          })}
        </View>
        )}

        <Pressable
          hitSlop={10}
          onPress={() => {
            tap('compare');
            onCompare();
          }}
          style={styles.action}
          accessibilityRole="button"
          accessibilityLabel="Before and after"
          accessibilityState={{ selected: comparing }}
        >
          <AnimatedIcon icon={SquareSplitHorizontal} size={18} color={comparing ? ACCENT : '#FFF'} motion="pop" trigger={taps.compare} />
          <Text style={[styles.actionText, comparing && { color: ACCENT }]}>Compare</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignSelf: 'stretch', gap: 12 },
  tabs: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 12 },
  tab: { alignItems: 'center', gap: 3, paddingHorizontal: 6 },
  tabText: { color: '#FFF', fontSize: 14, fontWeight: '600', ...textShadow },
  tabTextOn: { color: ACCENT },
  dot: { width: 4, height: 4, borderRadius: 2 },
  dotOn: { backgroundColor: ACCENT },
  makeup: { gap: 10 },
  kinds: { gap: 8, paddingHorizontal: 16, alignItems: 'center' },
  bar: { width: 1, height: 18, backgroundColor: 'rgba(255,255,255,0.35)', marginHorizontal: 2 },
  inUse: { width: 5, height: 5, borderRadius: 3, backgroundColor: ACCENT },
  styleChip: { paddingHorizontal: 12, height: 30, backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  styleOn: { borderColor: ACCENT },
  colours: { gap: 10, paddingHorizontal: 16, alignItems: 'center' },
  swatch: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  swatchOn: { borderColor: ACCENT },
  swatchFill: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' },
  none: { backgroundColor: BUTTON_BG },
  looks: { gap: 8, paddingHorizontal: 16, height: 72, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 16, height: 34, borderRadius: 17, backgroundColor: BUTTON_BG },
  chipOn: { backgroundColor: ACCENT },
  chipText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: '#000' },
  controls: { gap: 6, paddingHorizontal: 12, minWidth: '100%', justifyContent: 'center' },
  control: { alignItems: 'center', width: 60, gap: 6 },
  circle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: BUTTON_BG },
  circleUsed: { borderWidth: 1, borderColor: 'rgba(255,149,0,0.5)' },
  circleOn: { borderWidth: 2, borderColor: ACCENT },
  controlName: { color: '#FFF', fontSize: 11, ...textShadow },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 84 },
  actionText: { color: '#FFF', fontSize: 12, fontWeight: '600', ...textShadow },
  switch: { flexDirection: 'row', borderRadius: 16, backgroundColor: BUTTON_BG, padding: 2 },
  switchSide: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 28, borderRadius: 14 },
  switchOn: { backgroundColor: '#FFF' },
  switchText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
  dim: { opacity: 0.4 },
});
