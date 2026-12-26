import * as MediaLibrary from 'expo-media-library';
import { Clapperboard, Pause, Play, Volume2, VolumeX, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, Portal, ProgressBar, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dropClip, editCancel, editExport, editFrames, EditPlayer, type EditPlayerRef, editProbe, LookView } from '../../../modules/camera-looks/index';
import { showToast } from '../../components/Toast';
import { FILTER_NAMES, isLut, matrixFor, useLuts } from '../studio/looks';
import { Chip, RoundButton, Slider } from '../studio/components/ui';
import { NO_ADJUST } from './photoRecipe';
import { onePlan } from './onePlan';
import { useThumb } from './Thumb';
import { formatLength, type GalleryItem } from './useGallery';

type Props = { item: GalleryItem; onClose: () => void; onSaved: () => void; onStudio: () => void };
const SHORTEST = 0.5; // seconds

/** Trim, mute and a look for one video, saved as a new video. Anything more goes to Studio. */
export function VideoQuickEdit({ item, onClose, onSaved, onStudio }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const player = useRef<EditPlayerRef>(null);
  const thumb = useThumb(item);
  const luts = useLuts();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [frames, setFrames] = useState<string[]>([]);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(item.seconds);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [look, setLook] = useState('Original');
  const [amount, setAmount] = useState(1);
  const [percent, setPercent] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const touched = start > 0.05 || end < item.seconds - 0.05 || muted || look !== 'Original';

  useEffect(() => {
    let here = true;
    editProbe(item.uri).then(
      (f) => here && setSize({ width: f.width, height: f.height }),
      (e: Error) => here && showToast('error', 'Cannot open this video', e.message),
    );
    editFrames(item.uri).then(
      (f) => here && setFrames(f.pictures),
      () => {},
    );
    return () => {
      here = false;
    };
  }, [item.uri]);

  const back = useRef(() => true);
  back.current = () => {
    if (percent !== null) return true;
    if (touched) setLeaving(true);
    else onClose();
    return true;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => back.current());
    return () => sub.remove();
  }, []);

  const clip = size && { uri: item.uri, width: size.width, height: size.height, start, end, volume: muted ? 0 : 1, look, lookAmount: amount, matrix: matrixFor(look, amount, NO_ADJUST) };

  async function save() {
    if (!clip) return;
    setPlaying(false);
    setPercent(0);
    try {
      const short = Math.min(1080, Math.min(clip.width, clip.height));
      const bitrate = Math.round(short * short * (16 / 9) * 30 * 0.12);
      const uri = await editExport(onePlan(clip), { short, fps: 30, bitrate, small: false, soundOnly: false, name: `Trim ${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}` }, setPercent);
      await MediaLibrary.Asset.create(uri);
      await dropClip(uri).catch(() => {});
      showToast('success', 'Saved as a new video');
      onSaved();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!/cancel/i.test(message)) showToast('error', 'Not saved', message);
    } finally {
      setPercent(null);
    }
  }

  const looks = [...FILTER_NAMES.map((n) => ({ id: n, name: n })), ...luts.luts.map((l) => ({ id: l.path, name: l.name }))];

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.head}>
        <RoundButton icon={X} label="Close" onPress={() => back.current()} motion="spin" />
        <Text style={[styles.title, { color: colors.onSurface }]}>Quick edit</Text>
        <Button mode="contained" onPress={() => void save()} disabled={!touched || !clip || percent !== null}>
          Save copy
        </Button>
      </View>

      <Pressable style={styles.area} onPress={() => setPlaying((p) => !p)} accessibilityLabel={playing ? 'Pause' : 'Play'}>
        {clip ? (
          <EditPlayer
            ref={player}
            style={StyleSheet.absoluteFill}
            plan={onePlan(clip)}
            playing={playing}
            onTick={(e) => setTime(e.nativeEvent.time)}
            onEnded={() => {
              setPlaying(false);
              setTime(0);
              void player.current?.seek(0);
            }}
            onFail={(e) => showToast('error', 'Cannot play this video', e.nativeEvent.message)}
          />
        ) : thumb ? (
          <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Pressable>

      <View style={[styles.panel, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.row}>
          <RoundButton icon={playing ? Pause : Play} label={playing ? 'Pause' : 'Play'} onPress={() => setPlaying((p) => !p)} />
          <Text style={[styles.time, { color: colors.onSurface }]}>
            {formatLength(time)} / {formatLength(end - start)}
          </Text>
          <View style={{ flex: 1 }} />
          <RoundButton icon={muted ? VolumeX : Volume2} label={muted ? 'Sound on' : 'Mute'} onPress={() => setMuted((m) => !m)} motion="wiggle" />
          <RoundButton icon={Clapperboard} label="More in Studio" onPress={onStudio} motion="wiggle" />
        </View>
        <TrimBar
          frames={frames}
          length={item.seconds}
          start={start}
          end={end}
          onChange={(s, e) => {
            setPlaying(false);
            setStart(s);
            setEnd(e);
          }}
        />
        <Text style={[styles.label, { color: colors.onSurfaceVariant }]}>
          Keep {formatLength(start)} to {formatLength(end)}
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.looks}>
          {looks.map((l) => {
            const on = l.id === look;
            return (
              <Pressable key={l.id} onPress={() => (setLook(l.id), setAmount(1))} accessibilityRole="button" accessibilityState={{ selected: on }} style={styles.look}>
                <View style={[styles.lookPicture, { borderColor: on ? colors.primary : 'transparent', backgroundColor: colors.surfaceVariant }]}>
                  <LookView style={StyleSheet.absoluteFill} matrix={matrixFor(l.id, 1, NO_ADJUST)} lut={isLut(l.id) ? l.id : null} lutAmount={1}>
                    {thumb && <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} />}
                  </LookView>
                </View>
                <Text numberOfLines={1} style={{ fontSize: 11, color: on ? colors.primary : colors.onSurface, fontWeight: on ? '700' : '500' }}>
                  {l.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {look !== 'Original' && <Slider name="Strength" value={amount} min={0} max={1} format={(v) => `${Math.round(v * 100)}%`} onChange={setAmount} />}
      </View>

      {percent !== null && (
        <View style={[StyleSheet.absoluteFill, styles.shade]}>
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={{ color: colors.onSurface, fontSize: 16, fontWeight: '600' }}>Saving… {Math.round(percent)}%</Text>
            <ProgressBar progress={percent / 100} color={colors.primary} style={{ marginVertical: 14 }} />
            <Chip label="Cancel" on={false} onPress={() => editCancel()} />
          </View>
        </View>
      )}

      <Portal>
        <Dialog visible={leaving} onDismiss={() => setLeaving(false)}>
          <Dialog.Title>Throw away the changes?</Dialog.Title>
          <Dialog.Actions>
            <Button onPress={() => setLeaving(false)}>Keep editing</Button>
            <Button textColor={colors.error} onPress={onClose}>
              Throw away
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

/** The video's pictures in a row with a handle at each end: drag them to choose what to keep. */
function TrimBar({ frames, length, start, end, onChange }: { frames: string[]; length: number; start: number; end: number; onChange: (start: number, end: number) => void }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const now = useRef({ w, length, start, end, onChange, from: 0 });
  Object.assign(now.current, { w, length, start, end, onChange });
  const make = (which: 'start' | 'end') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => (now.current.from = which === 'start' ? now.current.start : now.current.end),
      onPanResponderMove: (_, g) => {
        const n = now.current;
        if (!n.w) return;
        const t = n.from + (g.dx / n.w) * n.length;
        if (which === 'start') n.onChange(Math.max(0, Math.min(n.end - SHORTEST, t)), n.end);
        else n.onChange(n.start, Math.min(n.length, Math.max(n.start + SHORTEST, t)));
      },
    });
  const grips = useRef({ start: make('start'), end: make('end') }).current;
  const left = length ? (start / length) * w : 0;
  const right = length ? (end / length) * w : w;
  return (
    <View style={styles.trim} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={[styles.strip, { backgroundColor: colors.surfaceVariant }]}>
        {frames.map((f, i) => (
          <Image key={i} source={{ uri: f }} style={{ flex: 1, height: '100%' }} />
        ))}
      </View>
      <View pointerEvents="none" style={[styles.dim, { left: 0, width: left }]} />
      <View pointerEvents="none" style={[styles.dim, { left: right, right: 0 }]} />
      <View pointerEvents="none" style={[styles.kept, { left, width: right - left, borderColor: colors.primary }]} />
      <View {...grips.start.panHandlers} hitSlop={16} accessibilityLabel="Start of the trim" style={[styles.grip, { left: left - 10, backgroundColor: colors.primary }]} />
      <View {...grips.end.panHandlers} hitSlop={16} accessibilityLabel="End of the trim" style={[styles.grip, { left: right - 10, backgroundColor: colors.primary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: '700' },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  panel: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, paddingHorizontal: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12.5 },
  trim: { height: 56, justifyContent: 'center', marginHorizontal: 10 },
  strip: { height: 48, flexDirection: 'row', borderRadius: 8, overflow: 'hidden' },
  dim: { position: 'absolute', top: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.6)' },
  kept: { position: 'absolute', top: 2, bottom: 2, borderWidth: 3, borderRadius: 8 },
  grip: { position: 'absolute', top: 0, bottom: 0, width: 20, borderRadius: 6 },
  looks: { gap: 10 },
  look: { width: 60, alignItems: 'center', gap: 3 },
  lookPicture: { width: 56, height: 56, borderRadius: 12, borderWidth: 2.5, overflow: 'hidden' },
  shade: { backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  card: { width: 280, borderRadius: 24, padding: 20, alignItems: 'stretch' },
});
