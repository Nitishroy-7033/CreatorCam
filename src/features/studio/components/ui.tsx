import { Check, ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react-native';
import { type ReactNode, useRef, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';

import { AnimatedIcon, type IconMotion, useIconTap } from '../../../components/AnimatedIcon';
import { showToast } from '../../../components/Toast';
import { glass } from '../theme';

/** Round icon button. `plain` has no background. */
export function RoundButton({ icon, label, onPress, disabled, plain, size = 44, motion, color, filled }: {
  icon: LucideIcon; label: string; onPress: () => void; disabled?: boolean; plain?: boolean; size?: number; motion?: IconMotion; color?: string; filled?: boolean;
}) {
  const { colors } = useTheme();
  const tap = useIconTap();
  return (
    <Pressable
      onPress={() => {
        onPress();
        tap.play();
      }}
      disabled={disabled}
      hitSlop={size < 48 ? (48 - size) / 2 : 0}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[styles.round, { width: size, height: size, opacity: disabled ? 0.35 : 1 }, !plain && { backgroundColor: colors.surfaceVariant }]}
    >
      <AnimatedIcon icon={icon} size={Math.round(size * 0.48)} strokeWidth={1.75} fill={filled ? (color ?? colors.onSurface) : undefined} color={color ?? colors.onSurface} motion={motion} tap={tap} />
    </Pressable>
  );
}

/** One tool in the bar at the bottom. Holding it shows its name. */
export function ToolButton({ icon, name, onPress, motion, danger }: { icon: LucideIcon; name: string; onPress: () => void; motion?: IconMotion; danger?: boolean }) {
  const { colors } = useTheme();
  const tap = useIconTap();
  return (
    <Pressable
      onPress={() => {
        onPress();
        tap.play();
      }}
      onLongPress={() => {
        tap.play();
        showToast('info', name);
      }}
      accessibilityRole="button"
      accessibilityLabel={name}
      style={({ pressed }) => [styles.tool, { backgroundColor: pressed ? glass.line : glass.button }]}
    >
      <AnimatedIcon icon={icon} size={21} strokeWidth={1.75} color={danger ? colors.error : colors.onSurface} motion={motion} tap={tap} />
    </Pressable>
  );
}

/** The tools in one rounded bar, with an arrow on each side for the tools that do not fit. `onBack` leaves the tools of the chosen item. */
export function ToolBar({ onBack, children }: { onBack?: () => void; children: ReactNode }) {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [x, setX] = useState(0);
  const [room, setRoom] = useState(0);
  const [content, setContent] = useState(0);
  const start = x < 4;
  const end = x > content - room - 4;
  const move = (way: 1 | -1) => scroll.current?.scrollTo({ x: Math.max(0, x + way * (room - 50)), animated: true });
  return (
    <View style={styles.bar}>
      <RoundButton
        icon={ChevronLeft}
        label={start && onBack ? 'All tools' : 'Earlier tools'}
        onPress={() => (start ? onBack?.() : move(-1))}
        disabled={start && !onBack}
        motion="nod"
      />
      <View style={styles.pill}>
        <ScrollView
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          scrollEventThrottle={32}
          onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}
          onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
          onContentSizeChange={setContent}
          contentContainerStyle={styles.pillRow}
        >
          {children}
        </ScrollView>
      </View>
      <RoundButton icon={ChevronRight} label="More tools" onPress={() => move(1)} disabled={end} motion="nod" />
    </View>
  );
}

export function Chip({ label, on, onPress, font }: { label: string; on: boolean; onPress: () => void; font?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, { backgroundColor: on ? colors.primary : colors.surfaceVariant }]}
    >
      <Text style={[styles.chipText, { color: on ? colors.onPrimary : colors.onSurface, fontFamily: font }]}>{label}</Text>
    </Pressable>
  );
}

/** A slider with its name and value. `from` is where the filled part starts, for values that go both ways. */
export function Slider({ name, value, min, max, from = min, format, onChange, onDone }: {
  name: string; value: number; min: number; max: number; from?: number; format: (v: number) => string; onChange: (v: number) => void; onDone?: () => void;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const now = useRef({ value, min, max, width, onChange, onDone, start: value });
  Object.assign(now.current, { value, min, max, width, onChange, onDone });

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = now.current;
        if (!n.width) return;
        n.start = n.min + (e.nativeEvent.locationX / n.width) * (n.max - n.min);
        n.onChange(Math.max(n.min, Math.min(n.max, n.start)));
      },
      onPanResponderMove: (_, g) => {
        const n = now.current;
        if (n.width) n.onChange(Math.max(n.min, Math.min(n.max, n.start + (g.dx / n.width) * (n.max - n.min))));
      },
      onPanResponderRelease: () => now.current.onDone?.(),
      onPanResponderTerminate: () => now.current.onDone?.(),
    }),
  ).current;

  const at = (v: number) => ((v - min) / (max - min)) * width;
  return (
    <View style={styles.sliderRow}>
      <Text style={[styles.sliderName, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
        {name}
      </Text>
      <View
        {...pan.panHandlers}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={styles.slider}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={name}
        accessibilityValue={{ text: format(value) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          const way = e.nativeEvent.actionName === 'increment' ? 1 : -1;
          onChange(Math.max(min, Math.min(max, value + (way * (max - min)) / 20)));
          onDone?.();
        }}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.surfaceVariant }]} />
        <View pointerEvents="none" style={[styles.filled, { backgroundColor: colors.primary, left: Math.min(at(from), at(value)), width: Math.abs(at(value) - at(from)) }]} />
        <View pointerEvents="none" style={[styles.thumb, { backgroundColor: colors.primary, left: at(value) - 9 }]} />
      </View>
      <Text style={[styles.sliderValue, { color: colors.onSurface }]}>{format(value)}</Text>
    </View>
  );
}

/** The card of one tool. It takes the place of the timeline, so the picture stays in view. */
export function Panel({ title, onDone, action, children }: { title: string; onDone: () => void; action?: ReactNode; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.outlineVariant }]}>
      <View style={styles.panelHead}>
        <Text style={[styles.panelTitle, { color: colors.onSurface }]}>{title}</Text>
        {action}
        <RoundButton icon={Check} label="Done" onPress={onDone} size={38} />
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  round: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  tool: { width: 46, height: 46, borderRadius: 23, borderWidth: StyleSheet.hairlineWidth, borderColor: glass.line, alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pill: { flexShrink: 1, maxWidth: 262 /* five tools */, height: 58, borderRadius: 29, backgroundColor: glass.fill, overflow: 'hidden' },
  pillRow: { alignItems: 'center', gap: 5, paddingHorizontal: 6 },
  chip: { height: 38, paddingHorizontal: 16, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sliderName: { width: 78, fontSize: 13 },
  slider: { flex: 1, height: 44, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2 },
  filled: { position: 'absolute', height: 4, borderRadius: 2 },
  thumb: { position: 'absolute', width: 18, height: 18, borderRadius: 9 },
  sliderValue: { width: 48, fontSize: 13, textAlign: 'right', fontVariant: ['tabular-nums'] },
  panel: { flex: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 10 },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  panelTitle: { flex: 1, fontSize: 17, fontWeight: '600' },
});
