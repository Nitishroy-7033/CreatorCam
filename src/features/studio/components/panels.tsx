import { Check, ChevronDown, Mic, Plus, RotateCcw, Square } from 'lucide-react-native';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, useTheme } from 'react-native-paper';

import { editVoiceLevel, editVoiceStart, editVoiceStop, LookView } from '../../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { showToast } from '../../../components/Toast';
import { phone } from '../../settings/phone';
import { formatTime } from '../clock';
import { fontFor } from '../fonts';
import { ADJUST_CONTROLS, FILTER_NAMES, isLut, matrixFor, useLuts } from '../looks';
import { audioLength, clipLength, NO_ADJUST, RATIOS, type CanvasRatio, type StudioAudio, type StudioClip, type StudioText, type TransitionKind } from '../model/project';
import { ClipPicture } from './ClipPicture';
import { Chip, Panel, RoundButton, Slider } from './ui';

type ClipProps = { clip: StudioClip; onChange: (change: Partial<StudioClip>, group?: string) => void; onSettle: () => void; onDone: () => void };
const percent = (v: number) => `${Math.round(v * 100)}%`;

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

export function SpeedPanel({ clip, onChange, onSettle, onDone }: ClipProps) {
  const { colors } = useTheme();
  return (
    <Panel title="Speed" onDone={onDone}>
      <View style={styles.wrap}>
        {SPEEDS.map((s) => (
          <Chip key={s} label={`${s}×`} on={clip.speed === s} onPress={() => onChange({ speed: s })} />
        ))}
      </View>
      {/* The slider runs in doublings, so half speed is as far from the middle as double speed. */}
      <Slider name="Speed" value={Math.log2(clip.speed)} min={-2} max={2} from={0} format={(v) => `${(2 ** v).toFixed(2)}×`} onChange={(v) => onChange({ speed: Math.round(2 ** v * 20) / 20 }, 'speed')} onDone={onSettle} />
      <Text style={{ color: colors.onSurfaceVariant, fontSize: 13 }}>This clip plays for {clipLength(clip).toFixed(1)} s</Text>
    </Panel>
  );
}

export function VolumePanel({ clip, onChange, onSettle, onDone }: ClipProps) {
  return (
    <Panel title="Clip sound" onDone={onDone}>
      <Slider name="Volume" value={clip.volume} min={0} max={1} format={percent} onChange={(volume) => onChange({ volume }, 'volume')} onDone={onSettle} />
      <View style={styles.wrap}>
        <Chip label="Mute" on={clip.volume === 0} onPress={() => onChange({ volume: clip.volume === 0 ? 1 : 0 })} />
      </View>
    </Panel>
  );
}

export function LookPanel({ clip, onChange, onSettle, onDone, onAll }: ClipProps & { onAll: () => void }) {
  const { colors } = useTheme();
  const luts = useLuts();
  // A .cube look can be seen here only on Android 13 and newer. What cannot be seen is not offered.
  const tables = phone().liveLooks;
  const looks = [...FILTER_NAMES.map((name) => ({ id: name, name })), ...(tables ? luts.luts : []).map((l) => ({ id: l.path, name: l.name }))];
  return (
    <Panel title="Look" onDone={onDone} action={<Chip label="Use on all clips" on={false} onPress={onAll} />}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.wide} contentContainerStyle={styles.looks}>
        {looks.map((l) => {
          const on = clip.look === l.id;
          return (
            <Pressable key={l.id} onPress={() => onChange({ look: l.id, lookAmount: 1 })} accessibilityRole="button" accessibilityState={{ selected: on }} style={styles.look}>
              <View style={[styles.lookPicture, { borderColor: on ? colors.primary : 'transparent', backgroundColor: colors.surfaceVariant }]}>
                <LookView style={StyleSheet.absoluteFill} matrix={matrixFor(l.id, 1, NO_ADJUST)} lut={isLut(l.id) ? l.id : null} lutAmount={1}>
                  <ClipPicture clip={clip} />
                </LookView>
              </View>
              <Text style={{ fontSize: 11.5, fontWeight: on ? '700' : '500', color: on ? colors.primary : colors.onSurface }} numberOfLines={1}>
                {l.name}
              </Text>
            </Pressable>
          );
        })}
        {tables && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Import a LUT"
          style={styles.look}
          onPress={() =>
            luts.add().then(
              (l) => l && onChange({ look: l.path, lookAmount: 1 }),
              (e: Error) => showToast('error', 'LUT not added', e.message),
            )
          }
        >
          <View style={[styles.lookPicture, styles.middle, { borderColor: 'transparent', backgroundColor: colors.surfaceVariant }]}>
            <AnimatedIcon icon={Plus} size={20} color={colors.onSurface} motion="spin" />
          </View>
          <Text style={{ fontSize: 11.5, color: colors.onSurface }}>LUT</Text>
        </Pressable>
        )}
      </ScrollView>
      {clip.look !== 'Original' && <Slider name="Strength" value={clip.lookAmount} min={0} max={1} format={percent} onChange={(lookAmount) => onChange({ lookAmount }, 'look')} onDone={onSettle} />}
    </Panel>
  );
}

