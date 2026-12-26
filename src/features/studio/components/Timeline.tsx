import { ArrowRightLeft, AudioLines, ImageIcon, Mic, Music, Plus, Type, VolumeX } from 'lucide-react-native';
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, type NativeScrollEvent, type NativeSyntheticEvent, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import Svg, { Path } from 'react-native-svg';

import { editFrames, type EditFrames, editWave } from '../../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { type Clock, formatTime, useClock } from '../clock';
import {
  audioLength, audioSpeed, clipLength, MAX_LAYERS, rows, SHORTEST, type StudioAudio, type StudioClip, type StudioLayer, type StudioProject, type StudioText, totalLength,
} from '../model/project';
import { glass } from '../theme';

export type Selected = { type: 'clip' | 'layer' | 'text' | 'audio'; id: string } | null;

type Props = {
  project: StudioProject;
  clock: Clock;
  /** Pixels for one second. */
  zoom: number;
  onZoom: (zoom: number) => void;
  selected: Selected;
  onSelect: (s: Selected) => void;
  /** The finger moves the timeline: `start` once, then `seek` for every step. */
  onScrubStart: () => void;
  onSeek: (time: number) => void;
  onTrimClip: (id: string, start: number, end: number, side: Side) => void;
  onText: (id: string, change: Partial<StudioText>) => void;
  onLayer: (id: string, change: Partial<StudioLayer>) => void;
  onAudio: (id: string, change: Partial<StudioAudio>) => void;
  /** `at` is the place in the row of clips; without it the editor chooses. */
  onAdd: (at?: number) => void;
  onTransition: (clipId: string) => void;
  onArrange: () => void;
};
type Side = 'left' | 'right';

export const MIN_ZOOM = 8;
export const MAX_ZOOM = 240;
const VIDEO = 56;
const LAYER = 40;
const TEXT = 26;
const SOUND = 28;
const GAP = 6; // between two rows
const RULER = 34;
const VIDEO_SPACE = 4; // more room above and below the main video
const TILE = 60;
const HANDLE = 13;
const EDGE = 1; // border of a card
const EDGE_ON = 1.5;
const ICON_ROOM = 32; // the sound bars start behind the icon

