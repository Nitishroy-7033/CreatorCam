import { type ReactNode, useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

const ACCENT = '#FF9500';

export type Option<T> = {
  value: T;
  /** Read aloud by screen readers. */
  label: string;
  /** Main part of the card: an icon, a drawn shape or a big value. */
  visual: (on: boolean) => ReactNode;
  /** Small text under it. */
  caption?: string;
};

/** Big value with a small unit, like "12 MP". */
export function BigValue({ value, unit, on }: { value: string; unit?: string; on: boolean }) {
  return (
    <View style={styles.valueRow}>
      <Text style={[styles.value, on && styles.accent]}>{value}</Text>
      {unit && <Text style={[styles.unit, on && styles.accent]}>{unit}</Text>}
    </View>
  );
}

function Card<T>({ option, on, onPress }: { option: Option<T>; on: boolean; onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const wasOn = useRef(on);

  // A small bounce on the card that has just been picked.
  useEffect(() => {
    if (on && !wasOn.current) {
      scale.setValue(0.92);
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 12 }).start();
    }
    wasOn.current = on;
  }, [on, scale]);

  return (
    <Pressable
      style={styles.slot}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={option.label}
    >
      <Animated.View style={[styles.card, on && styles.cardOn, { transform: [{ scale }] }]}>
        <View style={styles.visual}>{option.visual(on)}</View>
        {option.caption && (
          <Text style={[styles.caption, on && styles.accent]} numberOfLines={1} adjustsFontSizeToFit>
            {option.caption}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** One row of equal cards to pick a single option from. */
export function OptionCards<T>({ options, value, onPick }: { options: Option<T>[]; value: T; onPick: (v: T) => void }) {
  return (
    <View style={styles.row}>
      {options.map((o) => (
        <Card key={o.label} option={o} on={o.value === value} onPress={() => onPick(o.value)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  slot: { flex: 1 },
  card: {
    height: 104,
    paddingHorizontal: 6,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  cardOn: { borderColor: ACCENT, backgroundColor: 'rgba(255,149,0,0.14)' },
  visual: { height: 44, alignItems: 'center', justifyContent: 'center' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  value: { color: '#FFF', fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '700' },
  caption: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '500' },
  accent: { color: ACCENT },
});