export function AdjustPanel({ clip, onChange, onSettle, onDone }: ClipProps) {
  return (
    <Panel title="Adjust" onDone={onDone} action={<RoundButton icon={RotateCcw} label="Reset" size={38} motion="spin" onPress={() => onChange({ adjust: NO_ADJUST })} />}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {ADJUST_CONTROLS.map((c) => (
          <Slider key={c.key} name={c.name} value={clip.adjust[c.key] ?? 0} min={-50} max={50} from={0} format={(v) => `${Math.round(v)}`} onChange={(v) => onChange({ adjust: { ...clip.adjust, [c.key]: Math.round(v) } }, `adjust-${c.key}`)} onDone={onSettle} />
        ))}
      </ScrollView>
    </Panel>
  );
}

const CHANGES: { kind: TransitionKind | null; name: string }[] = [
  { kind: null, name: 'None' },
  { kind: 'black', name: 'Through black' },
  { kind: 'white', name: 'Through white' },
  { kind: 'slide', name: 'Slide in' },
  { kind: 'zoom', name: 'Zoom in' },
];

export function TransitionPanel({ clip, onChange, onSettle, onDone, onPlay }: ClipProps & { onPlay: () => void }) {
  const t = clip.transition;
  return (
    <Panel title="Transition" onDone={onDone} action={<Chip label="Play" on={false} onPress={onPlay} />}>
      <View style={styles.wrap}>
        {CHANGES.map((c) => (
          <Chip key={c.name} label={c.name} on={(t?.kind ?? null) === c.kind} onPress={() => onChange({ transition: c.kind ? { kind: c.kind, seconds: t?.seconds ?? 0.6 } : null })} />
        ))}
      </View>
      {t && <Slider name="Length" value={t.seconds} min={0.2} max={1.5} format={(v) => `${v.toFixed(1)} s`} onChange={(v) => onChange({ transition: { ...t, seconds: Math.round(v * 10) / 10 } }, 'transition')} onDone={onSettle} />}
    </Panel>
  );
}

export function CanvasPanel({ ratio, onRatio, onDone }: { ratio: CanvasRatio; onRatio: (r: CanvasRatio) => void; onDone: () => void }) {
  const { colors } = useTheme();
  return (
    <Panel title="Canvas" onDone={onDone}>
      <View style={[styles.wrap, { justifyContent: 'space-around' }]}>
        {(Object.keys(RATIOS) as CanvasRatio[]).map((r) => {
          const color = r === ratio ? colors.primary : colors.outline;
          return (
            <Pressable key={r} onPress={() => onRatio(r)} accessibilityRole="button" accessibilityState={{ selected: r === ratio }} style={styles.canvas}>
              <View style={styles.canvasBox}>
                <View style={{ borderWidth: 2, borderRadius: 7, borderColor: color, width: RATIOS[r] >= 1 ? 56 : 56 * RATIOS[r], height: RATIOS[r] >= 1 ? 56 / RATIOS[r] : 56 }} />
              </View>
              <Text style={{ color: r === ratio ? colors.primary : colors.onSurface, fontWeight: '600', fontSize: 13 }}>{r}</Text>
            </Pressable>
          );
        })}
      </View>
    </Panel>
  );
}

const COLORS = ['#FFFFFF', '#000000', '#FFD60A', '#FF453A', '#FF7AB6', '#BF5AF2', '#0A84FF', '#30D158'];
// Families that every Android phone has. The export draws with the same names.
export const FONTS = [
  { family: 'sans-serif', name: 'Clean' },
  { family: 'sans-serif-condensed', name: 'Narrow' },
  { family: 'serif', name: 'Serif' },
  { family: 'monospace', name: 'Typed' },
  { family: 'cursive', name: 'Hand' },
];

function Swatches({ value, none, onPick }: { value: string | null; none?: boolean; onPick: (c: string | null) => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.swatches}>
      {none && <Chip label="None" on={value === null} onPress={() => onPick(null)} />}
      {COLORS.map((c) => (
        <Pressable key={c} onPress={() => onPick(c)} hitSlop={5} accessibilityRole="button" accessibilityLabel={`Color ${c}`} accessibilityState={{ selected: c === value }} style={[styles.swatch, { backgroundColor: c, borderColor: c === value ? colors.primary : colors.outlineVariant, borderWidth: c === value ? 3 : 1 }]} />
      ))}
    </ScrollView>
  );
}