/** Everything on the timeline. It moves under a playhead that stays in the middle. */
export function Timeline(p: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { project, clock, zoom } = p;
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const byHand = useRef(false); // the finger, or the glide after it, moves the timeline
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pinching, setPinching] = useState(false);
  const down = useRef(new Animated.Value(0)).current; // how far the rows are scrolled down

  const total = totalLength(project);
  const last = Math.max(total, ...project.layers.map((l) => l.at + clipLength(l)), ...project.texts.map((t) => t.at + t.length), ...project.audio.map((a) => a.at + audioLength(a)));
  // Only what is near the screen is drawn. The window moves in steps, so most frames redraw nothing.
  const bucket = useClock(clock, (t) => Math.floor((t * zoom) / 200)) * 200;
  const from = bucket - width;
  const to = bucket + width + 200;

  useEffect(() => {
    const follow = () => {
      if (!byHand.current) scroll.current?.scrollTo({ x: clock.get() * zoom, animated: false });
    };
    follow();
    return clock.subscribe(follow);
  }, [clock, zoom, last]);
  useEffect(() => () => void (settle.current && clearTimeout(settle.current)), []);

  const now = useRef(p);
  now.current = p;
  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!byHand.current) return;
    const time = Math.max(0, Math.min(totalLength(now.current.project), e.nativeEvent.contentOffset.x / now.current.zoom));
    clock.set(time);
    p.onSeek(time);
  }
  const release = () => {
    byHand.current = false;
    scroll.current?.scrollTo({ x: clock.get() * now.current.zoom, animated: false });
  };

  // Two fingers change the zoom. The timeline stops scrolling as soon as the second one is down.
  const pinch = useMemo(() => {
    let first: { gap: number; zoom: number } | null = null;
    const gap = (t: readonly { pageX: number; pageY: number }[]) => Math.max(20, Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY));
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length >= 2,
      onMoveShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length >= 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        first = null;
        byHand.current = false;
        setPinching(true);
      },
      onPanResponderMove: (e) => {
        const t = e.nativeEvent.touches;
        if (t.length < 2) return;
        if (!first) first = { gap: gap(t), zoom: now.current.zoom };
        now.current.onZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, (first.zoom * gap(t)) / first.gap)));
      },
      onPanResponderRelease: () => setPinching(false),
      onPanResponderTerminate: () => setPinching(false),
    });
  }, []);

  const textRows = rows(project.texts, (t) => t.at, (t) => t.at + t.length);
  const audioRows = rows(project.audio, (a) => a.at, (a) => a.at + audioLength(a));
  // The highest layer is the highest row, as on the picture.
  const layerRows = [...Array(MAX_LAYERS).keys()].reverse().map((n) => project.layers.filter((l) => l.layer === n)).filter((row) => row.length > 0);

  // With many rows the chosen one may be out of sight: then it is brought into view.
  const all = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const view = useRef({ y: 0, height: 0 });
  const chosen = p.selected?.id;
  const spots = [
    ...textRows.map((row) => ({ ids: row.map((t) => t.id), height: TEXT + GAP })),
    ...layerRows.map((row) => ({ ids: row.map((l) => l.id), height: LAYER + GAP })),
    { ids: project.clips.map((c) => c.id), height: VIDEO + VIDEO_SPACE * 2 + GAP },
    ...audioRows.map((row) => ({ ids: row.map((a) => a.id), height: SOUND + GAP })),
  ];
  const place = spots.findIndex((s) => !!chosen && s.ids.includes(chosen));
  const top = spots.slice(0, Math.max(0, place)).reduce((sum, s) => sum + s.height, 0);
  useEffect(() => {
    if (place < 0) return;
    const { y, height } = view.current;
    const room = height - RULER;
    if (top < y) all.current?.scrollTo({ y: top });
    else if (top + spots[place].height > y + room) all.current?.scrollTo({ y: top + spots[place].height - room });
  }, [chosen, top]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={styles.root} {...pinch.panHandlers}>
      <Animated.ScrollView
        ref={all}
        onLayout={(e) => {
          view.current.height = e.nativeEvent.layout.height;
        }}
        persistentScrollbar
        indicatorStyle="white"
        scrollEnabled={!pinching}
        nestedScrollEnabled
        overScrollMode="never"
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: down } } }], {
          useNativeDriver: true,
          listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            view.current.y = e.nativeEvent.contentOffset.y;
          },
        })}
      >
        <ScrollView
          ref={scroll}
          horizontal
          scrollEnabled={!pinching}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          overScrollMode="never"
          onScroll={onScroll}
          onScrollBeginDrag={() => {
            if (settle.current) clearTimeout(settle.current);
            byHand.current = true;
            p.onScrubStart();
          }}
          onScrollEndDrag={() => {
            settle.current = setTimeout(release, 120); // unless a glide starts
          }}
          onMomentumScrollBegin={() => settle.current && clearTimeout(settle.current)}
          onMomentumScrollEnd={release}
          contentContainerStyle={{ paddingHorizontal: width / 2 }}
        >
          <Pressable onPress={() => p.onSelect(null)} accessible={false} style={{ width: Math.max(1, last * zoom), paddingBottom: 12 }}>
            {/* The ruler stays at the top while the rows move under it. */}
            <Animated.View pointerEvents="none" style={[styles.rulerTop, { backgroundColor: colors.background, transform: [{ translateY: down }] }]}>
              <Ruler zoom={zoom} from={from} to={Math.min(to, last * zoom + 1)} />
            </Animated.View>
            {textRows.map((row, i) => (
              <View key={`t${i}`} style={[styles.row, { height: TEXT }]}>
                {row.map((t) => (
                  <Block
                    key={t.id}
                    label={t.text || 'Text'}
                    onGrab={p.onScrubStart}
                    on={p.selected?.id === t.id}
                    at={t.at}
                    length={t.length}
                    zoom={zoom}
                    height={TEXT}
                    onPress={() => p.onSelect({ type: 'text', id: t.id })}
                    onChange={(at, length) => p.onText(t.id, { at, length })}
                  >
                    <AnimatedIcon icon={Type} size={14} strokeWidth={1.75} color={p.selected?.id === t.id ? colors.onSurface : colors.onSurfaceVariant} />
                    <Text style={[styles.blockText, { color: p.selected?.id === t.id ? colors.onSurface : colors.onSurfaceVariant }]} numberOfLines={1}>
                      {t.text || 'Text'}
                    </Text>
                  </Block>
                ))}
              </View>
            ))}
            {layerRows.map((row) => (
              <View key={`l${row[0].layer}`} style={[styles.row, { height: LAYER }]}>
                {row.map((l) => (
                  <Block
                    key={l.id}
                    label={`Video layer ${l.layer + 1}, ${clipLength(l).toFixed(1)} seconds`}
                    onGrab={p.onScrubStart}
                    on={p.selected?.id === l.id}
                    at={l.at}
                    length={clipLength(l)}
                    zoom={zoom}
                    limit={{ left: l.start / l.speed, right: (l.source - l.end) / l.speed }}
                    height={LAYER}
                    onPress={() => p.onSelect({ type: 'layer', id: l.id })}
                    onChange={(at, length, side) => {
                      if (side === 'move') p.onLayer(l.id, { at });
                      else if (side === 'right') p.onLayer(l.id, { end: Math.min(l.source, l.start + length * l.speed) });
                      else p.onLayer(l.id, { at, start: Math.max(0, l.start + (at - l.at) * l.speed) });
                    }}
                  >
                    <Strip clip={l} width={clipLength(l) * zoom} zoom={zoom} from={from - l.at * zoom} to={to - l.at * zoom} height={LAYER} />
                    <Badges clip={l} />
                  </Block>
                ))}
              </View>
            ))}
            <VideoRow {...p} from={from} to={to} total={total} />
            {audioRows.map((row, i) => (
              <View key={`a${i}`} style={[styles.row, { height: SOUND }]}>
                {row.map((a) => (
                  <Sound key={a.id} audio={a} p={p} from={from} to={to} />
                ))}
              </View>
            ))}
          </Pressable>
        </ScrollView>
      </Animated.ScrollView>
      <View pointerEvents="none" style={[styles.playhead, { left: width / 2 - 0.75 }]}>
        <View style={styles.playheadTop} />
      </View>
    </View>
  );
}

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

