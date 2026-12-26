import type { LucideIcon } from 'lucide-react-native';
import { useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon, useIconTap, type IconMotion } from '../../../components/AnimatedIcon';
import { ACCENT, BUTTON_BG, SIDE_ON } from '../constants';

export const spring = (value: Animated.Value, toValue: number) =>
  Animated.spring(value, { toValue, useNativeDriver: true, speed: 20, bounciness: 6 });

/** Round icon button that shrinks while pressed and plays its icon motion on every tap. */
export function RoundIcon({
  label,
  icon,
  onPress,
  active,
  motion,
  size = 36,
}: {
  /** Read aloud by screen readers. */
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  active?: boolean;
  motion?: IconMotion;
  size?: number;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const tap = useIconTap();
  return (
    <Pressable
      onPress={() => {
        onPress(); // the action first; the icon motion runs on the native side afterwards
        tap.play();
      }}
      onPressIn={() => spring(scale, 0.85).start()}
      onPressOut={() => spring(scale, 1).start()}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View
        style={[
          styles.roundIcon,
          { width: size, height: size, borderRadius: size / 2, transform: [{ scale }] },
          active && styles.roundIconOn,
        ]}
      >
        <AnimatedIcon icon={icon} size={size * 0.5} color={active ? '#000' : '#FFF'} motion={motion} tap={tap} />
      </Animated.View>
    </Pressable>
  );
}

/** Outlined round button on the side of the picture. Yellow while its effect is on. */
export function SideButton({ label, icon, on, onPress, motion }: { label: string; icon: LucideIcon; on: boolean; onPress: () => void; motion: IconMotion }) {
  const tap = useIconTap();
  const color = on ? SIDE_ON : '#FFF';
  return (
    <Pressable
      onPress={() => {
        onPress();
        tap.play();
      }}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      style={[styles.sideButton, { borderColor: color }]}
    >
      <AnimatedIcon icon={icon} size={16} color={color} motion={motion} tap={tap} />
    </Pressable>
  );
}

/** One tile in the quick settings sheet: icon, name and current value. Orange when switched on. */
export function QuickTile({
  icon,
  name,
  value,
  on,
  motion,
  onPress,
}: {
  icon: LucideIcon;
  name: string;
  value?: string;
  on?: boolean;
  motion?: IconMotion;
  onPress: () => void;
}) {
  const tap = useIconTap();
  return (
    <Pressable
      style={styles.quickItem}
      onPress={() => {
        onPress();
        tap.play();
      }}
      accessibilityRole="button"
      accessibilityLabel={value ? `${name}, ${value}` : name}
    >
      <View style={[styles.moreIcon, on && styles.sheetIconOn]}>
        <AnimatedIcon icon={icon} size={22} strokeWidth={1.75} color={on ? '#000' : '#FFF'} motion={motion} tap={tap} />
      </View>
      <Text style={[styles.moreText, { marginTop: 8 }]} numberOfLines={1}>{name}</Text>
      {value && <Text style={[styles.quickValue, on && { color: ACCENT }]} numberOfLines={1}>{value}</Text>}
    </Pressable>
  );
}

/** One action under a scanned code. */
export function CodeButton({ icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const tap = useIconTap();
  return (
    <Pressable
      hitSlop={8}
      style={styles.codeButton}
      accessibilityRole="button"
      onPress={() => {
        onPress();
        tap.play();
      }}
    >
      <AnimatedIcon icon={icon} size={18} color={ACCENT} tap={tap} />
      <Text style={styles.codeLabel}>{label}</Text>
    </Pressable>
  );
}

/** Small rounded text chip used in the top bar (HDR, 4K, RAW, ratio). */
export function Chip({ label, onPress, active }: { label: string; onPress?: () => void; active?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={[styles.chip, active && styles.chipOn]}>
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  roundIcon: { alignItems: 'center', justifyContent: 'center', backgroundColor: BUTTON_BG },
  roundIconOn: { backgroundColor: ACCENT },
  sideButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },  quickItem: { width: '25%', alignItems: 'center' },
  moreIcon: {
    width: 50,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },  sheetIconOn: { backgroundColor: ACCENT },
  moreText: { color: '#FFF', fontSize: 12, fontWeight: '500' },
  quickValue: { color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 2 },
  codeButton: { alignItems: 'center', gap: 4, minWidth: 56 },
  codeLabel: { color: '#FFF', fontSize: 12 },
  chip: {
    minWidth: 48,
    height: 36, // same as the round buttons
    paddingHorizontal: 12,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BUTTON_BG,
  },  chipOn: { backgroundColor: ACCENT },
  chipText: { color: '#FFF', fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  chipTextOn: { color: '#000' },
});
