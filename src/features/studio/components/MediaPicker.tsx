import { Images, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { editPick, editProbe } from '../../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { showToast } from '../../../components/Toast';
import type { VlogClip, VlogFolder } from '../../vlog/useVlog';
import { formatTime } from '../clock';
import { newClip, type StudioClip } from '../model/project';
import { loadVlogFolders } from '../storage';
import { RoundButton } from './ui';

/** Clips that were picked, and the size of the first one, to choose the canvas of a new project. */
export type Picked = { clips: StudioClip[]; width: number; height: number };
type Props = { onPick: (picked: Picked) => void; onClose: () => void };

const COLUMNS = 3;
const GAP = 8;

/** Lets the user pick phone files. Null when nothing usable was picked. */
export async function pickFromPhone(): Promise<Picked | null> {
  const { files, failed } = await editPick('media');
  if (failed) showToast('warning', `${failed} ${failed === 1 ? 'file' : 'files'} left out`, 'They are damaged, or this phone cannot open them.');
  const good = files.filter((f) => f.kind !== 'audio');
  if (!good.length) return null;
  return { clips: good.map((f) => newClip({ uri: f.uri, kind: f.kind as 'video' | 'photo', seconds: f.seconds, width: f.width, height: f.height })), width: good[0].width, height: good[0].height };
}

/** Clips of the app's own vlog folders. Missing files are left out with a message. */
export async function pickVlogClips(from: VlogClip[]): Promise<Picked | null> {
  const found = await Promise.all(from.map((c) => editProbe(c.uri).then((file) => ({ c, file }), () => null)));
  const good = found.filter((f) => f !== null);
  if (good.length < from.length) showToast('warning', `${from.length - good.length} of ${from.length} clips left out`, 'Their files are no longer on the phone.');
  if (!good.length) return null;
  return {
    clips: good.map(({ c, file }) => newClip({ uri: c.uri, kind: 'video', seconds: file.seconds, start: c.start, end: c.end, width: file.width, height: file.height })),
    width: good[0].file.width,
    height: good[0].file.height,
  };
}

/** Full page to pick clips: the vlog folders of this app, and a button for everything else on the phone. */
export function MediaPicker({ onPick, onClose }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [folders, setFolders] = useState<VlogFolder[] | null>(null);
  const [chosen, setChosen] = useState<VlogClip[]>([]);
  const [busy, setBusy] = useState(false);
  const tile = (width - 32 - GAP * (COLUMNS - 1)) / COLUMNS;

  useEffect(() => {
    void loadVlogFolders().then(setFolders);
  }, []);

  async function use(pick: () => Promise<Picked | null>) {
    if (busy) return;
    setBusy(true);
    try {
      const picked = await pick();
      if (picked) onPick(picked);
    } catch (e) {
      showToast('error', 'Could not add', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  const toggle = (clip: VlogClip) => setChosen((all) => (all.some((c) => c.uri === clip.uri) ? all.filter((c) => c.uri !== clip.uri) : [...all, clip]));

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.head}>
        <RoundButton icon={X} label="Close" onPress={onClose} motion="spin" />
        <Text style={[styles.title, { color: colors.onBackground }]}>Add clips</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 96 }]}>
        <Pressable
          onPress={() => use(pickFromPhone)}
          disabled={busy}
          accessibilityRole="button"
          style={[styles.phone, { backgroundColor: colors.primaryContainer }]}
        >
          <AnimatedIcon icon={Images} size={22} color={colors.onPrimaryContainer} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.phoneTitle, { color: colors.onPrimaryContainer }]}>Phone gallery</Text>
            <Text style={{ color: colors.onPrimaryContainer, fontSize: 13 }}>All videos and photos on this phone</Text>
          </View>
        </Pressable>

        {folders === null ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : folders.length === 0 ? (
          <Text style={[styles.empty, { color: colors.onSurfaceVariant }]}>Clips you record in Vlog mode show up here.</Text>
        ) : (
          folders.map((folder) => (
            <View key={folder.id}>
              <Text style={[styles.section, { color: colors.onBackground }]}>{folder.name}</Text>
              <View style={styles.grid}>
                {folder.clips.map((clip) => {
                  const place = chosen.findIndex((c) => c.uri === clip.uri);
                  return (
                    <Pressable
                      key={clip.uri}
                      onPress={() => toggle(clip)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: place >= 0 }}
                      accessibilityLabel={`Clip, ${formatTime(clip.seconds)}`}
                      style={[styles.tile, { width: tile, height: tile * 1.3, backgroundColor: colors.surfaceVariant, borderColor: place >= 0 ? colors.primary : 'transparent' }]}
                    >
                      <Image source={{ uri: clip.picture }} style={StyleSheet.absoluteFill} />
                      <Text style={styles.length}>{formatTime(clip.seconds)}</Text>
                      {place >= 0 && (
                        <View style={[styles.number, { backgroundColor: colors.primary }]}>
                          <Text style={{ color: colors.onPrimary, fontSize: 12, fontWeight: '700' }}>{place + 1}</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {(chosen.length > 0 || busy) && (
        <View style={[styles.foot, { paddingBottom: insets.bottom + 16, backgroundColor: colors.background }]}>
          <Button mode="contained" loading={busy} disabled={busy} onPress={() => use(() => pickVlogClips(chosen))} contentStyle={{ height: 52 }}>
            {busy ? 'Adding…' : `Add ${chosen.length} ${chosen.length === 1 ? 'clip' : 'clips'}`}
          </Button>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  title: { fontSize: 18, fontWeight: '600' },
  scroll: { paddingHorizontal: 16 },
  phone: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 20, padding: 18, marginTop: 8 },
  phoneTitle: { fontSize: 16, fontWeight: '600' },
  section: { fontSize: 15, fontWeight: '600', marginTop: 24, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 14, overflow: 'hidden', borderWidth: 2.5 },
  length: { position: 'absolute', right: 6, bottom: 5, color: '#FFF', fontSize: 12, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  number: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', marginTop: 40, fontSize: 14 },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12 },
});