const Ruler = memo(function Ruler({ zoom, from, to }: { zoom: number; from: number; to: number }) {
  const { colors } = useTheme();
  const step = STEPS.find((s) => s * zoom >= 60) ?? 300;
  const gap = (step * zoom) / 10;
  const first = Math.max(0, Math.floor(from / (step * zoom)));
  const labels: ReactNode[] = [];
  let lines = '';
  for (let i = first; i * step * zoom < to; i++) {
    const t = i * step;
    labels.push(
      <Text key={i} style={[styles.markText, { left: t * zoom - 30, color: colors.onSurfaceVariant }]}>
        {t < 60 ? `${t}s` : formatTime(t)}
      </Text>,
    );
    // The lines next to a number are left out, so that it can be read.
    for (let k = 2; k <= 8; k++) {
      const half = k === 5 ? 5 : 3;
      lines += `M${((i - first) * 10 + k) * gap} ${11 - half}V${11 + half}`;
    }
  }
  return (
    <View pointerEvents="none" style={styles.ruler}>
      <Svg width={Math.max(1, to - first * step * zoom)} height={22} style={{ position: 'absolute', top: 0, left: first * step * zoom }}>
        <Path d={lines} stroke={colors.outline} strokeWidth={1.2} />
      </Svg>
      {labels}
    </View>
  );
});

/** One end of the selected item. Dragging it makes the item shorter or longer. */
function Handle({ side, left, height, onGrab, onMove, onEnd }: { side: Side; left: number; height: number; onGrab: () => void; onMove: (dx: number) => void; onEnd: (dx: number) => void }) {
  const { colors } = useTheme();
  const now = useRef({ onGrab, onMove, onEnd });
  now.current = { onGrab, onMove, onEnd };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => now.current.onGrab(),
      onPanResponderMove: (_, g) => now.current.onMove(g.dx),
      onPanResponderRelease: (_, g) => now.current.onEnd(g.dx),
      onPanResponderTerminate: () => now.current.onEnd(0),
    }),
  ).current;
  return (
    <View
      {...pan.panHandlers}
      hitSlop={{ left: side === 'left' ? 16 : 5, right: side === 'right' ? 16 : 5, top: 6, bottom: 6 }}
      accessibilityLabel={side === 'left' ? 'Trim the start' : 'Trim the end'}
      style={[styles.handle, side === 'left' ? styles.handleLeft : styles.handleRight, { left, height, backgroundColor: colors.primary }]}
    >
      <View style={[styles.grip, { backgroundColor: colors.onPrimary }]} />
    </View>
  );
}

