import type { LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { ACCENT } from './SettingRows';

type Props<T extends string> = {
  tabs: { key: T; icon: LucideIcon }[];
  value: T;
  onChange: (key: T) => void;
};

/** A row of equal tabs. The open one is filled with the accent colour. */
export function TabBar<T extends string>({ tabs, value, onChange }: Props<T>) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {tabs.map(({ key, icon }) => {
        const on = key === value;
        const color = on ? '#000' : 'rgba(255,255,255,0.7)';
        return (
          <Pressable key={key} style={[styles.tab, on && styles.tabOn]} onPress={() => onChange(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}>
            <AnimatedIcon icon={icon} size={17} color={color} trigger={on} />
            <Text style={[styles.label, { color }]}>{key}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', marginHorizontal: 16, padding: 4, borderRadius: 16, backgroundColor: '#1C1C1E' },
  tab: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12 },
  tabOn: { backgroundColor: ACCENT },
  label: { fontSize: 15, fontWeight: '600' },
});
