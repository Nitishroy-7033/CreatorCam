import { ArrowLeft, CheckCheck, Clapperboard, Heart, Images, Share2, Trash2, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button, Dialog, Portal, ThemeProvider, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { galleryDelete, galleryShare } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { showToast, ToastHost } from '../../components/Toast';
import { Chip, RoundButton } from '../studio/components/ui';
import { studioTheme } from '../studio/theme';
import { PhotoEditor } from './PhotoEditor';
import { Thumb } from './Thumb';
import { type Filter, filterItems, type GalleryItem, useGallery, useRows } from './useGallery';
import { VideoQuickEdit } from './VideoQuickEdit';
import { Viewer } from './Viewer';

type Props = { onBack: () => void; onOpenStudio: (uris: string[]) => void };

/** Every photo and video of the app, by day. Always black and blue, like the studio, so pictures are easy to judge. */
export function GalleryScreen(props: Props) {
  return (
    <ThemeProvider theme={studioTheme}>
      <Gallery {...props} />
    </ThemeProvider>
  );
}

const FILTERS: { key: Filter; name: string }[] = [
  { key: 'all', name: 'All' },
  { key: 'photo', name: 'Photos' },
  { key: 'video', name: 'Videos' },
  { key: 'favourite', name: 'Favourites' },
];

function Gallery({ onBack, onOpenStudio }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { items, failed, favourites, reload, toggleFavourite } = useGallery();
  const [filter, setFilter] = useState<Filter>('all');
  const [columns, setColumns] = useState(4);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null); // id of the open item
  const [editing, setEditing] = useState<GalleryItem | null>(null);
  const [asking, setAsking] = useState<GalleryItem[] | null>(null); // items to delete
  const shown = filterItems(items ?? [], filter, favourites);
  const rows = useRows(shown, columns);
  const size = width / columns;

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  // Back: closes the top-most thing first.
  const back = useRef<() => boolean>(() => false);
  back.current = () => {
    if (editing) return false; // the editors handle it themselves
    if (viewing) return setViewing(null), true;
    if (selecting) return stopSelecting(), true;
    onBack();
    return true;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => back.current());
    return () => sub.remove();
  }, []);

  const onPress = useCallback(
    (item: GalleryItem) => {
      if (!selecting) return setViewing(item.id);
      setSelected((old) => {
        const next = new Set(old);
        if (!next.delete(item.id)) next.add(item.id);
        if (!next.size) setSelecting(false);
        return next;
      });
    },
    [selecting],
  );
  const onLongPress = useCallback((item: GalleryItem) => {
    setSelecting(true);
    setSelected((old) => new Set(old).add(item.id));
  }, []);

  // Two fingers apart: bigger pictures, fewer in a row. Together: more in a row.
  const pinch = useRef<number | null>(null);
  const onTouchMove = (e: { nativeEvent: { touches: readonly { pageX: number; pageY: number }[] } }) => {
    const t = e.nativeEvent.touches;
    if (t.length !== 2) return void (pinch.current = null);
    const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
    if (pinch.current === null) return void (pinch.current = d);
    if (d / pinch.current > 1.3) {
      setColumns((c) => Math.max(2, c - 1));
      pinch.current = d;
    } else if (d / pinch.current < 0.77) {
      setColumns((c) => Math.min(6, c + 1));
      pinch.current = d;
    }
  };

  const chosen = shown.filter((i) => selected.has(i.id));

  async function remove(list: GalleryItem[]) {
    setAsking(null);
    const left = await galleryDelete(list.map((i) => i.uri)).catch(() => list.length);
    if (left) showToast('error', `${left} of ${list.length} not deleted`, 'The phone did not allow it.');
    else showToast('success', list.length === 1 ? 'Deleted' : `${list.length} items deleted`);
    stopSelecting();
    await reload();
  }

  const share = (list: GalleryItem[]) =>
    galleryShare(list.map((i) => i.uri), list.every((i) => i.type === 'video')).catch((e: Error) => showToast('error', 'Could not share', e.message));

  const viewed = viewing ? shown.findIndex((i) => i.id === viewing) : -1;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
        {selecting ? (
          <>
            <RoundButton icon={X} label="Stop selecting" onPress={stopSelecting} motion="spin" />
            <Text style={[styles.title, { color: colors.onBackground }]}>{selected.size} selected</Text>
            <RoundButton icon={CheckCheck} label="Select all" onPress={() => setSelected(new Set(shown.map((i) => i.id)))} motion="pop" />
          </>
        ) : (
          <>
            <RoundButton icon={ArrowLeft} label="Back to camera" onPress={onBack} motion="nod" />
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.onBackground }]}>Gallery</Text>
              {items && <Text style={{ color: colors.onSurfaceVariant, fontSize: 12.5 }}>{count(items)}</Text>}
            </View>
          </>
        )}
      </View>

      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Chip key={f.key} label={f.name} on={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </View>

      {items === null ? (
        <ActivityIndicator style={{ marginTop: 80 }} color={colors.primary} />
      ) : shown.length === 0 ? (
        <View style={styles.empty}>
          <AnimatedIcon icon={filter === 'favourite' ? Heart : Images} size={40} color={colors.onSurfaceVariant} motion="nod" />
          <Text style={[styles.emptyText, { color: colors.onSurfaceVariant }]}>
            {failed ? `The gallery could not be read. ${failed}` : filter === 'favourite' ? 'No favourites yet. Open a photo or video and tap the heart.' : items.length ? 'Nothing of this kind yet.' : 'No photos or videos yet. Take some with the camera.'}
          </Text>
        </View>
      ) : (
        <View style={{ flex: 1 }} onTouchMove={onTouchMove} onTouchEnd={() => (pinch.current = null)}>
          <FlatList
            data={rows}
            key={columns}
            keyExtractor={(r) => r.key}
            onRefresh={reload}
            refreshing={false}
            initialNumToRender={12}
            windowSize={9}
            contentContainerStyle={{ paddingBottom: insets.bottom + (selecting ? 96 : 24) }}
            renderItem={({ item: row }) =>
              row.kind === 'day' ? (
                <Text style={[styles.day, { color: colors.onBackground }]}>
                  {row.name} <Text style={{ color: colors.onSurfaceVariant, fontWeight: '400' }}>· {row.count}</Text>
                </Text>
              ) : (
                <View style={styles.row}>
                  {row.items.map((i) => (
                    <Thumb key={i.id} item={i} size={size} favourite={favourites.has(i.id)} selecting={selecting} selected={selected.has(i.id)} onPress={onPress} onLongPress={onLongPress} />
                  ))}
                </View>
              )
            }
          />
        </View>
      )}

      {selecting && (
        <View style={[styles.bar, { paddingBottom: insets.bottom + 12, backgroundColor: colors.surface, borderColor: colors.outlineVariant }]}>
          <BarButton icon={Share2} name="Share" disabled={!chosen.length} onPress={() => share(chosen)} />
          <BarButton icon={Heart} name="Favourite" disabled={!chosen.length} onPress={() => (toggleFavourite(chosen.map((i) => i.id)), stopSelecting())} />
          <BarButton icon={Clapperboard} name="Studio" disabled={!chosen.length} onPress={() => onOpenStudio([...chosen].sort((a, b) => a.takenAt - b.takenAt).map((i) => i.uri))} />
          <BarButton icon={Trash2} name="Delete" disabled={!chosen.length} onPress={() => setAsking(chosen)} />
        </View>
      )}

      {viewed >= 0 && !editing && (
        <Viewer
          items={shown}
          start={viewed}
          favourites={favourites}
          onClose={() => setViewing(null)}
          onShown={(item) => setViewing(item.id)}
          onFavourite={(item) => toggleFavourite([item.id])}
          onShare={(item) => share([item])}
          onDelete={(item) => setAsking([item])}
          onEdit={setEditing}
          onStudio={(item) => onOpenStudio([item.uri])}
        />
      )}

      {editing?.type === 'photo' && (
        <PhotoEditor
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={async (uri) => {
            setEditing(null);
            await reload();
            setViewing(uri === editing.uri ? editing.id : null);
          }}
        />
      )}
      {editing?.type === 'video' && (
        <VideoQuickEdit
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setViewing(null);
            await reload();
          }}
          onStudio={() => onOpenStudio([editing.uri])}
        />
      )}

      <Portal>
        <Dialog visible={asking !== null} onDismiss={() => setAsking(null)}>
          <Dialog.Title>{asking?.length === 1 ? `Delete this ${asking[0].type}?` : `Delete ${asking?.length} items?`}</Dialog.Title>
          <Dialog.Content>
            <Text style={{ color: colors.onSurfaceVariant }}>It is removed from the phone for good. This cannot be undone.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setAsking(null)}>Cancel</Button>
            <Button textColor={colors.error} onPress={() => asking && void remove(asking)}>
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
      <ToastHost top={insets.top + 60} />
    </View>
  );
}

function count(items: GalleryItem[]) {
  const videos = items.filter((i) => i.type === 'video').length;
  const photos = items.length - videos;
  return `${photos} photo${photos === 1 ? '' : 's'} · ${videos} video${videos === 1 ? '' : 's'}`;
}

function BarButton({ icon, name, onPress, disabled }: { icon: typeof Share2; name: string; onPress: () => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.barItem}>
      <RoundButton icon={icon} label={name} onPress={onPress} disabled={disabled} motion="pop" />
      <Text style={{ color: colors.onSurfaceVariant, fontSize: 11.5 }}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingBottom: 8 },
  title: { flex: 1, fontSize: 22, fontWeight: '700' },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
  day: { fontSize: 15, fontWeight: '700', paddingHorizontal: 14, paddingTop: 16, paddingBottom: 8 },
  row: { flexDirection: 'row' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 40 },
  emptyText: { fontSize: 14.5, textAlign: 'center', lineHeight: 21 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-around', paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  barItem: { alignItems: 'center', gap: 4 },
});