/** A text or a sound on its row. When selected it can be dragged to another time and trimmed at both ends. */
function Block({ label, on, at, length, zoom, height, onGrab, onPress, onChange, limit, children }: {
  /** Playing stops here, or the timeline would move under the finger. */
  onGrab: () => void;
  on: boolean; at: number; length: number; zoom: number; height: number; onPress: () => void;
  onChange: (at: number, length: number, side: Side | 'move') => void;
  /** How far each end can be pulled out, in seconds. */
  limit?: { left: number; right: number };
  label: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState<{ at: number; length: number } | null>(null);
  const place = draft ?? { at, length };

  const changed = (what: Side | 'move', dx: number) => {
    const d = dx / zoom;
    if (what === 'move') return { at: Math.max(0, at + d), length };
    if (what === 'right') return { at, length: Math.max(SHORTEST, Math.min(length + (limit?.right ?? Infinity), length + d)) };
    const start = Math.max(0, at - (limit?.left ?? Infinity), Math.min(at + length - SHORTEST, at + d));
    return { at: start, length: at + length - start };
  };
  const end = (what: Side | 'move', dx: number) => {
    setDraft(null);
    if (Math.abs(dx) < 2) return;
    const c = changed(what, dx);
    onChange(c.at, c.length, what);
  };
  const now = useRef({ changed, end, onGrab });
  now.current = { changed, end, onGrab };
  // The scroll view would take the drag before the finger has moved far enough, so a selected block claims the touch at once. One that is not selected only takes taps.
  const claim = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => now.current.onGrab(),
      onPanResponderMove: (_, g) => setDraft(now.current.changed('move', g.dx)),
      onPanResponderRelease: (_, g) => now.current.end('move', g.dx),
      onPanResponderTerminate: () => now.current.end('move', 0),
    }),
  ).current;

  const left = place.at * zoom;
  const w = Math.max(6, place.length * zoom);
  const look = [styles.block, { left, width: w, height, backgroundColor: on ? glass.chosen : glass.fill, borderColor: on ? colors.primary : glass.line, borderWidth: on ? EDGE_ON : EDGE }, on && styles.square];
  return (
    <>
      {on ? (
        <View {...claim.panHandlers} accessibilityLabel={label} style={look}>
          {children}
        </View>
      ) : (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={look}>
          {children}
        </Pressable>
      )}
      {on && <Handle side="left" left={left - HANDLE} height={height} onGrab={onGrab} onMove={(dx) => setDraft(changed('left', dx))} onEnd={(dx) => end('left', dx)} />}
      {on && <Handle side="right" left={left + w} height={height} onGrab={onGrab} onMove={(dx) => setDraft(changed('right', dx))} onEnd={(dx) => end('right', dx)} />}
    </>
  );
}

function Sound({ audio, p, from, to }: { audio: StudioAudio; p: Props; from: number; to: number }) {
  const { colors } = useTheme();
  const icon = audio.kind === 'voice' ? Mic : audio.kind === 'video' ? AudioLines : Music;
  const speed = audioSpeed(audio);
  const on = p.selected?.id === audio.id;
  const [wave, setWave] = useState<number[]>([]);
  useEffect(() => {
    let here = true;
    editWave(audio.uri).then((w) => here && setWave(w), () => {}); // without it the block is still usable
    return () => {
      here = false;
    };
  }, [audio.uri]);

  const { zoom } = p;
  const left = audio.at * zoom;
  const w = audioLength(audio) * zoom;
  // One line for each bar, every 4 pixels, only for the part near the screen.
  const path = useMemo(() => {
    if (!wave.length) return '';
    let d = '';
    for (let x = Math.max(ICON_ROOM, Math.floor((from - left) / 4) * 4); x < Math.min(w, to - left); x += 4) {
      const loud = wave[Math.floor((audio.start + (x / zoom) * speed) * 10)] ?? 0;
      const half = 1 + loud * (SOUND / 2 - 5);
      d += `M${x + 2} ${SOUND / 2 - half}V${SOUND / 2 + half}`;
    }
    return d;
  }, [wave, from, to, left, w, zoom, audio.start, speed]);

  return (
    <Block
      label={audio.title}
      onGrab={p.onScrubStart}
      on={on}
      at={audio.at}
      length={audioLength(audio)}
      zoom={zoom}
      limit={{ left: audio.start / speed, right: (audio.source - audio.end) / speed }}
      height={SOUND}
      onPress={() => p.onSelect({ type: 'audio', id: audio.id })}
      onChange={(at, length, side) => {
        if (side === 'move') p.onAudio(audio.id, { at });
        else if (side === 'right') p.onAudio(audio.id, { end: Math.min(audio.source, audio.start + length * speed) });
        else p.onAudio(audio.id, { at, start: Math.max(0, audio.start + (at - audio.at) * speed) });
      }}
    >
      {!!path && (
        <Svg pointerEvents="none" width={w} height={SOUND} style={{ position: 'absolute', left: on ? -EDGE_ON : -EDGE, top: on ? -EDGE_ON : -EDGE }}>
          <Path d={path} stroke={colors.onSurface} strokeOpacity={0.85} strokeWidth={1.6} strokeLinecap="round" />
        </Svg>
      )}
      <AnimatedIcon icon={icon} size={14} strokeWidth={1.75} color={colors.onSurface} />
      {!path && (
        <Text style={[styles.blockText, { color: colors.onSurface }]} numberOfLines={1}>
          {audio.title}
        </Text>
      )}
    </Block>
  );
}

