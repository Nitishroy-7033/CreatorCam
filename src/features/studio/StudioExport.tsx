import { ArrowLeft, AudioLines, ChevronDown, CircleCheck, ExternalLink, Feather, Film, type LucideIcon, MonitorPlay, Pause, Pencil, Play, Share2, Smartphone, Sparkles } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Image, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Button, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { editCover, editOpen, EditPlayer, type EditPlayerRef, freeSpace } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { showToast } from '../../components/Toast';
import { phone } from '../settings/phone';
import { exportSize } from '../settings/phoneFit';
import { type Clock, createClock, formatTime, useClock } from './clock';
import { useClipPicture } from './components/ClipPicture';
import { PreviewTexts } from './components/PreviewTexts';
import { Chip, RoundButton, Slider } from './components/ui';
import { bitrateFor, cancelExport, type ExportChoice, forgetExport, type Quality, type Rate, startExport, useExportJob } from './exportJob';
import { RATIOS, type StudioProject, totalLength } from './model/project';
import { toPlan } from './toPlan';

type Look = Omit<ExportChoice, 'name' | 'soundOnly'>;
const PRESETS: { name: string; icon: LucideIcon; look: Look }[] = [
  { name: 'Reels & Shorts', icon: Smartphone, look: { quality: 1080, rate: 30, small: false, level: 1 } },
  { name: 'YouTube', icon: MonitorPlay, look: { quality: 2160, rate: 30, small: false, level: 1 } },
  { name: 'Best quality', icon: Sparkles, look: { quality: 2160, rate: 60, small: true, level: 1.4 } },
  { name: 'Small file', icon: Feather, look: { quality: 720, rate: 30, small: true, level: 0.6 } },
];
const QUALITIES: [Quality, string][] = [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']];
const RATES: [Rate, string][] = [[24, '24'], [30, '30'], [60, 'Up to 60']];
const sameLook = (a: Look, b: Look) => (Object.keys(a) as (keyof Look)[]).every((k) => a[k] === b[k]);
/** The line below the name of a ready-made choice: '4K · up to 60 fps'. */
const noteOf = (look: Look) => `${QUALITIES.find(([quality]) => quality === look.quality)?.[1] ?? `${look.quality}p`} · ${look.rate === 60 ? 'up to 60' : look.rate} fps`;
const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
const nothing = () => {};

/** Watch the video once more, choose how it is saved, follow the progress, then share it. */
export function StudioExport({ project, onBack }: { project: StudioProject; onBack: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const job = useExportJob();
  // Only the sizes this phone can pack into a file.
  const support = phone();
  // A ready-made choice that asks for more than the phone can pack gets the largest size that works: "Best quality"
  // is 1440p on a phone that stops there. A choice that then equals an earlier one goes away.
  // Without H.265 no choice asks for it: the file would get the low bitrate of H.265 in the H.264 form.
  const offeredPresets = PRESETS.map((p) => ({ ...p, look: { ...p.look, quality: exportSize(p.look.quality, support) as Quality, small: p.look.small && support.hevc } })).filter(
    (p, i, all) => all.findIndex((q) => sameLook(q.look, p.look)) === i,
  );
  const offeredSizes = QUALITIES.filter(([quality]) => support.encode.includes(quality));
  const [look, setLook] = useState<Look>((offeredPresets[0] ?? PRESETS[0]).look);
  const [soundOnly, setSoundOnly] = useState(false);
  const [name, setName] = useState(project.name);
  const [more, setMore] = useState(false);
  const [free] = useState(() => {
    try {
      return freeSpace();
    } catch {
      return null;
    }
  });
  const mine = job.state !== 'idle' && job.project === project.id;
  const other = job.state === 'busy' && !mine;
  const choosing = !mine || job.state === 'failed';

  // The result of an earlier export is not shown again when the page is opened anew.
  const leave = useRef(() => {});
  leave.current = () => {
    forgetExport();
    onBack();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const length = totalLength(project);
  const bytes = (((soundOnly ? 0 : bitrateFor(project, look)) + 192_000) / 8) * length;
  const full = free !== null && bytes * 1.5 > free;
  const shape = RATIOS[project.ratio];
  const high = Math.min(screen.height * 0.36, (screen.width - 32) / shape);
  const canvas = { width: Math.round(high * shape), height: Math.round(high) };
  const change = (c: Partial<Look>) => setLook((l) => ({ ...l, ...c }));
  const open = (id: string, share: boolean) => editOpen(id, share).catch((e: Error) => showToast('error', share ? 'Could not share' : 'Could not open', e.message));

  let left = '';
  if (job.state === 'busy' && job.percent >= 3) {
    const passed = (Date.now() - job.since) / 1000;
    left = `about ${formatTime((passed / job.percent) * (100 - job.percent))} left`;
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.head}>
        <RoundButton icon={ArrowLeft} label="Back to the project" onPress={() => leave.current()} motion="nod" />
        <Text style={[styles.title, { color: colors.onBackground }]}>Export</Text>
        <View style={{ width: 44 }} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.body, { paddingBottom: choosing ? 20 : insets.bottom + 24 }]}>
        {/* While a video is made the phone needs its video decoders for that, so only a still picture is shown. */}
        {choosing && job.state !== 'busy' ? <Preview project={project} {...canvas} /> : <Still project={project} {...canvas} />}

        {mine && job.state === 'busy' ? (
          <View style={styles.center}>
            <Ring percent={job.percent} color={colors.primary} back={colors.surfaceVariant} text={colors.onBackground} />
            <Text style={{ color: colors.onSurfaceVariant, fontSize: 14 }}>{left || 'Starting…'}</Text>
            <Text style={[styles.note, { color: colors.onSurfaceVariant }]}>Keep the app open. You can go back and use the camera.</Text>
            <Button mode="outlined" onPress={cancelExport}>
              Cancel
            </Button>
          </View>
        ) : mine && job.state === 'done' ? (
          <View style={styles.center}>
            <AnimatedIcon icon={CircleCheck} size={48} color={colors.primary} />
            <Text style={{ color: colors.onBackground, fontSize: 17, fontWeight: '600' }}>{job.soundOnly ? 'Saved in Music, Creator Camera' : 'Saved to your gallery'}</Text>
            <View style={styles.row}>
              <Button mode="contained" icon={({ size: s, color }) => <AnimatedIcon icon={Share2} size={s} color={color} />} onPress={() => open(job.asset, true)}>
                Share
              </Button>
              <Button mode="contained-tonal" icon={({ size: s, color }) => <AnimatedIcon icon={ExternalLink} size={s} color={color} />} onPress={() => open(job.asset, false)}>
                Open
              </Button>
            </View>
            <View style={styles.row}>
              <Button onPress={forgetExport}>Export again</Button>
              <Button onPress={() => leave.current()}>Back to the project</Button>
            </View>
          </View>
        ) : (
          <View style={styles.choices}>
            {mine && job.state === 'failed' && <Text style={[styles.error, { color: colors.onErrorContainer, backgroundColor: colors.errorContainer }]}>{job.message}</Text>}
            <View style={[styles.nameField, { backgroundColor: colors.surfaceVariant }]}>
              <TextInput
                value={name}
                onChangeText={setName}
                maxLength={60}
                selectTextOnFocus
                returnKeyType="done"
                placeholder={project.name}
                placeholderTextColor={colors.onSurfaceVariant}
                accessibilityLabel="File name"
                style={[styles.nameInput, { color: colors.onSurface }]}
              />
              <Text style={{ color: colors.onSurfaceVariant, fontSize: 14 }}>{soundOnly ? '.m4a' : '.mp4'}</Text>
              <AnimatedIcon icon={Pencil} size={15} color={colors.onSurfaceVariant} motion="wiggle" />
            </View>

            {support.saveFiles && (
            <View style={[styles.switch, { backgroundColor: colors.surfaceVariant }]}>
              {[
                { on: !soundOnly, icon: Film, label: 'Video', value: false },
                { on: soundOnly, icon: AudioLines, label: 'Only sound', value: true },
              ].map((s) => (
                <Pressable key={s.label} onPress={() => setSoundOnly(s.value)} accessibilityRole="button" accessibilityState={{ selected: s.on }} style={[styles.half, s.on && { backgroundColor: colors.primary }]}>
                  <AnimatedIcon icon={s.icon} size={17} color={s.on ? colors.onPrimary : colors.onSurfaceVariant} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: s.on ? colors.onPrimary : colors.onSurfaceVariant }}>{s.label}</Text>
                </Pressable>
              ))}
            </View>
            )}

            {soundOnly ? (
              <Text style={{ color: colors.onSurfaceVariant, fontSize: 14, lineHeight: 20, marginTop: 14 }}>Saves the mixed sound of the clips, layers, music and voice as an M4A file.</Text>
            ) : (
              <>
                <View style={styles.presets}>
                  {offeredPresets.map((p) => {
                    const on = sameLook(p.look, look);
                    return (
                      <Pressable
                        key={p.name}
                        onPress={() => setLook(p.look)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        style={[styles.preset, { backgroundColor: colors.surfaceVariant, borderColor: on ? colors.primary : 'transparent' }]}
                      >
                        <AnimatedIcon icon={p.icon} size={20} color={on ? colors.primary : colors.onSurface} trigger={on} />
                        <Text style={{ color: colors.onSurface, fontSize: 15, fontWeight: '600' }}>{p.name}</Text>
                        <Text style={{ color: colors.onSurfaceVariant, fontSize: 12 }}>
                          {noteOf(p.look)} · {size(((bitrateFor(project, p.look) + 192_000) / 8) * length)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Pressable onPress={() => setMore(!more)} accessibilityRole="button" accessibilityState={{ expanded: more }} style={styles.more}>
                  <Text style={{ flex: 1, color: colors.onSurface, fontSize: 15, fontWeight: '600' }}>More settings</Text>
                  <View style={more && { transform: [{ rotate: '180deg' }] }}>
                    <AnimatedIcon icon={ChevronDown} size={20} color={colors.onSurfaceVariant} trigger={more} />
                  </View>
                </Pressable>
                {more && (
                  <View style={{ gap: 14 }}>
                    <Setting name="Size">
                      {offeredSizes.map(([value, label]) => (
                        <Chip key={value} label={label} on={look.quality === value} onPress={() => change({ quality: value })} />
                      ))}
                    </Setting>
                    <Setting name="Frames a second">
                      {RATES.map(([value, label]) => (
                        <Chip key={value} label={label} on={look.rate === value} onPress={() => change({ rate: value })} />
                      ))}
                    </Setting>
                    {support.hevc && (
                    <Setting name="Format" note={look.small ? 'Smaller file with the same detail. Very old devices cannot play it.' : 'Plays everywhere.'}>
                      <Chip label="H.264" on={!look.small} onPress={() => change({ small: false })} />
                      <Chip label="HEVC" on={look.small} onPress={() => change({ small: true })} />
                    </Setting>
                    )}
                    <Slider name="Detail" value={look.level} min={0.3} max={2} format={() => `${Math.round(bitrateFor(project, look) / 1e6)} Mb/s`} onChange={(v) => change({ level: Math.round(v * 20) / 20 })} />
                  </View>
                )}
              </>
            )}
          </View>
        )}
      </ScrollView>

      {choosing && (
        <View style={[styles.foot, { paddingBottom: insets.bottom + 12, borderColor: colors.outlineVariant }]}>
          <Text style={[styles.summary, { color: full ? colors.error : colors.onSurfaceVariant }]}>
            {formatTime(length)} · about {size(bytes)}
            {free !== null && ` · ${size(free)} free`}
          </Text>
          <Button mode="contained" disabled={other} onPress={() => void startExport(project, { ...look, soundOnly, name })} contentStyle={{ height: 52 }} labelStyle={{ fontSize: 16 }}>
            {other ? 'Another video is being made' : soundOnly ? 'Export sound' : 'Export video'}
          </Button>
        </View>
      )}
    </View>
  );
}

function Setting({ name, note, children }: { name: string; note?: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.onSurfaceVariant, fontSize: 13 }}>{name}</Text>
      <View style={styles.row}>{children}</View>
      {note && <Text style={{ color: colors.onSurfaceVariant, fontSize: 12 }}>{note}</Text>}
    </View>
  );
}

/** The video as it will be saved, to play before the export. */
function Preview({ project, width, height }: { project: StudioProject; width: number; height: number }) {
  const { colors } = useTheme();
  const player = useRef<EditPlayerRef>(null);
  const [clock] = useState(createClock);
  const [playing, setPlaying] = useState(false);
  const plan = useMemo(() => toPlan({ ...project, texts: [] }), [project]); // the texts are drawn on top here
  const total = totalLength(project);
  const goTo = (time: number) => {
    const t = Math.max(0, Math.min(total, time));
    clock.set(t);
    player.current?.seek(t).catch(nothing);
  };
  const toggle = () => {
    if (!playing && clock.get() >= total - 0.05) goTo(0);
    setPlaying(!playing);
  };
  return (
    <View style={{ width: '100%', alignItems: 'center' }}>
      <View style={[styles.cover, { width, height, backgroundColor: '#000' }]}>
        <EditPlayer
          ref={player}
          style={StyleSheet.absoluteFill}
          plan={plan}
          playing={playing}
          onTick={(e) => clock.set(e.nativeEvent.time)}
          onEnded={() => {
            setPlaying(false);
            clock.set(total);
          }}
          onFail={() => {
            setPlaying(false);
            showToast('error', 'Something cannot be played', 'Go back to the project. It shows what is missing there.');
          }}
        />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <PreviewTexts texts={project.texts} clock={clock} width={width} height={height} selected={null} onSelect={nothing} onChange={nothing} onDone={nothing} onRemove={nothing} />
        </View>
        <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play the video'} style={[StyleSheet.absoluteFill, styles.play]}>
          {!playing && (
            <View style={styles.playIcon}>
              <AnimatedIcon icon={Play} size={26} color="#FFF" fill="#FFF" />
            </View>
          )}
        </Pressable>
      </View>
      <View style={styles.transport}>
        <RoundButton icon={playing ? Pause : Play} label={playing ? 'Pause' : 'Play'} onPress={toggle} plain filled size={40} />
        <Scrub
          clock={clock}
          total={total}
          onStart={() => setPlaying(false)}
          onMove={goTo}
        />
        <Text style={{ color: colors.onSurfaceVariant, fontSize: 13, fontVariant: ['tabular-nums'] }}>{formatTime(total)}</Text>
      </View>
    </View>
  );
}

/** The line under the preview. Drag it to look at any moment. */
function Scrub({ clock, total, onStart, onMove }: { clock: Clock; total: number; onStart: () => void; onMove: (time: number) => void }) {
  const { colors } = useTheme();
  const time = useClock(clock, (t) => Math.round(t * 20) / 20);
  const [width, setWidth] = useState(1);
  const now = useRef({ width, total, onStart, onMove, from: 0 });
  Object.assign(now.current, { width, total, onStart, onMove });
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = now.current;
        n.from = e.nativeEvent.locationX;
        n.onStart();
        n.onMove((n.from / n.width) * n.total);
      },
      onPanResponderMove: (_, g) => {
        const n = now.current;
        n.onMove(((n.from + g.dx) / n.width) * n.total);
      },
    }),
  ).current;
  const at = total ? Math.min(1, time / total) * width : 0;
  return (
    <View
      {...pan.panHandlers}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={styles.scrub}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Place in the video"
      accessibilityValue={{ text: formatTime(time) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onMove(time + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
    >
      <View pointerEvents="none" style={[styles.line, { backgroundColor: colors.surfaceVariant, width }]} />
      <View pointerEvents="none" style={[styles.line, { backgroundColor: colors.primary, width: at }]} />
      <View pointerEvents="none" style={[styles.dot, { backgroundColor: colors.primary, left: at - 7 }]} />
    </View>
  );
}

function Still({ project, width, height }: { project: StudioProject; width: number; height: number }) {
  const { colors } = useTheme();
  const first = project.clips[0];
  const small = useClipPicture(first);
  const [sharp, setSharp] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    // Until it is made, or when it cannot be made, the small picture of the timeline stands in.
    if (first?.kind === 'video') editCover(first.uri, first.start).then((uri) => here && setSharp(uri), nothing);
    return () => {
      here = false;
    };
  }, [first?.uri, first?.kind, first?.start]);
  const picture = sharp ?? small;
  return <View style={[styles.cover, { width, height, backgroundColor: colors.surfaceVariant }]}>{picture && <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} />}</View>;
}

