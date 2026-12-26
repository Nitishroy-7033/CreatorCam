import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDot,
  Folder,
  FolderInput,
  FolderPlus,
  Pencil,
  Trash2,
  Undo2,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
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
const countText = (n: number) => (n === 1 ? '1 clip' : `${n} clips`);

/** On the camera in Vlog mode: the folder new clips go to, with a dot that counts its clips. Tap to see all clips. */
export function FolderChip({ vlog, bottom, onPress }: { vlog: Vlog; bottom: number; onPress: () => void }) {
  const { activeFolder } = vlog;
  const n = activeFolder.clips.length;
  return (
    <View style={[styles.chipRow, { bottom }]} pointerEvents="box-none">
      <Pressable onPress={onPress} hitSlop={8} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Vlog folder ${activeFolder.name}, ${countText(n)}. Open clips`}>
        <AnimatedIcon icon={Folder} size={15} color="#FFF" motion="nod" />
        <Text style={styles.chipText} numberOfLines={1}>
          {activeFolder.name}
        </Text>
        <View style={[styles.dot, n === 0 && styles.dotEmpty]}>
          <Text style={styles.dotText}>{n > 999 ? '999+' : n}</Text>
        </View>
      </Pressable>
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

/** All vlog folders and their clips over the whole screen: switch, make, rename and delete folders; play, pick, move, reorder and delete clips. */
export function VlogLibrary({ vlog, onClose }: { vlog: Vlog; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [viewId, setViewId] = useState(vlog.activeFolder.id);
  const [picked, setPicked] = useState<string[]>([]);
  const [playing, setPlaying] = useState<number | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; start: string; thenMove?: boolean } | null>(null);
  const [moving, setMoving] = useState(false);

  const folder = vlog.folders.find((f) => f.id === viewId) ?? vlog.activeFolder;
  const clips = folder.clips;
  const selecting = picked.length > 0;
  const size = (width - GAP * (COLUMNS + 1)) / COLUMNS;
  const length = useMemo(() => clock(total(folder)), [folder]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (playing !== null) return false; // the player closes itself
      if (selecting) setPicked([]);
      else onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose, selecting, playing]);
  // Clips that left this folder (deleted or moved) can no longer be picked.
  useEffect(() => {
    setPicked((p) => p.filter((uri) => clips.some((c) => c.uri === uri)));
  }, [clips]);

  const show = (id: string) => {
    setViewId(id);
    setPicked([]);
  };
  const toggle = (uri: string) => {
    tick();
    setPicked((p) => (p.includes(uri) ? p.filter((u) => u !== uri) : [...p, uri]));
  };
  const one = picked.length === 1 ? clips.findIndex((c) => c.uri === picked[0]) : -1;

  const deleteFolder = () =>
    Alert.alert(`Delete "${folder.name}"?`, `This deletes the folder and its ${countText(clips.length)} for good. Videos already in your gallery stay.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          vlog.deleteFolder(folder.id);
          const left = vlog.folders.filter((f) => f.id !== folder.id);
          show(left.length ? left[left.length - 1].id : vlog.activeFolder.id);
        },
      },
    ]);
  const deletePicked = () =>
    Alert.alert(`Delete ${countText(picked.length)}?`, 'You can undo this for a few seconds.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => vlog.remove(folder.id, picked) },
    ]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { paddingTop: insets.top + 8 }]}>
      {/* Top: close, or the picked count with its actions */}
      <View style={styles.top}>
        {selecting ? (
          <>
            <RoundIcon label="Stop picking" icon={X} motion="spin" onPress={() => setPicked([])} size={38} />
            <Text style={styles.title}>{`${picked.length} picked`}</Text>
            <View style={styles.actions}>
              {one >= 0 && (
                <>
                  <RoundIcon label="Move earlier" icon={ArrowLeft} motion="nod" onPress={() => vlog.move(folder.id, one, one - 1)} size={38} />
                  <RoundIcon label="Move later" icon={ArrowRight} motion="nod" onPress={() => vlog.move(folder.id, one, one + 1)} size={38} />
                </>
              )}
              <RoundIcon label="Move to folder" icon={FolderInput} motion="nod" onPress={() => setMoving(true)} size={38} />
              <RoundIcon label="Delete picked clips" icon={Trash2} motion="wiggle" onPress={deletePicked} size={38} />
            </View>
          </>
        ) : (
          <>
            <RoundIcon label="Close" icon={X} motion="spin" onPress={onClose} size={38} />
            <Text style={styles.title}>Vlog clips</Text>
            <View style={styles.actions}>
              <RoundIcon label="New folder" icon={FolderPlus} motion="pop" onPress={() => setNaming({ id: null, start: '' })} size={38} />
            </View>
          </>
        )}
      </View>

      {/* Folders */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} style={styles.tabsBox}>
        {vlog.folders.map((f) => {
          const on = f.id === folder.id;
          const recording = f.id === vlog.activeFolder.id;
          return (
            <Pressable key={f.id} onPress={() => show(f.id)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              {recording && <AnimatedIcon icon={CircleDot} size={12} color="#FF3B30" motion="pop" />}
              <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>
                {f.name}
              </Text>
              <Text style={[styles.tabCount, on && styles.tabTextOn]}>{f.clips.length}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* The shown folder */}
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={styles.name} numberOfLines={1}>
            {folder.name}
          </Text>
          <Text style={styles.sub}>{`${countText(clips.length)} · ${length}`}</Text>
        </View>
        {folder.id === vlog.activeFolder.id ? (
          <View style={styles.recordHere}>
            <AnimatedIcon icon={Check} size={14} color={ACCENT} motion="pop" />
            <Text style={styles.recordHereText}>Recording here</Text>
          </View>
        ) : (
          <Pressable onPress={() => vlog.setActive(folder.id)} style={[styles.recordHere, styles.recordHereBtn]} hitSlop={6} accessibilityRole="button">
            <AnimatedIcon icon={CircleDot} size={14} color="#FFF" motion="pop" />
            <Text style={styles.recordHereBtnText}>Record here</Text>
          </Pressable>
        )}
        <RoundIcon label="Rename folder" icon={Pencil} motion="wiggle" onPress={() => setNaming({ id: folder.id, start: folder.name })} size={34} />
        <RoundIcon label="Delete folder" icon={Trash2} motion="wiggle" onPress={deleteFolder} size={34} />
      </View>

      {vlog.removed && (
        <Pressable onPress={vlog.undo} hitSlop={10} style={styles.undo} accessibilityRole="button">
          <AnimatedIcon icon={Undo2} size={14} color={ACCENT} motion="wiggle" />
          <Text style={styles.undoText}>{`Undo delete (${vlog.removed.clips.length})`}</Text>
        </Pressable>
      )}

      {/* Clips. A FlatList draws only what is on screen, so hundreds of clips stay smooth. */}
      <FlatList
        data={clips}
        keyExtractor={(c) => c.uri}
        numColumns={COLUMNS}
        contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 24 }]}
        columnWrapperStyle={styles.gridRow}
        initialNumToRender={18}
        windowSize={7}
        removeClippedSubviews
        ListEmptyComponent={<Text style={styles.empty}>{folder.id === vlog.activeFolder.id ? 'No clips yet. Record in Vlog mode and they land here.' : 'No clips in this folder.'}</Text>}
        renderItem={({ item, index }) => {
          const on = picked.includes(item.uri);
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
              {selecting && (
                <View style={[styles.check, on && styles.checkOn]}>{on && <AnimatedIcon icon={Check} size={14} color="#000" motion="pop" />}</View>
              )}
            </Pressable>
          );
        }}
      />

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
              else show(id);
            }
            setNaming(null);
          }}
        />
      )}
      {moving && (
        <MoveSheet
          folders={vlog.folders}
          from={folder.id}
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
      {playing !== null && <VlogPlayer vlog={vlog} folderId={folder.id} start={playing} onClose={() => setPlaying(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: { position: 'absolute', left: 14, right: 14, flexDirection: 'row' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, maxWidth: 220, paddingLeft: 10, paddingRight: 5, borderRadius: 16, backgroundColor: BUTTON_BG },
  chipText: { color: '#FFF', fontSize: 13, fontWeight: '600', flexShrink: 1, ...textShadow },
  dot: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: ACCENT },
  dotEmpty: { backgroundColor: 'rgba(255,255,255,0.25)' },
  dotText: { color: '#000', fontSize: 11, fontWeight: '800' },

  root: { backgroundColor: '#0B0B0C', zIndex: 50 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 48 },
  title: { flex: 1, color: '#FFF', fontSize: 17, fontWeight: '700' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tabsBox: { flexGrow: 0 },
  tabs: { paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, maxWidth: 180, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#1E1E20' },
  tabOn: { backgroundColor: ACCENT },
  tabText: { color: '#DDD', fontSize: 13, fontWeight: '600', flexShrink: 1 },
  tabTextOn: { color: '#000' },
  tabCount: { color: '#999', fontSize: 12, fontWeight: '700' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  headText: { flex: 1 },
  name: { color: '#FFF', fontSize: 20, fontWeight: '700' },
  sub: { color: '#999', fontSize: 13, marginTop: 2 },
  recordHere: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 10, borderRadius: 15 },
  recordHereText: { color: ACCENT, fontSize: 12, fontWeight: '700' },
  recordHereBtn: { backgroundColor: '#2A2A2D' },
  recordHereBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  undo: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, height: 28, marginLeft: 14, marginBottom: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#1E1E20' },
  undoText: { color: ACCENT, fontSize: 12, fontWeight: '600' },
  grid: { padding: GAP, gap: GAP },
  gridRow: { gap: GAP },
  clip: { borderRadius: 8, overflow: 'hidden', backgroundColor: '#1E1E20', justifyContent: 'space-between' },
  clipOn: { borderWidth: 3, borderColor: ACCENT },
  number: { color: '#FFF', fontSize: 11, fontWeight: '700', padding: 5, ...textShadow },
  length: { color: '#FFF', fontSize: 12, fontWeight: '700', textAlign: 'right', padding: 5, ...textShadow },
  check: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: ACCENT, borderColor: ACCENT },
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