function VideoRow(p: Props & { from: number; to: number; total: number }) {
  const { colors } = useTheme();
  const { project, zoom, selected } = p;
  const [draft, setDraft] = useState<{ id: string; start: number; end: number; side: Side } | null>(null);

  const cut = (c: StudioClip, side: Side, dx: number) => {
    const d = (dx / zoom) * c.speed;
    const least = SHORTEST * c.speed;
    return side === 'left'
      ? { id: c.id, side, start: Math.max(0, Math.min(c.end - least, c.start + d)), end: c.end }
      : { id: c.id, side, start: c.start, end: Math.max(c.start + least, Math.min(c.source, c.end + d)) };
  };
  const end = (c: StudioClip, side: Side, dx: number) => {
    setDraft(null);
    if (Math.abs(dx) < 2) return;
    const n = cut(c, side, dx);
    p.onTrimClip(c.id, n.start, n.end, side);
  };

  let at = 0;
  const placed = project.clips.map((c) => {
    const d = draft?.id === c.id ? draft : null;
    const shown = d ? { ...c, start: d.start, end: d.end } : c;
    // While the start is trimmed the end stays where it is, so the handle follows the finger.
    const left = at + (d?.side === 'left' ? clipLength(c) - clipLength(shown) : 0);
    at = left + clipLength(shown);
    return { clip: shown, whole: c, left: left * zoom, width: clipLength(shown) * zoom };
  });

  return (
    <View style={styles.video}>
      {placed.map(({ clip, left, width }) =>
        left + width < p.from || left > p.to ? null : (
          <Pressable
            key={clip.id}
            onPress={() => p.onSelect({ type: 'clip', id: clip.id })}
            onLongPress={p.onArrange}
            accessibilityRole="button"
            accessibilityLabel={`Clip, ${clipLength(clip).toFixed(1)} seconds. Hold to change the order`}
            style={[styles.clip, { left, width: Math.max(2, width - 3), backgroundColor: colors.surface }]}
          >
            <Strip clip={clip} width={width} zoom={zoom} from={p.from - left} to={p.to - left} />
            <Badges clip={clip} />
            {selected?.id === clip.id && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clipOn, { borderColor: colors.primary }]} />}
          </Pressable>
        ),
      )}
      {!draft &&
        placed.slice(1).map(({ clip, left }, i) =>
          left < p.from || left > p.to || selected?.id === clip.id || selected?.id === placed[i].clip.id ? null : (
            <Pressable
              key={`x${clip.id}`}
              onPress={() => p.onTransition(clip.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Transition"
              style={[styles.change, { left: left - 14, backgroundColor: clip.transition ? colors.primary : '#FFF' }]}
            >
              <AnimatedIcon icon={ArrowRightLeft} size={13} color={clip.transition ? colors.onPrimary : '#111'} />
            </Pressable>
          ),
        )}
      {placed.map(({ whole, left, width }) =>
        selected?.id === whole.id ? (
          <View key={`h${whole.id}`} style={styles.handles} pointerEvents="box-none">
            <Handle side="left" left={left - HANDLE} height={VIDEO} onGrab={p.onScrubStart} onMove={(dx) => setDraft(cut(whole, 'left', dx))} onEnd={(dx) => end(whole, 'left', dx)} />
            <Handle side="right" left={left + width - 3} height={VIDEO} onGrab={p.onScrubStart} onMove={(dx) => setDraft(cut(whole, 'right', dx))} onEnd={(dx) => end(whole, 'right', dx)} />
          </View>
        ) : null,
      )}
      {p.from < 40 && selected?.id !== project.clips[0]?.id && <AddButton label="Add clips at the start" left={-34} onPress={() => p.onAdd(0)} />}
      <AddButton label="Add clips" left={at * zoom + (selected?.type === 'clip' ? HANDLE + 8 : 8)} onPress={() => p.onAdd()} />
    </View>
  );
}

