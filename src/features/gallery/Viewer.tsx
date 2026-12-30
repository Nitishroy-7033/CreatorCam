import { Clapperboard, Heart, Info, Pause, Pencil, Play, Share2, Trash2, Volume2, VolumeX, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Image, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EditPlayer, type EditPlayerRef, editProbe, galleryDetails } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { RoundButton } from '../studio/components/ui';
import { onePlan } from './onePlan';
import { useThumb } from './Thumb';
import { formatBytes, formatLength, type GalleryItem } from './useGallery';
import { ZoomPhoto } from './ZoomPhoto';

type Props = {
  items: GalleryItem[];
  start: number;
  favourites: Set<string>;
  onClose: () => void;
  onShown: (item: GalleryItem) => void;
  onFavourite: (item: GalleryItem) => void;
  onShare: (item: GalleryItem) => void;
  onDelete: (item: GalleryItem) => void;
  onEdit: (item: GalleryItem) => void;
  onStudio: (item: GalleryItem) => void;
};

/** One item at a time, full screen. Swipe sideways for the next one, pull down to close, tap to hide the buttons. */
export function Viewer({ items, start, favourites, onClose, onShown, onFavourite, onShare, onDelete, onEdit, onStudio }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start);
  const [bars, setBars] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [info, setInfo] = useState(false);
  const item = items[Math.min(index, items.length - 1)];

  // After a delete the list is shorter: stay at the same place.
  useEffect(() => {
    if (index >= items.length && items.length) setIndex(items.length - 1);
  }, [items.length, index]);

  if (!item) return null;
  const favourite = favourites.has(item.id);

  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
      <FlatList
        data={items}
        horizontal
        pagingEnabled
        scrollEnabled={!zoomed}
        initialScrollIndex={start}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        keyExtractor={(i) => i.id}
        showsHorizontalScrollIndicator={false}
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / width);
          if (i !== index && items[i]) {
            setIndex(i);
            onShown(items[i]);
          }
        }}
        renderItem={({ item: it, index: i }) =>
          it.type === 'photo' ? (
            <ZoomPhoto uri={it.uri} shape={it.width / it.height} width={width} height={height} onZoom={setZoomed} onTap={() => setBars((b) => !b)} onClose={onClose} />
          ) : (
            <VideoPage item={it} active={i === index} width={width} height={height} bars={bars} onTap={() => setBars((b) => !b)} bottom={insets.bottom + 96} />
          )
        }
      />

      {bars && (
        <>
          <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
            <RoundButton icon={X} label="Close" onPress={onClose} motion="spin" color="#fff" />
            <View style={{ flex: 1 }}>
              <Text style={styles.when}>{new Date(item.takenAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</Text>
              <Text style={styles.whenSmall}>{new Date(item.takenAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</Text>
            </View>
            <RoundButton icon={Info} label="Details" onPress={() => setInfo(true)} motion="pop" color="#fff" />
          </View>
          <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
            <RoundButton icon={Share2} label="Share" onPress={() => onShare(item)} motion="pop" color="#fff" />
            <RoundButton icon={Heart} label={favourite ? 'Remove from favourites' : 'Add to favourites'} onPress={() => onFavourite(item)} motion="pop" color={favourite ? '#FF4D6D' : '#fff'} filled={favourite} />
            <RoundButton icon={Pencil} label="Edit" onPress={() => onEdit(item)} motion="wiggle" color="#fff" />
            <RoundButton icon={Clapperboard} label="Open in Studio" onPress={() => onStudio(item)} motion="wiggle" color="#fff" />
            <RoundButton icon={Trash2} label="Delete" onPress={() => onDelete(item)} motion="wiggle" color="#fff" />
          </View>
        </>
      )}
      {info && <InfoSheet item={item} onClose={() => setInfo(false)} />}
    </View>
  );
}

/** A video page. Only the page in view has a player; the others show the first picture. */
function VideoPage({ item, active, width, height, bars, onTap, bottom }: { item: GalleryItem; active: boolean; width: number; height: number; bars: boolean; onTap: () => void; bottom: number }) {
  const picture = useThumb(item);
  const player = useRef<EditPlayerRef>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState<string | null>(null);
  const length = item.seconds / speed;

  useEffect(() => {
    if (!active) return setPlaying(false);
    let here = true;
    editProbe(item.uri).then(
      (f) => here && setSize({ width: f.width, height: f.height }),
      (e: Error) => here && setFailed(e.message),
    );
    return () => {
      here = false;
    };
  }, [active, item.uri]);

  const seek = (t: number) => {
    setTime(t);
    void player.current?.seek(t);
  };

  return (
    <Pressable onPress={onTap} style={{ width, height, justifyContent: 'center' }}>
      {active && size ? (
        <EditPlayer
          ref={player}
          style={StyleSheet.absoluteFill}
          plan={onePlan({ uri: item.uri, width: size.width, height: size.height, start: 0, end: item.seconds, speed, volume: muted ? 0 : 1 })}
          playing={playing}
          onTick={(e) => setTime(e.nativeEvent.time)}
          onEnded={() => {
            setPlaying(false);
            seek(0);
          }}
          onFail={(e) => setFailed(e.nativeEvent.message)}
        />
      ) : picture ? (
        <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} resizeMode="contain" blurRadius={2} />
      ) : null}
      {failed && <Text style={[styles.failed]}>{failed}</Text>}
      {active && !playing && !failed && (
        <Pressable onPress={() => setPlaying(true)} accessibilityRole="button" accessibilityLabel="Play" style={styles.bigPlay}>
          <AnimatedIcon icon={Play} size={34} color="#fff" fill="#fff" />
        </Pressable>
      )}
      {active && bars && size && (
        <View style={[styles.controls, { bottom }]}>
          <RoundButton icon={playing ? Pause : Play} label={playing ? 'Pause' : 'Play'} onPress={() => setPlaying((p) => !p)} size={40} plain color="#fff" />
          <Text style={styles.time}>{formatLength(time)}</Text>
          <Scrub value={time} max={length} onSeek={seek} />
          <Text style={styles.time}>{formatLength(length)}</Text>
          <Pressable onPress={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : s === 2 ? 0.5 : 1))} accessibilityRole="button" accessibilityLabel={`Speed ${speed} times`} style={styles.speed}>
            <Text style={styles.speedText}>{speed}×</Text>
          </Pressable>
          <RoundButton icon={muted ? VolumeX : Volume2} label={muted ? 'Sound on' : 'Mute'} onPress={() => setMuted((m) => !m)} size={40} plain color="#fff" />
        </View>
      )}
    </Pressable>
  );
}