function Ring({ percent, color, back, text }: { percent: number; color: string; back: string; text: string }) {
  const around = 2 * Math.PI * 62;
  return (
    <View style={styles.ring} accessibilityRole="progressbar" accessibilityValue={{ now: percent, min: 0, max: 100 }}>
      <Svg width={136} height={136} style={StyleSheet.absoluteFill}>
        <Circle cx={68} cy={68} r={62} stroke={back} strokeWidth={8} fill="none" />
        <Circle cx={68} cy={68} r={62} stroke={color} strokeWidth={8} fill="none" strokeLinecap="round" strokeDasharray={`${around}`} strokeDashoffset={around * (1 - percent / 100)} transform="rotate(-90 68 68)" />
      </Svg>
      <Text style={{ color: text, fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{percent}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6 },
  title: { fontSize: 18, fontWeight: '600' },
  body: { paddingHorizontal: 16, paddingTop: 4, alignItems: 'center' },
  cover: { borderRadius: 18, overflow: 'hidden' },
  play: { alignItems: 'center', justifyContent: 'center' },
  playIcon: { width: 60, height: 60, borderRadius: 30, paddingLeft: 3, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch', marginTop: 4 },
  scrub: { flex: 1, height: 44, justifyContent: 'center' },
  line: { position: 'absolute', height: 4, borderRadius: 2 },
  dot: { position: 'absolute', width: 14, height: 14, borderRadius: 7 },
  center: { alignItems: 'center', gap: 14, marginTop: 22 },
  note: { fontSize: 13, textAlign: 'center' },
  choices: { alignSelf: 'stretch', marginTop: 4 },
  nameField: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, borderRadius: 14, paddingHorizontal: 14 },
  nameInput: { flex: 1, fontSize: 16, fontWeight: '500', paddingVertical: 0 },
  switch: { flexDirection: 'row', height: 46, borderRadius: 23, padding: 4, marginTop: 12 },
  half: { flex: 1, borderRadius: 19, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  preset: { flexGrow: 1, flexBasis: '46%', borderRadius: 18, borderWidth: 2, padding: 12, gap: 4 },
  more: { flexDirection: 'row', alignItems: 'center', height: 52, marginTop: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  error: { fontSize: 14, borderRadius: 14, padding: 14, marginBottom: 12, overflow: 'hidden' },
  ring: { width: 136, height: 136, alignItems: 'center', justifyContent: 'center' },
  foot: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 8 },
  summary: { fontSize: 13, textAlign: 'center' },
});
