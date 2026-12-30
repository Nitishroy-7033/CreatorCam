import { Check, RefreshCw, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { Sheet } from '../../../components/Sheet';
import { getShootList } from '../../studio/computer';
import type { ShootList, Shot } from '../../studio/model/handoff';
import { ACCENT } from '../constants';

/** The shot that is recorded next, with the list it is from. */
export type PickedShot = { list: ShootList; shot: Shot };

const lengthOf = (s: Shot) => (s.seconds ? `About ${Math.max(1, Math.round(s.seconds))} s` : 'Any length');
export const nameOf = (s: Shot) => s.text || 'A clip for an empty space';

/** What the project in OneClick still needs. A tap picks the shot to record next. */
export function ShotSheet({ visible, onClose, picked, onPick }: { visible: boolean; onClose: () => void; picked: PickedShot | null; onPick: (p: PickedShot | null) => void }) {
  const [list, setList] = useState<ShootList | null>(null);
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setList(null);
    setProblem('');
    getShootList().then(
      (l) => alive && setList(l),
      (e) => alive && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, [visible, round]);

  return (
    <Sheet visible={visible} title="Shoot List" onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.hint} numberOfLines={1}>{list ? `“${list.project.name}” in OneClick` : 'From OneClick on your computer'}</Text>
        <Pressable onPress={() => setRound((n) => n + 1)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Load the list again">
          <AnimatedIcon icon={RefreshCw} size={18} color="#FFF" motion="spin" trigger={round} />
        </Pressable>
      </View>
      {problem ? (
        <Text style={styles.note}>{problem}.</Text>
      ) : !list ? (
        <ActivityIndicator color={ACCENT} style={styles.wait} />
      ) : !list.shots.length ? (
        <Text style={styles.note}>Nothing is missing. Ask for a shot on the computer, in the library page “Phone”.</Text>
      ) : (
        <ScrollView style={styles.list}>
          {list.shots.map((shot) => {
            const on = picked?.shot.id === shot.id;
            return (
              <Pressable
                key={shot.id}
                style={[styles.row, on && styles.rowOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  onPick(on ? null : { list, shot });
                  onClose();
                }}
              >
                <View style={styles.words}>
                  <Text style={styles.text}>{nameOf(shot)}</Text>
                  <Text style={styles.small}>{lengthOf(shot)}</Text>
                </View>
                {on && <Check size={18} color={ACCENT} />}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </Sheet>
  );
}

/** Stays over the camera while a shot is picked, also while it records, so the line can be read. */
export function ShotBanner({ picked, top, recording, onClear }: { picked: PickedShot; top: number; recording: boolean; onClear: () => void }) {
  return (
    <View style={[styles.banner, { top }]} pointerEvents="box-none">
      <View style={styles.words}>
        <Text style={styles.text} numberOfLines={4}>{nameOf(picked.shot)}</Text>
        <Text style={styles.small}>{lengthOf(picked.shot)}</Text>
      </View>
      {!recording && (
        <Pressable onPress={onClear} hitSlop={12} accessibilityRole="button" accessibilityLabel="Stop recording for the shoot list">
          <X size={18} color="#FFF" />
        </Pressable>
      )}
    </View>
  );
}

/** Asks what to do with the clip that was just recorded for a shot. */
export function ShotDone({ picked, visible, onSend, onAgain }: { picked: PickedShot | null; visible: boolean; onSend: () => void; onAgain: () => void }) {
  return (
    <Sheet visible={visible} title="Use this take?" onClose={onAgain}>
      <Text style={styles.text}>{picked ? nameOf(picked.shot) : ''}</Text>
      <Text style={styles.note}>The clip is saved on the phone in any case.</Text>
      <View style={styles.buttons}>
        <Pressable style={styles.button} onPress={onAgain} accessibilityRole="button">
          <Text style={styles.text}>Record Again</Text>
        </Pressable>
        <Pressable style={[styles.button, styles.main]} onPress={onSend} accessibilityRole="button">
          <Text style={styles.mainText}>Send to OneClick</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 },
  hint: { flex: 1, color: 'rgba(255,255,255,0.55)', fontSize: 13 },
  note: { color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 20, marginVertical: 10 },
  wait: { marginVertical: 24 },
  list: { maxHeight: 360 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 6, borderRadius: 12, borderWidth: 1, borderColor: 'transparent', backgroundColor: 'rgba(255,255,255,0.08)' },
  rowOn: { borderColor: ACCENT },
  words: { flex: 1, gap: 2 },
  text: { color: '#FFF', fontSize: 15, lineHeight: 21 },
  small: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  banner: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.6)' },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 8 },
  button: { flex: 1, alignItems: 'center', paddingVertical: 13, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)' },
  main: { backgroundColor: ACCENT },
  mainText: { color: '#000', fontSize: 15, fontWeight: '700' },
});
