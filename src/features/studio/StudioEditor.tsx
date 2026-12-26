import {
  ArrowDownToLine, ArrowLeft, ArrowUpToLine, AudioLines, AudioWaveform, Blend, Copy, Crop, Expand, Gauge, Layers, Magnet, Maximize, Mic, Minimize, Music, Pause, Pencil, Play, Plus, Redo2,
  RectangleVertical, Scissors, SlidersHorizontal, Trash2, Type, Undo2, Volume2, ZoomIn, ZoomOut,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { editPick, editProbe, EditPlayer, editSync, editWave, type EditPlayerRef } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { showToast } from '../../components/Toast';
import { type Clock, createClock, formatTime, useClock } from './clock';
import { Arrange } from './components/Arrange';
import { MediaPicker, type Picked } from './components/MediaPicker';
import { AdjustPanel, AudioPanel, CanvasPanel, LookPanel, SpeedPanel, SyncPanel, TextPanel, TransitionPanel, VoicePanel, VolumePanel } from './components/panels';
import { PreviewLayers } from './components/PreviewLayers';
import { PreviewTexts } from './components/PreviewTexts';
import { RenameDialog } from './components/RenameDialog';
import { MAX_ZOOM, MIN_ZOOM, type Selected, Timeline } from './components/Timeline';
import { RoundButton, ToolBar, ToolButton } from './components/ui';
import {
  addClips, asLayer, clipIndexAt, clipLength, clipStarts, duplicateItem, liftClip, lowerLayer, MAX_LAYERS, moveClip, newId, putLayer, RATIOS, removeItem, SHORTEST, splitAt,
  type StudioAudio, type StudioClip, type StudioLayer, type StudioProject, type StudioText, syncTo, takeSound, totalLength, trimClip, updateAudio, updateClip, updateLayer, updateText,
} from './model/project';
import { toPlan } from './toPlan';
import { useEditor } from './useEditor';

type PanelName = 'speed' | 'volume' | 'look' | 'adjust' | 'transition' | 'canvas' | 'text' | 'audio' | 'voice' | 'arrange' | 'sync';
const LOWER = 344; // height of the timeline and the tools together; a panel takes the same place
const VOICE = 132; // recording needs little, so the picture gets the rest

export function StudioEditor({ project: first, onBack, onExport }: { project: StudioProject; onBack: () => void; onExport: (project: StudioProject) => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const editor = useEditor(first);
  const { project, change, settle } = editor;
  const clock = useRef(createClock()).current;
  const player = useRef<EditPlayerRef>(null);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<Selected>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [adding, setAdding] = useState<'main' | 'layer' | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState(72);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [keyboard, setKeyboard] = useState(0);

  const total = totalLength(project);
  const clip = selected?.type === 'clip' ? project.clips.find((c) => c.id === selected.id) : undefined;
  const layer = selected?.type === 'layer' ? project.layers.find((l) => l.id === selected.id) : undefined;
  const piece = clip ?? layer; // what the tools for a video work on
  const text = selected?.type === 'text' ? project.texts.find((t) => t.id === selected.id) : undefined;
  const audio = selected?.type === 'audio' ? project.audio.find((a) => a.id === selected.id) : undefined;
  // Texts are drawn on top of the preview by the app, so moving one does not touch the player.
  const plan = useMemo(() => toPlan({ ratio: project.ratio, clips: project.clips, layers: project.layers, audio: project.audio, texts: [] }), [project.ratio, project.clips, project.layers, project.audio]);

  const seek = useCallback((time: number) => {
    player.current?.seek(time).catch(() => {});
  }, []);
  /** Moves the playhead and the picture. */
  const goTo = useCallback(
    (time: number) => {
      const t = Math.max(0, Math.min(totalLength(editor.current()), time));
      clock.set(t);
      seek(t);
    },
    [clock, seek], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pause = useCallback(() => setPlaying(false), []);

  function togglePlay() {
    if (playing) return pause();
    if (!project.clips.length) return;
    if (clock.get() >= total - 0.05) goTo(0);
    setPlaying(true);
  }

  // After a cut or an undo the video may be shorter than where the playhead is.
  useEffect(() => {
    if (clock.get() > total) goTo(total);
  }, [total, clock, goTo]);

  // An item that an undo or a delete took away cannot stay selected, and its panel closes.
  const gone = !!selected && !piece && !text && !audio;
  useEffect(() => {
    if (!gone) return;
    setSelected(null);
    setPanel(null);
  }, [gone]);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  const endVoice = useRef<(() => Promise<void>) | null>(null);
  function closePanel() {
    // A recording that still runs is kept. It closes the panel itself.
    if (panel === 'voice' && endVoice.current) return void endVoice.current();
    settle();
    Keyboard.dismiss();
    // A text that was left empty is not kept.
    if (panel === 'text' && text && !text.text.trim()) change((p) => removeItem(p, text.id));
    setPanel(null);
  }

  // Nothing plays or records on after the app is left.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') return;
      setPlaying(false);
      void endVoice.current?.();
    });
    return () => sub.remove();
  }, []);

  // The phone's back button closes what is open first, then the editor.
  const back = useRef(() => {});
  back.current = () => {
    if (adding) setAdding(null);
    else if (panel) closePanel();
    else if (full) setFull(false);
    else if (selected) setSelected(null);
    else void editor.save().then(onBack);
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const openPanel = (name: PanelName) => {
    if (name !== 'transition') pause();
    setPanel(name);
  };
  const changePiece = (c: Partial<StudioClip>, group?: string) => piece && change((p) => (clip ? updateClip(p, piece.id, c) : updateLayer(p, piece.id, c)), group);
  const noRoom = () => showToast('info', 'No free video layer here', `${MAX_LAYERS} video layers can play at the same time.`);
  const changeLayer = useCallback((id: string, c: Partial<StudioLayer>, group?: string) => change((p) => updateLayer(p, id, c), group), [change]);
  const changeText = useCallback((id: string, c: Partial<StudioText>, group?: string) => change((p) => updateText(p, id, c), group), [change]);
  const changeAudio = useCallback((id: string, c: Partial<StudioAudio>, group?: string) => change((p) => updateAudio(p, id, c), group), [change]);

  const addAt = useRef<number | undefined>(undefined);
  function add({ clips }: Picked) {
    const onLayer = adding === 'layer';
    setAdding(null);
    if (onLayer) return addLayers(clips);
    const p = editor.current();
    // At the start when its button was used, else behind the selected clip, or at the end.
    const at = addAt.current !== undefined ? addAt.current : clip ? p.clips.findIndex((c) => c.id === clip.id) + 1 : p.clips.length;
    change((now) => addClips(now, clips, at));
    const after = editor.current();
    setTimeout(() => goTo((clipStarts(after)[at] ?? 0) + 0.01), 50); // once the player has the new clips
  }

  /** Puts videos and photos on a layer from the playhead on, one behind the other. */
  function addLayers(clips: StudioClip[]) {
    const end = totalLength(editor.current());
    let at = Math.max(0, Math.min(clock.get(), end - 0.5));
    let next = editor.current();
    let last: string | null = null;
    for (const c of clips) {
      // What would play after the main video is not in the exported video, so it is cut. It can be pulled longer again.
      const fits = { ...c, end: Math.min(c.end, c.start + Math.max(SHORTEST, end - at)) };
      const item = asLayer(fits, at, c.shape ?? RATIOS[next.ratio]);
      const put: StudioProject | null = at > end - SHORTEST ? null : putLayer(next, item);
      if (!put) {
        if (!last) return noRoom();
        showToast('info', 'Not all were added', 'The others do not fit before the end of the video.');
        break;
      }
      next = put;
      last = item.id;
      at += clipLength(fits);
    }
    if (!last) return;
    change(() => next);
    setSelected({ type: 'layer', id: last });
  }

  async function toLayer() {
    if (!clip) return;
    if (project.clips.length < 2) return showToast('info', 'The main video needs a clip', 'Add another clip first, then move this one to a layer.');
    try {
      let shape = clip.shape;
      if (!shape) {
        const file = await editProbe(clip.uri); // clips from older projects do not know their shape
        shape = file.width / file.height;
      }
      const done = liftClip(editor.current(), clip.id, shape);
      if (!done) return noRoom();
      change(() => done[0]);
      setSelected({ type: 'layer', id: done[1] });
    } catch (e) {
      showToast('error', 'Not moved', e instanceof Error ? e.message : undefined);
    }
  }

  function toMain() {
    const done = layer && lowerLayer(project, layer.id);
    if (!done) return;
    change(() => done[0]);
    setSelected({ type: 'clip', id: done[1] });
  }

  const nameOf = (id: string) => {
    const i = project.clips.findIndex((c) => c.id === id);
    return i >= 0 ? `Clip ${i + 1}` : 'Video layer';
  };

  async function extractSound() {
    if (!piece) return;
    pause();
    try {
      if (!(await editWave(piece.uri)).length) return showToast('info', 'This clip has no sound');
      const done = takeSound(editor.current(), piece.id, `Sound of ${nameOf(piece.id).toLowerCase()}`);
      if (!done) return;
      change(() => done[0]);
      setSelected({ type: 'audio', id: done[1] });
      showToast('success', 'Sound is on its own layer', 'The clip itself is muted now.');
    } catch (e) {
      showToast('error', 'Sound not taken out', e instanceof Error ? e.message : undefined);
    }
  }

  /** What the chosen clip can be matched with: every sound, and for a layer also the clips of the main video. */
  const targets = piece
    ? [
        ...project.audio.filter((a) => a.uri !== piece.uri).map((a) => ({ id: a.id, name: a.title })),
        ...(layer ? project.clips.filter((c) => c.kind === 'video' && c.uri !== piece.uri).map((c) => ({ id: c.id, name: nameOf(c.id) })) : []),
      ]
    : [];

  async function sync(otherId: string): Promise<boolean> {
    const other = [...project.audio, ...project.clips].find((x) => x.id === otherId);
    if (!piece || !other) return false;
    try {
      const { offset, score } = await editSync(piece.uri, other.uri);
      if (score < 7) {
        showToast('info', 'No match found', 'These two do not seem to have the same sound in them.');
        return false;
      }
      const done = syncTo(editor.current(), piece.id, otherId, offset);
      if ('problem' in done) {
        if (done.problem === 'full') noRoom();
        else if (done.problem === 'speed') showToast('info', 'The speeds are different', 'Set the clip to 1× first, then sync again.');
        else showToast('info', 'They match outside the video', 'The matching part would be before the start or after the end.');
        return false;
      }
      change(() => done.project);
      const moved = clip ? done.project.audio.find((a) => a.id === otherId)?.at : done.project.layers.find((l) => l.id === piece.id)?.at;
      if (moved !== undefined) goTo(moved);
      showToast('success', 'In sync', clip ? 'The sound was moved to match the clip.' : 'The clip was moved to match the sound.');
      return true;
    } catch (e) {
      showToast('error', 'Sync failed', e instanceof Error ? e.message : undefined);
      return false;
    }
  }

  /** Opens a tool for the clip under the playhead. */
  function clipHere(name?: PanelName) {
    const i = clipIndexAt(project, clock.get());
    if (i < 0) return;
    setSelected({ type: 'clip', id: project.clips[i].id });
    if (name) openPanel(name);
  }

  function split() {
    pause();
    const next = splitAt(project, clock.get());
    if (!next) return showToast('info', 'Cannot split here', 'Move the playhead further into the clip.');
    const i = clipIndexAt(project, clock.get());
    change(() => next);
    setSelected({ type: 'clip', id: next.clips[i + 1].id });
  }

  function duplicate() {
    if (!selected) return;
    const [next, id] = duplicateItem(project, selected.id);
    if (next === project) return noRoom();
    change(() => next);
    setSelected({ ...selected, id });
  }

  function remove() {
    if (!selected) return;
    pause();
    change((p) => removeItem(p, selected.id));
    setSelected(null);
  }

  function addText() {
    pause();
    const id = newId();
    const at = Math.max(0, Math.min(clock.get(), total - 0.5));
    const length = Math.max(0.5, Math.min(3, total - at));
    change((p) => ({ ...p, texts: [...p.texts, { id, text: '', at, length, x: 0.5, y: 0.5, scale: 1, turn: 0, font: 'sans-serif', color: '#FFFFFF', back: null, align: 'center' }] }));
    setSelected({ type: 'text', id });
    setPanel('text');
  }

  function putAudio(kind: StudioAudio['kind'], file: { uri: string; name: string; seconds: number }, at: number, start = 0) {
    const id = newId();
    // Music is cut to the end of the video. It can be pulled longer again.
    const end = Math.max(0.5, Math.min(file.seconds - start, totalLength(editor.current()) - at));
    change((p) => ({ ...p, audio: [...p.audio, { id, uri: file.uri, kind, title: file.name, source: file.seconds, at, start, end: Math.min(start + end, file.seconds), volume: kind === 'music' ? 0.6 : 1, fadeIn: 0, fadeOut: kind === 'music' ? Math.min(1, end / 2) : 0 }] }));
    setSelected({ type: 'audio', id });
  }

  async function addMusic() {
    pause();
    try {
      const { files, failed } = await editPick('audio');
      if (files[0]) putAudio('music', files[0], Math.min(clock.get(), Math.max(0, total - 0.5)));
      else if (failed) showToast('error', 'Sound not added', 'This file cannot be used.');
    } catch (e) {
      showToast('error', 'Sound not added', e instanceof Error ? e.message : undefined);
    }
  }

  // Where a recording belongs. The microphone is on a moment before the video moves; that part is skipped.
  const voice = useRef({ at: 0, since: 0, lead: 0, waiting: false });
  const empty = project.clips.length === 0;

  // The largest canvas that fits in the free space.
  const shape = RATIOS[project.ratio];
  const height = Math.min(room.height, room.width / shape);
  const canvas = { width: Math.floor(height * shape), height: Math.floor(height) };

  const panelView = () => {
    if (panel === 'canvas') return <CanvasPanel ratio={project.ratio} onRatio={(ratio) => change((p) => ({ ...p, ratio }))} onDone={closePanel} />;
    if (panel === 'arrange') return <Arrange clips={project.clips} onMove={(id, to) => change((p) => moveClip(p, id, to))} onDone={closePanel} />;
    if (panel === 'voice')
      return (
        <VoicePanel
          finish={endVoice}
          onStart={() => {
            if (clock.get() >= total - 0.5) goTo(0);
            voice.current = { at: clock.get(), since: Date.now(), lead: 0, waiting: true };
            setPlaying(true);
          }}
          onStop={pause}
          onRecorded={async (uri) => {
            const file = await editProbe(uri);
            const count = editor.current().audio.filter((a) => a.kind === 'voice').length + 1;
            putAudio('voice', { ...file, name: `Voice ${count}` }, voice.current.at, Math.min(voice.current.lead, file.seconds / 2));
            setPanel(null);
          }}
          onDone={closePanel}
        />
      );
    if (panel === 'text' && text) return <TextPanel text={text} onChange={(c, group) => changeText(text.id, c, group)} onDone={closePanel} />;
    if (panel === 'audio' && audio) return <AudioPanel audio={audio} onChange={(c, group) => changeAudio(audio.id, c, group)} onSettle={settle} onDone={closePanel} />;
    if (!piece) return null;
    if (panel === 'sync')
      return <SyncPanel targets={targets} note={clip ? 'Finds the same moment in both sounds. The sound layer moves, your clip stays.' : 'Finds the same moment in both sounds. This clip moves to match.'} onSync={sync} onDone={closePanel} />;
    const props = { clip: piece, onChange: changePiece, onSettle: settle, onDone: closePanel };
    if (panel === 'speed') return <SpeedPanel {...props} />;
    if (panel === 'volume') return <VolumePanel {...props} />;
    if (panel === 'adjust') return <AdjustPanel {...props} />;
    if (panel === 'look')
      return (
        <LookPanel
          {...props}
          onAll={() => {
            change((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, look: piece.look, lookAmount: piece.lookAmount })) }));
            showToast('success', 'Look used on all clips');
          }}
        />
      );
    if (panel === 'transition' && clip)
      return (
        <TransitionPanel
          {...props}
          onPlay={() => {
            const at = clipStarts(project)[project.clips.findIndex((c) => c.id === clip.id)];
            goTo(at - 1);
            setPlaying(true);
          }}
        />
      );
    return null;
  };
  const open = panel ? panelView() : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: keyboard || insets.bottom }]}>
      {!full && (
        <View style={styles.top}>
          <RoundButton icon={ArrowLeft} label="Back to projects" onPress={() => void editor.save().then(onBack)} motion="nod" />
          <Pressable
            onPress={() => {
              pause();
              setRenaming(true);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${project.name}. Rename`}
            style={styles.name}
          >
            <Text style={[styles.nameText, { color: colors.onBackground }]} numberOfLines={1}>
              {project.name}
            </Text>
            <AnimatedIcon icon={Pencil} size={14} color={colors.onSurfaceVariant} motion="wiggle" />
          </Pressable>
          <Pressable
            disabled={empty}
            accessibilityRole="button"
            style={[styles.export, { backgroundColor: colors.primary, opacity: empty ? 0.4 : 1 }]}
            onPress={() => {
              pause();
              void editor.save().then(() => onExport(editor.current()));
            }}
          >
            <Text style={{ color: colors.onPrimary, fontSize: 15, fontWeight: '600' }}>Export</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.stage} onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {canvas.width > 0 && (
          <View style={[styles.canvas, canvas]}>
            <EditPlayer
              ref={player}
              style={StyleSheet.absoluteFill}
              plan={plan}
              playing={playing}
              onTick={(e) => {
                const { time } = e.nativeEvent;
                const v = voice.current;
                if (v.waiting && time > v.at) {
                  v.waiting = false;
                  v.lead = Math.max(0, (Date.now() - v.since) / 1000 - (time - v.at));
                }
                clock.set(time);
              }}
              onEnded={() => {
                setPlaying(false);
                clock.set(totalLength(editor.current()));
                void endVoice.current?.(); // a voice cannot be longer than the video
              }}
              onFail={(e) => {
                setPlaying(false);
                const i = e.nativeEvent.clip;
                if (e.nativeEvent.layer) {
                  setSelected({ type: 'layer', id: e.nativeEvent.layer });
                  return showToast('error', 'A video layer cannot be played', 'Its file is missing or this phone cannot open it. Delete the layer to go on.');
                }
                if (i < 0) {
                  const sound = editor.current().audio[e.nativeEvent.sound ?? -1];
                  if (sound) setSelected({ type: 'audio', id: sound.id });
                  return showToast('error', 'A sound cannot be played', 'Its file is missing or this phone cannot open it. Delete the sound to go on.');
                }
                showToast('error', `Clip ${i + 1} cannot be played`, 'Its file is missing or this phone cannot open it. Delete the clip to go on.');
                const bad = editor.current().clips[i];
                if (bad) setSelected({ type: 'clip', id: bad.id });
              }}
            />
            <Pressable style={StyleSheet.absoluteFill} onPress={() => (panel ? closePanel() : text || layer ? setSelected(null) : togglePlay())} accessibilityLabel={playing ? 'Pause' : 'Play'} />
            <PreviewLayers
              layers={project.layers}
              clock={clock}
              width={canvas.width}
              height={canvas.height}
              selected={playing ? null : (layer?.id ?? null)}
              onSelect={(id) => {
                pause();
                if (panel && id !== layer?.id) closePanel();
                setSelected({ type: 'layer', id });
              }}
              onChange={changeLayer}
              onDone={settle}
              onRemove={(id) => {
                setPanel(null);
                setSelected(null);
                change((p) => removeItem(p, id));
              }}
            />
            <PreviewTexts
              texts={project.texts}
              clock={clock}
              width={canvas.width}
              height={canvas.height}
              selected={playing || keyboard ? null : (text?.id ?? null)}
              onSelect={(id) => {
                pause();
                if (panel && id !== text?.id) closePanel();
                setSelected({ type: 'text', id });
              }}
              onChange={changeText}
              onDone={settle}
              onRemove={(id) => {
                setPanel(null);
                setSelected(null);
                change((p) => removeItem(p, id));
              }}
            />
          </View>
        )}
      </View>

      {/* While typing, its place goes to the picture. */}
      {!keyboard && (
        <View style={styles.transport}>
          <View style={styles.side}>
            <RoundButton icon={playing ? Pause : Play} label={playing ? 'Pause' : 'Play'} onPress={togglePlay} disabled={empty} plain filled />
          </View>
          <View style={styles.middle}>
            <RoundButton icon={Undo2} label="Undo" onPress={editor.undo} disabled={!editor.canUndo} plain size={42} motion="wiggle" />
            <TimeText clock={clock} total={total} />
            <RoundButton icon={Redo2} label="Redo" onPress={editor.redo} disabled={!editor.canRedo} plain size={42} motion="wiggle" />
          </View>
          <View style={[styles.side, { justifyContent: 'flex-end' }]}>
            <RoundButton icon={full ? Minimize : Maximize} label={full ? 'Small picture' : 'Large picture'} onPress={() => setFull(!full)} plain />
          </View>
        </View>
      )}

      {!full && (
        <View style={{ height: panel === 'voice' ? VOICE : keyboard ? Math.min(LOWER, 250) : LOWER }}>
          {open ?? (
            <>
              {empty ? (
                <Pressable
                  onPress={() => {
                    addAt.current = undefined;
                    setAdding('main');
                  }}
                  accessibilityRole="button"
                  style={styles.empty}
                >
                  <AnimatedIcon icon={Plus} size={28} color={colors.primary} motion="spin" />
                  <Text style={{ color: colors.onSurfaceVariant, fontSize: 15 }}>Add clips to start</Text>
                </Pressable>
              ) : (
                <Timeline
                  project={project}
                  clock={clock}
                  zoom={zoom}
                  onZoom={setZoom}
                  selected={selected}
                  onSelect={setSelected}
                  onScrubStart={pause}
                  onSeek={seek}
                  onTrimClip={(id, start, end, side) => {
                    change((p) => trimClip(p, id, start, end));
                    // Show the new edge.
                    const now = editor.current();
                    const i = now.clips.findIndex((c) => c.id === id);
                    const at = clipStarts(now)[i] + (side === 'left' ? 0 : clipLength(now.clips[i]) - 0.05);
                    setTimeout(() => goTo(at), 50);
                  }}
                  onText={changeText}
                  onLayer={(id, c) => {
                    const before = editor.current();
                    change((p) => updateLayer(p, id, c));
                    if (editor.current() === before) noRoom();
                  }}
                  onAudio={changeAudio}
                  onAdd={(at) => {
                    pause();
                    addAt.current = at;
                    setAdding('main');
                  }}
                  onTransition={(id) => {
                    pause();
                    setSelected({ type: 'clip', id });
                    openPanel('transition');
                  }}
                  onArrange={() => openPanel('arrange')}
                />
              )}
              <View style={styles.tools}>
                <ToolBar key={selected?.type ?? 'all'} onBack={selected ? () => setSelected(null) : undefined}>
                  {piece ? (
                    <>
                      {clip && <ToolButton icon={Scissors} name="Split" onPress={split} motion="wiggle" />}
                      {piece.kind === 'video' && <ToolButton icon={Magnet} name="Sync by sound" onPress={() => openPanel('sync')} motion="wiggle" />}
                      {piece.kind === 'video' && <ToolButton icon={AudioWaveform} name="Extract sound" onPress={() => void extractSound()} />}
                      {clip ? (
                        <ToolButton icon={ArrowUpToLine} name="Move to a layer" onPress={() => void toLayer()} motion="nod" />
                      ) : (
                        <ToolButton icon={ArrowDownToLine} name="Move to the main video" onPress={toMain} motion="nod" />
                      )}
                      {piece.kind === 'video' && <ToolButton icon={Volume2} name="Volume" onPress={() => openPanel('volume')} />}
                      {piece.kind === 'video' && <ToolButton icon={Gauge} name="Speed" onPress={() => openPanel('speed')} />}
                      <ToolButton icon={Blend} name="Look" onPress={() => openPanel('look')} motion="wiggle" />
                      <ToolButton icon={SlidersHorizontal} name="Adjust" onPress={() => openPanel('adjust')} motion="wiggle" />
                      {clip && <ToolButton icon={clip.fill ? Expand : Crop} name={clip.fill ? 'Fit' : 'Fill'} onPress={() => changePiece({ fill: !clip.fill })} />}
                      <ToolButton icon={Copy} name="Duplicate" onPress={duplicate} />
                      <ToolButton icon={Trash2} name="Delete" onPress={remove} motion="wiggle" danger />
                    </>
                  ) : text ? (
                    <>
                      <ToolButton icon={Pencil} name="Edit" onPress={() => openPanel('text')} motion="wiggle" />
                      <ToolButton icon={Copy} name="Duplicate" onPress={duplicate} />
                      <ToolButton icon={Trash2} name="Delete" onPress={remove} motion="wiggle" danger />
                    </>
                  ) : audio ? (
                    <>
                      <ToolButton icon={AudioLines} name="Sound" onPress={() => openPanel('audio')} />
                      <ToolButton icon={Copy} name="Duplicate" onPress={duplicate} />
                      <ToolButton icon={Trash2} name="Delete" onPress={remove} motion="wiggle" danger />
                    </>
                  ) : (
                    <>
                      <ToolButton icon={Scissors} name="Edit" onPress={() => clipHere()} motion="wiggle" />
                      <ToolButton icon={Type} name="Text" onPress={() => !empty && addText()} />
                      <ToolButton icon={Music} name="Music" onPress={() => !empty && void addMusic()} motion="wiggle" />
                      <ToolButton
                        icon={Layers}
                        name="Video layer"
                        onPress={() => {
                          if (empty) return;
                          pause();
                          setAdding('layer');
                        }}
                      />
                      <ToolButton icon={Blend} name="Look" onPress={() => clipHere('look')} motion="wiggle" />
                      <ToolButton icon={SlidersHorizontal} name="Adjust" onPress={() => clipHere('adjust')} motion="wiggle" />
                      <ToolButton icon={Mic} name="Voice" onPress={() => !empty && openPanel('voice')} motion="wiggle" />
                      <ToolButton icon={RectangleVertical} name="Canvas" onPress={() => openPanel('canvas')} />
                      <ToolButton icon={ZoomOut} name="Zoom out" onPress={() => setZoom((z) => Math.max(MIN_ZOOM, z / 1.5))} />
                      <ToolButton icon={ZoomIn} name="Zoom in" onPress={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.5))} />
                    </>
                  )}
                </ToolBar>
              </View>
            </>
          )}
        </View>
      )}

      {adding && <MediaPicker onPick={add} onClose={() => setAdding(null)} />}
      {renaming && <RenameDialog name={project.name} onSave={(name) => change((p) => ({ ...p, name }))} onClose={() => setRenaming(false)} />}
    </View>
  );
}

function TimeText({ clock, total }: { clock: Clock; total: number }) {
  const { colors } = useTheme();
  const time = useClock(clock, formatTime);
  return (
    <Text style={[styles.time, { color: colors.onBackground }]}>
      {time}
      <Text style={{ color: colors.onSurfaceVariant }}> / {formatTime(total)}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 6 },
  name: { flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameText: { flexShrink: 1, fontSize: 16, fontWeight: '600' },
  export: { height: 40, paddingHorizontal: 20, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1, marginTop: 4, alignItems: 'center', justifyContent: 'center' },
  canvas: { borderRadius: 6, overflow: 'hidden', backgroundColor: '#000' },
  transport: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  side: { flex: 1, flexDirection: 'row' },
  middle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  tools: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 10 },
});