export function TextPanel({ text, onChange, onDone }: { text: StudioText; onChange: (change: Partial<StudioText>, group?: string) => void; onDone: () => void }) {
  const { colors } = useTheme();
  return (
    <Panel title="Text" onDone={onDone}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        <TextInput
          autoFocus={!text.text}
          multiline
          maxLength={200}
          value={text.text}
          onChangeText={(t) => onChange({ text: t }, 'text-words')}
          placeholder="Write something"
          placeholderTextColor={colors.onSurfaceVariant}
          style={[styles.input, { color: colors.onSurface, backgroundColor: colors.surfaceVariant }]}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.swatches}>
          {FONTS.map((f) => (
            <Chip key={f.family} label={f.name} font={fontFor(f.family)} on={text.font === f.family} onPress={() => onChange({ font: f.family })} />
          ))}
        </ScrollView>
        <Text style={[styles.label, { color: colors.onSurfaceVariant }]}>Letters</Text>
        <Swatches value={text.color} onPick={(c) => c && onChange({ color: c })} />
        <Text style={[styles.label, { color: colors.onSurfaceVariant }]}>Background</Text>
        <Swatches none value={text.back} onPick={(back) => onChange({ back })} />
        <View style={styles.wrap}>
          {(['left', 'center', 'right'] as const).map((a) => (
            <Chip key={a} label={a[0].toUpperCase() + a.slice(1)} on={text.align === a} onPress={() => onChange({ align: a })} />
          ))}
        </View>
      </ScrollView>
    </Panel>
  );
}

export function AudioPanel({ audio, onChange, onSettle, onDone }: { audio: StudioAudio; onChange: (change: Partial<StudioAudio>, group?: string) => void; onSettle: () => void; onDone: () => void }) {
  const most = Math.max(0.1, Math.min(5, audioLength(audio) / 2));
  const seconds = (v: number) => `${v.toFixed(1)} s`;
  return (
    <Panel title={audio.kind === 'voice' ? 'Voice' : audio.kind === 'video' ? 'Sound of a clip' : 'Music'} onDone={onDone}>
      <Slider name="Volume" value={audio.volume} min={0} max={1} format={percent} onChange={(volume) => onChange({ volume }, 'audio-volume')} onDone={onSettle} />
      <Slider name="Fade in" value={Math.min(audio.fadeIn, most)} min={0} max={most} format={seconds} onChange={(fadeIn) => onChange({ fadeIn }, 'fade-in')} onDone={onSettle} />
      <Slider name="Fade out" value={Math.min(audio.fadeOut, most)} min={0} max={most} format={seconds} onChange={(fadeOut) => onChange({ fadeOut }, 'fade-out')} onDone={onSettle} />
    </Panel>
  );
}