/** A thin bar to jump in the video. Drag along it. */
export function Scrub({ value, max, onSeek }: { value: number; max: number; onSeek: (t: number) => void }) {
  const [w, setW] = useState(0);
  const now = useRef({ w, max, onSeek });
  now.current = { w, max, onSeek };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => now.current.w && now.current.onSeek(Math.max(0, Math.min(1, e.nativeEvent.locationX / now.current.w)) * now.current.max),
      onPanResponderMove: (e) => now.current.w && now.current.onSeek(Math.max(0, Math.min(1, e.nativeEvent.locationX / now.current.w)) * now.current.max),
    }),
  ).current;
  const at = max > 0 ? Math.min(1, value / max) * w : 0;
  return (
    <View {...pan.panHandlers} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={styles.scrub} accessibilityRole="adjustable" accessibilityLabel="Position in the video">
      <View pointerEvents="none" style={styles.scrubTrack} />
      <View pointerEvents="none" style={[styles.scrubFill, { width: at }]} />
      <View pointerEvents="none" style={[styles.scrubThumb, { left: at - 7 }]} />
    </View>
  );
}

function InfoSheet({ item, onClose }: { item: GalleryItem; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [details, setDetails] = useState<Record<string, string>>({});
  useEffect(() => {
    if (item.type === 'photo') galleryDetails(item.uri).then(setDetails, () => {});
  }, [item.uri, item.type]);
  const rows: [string, string | undefined][] = [
    ['Name', item.name],
    ['Taken', new Date(item.takenAt).toLocaleString()],
    ['Size', `${item.width} × ${item.height}${item.width * item.height > 1e6 ? ` · ${((item.width * item.height) / 1e6).toFixed(1)} MP` : ''}`],
    ['File', `${formatBytes(item.bytes)} · ${item.mime?.split('/')[1]?.toUpperCase() ?? ''}`],
    ['Length', item.type === 'video' ? formatLength(item.seconds) : undefined],
    ['Folder', item.folder?.replace(/\/$/, '') ?? undefined],
    ['Camera', details.camera],
    ['Exposure', [details.aperture, details.shutter, details.iso, details.focal].filter(Boolean).join('  ·  ') || undefined],
    ['Place', details.place],
  ];
  return (
    <Pressable style={[StyleSheet.absoluteFill, styles.shade]} onPress={onClose} accessibilityLabel="Close details">
      <Pressable style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16 }]}>
        <Text style={[styles.sheetTitle, { color: colors.onSurface }]}>Details</Text>
        <ScrollView>
          {rows
            .filter((r) => r[1])
            .map(([name, value]) => (
              <View key={name} style={styles.infoRow}>
                <Text style={[styles.infoName, { color: colors.onSurfaceVariant }]}>{name}</Text>
                <Text style={[styles.infoValue, { color: colors.onSurface }]} selectable>
                  {value}
                </Text>
              </View>
            ))}
        </ScrollView>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: '#000' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingBottom: 12, backgroundColor: 'rgba(0,0,0,0.35)' },
  when: { color: '#fff', fontSize: 15, fontWeight: '600' },
  whenSmall: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-around', paddingTop: 12, backgroundColor: 'rgba(0,0,0,0.35)' },
  bigPlay: { position: 'absolute', alignSelf: 'center', width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  failed: { color: '#fff', textAlign: 'center', paddingHorizontal: 32 },
  controls: { position: 'absolute', left: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 24, paddingHorizontal: 6 },
  time: { color: '#fff', fontSize: 12, fontVariant: ['tabular-nums'] },
  speed: { paddingHorizontal: 8, height: 32, justifyContent: 'center' },
  speedText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  scrub: { flex: 1, height: 40, justifyContent: 'center' },
  scrubTrack: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  scrubFill: { position: 'absolute', height: 3, borderRadius: 2, backgroundColor: '#1A82EC' },
  scrubThumb: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff' },
  shade: { backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '70%', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  infoRow: { flexDirection: 'row', paddingVertical: 9, gap: 12 },
  infoName: { width: 80, fontSize: 13.5 },
  infoValue: { flex: 1, fontSize: 14 },
});
