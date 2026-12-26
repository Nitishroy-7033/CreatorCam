import { FlipHorizontal, Hand } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import { Sheet } from '../../components/Sheet';
import { ACCENT } from '../camera/constants';
import { PROMPTER_SIZES, useCameraSettings } from '../settings/CameraSettings';

/** Write the teleprompter script and pick how it scrolls. */
export function ScriptSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const s = useCameraSettings();
  const [draft, setDraft] = useState(s.prompterScript);
  useEffect(() => {
    if (visible) setDraft(s.prompterScript);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    s.set('prompterScript', draft);
    onClose();
  };
  const words = draft.trim() ? draft.trim().split(/\s+/).length : 0;
  // About 150 words a minute is a normal speaking pace.
  const minutes = words / 150;

  return (
    <Sheet visible={visible} title="Teleprompter" onClose={close}>
      <TextInput
        style={styles.input}
        value={draft}
        onChangeText={setDraft}
        placeholder="Type or paste your script here"
        placeholderTextColor="rgba(255,255,255,0.4)"
        multiline
        textAlignVertical="top"
      />
      <Text style={styles.count}>{words ? `${words} words · about ${minutes < 1 ? `${Math.max(1, Math.round(minutes * 60))} s` : `${minutes.toFixed(1)} min`} to read` : ' '}</Text>

      <Text style={styles.label}>Speed · {s.prompterSpeed}</Text>
      <View style={styles.row}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
          <Pressable key={v} onPress={() => s.set('prompterSpeed', v)} style={[styles.step, v <= s.prompterSpeed && styles.stepOn]} accessibilityLabel={`Speed ${v}`} />
        ))}
      </View>

      <Text style={styles.label}>Text Size</Text>
      <View style={styles.row}>
        {Object.keys(PROMPTER_SIZES).map((k) => (
          <Pressable key={k} onPress={() => s.set('prompterSize', k)} style={[styles.chip, s.prompterSize === k && styles.chipOn]}>
            <Text style={[styles.chipText, s.prompterSize === k && styles.chipTextOn]}>{k}</Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.row, styles.toggle]}>
        <AnimatedIcon icon={Hand} size={18} color="#FFF" motion="wiggle" />
        <Text style={styles.toggleText}>Manual Scroll (drag the text)</Text>
        <Switch value={s.prompterManual} onValueChange={(v) => s.set('prompterManual', v)} trackColor={{ true: ACCENT }} />
      </View>

      <View style={[styles.row, styles.toggle]}>
        <AnimatedIcon icon={FlipHorizontal} size={18} color="#FFF" />
        <Text style={styles.toggleText}>Mirror Text (for a mirror rig)</Text>
        <Switch value={s.prompterMirror} onValueChange={(v) => s.set('prompterMirror', v)} trackColor={{ true: ACCENT }} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 140, maxHeight: 220, borderRadius: 12, padding: 12, color: '#FFF', fontSize: 15, backgroundColor: 'rgba(255,255,255,0.08)' },
  count: { color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 6 },
  label: { color: '#FFF', fontSize: 13, fontWeight: '600', marginTop: 16, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  step: { flex: 1, height: 22, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.12)' },
  stepOn: { backgroundColor: ACCENT },
  chip: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.1)' },
  chipOn: { backgroundColor: ACCENT },
  chipText: { color: '#FFF', fontSize: 13 },
  chipTextOn: { color: '#000', fontWeight: '700' },
  toggle: { marginTop: 16, gap: 10 },
  toggleText: { flex: 1, color: '#FFF', fontSize: 14 },
});