function Badges({ clip }: { clip: StudioClip }) {
  return (
    <View pointerEvents="none" style={styles.badges}>
      {clip.speed !== 1 && <Text style={styles.badge}>{+clip.speed.toFixed(2)}×</Text>}
      {clip.kind === 'video' && clip.volume === 0 && <AnimatedIcon icon={VolumeX} size={12} />}
      {clip.kind === 'photo' && <AnimatedIcon icon={ImageIcon} size={12} />}
    </View>
  );
}

function AddButton({ label, left, onPress }: { label: string; left: number; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={[styles.add, { left, backgroundColor: colors.primary }]}>
      <AnimatedIcon icon={Plus} size={17} color={colors.onPrimary} motion="spin" />
    </Pressable>
  );
}

/** The small pictures inside a clip. */
const Strip = memo(function Strip({ clip, width, zoom, from, to, height = VIDEO }: { clip: StudioClip; width: number; zoom: number; from: number; to: number; height?: number }) {
  const [frames, setFrames] = useState<EditFrames | null>(null);
  useEffect(() => {
    if (clip.kind === 'photo') return setFrames({ step: 1, pictures: [clip.uri] });
    let here = true;
    editFrames(clip.uri).then((f) => here && setFrames(f), () => {}); // the preview tells when a file is missing
    return () => {
      here = false;
    };
  }, [clip.uri, clip.kind]);
  if (!frames) return null;
  const tiles: ReactNode[] = [];
  // Tiles belong to a time in the file, so they stand still while the clip is trimmed.
  const shift = ((clip.start / clip.speed) * zoom) % TILE;
  const firstTile = Math.floor(((clip.start / clip.speed) * zoom) / TILE);
  for (let i = Math.max(0, Math.floor((from + shift) / TILE)); i * TILE - shift < Math.min(width, to); i++) {
    const time = (((firstTile + i + 0.5) * TILE) / zoom) * clip.speed;
    const uri = frames.pictures[Math.max(0, Math.min(frames.pictures.length - 1, Math.floor(time / frames.step)))];
    if (uri) tiles.push(<Image key={firstTile + i} source={{ uri }} resizeMethod="resize" fadeDuration={0} style={[styles.tile, { height, left: i * TILE - shift }]} />);
  }
  return <>{tiles}</>;
});

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  playhead: { position: 'absolute', top: 24, bottom: 4, width: 1.5, borderRadius: 1, backgroundColor: '#FFF' },
  playheadTop: { position: 'absolute', top: -3, left: -3.75, width: 9, height: 9, borderRadius: 4.5, backgroundColor: '#FFF' },
  rulerTop: { zIndex: 10, marginHorizontal: -40, paddingHorizontal: 40 }, // wider, so that nothing shows beside it
  ruler: { height: RULER },
  markText: { position: 'absolute', top: 3, width: 60, textAlign: 'center', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  row: { marginBottom: GAP },
  block: { position: 'absolute', top: 0, borderRadius: 7, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, overflow: 'hidden' },
  square: { borderRadius: 3 }, // the handles have the round corners
  blockText: { fontSize: 12, fontWeight: '500', flexShrink: 1 },
  handle: { position: 'absolute', top: 0, width: HANDLE, alignItems: 'center', justifyContent: 'center', zIndex: 5 },
  handleLeft: { borderTopLeftRadius: 8, borderBottomLeftRadius: 8 },
  handleRight: { borderTopRightRadius: 8, borderBottomRightRadius: 8 },
  handles: { position: 'absolute', left: 0, right: 0, bottom: 0, top: 0, zIndex: 5 },
  grip: { width: 2.5, height: 14, borderRadius: 1.5 },
  video: { height: VIDEO, marginTop: VIDEO_SPACE, marginBottom: VIDEO_SPACE + GAP },
  clip: { position: 'absolute', top: 0, height: VIDEO, borderRadius: 8, overflow: 'hidden' },
  clipOn: { borderWidth: 2, borderRadius: 3 },
  tile: { position: 'absolute', top: 0, width: TILE - 2 },
  badges: { position: 'absolute', left: 6, top: 4, flexDirection: 'row', gap: 4, alignItems: 'center' },
  badge: { color: '#FFF', fontSize: 11, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 3 },
  change: { position: 'absolute', top: VIDEO / 2 - 12, width: 25, height: 25, borderRadius: 12.5, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
  add: { position: 'absolute', top: VIDEO / 2 - 14, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
});
