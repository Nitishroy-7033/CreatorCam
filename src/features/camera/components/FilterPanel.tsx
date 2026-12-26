import { Check, FilePlus, Pencil, Trash2, X } from 'lucide-react-native';
import { type ComponentRef, type ReactNode, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { type ColorMatrix, LookView } from '../../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { showToast } from '../../../components/Toast';
import { styles as camera } from '../CameraScreen.styles';
import { ACCENT, BUTTON_BG, SAMPLE_COLORS } from '../constants';
import { ADJUST_CONTROLS, type Adjust, FILTERS, NO_ADJUST } from '../data/filters';
import type { Luts } from '../data/useLuts';
import { messageOf } from '../utils';
import { BeautySlider } from './BeautyPanel';

type Props = {
  luts: Luts;
  value: string;
  onChange: (key: string) => void;
  /** Undoes everything since the panel was opened. */
  onCancel: () => void;
  onKeep: () => void;
  /** What the camera sees now (or the last photo), without a filter, shown in the tiles. */
  sample: string | null;
  adjust: Adjust;
  onAdjust: (a: Adjust) => void;
  /** Holding a tile shows that look full screen; null when let go. */
  onPeek: (key: string | null) => void;
};

/** The row of looks under the picture: built-in filters, the user's own .cube files, and how strong the look is. */
export function FilterPanel({ luts, value, onChange, onCancel, onKeep, sample, adjust, onAdjust, onPeek }: Props) {
  const [tab, setTab] = useState<'Filters' | 'Adjust'>('Filters');
  const [adjustKey, setAdjustKey] = useState<keyof Adjust>('brightness');
  const adjusted = ADJUST_CONTROLS.some((c) => adjust[c.key] !== 0);
  const [importing, setImporting] = useState(false);
  const [newName, setNewName] = useState<string | null>(null); // while a look is renamed
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const own = luts.find(value);

  const picture = sample ? (
    <Image source={{ uri: sample }} resizeMethod="resize" style={StyleSheet.absoluteFill} />
  ) : (
    SAMPLE_COLORS.map((c) => <View key={c} style={{ flex: 1, backgroundColor: c }} />)
  );
  const tile = (key: string, name: string, look: { matrix?: ColorMatrix | null; lut?: string }): ReactNode => (
    <Pressable
      key={key}
      onPress={() => onChange(key)}
      onLongPress={() => onPeek(key)}
      onPressOut={() => onPeek(null)}
      delayLongPress={250}
      style={[camera.filterItem, styles.item]} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: key === value }}>
      <View style={[camera.filterThumb, styles.thumb, key === value && camera.filterThumbOn]}>
        <LookView {...look} style={StyleSheet.absoluteFill}>
          {picture}
        </LookView>
      </View>
      <Text numberOfLines={1} style={[camera.filterName, styles.name, key === value && { color: ACCENT }]}>{name}</Text>
    </Pressable>
  );

  const add = async () => {
    if (importing) return;
    setImporting(true);
    try {
      const added = await luts.add();
      if (added) {
        onChange(added.path);
        setTimeout(() => row.current?.scrollToEnd(), 150);
      }
    } catch (e) {
      showToast('error', 'LUT not added', messageOf(e));
    } finally {
      setImporting(false);
    }
  };

  const saveName = () => {
    const name = newName?.trim();
    if (own && name) luts.rename(own.path, name);
    setNewName(null);
  };

  return (
    <View style={camera.filterPanel}>
      <View style={camera.filterHead}>
        <Pressable hitSlop={12} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Undo">
          <AnimatedIcon icon={X} size={22} motion="spin" />
        </Pressable>
        {newName !== null ? (
          <TextInput value={newName} onChangeText={setNewName} onSubmitEditing={saveName} onBlur={saveName} autoFocus selectTextOnFocus maxLength={24} style={styles.input} accessibilityLabel="Name of the look" />
        ) : (
          <View style={styles.title}>
            <Text style={camera.filterTitle} numberOfLines={1}>{luts.nameOf(value)}</Text>
            {own && (
              <>
                <Pressable hitSlop={10} onPress={() => setNewName(own.name)} accessibilityRole="button" accessibilityLabel="Rename look">
                  <AnimatedIcon icon={Pencil} size={16} motion="wiggle" />
                </Pressable>
                <Pressable
                  hitSlop={10}
                  onPress={() => {
                    onChange('Original');
                    luts.remove(own.path);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Delete look"
                >
                  <AnimatedIcon icon={Trash2} size={16} motion="wiggle" />
                </Pressable>
              </>
            )}
          </View>
        )}
        <Pressable hitSlop={12} onPress={onKeep} accessibilityRole="button" accessibilityLabel="Keep">
          <AnimatedIcon icon={Check} size={22} color={ACCENT} />
        </Pressable>
      </View>

      <View style={styles.tabs}>
        {(['Filters', 'Adjust'] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} hitSlop={8} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
            <Text style={[styles.tab, tab === t && styles.tabOn]}>{t}</Text>
            <View style={[styles.tabLine, tab === t && { backgroundColor: ACCENT }]} />
          </Pressable>
        ))}
      </View>

      {tab === 'Adjust' ? (
        <>
          <BeautySlider
            key={adjustKey}
            name={ADJUST_CONTROLS.find((c) => c.key === adjustKey)?.name ?? ''}
            min={-50}
            max={50}
            value={adjust[adjustKey]}
            onChange={(v) => onAdjust({ ...adjust, [adjustKey]: v })}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {ADJUST_CONTROLS.map((c) => {
              const on = c.key === adjustKey;
              return (
                <Pressable key={c.key} onPress={() => setAdjustKey(c.key)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityLabel={`${c.name}, ${adjust[c.key]}`}>
                  <Text style={[styles.chipText, on && { color: '#000' }]}>{c.name}{adjust[c.key] !== 0 ? ` ${adjust[c.key] > 0 ? '+' : ''}${adjust[c.key]}` : ''}</Text>
                </Pressable>
              );
            })}
            {adjusted && (
              <Pressable onPress={() => onAdjust(NO_ADJUST)} style={styles.chip} accessibilityRole="button" accessibilityLabel="Reset adjust">
                <Text style={styles.chipText}>Reset</Text>
              </Pressable>
            )}
          </ScrollView>
        </>
      ) : (
        <>
      {value !== 'Original' && <BeautySlider name="Strength" value={luts.amountOf(value)} onChange={(v) => luts.setAmount(value, v)} />}

      <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={camera.filterRow}>
        <Pressable onPress={add} style={camera.filterItem} accessibilityRole="button" accessibilityLabel="Import a .cube LUT">
          <View style={[camera.filterThumb, styles.add]}>
            <AnimatedIcon icon={FilePlus} size={22} color={ACCENT} trigger={importing} />
          </View>
          <Text style={camera.filterName}>Import</Text>
        </Pressable>
        {FILTERS.map((f) => tile(f.name, f.name, { matrix: f.matrix }))}
        {luts.luts.map((l) => tile(l.path, l.name, { lut: l.path }))}
      </ScrollView>
      <Text style={styles.hint}>Hold a look to see it full screen</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  name: { maxWidth: 84, textAlign: 'center' },
  item: { width: 84 },
  thumb: { width: 78, height: 96, borderRadius: 12 },
  tabs: { flexDirection: 'row', justifyContent: 'center', gap: 36 },
  tab: { color: '#CCC', fontSize: 15, fontWeight: '600', paddingBottom: 4 },
  tabOn: { color: ACCENT },
  tabLine: { height: 2, borderRadius: 1, backgroundColor: 'transparent' },
  chips: { gap: 8, paddingHorizontal: 16 },
  chip: { paddingHorizontal: 14, height: 30, borderRadius: 15, justifyContent: 'center', backgroundColor: BUTTON_BG },
  chipOn: { backgroundColor: ACCENT },
  chipText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  hint: { color: '#999', fontSize: 11, textAlign: 'center' },
  title: { flexDirection: 'row', alignItems: 'center', gap: 14, maxWidth: '70%' },
  add: { alignItems: 'center', justifyContent: 'center', backgroundColor: BUTTON_BG, borderColor: 'rgba(255,255,255,0.35)', borderStyle: 'dashed' },
  input: { minWidth: 160, maxWidth: '70%', paddingVertical: 2, color: '#FFF', fontSize: 15, fontWeight: '600', textAlign: 'center', borderBottomWidth: 1, borderBottomColor: ACCENT },
});
