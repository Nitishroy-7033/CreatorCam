import { ArrowLeft, Clapperboard, Copy, EllipsisVertical, FileDown, Film, MonitorUp, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, Portal, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import { showToast } from '../../components/Toast';
import { phone } from '../settings/phone';
import type { VlogFolder } from '../vlog/useVlog';
import { formatTime } from './clock';
import { useClipPicture } from './components/ClipPicture';
import { HandoffDialog } from './components/HandoffDialog';
import { MediaPicker, type Picked, pickVlogClips } from './components/MediaPicker';
import { RenameDialog } from './components/RenameDialog';
import { RoundButton } from './components/ui';
import { handOff } from './computer';
import { editProbe } from '../../../modules/camera-looks/index';
import { byTime, newClip, newId, newProject, ratioFor, type StudioProject, totalLength } from './model/project';
import { deleteProject, loadProjects, loadVlogFolders, saveProject } from './storage';

function when(time: number): string {
  const day = (t: number) => new Date(t).toDateString();
  if (day(time) === day(Date.now())) return 'today';
  if (day(time) === day(Date.now() - 86_400_000)) return 'yesterday';
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The first picture of a project, or an icon while there is none. */
function Cover({ project }: { project: StudioProject }) {
  const { colors } = useTheme();
  const picture = useClipPicture(project.clips[0]);
  return (
    <View style={[styles.cover, { backgroundColor: colors.surfaceVariant }]}>
      {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} /> : <AnimatedIcon icon={Film} size={22} color={colors.onSurfaceVariant} />}
    </View>
  );
}

/** The first page of the studio: start a new video or go on with one. */
export function StudioHome({ folder: wanted, files, onFolderTaken, onBack, onOpen }: { folder?: string; files?: string[]; onFolderTaken: () => void; onBack: () => void; onOpen: (project: StudioProject) => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [projects, setProjects] = useState<StudioProject[] | null>(null);
  const [folders, setFolders] = useState<VlogFolder[]>([]);
  const [picking, setPicking] = useState(false);
  const [menu, setMenu] = useState<StudioProject | null>(null);
  const [renaming, setRenaming] = useState<StudioProject | null>(null);
  const [deleting, setDeleting] = useState<StudioProject | null>(null);
  const [opening, setOpening] = useState(false);
  const [again, setAgain] = useState<{ folder: VlogFolder; project: StudioProject } | null>(null);

  const reload = () =>
    loadProjects().then(setProjects, () => {
      setProjects([]);
      showToast('error', 'Projects could not be read', 'Close the app and open it again.');
    });
  useEffect(() => {
    void reload();
    void loadVlogFolders().then(setFolders);
  }, []);
  // Opened from a vlog folder of the camera.
  useEffect(() => {
    const folder = projects && folders.find((f) => f.id === wanted);
    if (!folder) return;
    onFolderTaken();
    openFolder(folder);
  }, [projects, folders, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opened from the gallery with photos and videos picked there: a new project with them, in the order picked.
  useEffect(() => {
    if (!projects || !files?.length) return;
    onFolderTaken();
    void (async () => {
      setOpening(true);
      try {
        const found = await Promise.all(files.map((uri) => editProbe(uri).catch(() => null)));
        const good = found.filter((f): f is NonNullable<typeof f> => f !== null && f.kind !== 'audio');
        if (good.length < files.length) showToast('warning', `${files.length - good.length} of ${files.length} items left out`, 'They could not be opened.');
        if (!good.length) return;
        const clips = good.map((f) => newClip({ uri: f.uri, kind: f.kind as 'video' | 'photo', seconds: f.seconds, width: f.width, height: f.height }));
        await create({ clips, width: good[0].width, height: good[0].height });
      } catch (e) {
        showToast('error', 'Could not open', e instanceof Error ? e.message : undefined);
      } finally {
        setOpening(false);
      }
    })();
  }, [projects, files]); // eslint-disable-line react-hooks/exhaustive-deps

  function freeName() {
    let n = (projects?.length ?? 0) + 1;
    while (projects?.some((p) => p.name === `Project ${n}`)) n++;
    return `Project ${n}`;
  }

  async function create(picked: Picked, name = freeName(), vlog?: string) {
    const project = { ...newProject(name, ratioFor(picked.width, picked.height)), clips: picked.clips, vlog };
    await saveProject(project);
    onOpen(project);
  }

  function openFolder(folder: VlogFolder) {
    const project = projects?.find((p) => p.vlog === folder.id); // the last changed one
    if (project) setAgain({ folder, project });
    else void startFrom(folder);
  }

  /** A new project with all clips of a folder, in the order they were filmed. */
  async function startFrom(folder: VlogFolder) {
    if (opening) return;
    setOpening(true);
    try {
      const picked = await pickVlogClips(byTime(folder.clips));
      if (picked) await create(picked, folder.name, folder.id);
    } catch (e) {
      showToast('error', 'Could not open', e instanceof Error ? e.message : undefined);
    } finally {
      setOpening(false);
    }
  }

  /** Runs a change of the list and shows the new list. */
  const change = (run: Promise<unknown>) => run.then(reload, () => showToast('error', 'Not saved', 'The phone may be out of space.'));

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.head}>
        <RoundButton icon={ArrowLeft} label="Back to camera" onPress={onBack} motion="nod" />
        <Text style={[styles.title, { color: colors.onBackground }]}>Studio</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }}>
        <Pressable onPress={() => setPicking(true)} accessibilityRole="button" style={[styles.create, { backgroundColor: colors.primary }]}>
          <AnimatedIcon icon={Plus} size={24} color={colors.onPrimary} motion="spin" />
          <Text style={[styles.createText, { color: colors.onPrimary }]}>New project</Text>
        </Pressable>

        {folders.length > 0 && (
          <>
            <Text style={[styles.section, { color: colors.onBackground }]}>Start from a vlog</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.wide} contentContainerStyle={styles.folders}>
              {folders.map((f) => (
                <Pressable key={f.id} onPress={() => openFolder(f)} disabled={opening} accessibilityRole="button" style={[styles.folder, opening && { opacity: 0.5 }]}>
                  <Image source={{ uri: f.clips[0].picture }} style={[styles.folderImage, { backgroundColor: colors.surfaceVariant }]} />
                  <Text style={[styles.folderName, { color: colors.onBackground }]} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={{ color: colors.onSurfaceVariant, fontSize: 12 }}>
                    {f.clips.length} {f.clips.length === 1 ? 'clip' : 'clips'}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}

        <Text style={[styles.section, { color: colors.onBackground }]}>Projects</Text>
        {projects === null ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />
        ) : projects.length === 0 ? (
          <View style={styles.empty}>
            <AnimatedIcon icon={Clapperboard} size={40} color={colors.onSurfaceVariant} motion="nod" />
            <Text style={{ color: colors.onSurfaceVariant, fontSize: 15 }}>No projects yet</Text>
          </View>
        ) : (
          projects.map((p) => (
            <Pressable key={p.id} onPress={() => onOpen(p)} accessibilityRole="button" style={styles.project}>
              <Cover project={p} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.projectName, { color: colors.onBackground }]} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={{ color: colors.onSurfaceVariant, fontSize: 13 }}>
                  {formatTime(totalLength(p))} · edited {when(p.changed)}
                </Text>
              </View>
              <RoundButton icon={EllipsisVertical} label={`More for ${p.name}`} onPress={() => setMenu(p)} plain />
            </Pressable>
          ))
        )}
      </ScrollView>

      {opening && (
        <View style={[StyleSheet.absoluteFill, styles.wait]}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.onBackground, fontSize: 15 }}>Putting the clips on the timeline…</Text>
        </View>
      )}

      {picking && <MediaPicker onClose={() => setPicking(false)} onPick={(picked) => void create(picked).catch(() => showToast('error', 'Not saved', 'The phone may be out of space.'))} />}

      <HandoffDialog onScan={onBack} />

      {renaming && <RenameDialog name={renaming.name} onSave={(name) => void change(saveProject({ ...renaming, name }))} onClose={() => setRenaming(null)} />}

      <Portal>
        <Dialog visible={!!menu} onDismiss={() => setMenu(null)}>
          <Dialog.Title numberOfLines={1}>{menu?.name}</Dialog.Title>
          <Dialog.Content style={{ gap: 4 }}>
            {[
              { icon: Pencil, name: 'Rename', run: (p: StudioProject) => setRenaming(p) },
              { icon: Copy, name: 'Duplicate', run: (p: StudioProject) => change(saveProject({ ...p, id: newId(), name: `${p.name} copy`, created: Date.now(), changed: Date.now() })) },
              { icon: MonitorUp, name: 'Send to OneClick', run: (p: StudioProject) => handOff(p, 'wifi') },
              // A file outside of the app needs Android 10.
              ...(phone().saveFiles ? [{ icon: FileDown, name: 'Save as a file for OneClick', run: (p: StudioProject) => handOff(p, 'file') }] : []),
              { icon: Trash2, name: 'Delete', run: (p: StudioProject) => setDeleting(p) },
            ].map((item) => (
              <Pressable
                key={item.name}
                accessibilityRole="button"
                style={styles.menuRow}
                onPress={() => {
                  if (menu) void item.run(menu);
                  setMenu(null);
                }}
              >
                <AnimatedIcon icon={item.icon} size={20} color={item.name === 'Delete' ? colors.error : colors.onSurface} />
                <Text style={{ fontSize: 16, color: item.name === 'Delete' ? colors.error : colors.onSurface }}>{item.name}</Text>
              </Pressable>
            ))}
          </Dialog.Content>
        </Dialog>

        <Dialog visible={!!again} onDismiss={() => setAgain(null)}>
          <Dialog.Title numberOfLines={1}>{again?.folder.name}</Dialog.Title>
          <Dialog.Content>
            <Text style={{ color: colors.onSurfaceVariant, fontSize: 15 }}>
              You already have a project from this vlog, “{again?.project.name}”, edited {again && when(again.project.changed)}. Go on with it, or start a new one with all {again?.folder.clips.length} clips?
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button
              onPress={() => {
                if (again) void startFrom(again.folder);
                setAgain(null);
              }}
            >
              Start new
            </Button>
            <Button onPress={() => again && onOpen(again.project)}>Open it</Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={!!deleting} onDismiss={() => setDeleting(null)}>
          <Dialog.Title>Delete this project?</Dialog.Title>
          <Dialog.Content>
            <Text style={{ color: colors.onSurfaceVariant, fontSize: 15 }}>The edits in “{deleting?.name}” are lost. Your clips and exported videos stay.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDeleting(null)}>Cancel</Button>
            <Button
              textColor={colors.error}
              onPress={() => {
                if (deleting) void change(deleteProject(deleting.id));
                setDeleting(null);
              }}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  title: { fontSize: 20, fontWeight: '700' },
  create: { height: 104, borderRadius: 24, marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  createText: { fontSize: 18, fontWeight: '600' },
  section: { fontSize: 16, fontWeight: '600', marginTop: 28, marginBottom: 12 },
  wide: { marginHorizontal: -16 },
  folders: { paddingHorizontal: 16, gap: 12 },
  folder: { width: 112 },
  folderImage: { width: 112, height: 136, borderRadius: 18, marginBottom: 6 },
  folderName: { fontSize: 14, fontWeight: '500' },
  project: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  cover: { width: 64, height: 64, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  projectName: { fontSize: 16, fontWeight: '500', marginBottom: 2 },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 36 },
  wait: { backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', gap: 16 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 16, height: 48 },
});
