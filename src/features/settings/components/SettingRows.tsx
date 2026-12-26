import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { type Settings, useCameraSettings } from '../CameraSettings';

export const ACCENT = '#FF9500';

export type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** A titled group of rows on one dark card. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

/** Icon, title, optional hint, and whatever goes on the right. */
export function RowShell({
  icon,
  title,
  hint,
  right,
  onPress,
  last,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  right?: ReactNode;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, !last && styles.rowLine, pressed && onPress && styles.rowPressed]}>
      <View style={styles.rowIcon}>
        <AnimatedIcon icon={icon} size={17} color="#FFF" />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      {right}
    </Pressable>
  );
}

/** On/off row bound to one boolean setting. `allow` is asked before it is turned on, and can say no. */
export function ToggleRow({ k, icon, title, hint, last, allow }: { k: BoolKey; icon: LucideIcon; title: string; hint?: string; last?: boolean; allow?: () => Promise<boolean> }) {
  const s = useCameraSettings();
  const change = async (on: boolean) => {
    if (!on || !allow || (await allow())) s.set(k, on);
  };
  return (
    <RowShell
      icon={icon}
      title={title}
      hint={hint}
      last={last}
      onPress={() => void change(!s[k])}
      right={<Switch value={s[k]} onValueChange={(v) => void change(v)} trackColor={{ true: ACCENT, false: '#3A3A3C' }} thumbColor="#FFF" />}
    />
  );
}

/** Row that opens its own page. Shows the current value, and a small picture of it when given. */
export function LinkRow({
  icon,
  title,
  hint,
  value,
  thumb,
  onPress,
  last,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  value?: string;
  thumb?: ReactNode;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <RowShell
      icon={icon}
      title={title}
      hint={hint}
      last={last}
      onPress={onPress}
      right={
        <View style={styles.valueWrap}>
          {thumb}
          {value !== undefined && <Text style={styles.value} numberOfLines={1}>{value}</Text>}
          <ChevronRight size={18} color="rgba(255,255,255,0.4)" />
        </View>
      }
    />
  );
}


const styles = StyleSheet.create({
  section: { marginTop: 18, paddingHorizontal: 16 },
  sectionTitle: { color: ACCENT, fontSize: 12, fontWeight: '700', letterSpacing: 1, marginBottom: 8, marginLeft: 6 },
  card: { borderRadius: 18, backgroundColor: '#1C1C1E', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, minHeight: 56, paddingVertical: 8 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  rowIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: '#FFF', fontSize: 15 },
  rowHint: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  valueWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '45%' },
  value: { color: 'rgba(255,255,255,0.6)', fontSize: 14, flexShrink: 1 },
});
