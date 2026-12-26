import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  CircleDot,
  Clapperboard,
  Folder,
  FolderInput,
  FolderPlus,
  Download,
  LayoutGrid,
  List,
  Pencil,
  Trash2,
  Undo2,
  X,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, BackHandler, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { ACCENT, BUTTON_BG, textShadow } from '../camera/constants';
import { RoundIcon } from '../camera/components/CameraButtons';
import type { Vlog, VlogFolder } from './useVlog';
import { VlogPlayer } from './VlogPlayer';

const COLUMNS = 3;
const GAP = 4;

export const clock = (seconds: number) => {
  const all = Math.round(seconds);
  const h = Math.floor(all / 3600);
  const m = Math.floor((all % 3600) / 60);
  const s = String(all % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
const total = (f: VlogFolder) => f.clips.reduce((sum, c) => sum + c.end - c.start, 0);
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const countText = (n: number) => (n === 1 ? '1 clip' : `${n} clips`);

/** On the camera in Vlog mode: every folder as a chip with its clip count. Tap one to record into it; tap the chosen one again (or the grid button) to see all folders. */
export function FolderChip({ vlog, bottom, onPress }: { vlog: Vlog; bottom: number; onPress: () => void }) {
  return (
    <View style={[styles.chipRow, { bottom }]} pointerEvents="box-none">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}>
        {vlog.folders.map((f) => {
          const on = f.id === vlog.activeFolder.id;
          const n = f.clips.length;
          return (
            <Pressable
              key={f.id}
              onPress={() => {
                tick();
                if (on) onPress();
                else vlog.setActive(f.id);
              }}
              hitSlop={6}
              style={[styles.chip, on && styles.chipOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${f.name}, ${countText(n)}${on ? '. Recording here. Tap to open folders' : '. Tap to record here'}`}
            >
              <AnimatedIcon icon={Folder} size={11} color={on ? '#000' : '#FFF'} motion="nod" />
              <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                {f.name}
              </Text>
              <View style={[styles.dot, on ? styles.dotOn : n === 0 && styles.dotEmpty]}>
                <Text style={[styles.dotText, on && styles.dotTextOn]}>{n > 999 ? '999+' : n}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <RoundIcon label="Open all vlog folders" icon={LayoutGrid} motion="pop" onPress={onPress} size={26} />
    </View>
  );
}

/** Asks for a folder name. Works the same on Android and iOS (Alert.prompt is iOS only). */
function NameDialog({ title, start, onDone, onCancel }: { title: string; start: string; onDone: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(start);
  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.dim}>
        <View style={styles.dialog}>
          <Text style={styles.dialogTitle}>{title}</Text>
          <TextInput value={name} onChangeText={setName} autoFocus selectTextOnFocus maxLength={40} style={styles.input} placeholder="Folder name" placeholderTextColor="#888" onSubmitEditing={() => name.trim() && onDone(name)} />
          <View style={styles.dialogButtons}>
            <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button">
              <Text style={styles.dialogCancel}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => name.trim() && onDone(name)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.dialogOk, !name.trim() && styles.disabled]}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Lists the other folders to move the picked clips into. */
function MoveSheet({ folders, from, onPick, onNew, onCancel }: { folders: VlogFolder[]; from: string; onPick: (id: string) => void; onNew: () => void; onCancel: () => void }) {
  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.dim} onPress={onCancel}>
        <View style={styles.dialog}>
          <Text style={styles.dialogTitle}>Move to folder</Text>
          <ScrollView style={styles.moveList}>
            {folders
              .filter((f) => f.id !== from)
              .map((f) => (
                <Pressable key={f.id} onPress={() => onPick(f.id)} style={styles.moveRow} accessibilityRole="button">
                  <AnimatedIcon icon={Folder} size={18} color={ACCENT} motion="nod" />
                  <Text style={styles.moveName} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={styles.moveCount}>{f.clips.length}</Text>
                </Pressable>
              ))}
            <Pressable onPress={onNew} style={styles.moveRow} accessibilityRole="button">
              <AnimatedIcon icon={FolderPlus} size={18} color={ACCENT} motion="pop" />
              <Text style={styles.moveName}>New folder</Text>
            </Pressable>
          </ScrollView>
        </View>
      </Pressable>
    </Modal>
  );
}

/** Vlog folders over the whole screen. First the folders; open one to play, pick, move, reorder and delete its clips. */
export function VlogLibrary({ vlog, onClose, onExport, onEdit }: {
  vlog: Vlog;
  onClose: () => void;
  /** Saves these clips to the gallery, one by one. */
  onExport: (uris: string[]) => Promise<void>;
  /** Opens this folder in the video editor. */
  onEdit: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [viewId, setViewId] = useState<string | null>(null); // null: the folders page
  const [picked, setPicked] = useState<string[]>([]);
  const [playing, setPlaying] = useState<number | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; start: string; thenMove?: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const [asList, setAsList] = useState(false); // clips as rows with details, or as cards
  const [saving, setSaving] = useState(false);

  const open = vlog.folders.find((f) => f.id === viewId) ?? null;
  const clips = open?.clips ?? [];
  const selecting = picked.length > 0;
  const size = (width - GAP * (COLUMNS + 1)) / COLUMNS;
  const card = (width - 12 * 3) / 2;

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (playing !== null) return false; // the player closes itself
      if (selecting) setPicked([]);
      else if (open) setViewId(null);
      else onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose, selecting, playing, open]);
  // Clips that left this folder (deleted or moved) can no longer be picked.
  useEffect(() => {
    setPicked((p) => p.filter((uri) => clips.some((c) => c.uri === uri)));
  }, [clips]);

  const show = (id: string | null) => {
    setViewId(id);
    setPicked([]);
  };
  const toggle = (uri: string) => {
    tick();
    setPicked((p) => (p.includes(uri) ? p.filter((u) => u !== uri) : [...p, uri]));
  };
  const one = picked.length === 1 ? clips.findIndex((c) => c.uri === picked[0]) : -1;

  const deleteFolder = (folder: VlogFolder) =>
    Alert.alert(`Delete "${folder.name}"?`, `This deletes the folder and its ${countText(folder.clips.length)} for good. Videos already in your gallery stay.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          vlog.deleteFolder(folder.id);
          show(null);
        },
      },
    ]);
  const deletePicked = () =>
    open &&
    Alert.alert(`Delete ${countText(picked.length)}?`, 'You can undo this for a few seconds.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => vlog.remove(open.id, picked) },
    ]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { paddingTop: insets.top + 8 }]}>
      {/* Top: back or close, or the picked count with its actions */}
      <View style={styles.top}>
        {selecting && open ? (
          <>
            <RoundIcon label="Stop picking" icon={X} motion="spin" onPress={() => setPicked([])} size={38} />
            <Text style={styles.title}>{`${picked.length} picked`}</Text>
            <View style={styles.actions}>
              {one >= 0 && (
                <>
                  <RoundIcon label="Move earlier" icon={ArrowLeft} motion="nod" onPress={() => vlog.move(open.id, one, one - 1)} size={38} />
                  <RoundIcon label="Move later" icon={ArrowRight} motion="nod" onPress={() => vlog.move(open.id, one, one + 1)} size={38} />
                </>
              )}
              <RoundIcon label="Move to folder" icon={FolderInput} motion="nod" onPress={() => setMoving(true)} size={38} />
              <RoundIcon label="Delete picked clips" icon={Trash2} motion="wiggle" onPress={deletePicked} size={38} />
            </View>
          </>
        ) : open ? (
          <>
            <RoundIcon label="Back to folders" icon={ChevronLeft} motion="nod" onPress={() => show(null)} size={38} />
            <Text style={styles.title} numberOfLines={1}>
              {open.name}
            </Text>
            <View style={styles.actions}>
              <RoundIcon label={asList ? 'Show as cards' : 'Show as list'} icon={asList ? LayoutGrid : List} motion="pop" onPress={() => setAsList((v) => !v)} size={38} />
              <RoundIcon label="Rename folder" icon={Pencil} motion="wiggle" onPress={() => setNaming({ id: open.id, start: open.name })} size={38} />
              <RoundIcon label="Delete folder" icon={Trash2} motion="wiggle" onPress={() => deleteFolder(open)} size={38} />
            </View>
          </>
        ) : (
          <>
            <RoundIcon label="Close" icon={X} motion="spin" onPress={onClose} size={38} />
            <Text style={styles.title}>Vlog folders</Text>
            <View style={styles.actions}>
              <RoundIcon label="New folder" icon={FolderPlus} motion="pop" onPress={() => setNaming({ id: null, start: '' })} size={38} />
            </View>
          </>
        )}
      </View>

      {!open ? (
        /* The folders */
        <FlatList
          key="folders"
          data={vlog.folders}
          keyExtractor={(f) => f.id}
          numColumns={2}
          contentContainerStyle={[styles.folders, { paddingBottom: insets.bottom + 24 }]}
          columnWrapperStyle={styles.foldersRow}
          renderItem={({ item }) => {
            const recording = item.id === vlog.activeFolder.id;
            const cover = item.clips[item.clips.length - 1]?.picture;
            return (
              <Pressable onPress={() => show(item.id)} style={[styles.folder, { width: card }]} accessibilityRole="button" accessibilityLabel={`${item.name}, ${countText(item.clips.length)}`}>
                <View style={[styles.cover, { height: card * 0.75 }]}>
                  {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} /> : <AnimatedIcon icon={Folder} size={36} color="#555" motion="nod" />}
                  {recording && (
                    <View style={styles.recBadge}>
                      <AnimatedIcon icon={CircleDot} size={11} color="#FF3B30" motion="pop" />
                      <Text style={styles.recBadgeText}>Recording</Text>
                    </View>
                  )}
                </View>
                <View style={styles.folderLine}>
                  <AnimatedIcon icon={Folder} size={16} color={ACCENT} motion="nod" />
                  <Text style={styles.folderName} numberOfLines={1}>
                    {item.name}
                  </Text>
                </View>
                <Text style={styles.sub}>{`${countText(item.clips.length)} · ${clock(total(item))}`}</Text>
                {item.clips.length > 0 && (
                  <View style={styles.cardEdit}>
                    <RoundIcon label={`Edit ${item.name} in Studio`} icon={Clapperboard} motion="wiggle" onPress={() => onEdit(item.id)} size={36} />
                  </View>
                )}
              </Pressable>
            );
          }}
        />
      ) : (
        /* The open folder's clips. A FlatList draws only what is on screen, so hundreds of clips stay smooth. */
        <>
          <View style={styles.head}>
            <Text style={[styles.sub, styles.headText]}>{`${countText(clips.length)} · ${clock(total(open))}`}</Text>
            {open.id === vlog.activeFolder.id ? (
              <View style={styles.recordHere}>
                <AnimatedIcon icon={Check} size={14} color={ACCENT} motion="pop" />
                <Text style={styles.recordHereText}>Recording here</Text>
              </View>
            ) : (
              <Pressable onPress={() => vlog.setActive(open.id)} style={[styles.recordHere, styles.recordHereBtn]} hitSlop={6} accessibilityRole="button">
                <AnimatedIcon icon={CircleDot} size={14} color="#FFF" motion="pop" />
                <Text style={styles.recordHereBtnText}>Record here</Text>
              </Pressable>
            )}
          </View>
          {vlog.removed && (
            <Pressable onPress={vlog.undo} hitSlop={10} style={styles.undo} accessibilityRole="button">
              <AnimatedIcon icon={Undo2} size={14} color={ACCENT} motion="wiggle" />
              <Text style={styles.undoText}>{`Undo delete (${vlog.removed.clips.length})`}</Text>
            </Pressable>
          )}
          <FlatList
            key={asList ? 'list' : 'cards'}
            data={clips}
            keyExtractor={(c) => c.uri}
            numColumns={asList ? 1 : COLUMNS}
            contentContainerStyle={[styles.grid, { paddingBottom: 24 }]}
            columnWrapperStyle={asList ? undefined : styles.gridRow}
            initialNumToRender={18}
            windowSize={7}
            removeClippedSubviews
            ListEmptyComponent={<Text style={styles.empty}>{open.id === vlog.activeFolder.id ? 'No clips yet. Record in Vlog mode and they land here.' : 'No clips in this folder.'}</Text>}
            renderItem={({ item, index }) => {
              const on = picked.includes(item.uri);
              if (asList)
                return (
                  <Pressable
                    onPress={() => (selecting ? toggle(item.uri) : setPlaying(index))}
                    onLongPress={() => toggle(item.uri)}
                    delayLongPress={280}
                    style={[styles.row, on && styles.rowOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Image source={{ uri: item.picture }} style={styles.rowPicture} />
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle}>{`Clip ${index + 1}`}</Text>
                      <Text style={styles.sub}>{item.taken ? when(item.taken) : 'Date not known'}</Text>
                      <Text style={styles.sub}>{`${item.front ? 'Front' : 'Back'} camera · ${item.look || 'Original'}`}</Text>
                    </View>
                    <Text style={styles.rowLength}>{clock(item.end - item.start)}</Text>
                    {selecting && <View style={[styles.check, styles.rowCheck, on && styles.checkOn]}>{on && <AnimatedIcon icon={Check} size={14} color="#000" motion="pop" />}</View>}
                  </Pressable>
                );
              return (
                <Pressable
                  onPress={() => (selecting ? toggle(item.uri) : setPlaying(index))}
                  onLongPress={() => toggle(item.uri)}
                  delayLongPress={280}
                  style={[styles.clip, { width: size, height: size * 1.4 }, on && styles.clipOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Clip ${index + 1}, ${clock(item.end - item.start)}`}
                >
                  <Image source={{ uri: item.picture }} style={StyleSheet.absoluteFill} />
                  <Text style={styles.number}>{index + 1}</Text>
                  <Text style={styles.length}>{clock(item.end - item.start)}</Text>
                  {selecting && <View style={[styles.check, on && styles.checkOn]}>{on && <AnimatedIcon icon={Check} size={14} color="#000" motion="pop" />}</View>}
                </Pressable>
              );
            }}
          />
          <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 12 }]}>
            {clips.length > 0 && (
              <Pressable onPress={() => onEdit(open.id)} style={styles.exportBtn} hitSlop={4} accessibilityRole="button">
                <AnimatedIcon icon={Clapperboard} size={18} color="#000" motion="wiggle" />
                <Text style={styles.exportText}>Edit in Studio</Text>
              </Pressable>
            )}
            {clips.length > 0 && (
              <Pressable
                onPress={async () => {
                  if (saving) return;
                  setSaving(true);
                  try {
                    await onExport(clips.map((c) => c.uri));
                  } finally {
                    setSaving(false);
                  }
                }}
                style={[styles.exportBtn, styles.second, saving && styles.disabled]}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Save all clips to the gallery"
              >
                <AnimatedIcon icon={Download} size={18} color="#FFF" motion="nod" />
                <Text style={[styles.exportText, { color: '#FFF' }]}>{saving ? 'Saving…' : 'Save to gallery'}</Text>
              </Pressable>
            )}
          </View>
        </>
      )}

      {naming && (
        <NameDialog
          title={naming.id ? 'Rename folder' : 'New folder'}
          start={naming.start}
          onCancel={() => setNaming(null)}
          onDone={(name) => {
            if (naming.id) vlog.renameFolder(naming.id, name);
            else {
              const id = vlog.createFolder(name);
              if (naming.thenMove) vlog.moveTo(picked, id);
            }
            setNaming(null);
          }}
        />
      )}
      {moving && open && (
        <MoveSheet
          folders={vlog.folders}
          from={open.id}
          onCancel={() => setMoving(false)}
          onPick={(id) => {
            vlog.moveTo(picked, id);
            setMoving(false);
          }}
          onNew={() => {
            setMoving(false);
            setNaming({ id: null, start: '', thenMove: true });
          }}
        />
      )}
      {playing !== null && open && <VlogPlayer vlog={vlog} folderId={open.id} start={playing} onClose={() => setPlaying(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: { position: 'absolute', left: 0, right: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  chipList: { paddingLeft: 14, gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, maxWidth: 130, paddingLeft: 8, paddingRight: 3, borderRadius: 12, backgroundColor: BUTTON_BG },
  chipOn: { backgroundColor: ACCENT },
  chipText: { color: '#FFF', fontSize: 11, fontWeight: '600', flexShrink: 1, ...textShadow },
  chipTextOn: { color: '#000', textShadowRadius: 0 },
  dot: { minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: ACCENT },
  dotOn: { backgroundColor: '#000' },
  dotEmpty: { backgroundColor: 'rgba(255,255,255,0.25)' },
  dotText: { color: '#000', fontSize: 9, fontWeight: '800' },
  dotTextOn: { color: ACCENT },

  root: { backgroundColor: '#0B0B0C', zIndex: 50 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 48 },
  title: { flex: 1, color: '#FFF', fontSize: 17, fontWeight: '700' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  headText: { flex: 1 },
  sub: { color: '#999', fontSize: 13, marginTop: 2 },
  recordHere: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 10, borderRadius: 15 },
  recordHereText: { color: ACCENT, fontSize: 12, fontWeight: '700' },
  recordHereBtn: { backgroundColor: '#2A2A2D' },
  recordHereBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  undo: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, height: 28, marginLeft: 14, marginBottom: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#1E1E20' },
  undoText: { color: ACCENT, fontSize: 12, fontWeight: '600' },
  grid: { padding: GAP, gap: GAP },
  gridRow: { gap: GAP },
  folder: { gap: 3, marginBottom: 8 },
  cover: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#1E1E20', alignItems: 'center', justifyContent: 'center' },
  folderName: { color: '#FFF', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  folderLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  folders: { padding: 12, gap: 12 },
  foldersRow: { gap: 12 },
  bottomBar: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#2A2A2D' },
  second: { backgroundColor: '#2A2A2D' },
  cardEdit: { position: 'absolute', right: 6, top: 6 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24, backgroundColor: ACCENT },
  exportText: { color: '#000', fontSize: 15, fontWeight: '700' },
  recBadge: { position: 'absolute', top: 6, left: 6, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.65)' },
  recBadgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  clip: { borderRadius: 8, overflow: 'hidden', backgroundColor: '#1E1E20', justifyContent: 'space-between' },
  clipOn: { borderWidth: 3, borderColor: ACCENT },
  number: { color: '#FFF', fontSize: 11, fontWeight: '700', padding: 5, ...textShadow },
  length: { color: '#FFF', fontSize: 12, fontWeight: '700', textAlign: 'right', padding: 5, ...textShadow },
  check: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderRadius: 10, backgroundColor: '#161618' },
  rowOn: { borderWidth: 2, borderColor: ACCENT },
  rowPicture: { width: 54, height: 72, borderRadius: 6, backgroundColor: '#1E1E20' },
  rowText: { flex: 1, gap: 1 },
  rowTitle: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  rowLength: { color: '#FFF', fontSize: 14, fontWeight: '700' },
  rowCheck: { position: 'relative', top: 0, right: 0 },
  empty: { color: '#888', fontSize: 14, textAlign: 'center', marginTop: 60, paddingHorizontal: 30 },

  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  dialog: { alignSelf: 'stretch', borderRadius: 18, padding: 18, backgroundColor: '#1C1C1E', gap: 14 },
  dialogTitle: { color: '#FFF', fontSize: 17, fontWeight: '700' },
  input: { color: '#FFF', fontSize: 16, height: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#2C2C2E' },
  dialogButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 26 },
  dialogCancel: { color: '#AAA', fontSize: 15, fontWeight: '600' },
  dialogOk: { color: ACCENT, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.4 },
  moveList: { maxHeight: 360 },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 48 },
  moveName: { flex: 1, color: '#FFF', fontSize: 15 },
  moveCount: { color: '#888', fontSize: 13, fontWeight: '700' },
});