/** Chooses the sound that a clip is matched with. `note` says what will move. `onSync` gives true when it worked. */
export function SyncPanel({ targets, note, onSync, onDone }: { targets: { id: string; name: string }[]; note: string; onSync: (id: string) => Promise<boolean>; onDone: () => void }) {
  const { colors } = useTheme();
  const [chosen, setChosen] = useState<string | undefined>(targets[0]?.id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const now = targets.find((t) => t.id === chosen);
  return (
    <Panel title="Sync by sound" onDone={onDone}>
      {targets.length === 0 ? (
        <Text style={{ color: colors.onSurfaceVariant, fontSize: 14, lineHeight: 20 }}>There is no other sound yet. Add the recording with the music button first, then come back here.</Text>
      ) : (
        <View style={{ flex: 1, gap: 12 }}>
          <Pressable onPress={() => setOpen(!open)} disabled={busy} accessibilityRole="combobox" accessibilityLabel={`Match with ${now?.name ?? ''}`} accessibilityState={{ expanded: open }} style={[styles.field, { backgroundColor: colors.surfaceVariant }]}>
            <Text style={{ color: colors.onSurfaceVariant, fontSize: 13 }}>Match with</Text>
            <Text style={[styles.fieldText, { color: colors.onSurface }]} numberOfLines={1}>
              {now?.name}
            </Text>
            <AnimatedIcon icon={ChevronDown} size={18} color={colors.onSurfaceVariant} trigger={open} />
          </Pressable>
          {open ? (
            <ScrollView style={{ flex: 1, borderRadius: 14, backgroundColor: colors.surfaceVariant, marginBottom: 12 }}>
              {targets.map((t) => (
                <Pressable
                  key={t.id}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: t.id === chosen }}
                  onPress={() => {
                    setChosen(t.id);
                    setOpen(false);
                  }}
                  style={styles.option}
                >
                  <Text style={[styles.fieldText, { color: t.id === chosen ? colors.primary : colors.onSurface }]} numberOfLines={1}>
                    {t.name}
                  </Text>
                  {t.id === chosen && <AnimatedIcon icon={Check} size={17} color={colors.primary} />}
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <>
              <Text style={{ color: colors.onSurfaceVariant, fontSize: 13, lineHeight: 18 }}>{note}</Text>
              <Button
                mode="contained"
                loading={busy}
                disabled={busy || !now}
                contentStyle={{ height: 48 }}
                onPress={async () => {
                  if (!now) return;
                  setBusy(true);
                  const done = await onSync(now.id);
                  setBusy(false);
                  if (done) onDone();
                }}
              >
                {busy ? 'Listening to both…' : 'Sync'}
              </Button>
            </>
          )}
        </View>
      )}
    </Panel>
  );
}

/**
 * Records a voice while the video plays. `onStart` and `onStop` play and stop the preview.
 * `finish` gets a function that ends a running recording and keeps it, for when the panel is closed another way.
 */
export function VoicePanel({ finish, onStart, onStop, onRecorded, onDone }: { finish: RefObject<(() => Promise<void>) | null>; onStart: () => void; onStop: () => void; onRecorded: (uri: string) => Promise<void>; onDone: () => void }) {
  const { colors } = useTheme();
  const [since, setSince] = useState<number | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => {
      setLevels((all) => [...all.slice(-33), editVoiceLevel()]);
      setSeconds((Date.now() - since) / 1000);
    }, 80);
    return () => clearInterval(timer);
  }, [since]);

  // Leaving the panel, or the app, must never leave the microphone on.
  useEffect(() => () => void editVoiceStop(false).catch(() => {}), []);

  async function toggle() {
    if (busy.current) return;
    busy.current = true;
    try {
      if (since === null) {
        await editVoiceStart();
        setLevels([]);
        setSeconds(0);
        setSince(Date.now());
        onStart();
      } else {
        setSince(null);
        onStop();
        const uri = await editVoiceStop(true);
        if (uri) await onRecorded(uri);
        else showToast('info', 'Too short', 'Speak for at least a moment.');
      }
    } catch (e) {
      setSince(null);
      onStop();
      showToast('error', 'Recording failed', e instanceof Error ? e.message : undefined);
    } finally {
      busy.current = false;
    }
  }

  const on = since !== null;
  useEffect(() => {
    finish.current = on ? toggle : null;
    return () => {
      finish.current = null;
    };
  });
  return (
    <Panel title="Voice-over" onDone={onDone}>
      <View style={styles.voice}>
        <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={on ? 'Stop recording' : 'Start recording'} style={[styles.record, { backgroundColor: on ? colors.error : colors.primary }]}>
          <AnimatedIcon icon={on ? Square : Mic} size={21} color={on ? colors.onError : colors.onPrimary} trigger={on} />
        </Pressable>
        {on ? (
          <>
            <View style={styles.levels}>
              {levels.map((l, i) => (
                <View key={i} style={{ width: 3, borderRadius: 1.5, height: 4 + l * 32, backgroundColor: colors.primary }} />
              ))}
            </View>
            <Text style={{ color: colors.onSurface, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{formatTime(seconds)}</Text>
          </>
        ) : (
          <Text style={{ flex: 1, color: colors.onSurfaceVariant, fontSize: 13, lineHeight: 18 }}>Starts at the playhead. Use earphones, or the video is heard in the recording.</Text>
        )}
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  wide: { marginHorizontal: -16, flexGrow: 0 },
  looks: { paddingHorizontal: 16, gap: 10, paddingBottom: 6 },
  look: { width: 66, alignItems: 'center', gap: 5 },
  lookPicture: { width: 66, height: 78, borderRadius: 14, borderWidth: 2.5, overflow: 'hidden' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  canvas: { alignItems: 'center', gap: 8, minWidth: 64, paddingVertical: 8 },
  canvasBox: { height: 60, justifyContent: 'center' },
  swatches: { gap: 10, alignItems: 'center', paddingVertical: 2 },
  swatch: { width: 34, height: 34, borderRadius: 17 },
  input: { minHeight: 48, maxHeight: 96, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
  label: { fontSize: 13, marginBottom: -6 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  levels: { flex: 1, height: 38, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 3 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 46, borderRadius: 14, paddingHorizontal: 14 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 14 },
  fieldText: { flex: 1, fontSize: 15, fontWeight: '500' },
  record: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
