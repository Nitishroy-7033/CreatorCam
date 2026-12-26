import { ArrowLeft, Check } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { ACCENT } from './SettingRows';

export type Choice = {
  value: string;
  label: string;
  /** A short line under the name, e.g. "Smallest files". */
  hint?: string;
  /** A drawing of what this choice does. */
  preview: ReactNode;
};

type Props = {
  title: string;
  /** One or two lines on what the setting changes. */
  description?: string;
  /** Shown above the cards, e.g. the whole top row with the slot being changed. */
  header?: ReactNode;
  /** Shown below the cards, e.g. more controls that belong to this setting. Full width, like a settings section. */
  footer?: ReactNode;
  choices: Choice[];
  value: string;
  onPick: (value: string) => void;
  onBack: () => void;
  /** Cards in one row: 2 for big pictures, 3 for small ones. */
  columns?: 2 | 3;
};

/** A full page for one setting: every choice as a card with a picture. Picking one saves it at once. */
export function ChoicePage({ title, description, header, footer, choices, value, onPick, onBack, columns = 2 }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const gap = 12;
  const cardWidth = (width - 32 - gap * (columns - 1)) / columns;
  const current = choices.find((c) => c.value === value);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <AnimatedIcon icon={ArrowLeft} size={24} motion="nod" />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.title}>{title}</Text>
          {current && <Text style={styles.current}>{current.label}</Text>}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}>
        {description && <Text style={styles.description}>{description}</Text>}
        {header && <View style={styles.extra}>{header}</View>}
        <View style={[styles.grid, { gap }]}>
          {choices.map((c, i) => (
            <ChoiceCard key={c.value} choice={c} on={c.value === value} width={cardWidth} index={i} onPress={() => onPick(c.value)} />
          ))}
        </View>
        {footer && <View style={styles.footer}>{footer}</View>}
      </ScrollView>
    </View>
  );
}

function ChoiceCard({ choice, on, width, index, onPress }: { choice: Choice; on: boolean; width: number; index: number; onPress: () => void }) {
  // Cards rise in one after another when the page opens.
  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 260, delay: 40 + index * 35, useNativeDriver: true }).start();
  }, [enter, index]);
  const rise = enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });

  return (
    <Animated.View style={{ width, opacity: enter, transform: [{ translateY: rise }, { scale: press }] }}>
      <Pressable
        onPress={onPress}
        onPressIn={() => Animated.spring(press, { toValue: 0.96, useNativeDriver: true, speed: 30 }).start()}
        onPressOut={() => Animated.spring(press, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 8 }).start()}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        accessibilityLabel={choice.hint ? `${choice.label}, ${choice.hint}` : choice.label}
        style={[styles.card, on && styles.cardOn]}
      >
        <View style={styles.preview}>{choice.preview}</View>
        <View style={styles.cardText}>
          <View style={styles.cardTextCol}>
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
              {choice.label}
            </Text>
            {choice.hint && (
              <Text style={styles.hint} numberOfLines={2}>
                {choice.hint}
              </Text>
            )}
          </View>
          {on && (
            <View style={styles.tick}>
              <AnimatedIcon icon={Check} size={12} color="#000" strokeWidth={3} motion="pop" trigger={1} />
            </View>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 18, paddingBottom: 14 },
  headerText: { flex: 1 },
  footer: { marginHorizontal: -16, marginTop: 6 }, // a Section brings its own side padding
  title: { color: '#FFF', fontSize: 22, fontWeight: '600' },
  current: { color: ACCENT, fontSize: 13, marginTop: 2 },
  description: { color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 20, marginBottom: 16, marginHorizontal: 4 },
  extra: { marginBottom: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { borderRadius: 18, backgroundColor: '#1C1C1E', overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  cardOn: { borderColor: ACCENT },
  preview: { aspectRatio: 1.25, backgroundColor: '#111113', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cardText: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  cardTextCol: { flex: 1 },
  label: { color: '#FFF', fontSize: 14, fontWeight: '600' },
  labelOn: { color: ACCENT },
  hint: { color: 'rgba(255,255,255,0.5)', fontSize: 11.5, marginTop: 2 },
  tick: { width: 20, height: 20, borderRadius: 10, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
});
