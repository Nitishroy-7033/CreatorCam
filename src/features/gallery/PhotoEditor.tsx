import { Brush, Check, Crop as CropIcon, FlipHorizontal2, Plus, Redo2, RotateCcw, RotateCw, SlidersHorizontal, Sparkles, Sun, Type, Undo2, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, Portal, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LookView, photoForget, photoPreview, photoSave } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { showToast } from '../../components/Toast';
import { ADJUST_CONTROLS } from '../camera/data/filters';
import { createClock } from '../studio/clock';
import { PreviewTexts } from '../studio/components/PreviewTexts';
import { TextPanel } from '../studio/components/panels';
import { Chip, RoundButton, Slider } from '../studio/components/ui';
import { FILTER_NAMES, isLut, matrixFor, useLuts } from '../studio/looks';
import { newId, type StudioText } from '../studio/model/project';
import { CropBox } from './CropBox';
import { DrawLayer } from './DrawLayer';
import { type Crop, cropFor, finalShape, fit, isUntouched, LIGHT_CONTROLS, NEW_RECIPE, NO_ADJUST, NO_LIGHT, type PhotoRecipe, recipeJson, turnedShape } from './photoRecipe';
import { useThumb } from './Thumb';
import type { GalleryItem } from './useGallery';

type Tab = 'look' | 'adjust' | 'light' | 'crop' | 'text' | 'draw';
const TABS: { key: Tab; name: string; icon: typeof Sun }[] = [
  { key: 'look', name: 'Filters', icon: Sparkles },
  { key: 'adjust', name: 'Adjust', icon: SlidersHorizontal },
  { key: 'light', name: 'Light', icon: Sun },
  { key: 'crop', name: 'Crop', icon: CropIcon },
  { key: 'text', name: 'Text', icon: Type },
  { key: 'draw', name: 'Draw', icon: Brush },
];
const SHAPES: { name: string; shape: number | null | 'photo' }[] = [
  { name: 'Free', shape: null },
  { name: 'Original', shape: 'photo' },
  { name: '1:1', shape: 1 },
  { name: '4:5', shape: 4 / 5 },
  { name: '9:16', shape: 9 / 16 },
  { name: '16:9', shape: 16 / 9 },
  { name: '3:2', shape: 3 / 2 },
];
const STICKERS = ['❤️', '😍', '😂', '🔥', '✨', '⭐', '👍', '🎉', '😎', '🌸', '☀️', '🌈', '📍', '💯', '👀', '🙌'];
const PEN_COLORS = ['#FFFFFF', '#000000', '#FFD60A', '#FF453A', '#FF7AB6', '#BF5AF2', '#0A84FF', '#30D158'];
const PREVIEW_SIDE = 1440;
const clock = createClock(); // texts on a photo are always shown: time stays 0

/** Undo and redo of the recipe. Changes of one slider drag are one step. */
function useHistory(first: PhotoRecipe) {
  const [h, setH] = useState({ list: [first], at: 0, group: '' });
  const recipe = h.list[h.at];
  const change = (next: Partial<PhotoRecipe>, group = '') =>
    setH((o) => {
      const merged = { ...o.list[o.at], ...next };
      if (group && group === o.group) return { ...o, list: [...o.list.slice(0, o.at), merged] };
      return { list: [...o.list.slice(0, o.at + 1), merged], at: o.at + 1, group };
    });
  return {
    recipe,
    change,
    settle: () => setH((o) => ({ ...o, group: '' })),
    undo: () => setH((o) => ({ ...o, at: Math.max(0, o.at - 1), group: '' })),
    redo: () => setH((o) => ({ ...o, at: Math.min(o.list.length - 1, o.at + 1), group: '' })),
    canUndo: h.at > 0,
    canRedo: h.at < h.list.length - 1,
  };
}

/** Filters, colour, light, crop, text, stickers and drawing for one photo. Saved as a copy or over the photo. */
export function PhotoEditor({ item, onClose, onSaved }: { item: GalleryItem; onClose: () => void; onSaved: (uri: string) => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { recipe, change, settle, undo, redo, canUndo, canRedo } = useHistory(NEW_RECIPE);
  const [tab, setTab] = useState<Tab>('look');
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [preview, setPreview] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [shape, setShape] = useState<number | null | 'photo'>(null);
  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [pen, setPen] = useState({ color: '#FFFFFF', size: 0.012 });
  const [asking, setAsking] = useState<'save' | 'leave' | null>(null);
  const [saving, setSaving] = useState(false);
  const thumb = useThumb(item);
  const luts = useLuts();

  const cropping = tab === 'crop';
  const touched = !isUntouched(recipe);

  // The preview: made again after every change, but never more than one at a time.
  const json = recipeJson(recipe, { crop: !cropping, marks: false });
  const busy = useRef(false);
  const wanted = useRef(json);
  wanted.current = json;
  useEffect(() => {
    if (busy.current) return;
    const run = async () => {
      busy.current = true;
      try {
        while (true) {
          const asked = wanted.current;
          const made = await photoPreview(item.uri, asked, PREVIEW_SIDE);
          setPreview(made);
          if (asked === wanted.current) break;
        }
      } catch (e) {
        showToast('error', 'Preview failed', e instanceof Error ? e.message : undefined);
      } finally {
        busy.current = false;
      }
    };
    void run();
  }, [json, item.uri]);
  useEffect(() => () => photoForget(), []);

  // Back: asks before throwing away changes.
  const back = useRef(() => true);
  back.current = () => {
    if (saving) return true;
    if (touched) setAsking('leave');
    else onClose();
    return true;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => back.current());
    return () => sub.remove();
  }, []);

  // Where the picture is on screen.
  const pictureShape = turnedShape(item.width, item.height, recipe.turn);
  const shown = cropping ? pictureShape : finalShape(item.width, item.height, recipe);
  const box = area.width ? fit(shown, area.width - 24, area.height - 24) : { width: 0, height: 0 };

  function pickShape(s: number | null | 'photo') {
    setShape(s);
    const wantedShape = s === 'photo' ? item.width / item.height : s;
    change({ crop: cropFor(wantedShape, pictureShape) ?? recipe.crop ?? [0, 0, 1, 1] });
  }
  // The crop box keeps its shape on screen: (w * box.width) / (h * box.height).
  const lockedShape = shape === 'photo' ? item.width / item.height : shape;

  function addText(text: string, sticker = false) {
    const t: StudioText = { id: newId(), text, at: 0, length: 1e9, x: 0.5, y: 0.5, scale: sticker ? 1.6 : 1, turn: 0, font: 'sans-serif', color: '#FFFFFF', back: null, align: 'center' };
    change({ texts: [...recipe.texts, t] });
    setSelectedText(sticker ? null : t.id);
  }
  const changeText = (id: string, c: Partial<StudioText>, group = '') => change({ texts: recipe.texts.map((t) => (t.id === id ? { ...t, ...c } : t)) }, group ? `${group}-${id}` : '');
  const editedText = recipe.texts.find((t) => t.id === selectedText);

  async function save(replace: boolean) {
    setAsking(null);
    setSaving(true);
    try {
      const uri = await photoSave(item.uri, recipeJson(recipe), replace, 95);
      showToast('success', replace ? 'Photo changed' : 'Saved as a new photo');
      onSaved(uri);
    } catch (e) {
      showToast('error', 'Not saved', e instanceof Error ? e.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  const looks = useMemo(() => [...FILTER_NAMES.map((n) => ({ id: n, name: n })), ...luts.luts.map((l) => ({ id: l.path, name: l.name }))], [luts.luts]);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.head}>
        <RoundButton icon={X} label="Close the editor" onPress={() => back.current()} motion="spin" />
        <View style={{ flex: 1 }} />
        <RoundButton icon={Undo2} label="Undo" onPress={undo} disabled={!canUndo} motion="nod" />
        <RoundButton icon={Redo2} label="Redo" onPress={redo} disabled={!canRedo} motion="nod" />
        <Button mode="contained" onPress={() => setAsking('save')} disabled={!touched || saving} style={{ marginLeft: 4 }}>
          Save
        </Button>
      </View>

      <View style={styles.area} onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        <Pressable
          onPressIn={() => !cropping && tab !== 'draw' && setComparing(true)}
          onPressOut={() => setComparing(false)}
          onPress={() => setSelectedText(null)}
          accessibilityLabel="Hold to see the photo before the changes"
          style={{ width: box.width, height: box.height }}
        >
          {comparing || preview ? <Image source={{ uri: comparing ? item.uri : preview! }} style={StyleSheet.absoluteFill} resizeMode={comparing ? 'contain' : 'stretch'} fadeDuration={0} /> : null}
          {!comparing && !cropping && <DrawLayer strokes={recipe.strokes} width={box.width} height={box.height} pen={tab === 'draw' ? pen : null} onStroke={(s) => change({ strokes: [...recipe.strokes, s] })} />}
          {!comparing && !cropping && tab !== 'draw' && (
            <PreviewTexts
              texts={recipe.texts}
              clock={clock}
              width={box.width}
              height={box.height}
              selected={selectedText}
              onSelect={(id) => {
                setSelectedText(id);
                setTab('text');
              }}
              onChange={(id, c, group) => changeText(id, c, group)}
              onDone={settle}
              onRemove={(id) => {
                change({ texts: recipe.texts.filter((t) => t.id !== id) });
                setSelectedText(null);
              }}
            />
          )}
          {cropping && <CropBox crop={recipe.crop ?? [0, 0, 1, 1]} width={box.width} height={box.height} shape={lockedShape} onChange={(c: Crop) => change({ crop: c }, 'crop')} onDone={settle} />}
        </Pressable>
        {comparing && <Text style={styles.before}>Before</Text>}
        {(!preview || saving) && <ActivityIndicator style={StyleSheet.absoluteFill} color={colors.primary} />}
      </View>

      <View style={[styles.panel, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.tools}>
          {tab === 'look' && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.looks}>
                {looks.map((l) => {
                  const on = recipe.look === l.id;
                  return (
                    <Pressable key={l.id} onPress={() => change({ look: l.id, lookAmount: 1 })} accessibilityRole="button" accessibilityState={{ selected: on }} style={styles.look}>
                      <View style={[styles.lookPicture, { borderColor: on ? colors.primary : 'transparent', backgroundColor: colors.surfaceVariant }]}>
                        <LookView style={StyleSheet.absoluteFill} matrix={matrixFor(l.id, 1, NO_ADJUST)} lut={isLut(l.id) ? l.id : null} lutAmount={1}>
                          {thumb && <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} />}
                        </LookView>
                      </View>
                      <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: on ? '700' : '500', color: on ? colors.primary : colors.onSurface }}>
                        {l.name}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() => luts.add().then((l) => l && change({ look: l.path, lookAmount: 1 }), (e: Error) => showToast('error', 'LUT not added', e.message))}
                  accessibilityRole="button"
                  accessibilityLabel="Import a LUT"
                  style={styles.look}
                >
                  <View style={[styles.lookPicture, styles.middle, { borderColor: 'transparent', backgroundColor: colors.surfaceVariant }]}>
                    <AnimatedIcon icon={Plus} size={20} color={colors.onSurface} motion="spin" />
                  </View>
                  <Text style={{ fontSize: 11.5, color: colors.onSurface }}>LUT</Text>
                </Pressable>
              </ScrollView>
              {recipe.look !== 'Original' && <Slider name="Strength" value={recipe.lookAmount} min={0} max={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(lookAmount) => change({ lookAmount }, 'look')} onDone={settle} />}
            </>
          )}
          {tab === 'adjust' && (
            <ScrollView showsVerticalScrollIndicator={false}>
              {ADJUST_CONTROLS.map((c) => (
                <Slider key={c.key} name={c.name} value={recipe.adjust[c.key] ?? 0} min={-50} max={50} from={0} format={(v) => `${Math.round(v)}`} onChange={(v) => change({ adjust: { ...recipe.adjust, [c.key]: Math.round(v) } }, `adjust-${c.key}`)} onDone={settle} />
              ))}
              <ResetRow onPress={() => change({ adjust: NO_ADJUST, tint: 0 })} />
            </ScrollView>
          )}
          {tab === 'light' && (
            <ScrollView showsVerticalScrollIndicator={false}>
              {LIGHT_CONTROLS.map((c) => (
                <Slider key={c.key} name={c.name} value={recipe.light[c.key]} min={c.min} max={50} from={0} format={(v) => `${Math.round(v)}`} onChange={(v) => change({ light: { ...recipe.light, [c.key]: Math.round(v) } }, `light-${c.key}`)} onDone={settle} />
              ))}
              <ResetRow onPress={() => change({ light: NO_LIGHT })} />
            </ScrollView>
          )}
          {tab === 'crop' && (
            <View style={{ gap: 10 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {SHAPES.map((s) => (
                  <Chip key={s.name} label={s.name} on={shape === s.shape} onPress={() => pickShape(s.shape)} />
                ))}
              </ScrollView>
              <Slider name="Straighten" value={recipe.straighten} min={-15} max={15} from={0} format={(v) => `${v.toFixed(1)}°`} onChange={(v) => change({ straighten: Math.round(v * 10) / 10 }, 'straighten')} onDone={settle} />
              <View style={styles.row}>
                <RoundButton icon={RotateCcw} label="Turn left" onPress={() => change({ turn: ((recipe.turn + 270) % 360) as PhotoRecipe['turn'], crop: null })} motion="spin" />
                <RoundButton icon={RotateCw} label="Turn right" onPress={() => change({ turn: ((recipe.turn + 90) % 360) as PhotoRecipe['turn'], crop: null })} motion="spin" />
                <RoundButton icon={FlipHorizontal2} label="Mirror" onPress={() => change({ flip: !recipe.flip })} motion="wiggle" />
                <Chip label="Reset" on={false} onPress={() => (setShape(null), change({ crop: null, straighten: 0, turn: 0, flip: false }))} />
              </View>
            </View>
          )}
          {tab === 'text' &&
            (editedText ? (
              <View style={{ height: 230 }}>
                <TextPanel text={editedText} onChange={(c, group) => changeText(editedText.id, c, group)} onDone={() => (settle(), setSelectedText(null))} />
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <View style={styles.row}>
                  <Button mode="contained-tonal" icon={() => <AnimatedIcon icon={Type} size={18} color={colors.onSecondaryContainer} />} onPress={() => addText('')}>
                    Add text
                  </Button>
                  <Text style={{ color: colors.onSurfaceVariant, fontSize: 12.5, flex: 1 }}>Tap a text to change it. Drag its corner to size and turn it.</Text>
                </View>
                <Text style={[styles.label, { color: colors.onSurfaceVariant }]}>Stickers</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {STICKERS.map((s) => (
                    <Pressable key={s} onPress={() => addText(s, true)} accessibilityRole="button" accessibilityLabel={`Add sticker ${s}`} style={[styles.sticker, { backgroundColor: colors.surfaceVariant }]}>
                      <Text style={{ fontSize: 24 }}>{s}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ))}
          {tab === 'draw' && (
            <View style={{ gap: 10 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {PEN_COLORS.map((c) => (
                  <Pressable key={c} onPress={() => setPen((p) => ({ ...p, color: c }))} hitSlop={5} accessibilityRole="button" accessibilityLabel={`Pen colour ${c}`} accessibilityState={{ selected: pen.color === c }} style={[styles.swatch, { backgroundColor: c, borderColor: pen.color === c ? colors.primary : colors.outlineVariant, borderWidth: pen.color === c ? 3 : 1 }]} />
                ))}
              </ScrollView>
              <Slider name="Pen size" value={pen.size} min={0.003} max={0.05} format={(v) => `${Math.round(v * 1000)}`} onChange={(size) => setPen((p) => ({ ...p, size }))} />
              <View style={styles.row}>
                <Chip label="Remove last line" on={false} onPress={() => change({ strokes: recipe.strokes.slice(0, -1) })} />
                <Chip label="Clear all" on={false} onPress={() => change({ strokes: [] })} />
              </View>
            </View>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {TABS.map((t) => {
            const on = tab === t.key;
            return (
              <Pressable key={t.key} onPress={() => (setTab(t.key), setSelectedText(null))} accessibilityRole="tab" accessibilityState={{ selected: on }} style={styles.tab}>
                <View style={[styles.tabIcon, { backgroundColor: on ? colors.primaryContainer : 'transparent' }]}>
                  <AnimatedIcon icon={t.icon} size={20} color={on ? colors.primary : colors.onSurface} motion="pop" />
                </View>
                <Text style={{ fontSize: 11.5, color: on ? colors.primary : colors.onSurfaceVariant, fontWeight: on ? '700' : '500' }}>{t.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <Portal>
        <Dialog visible={asking === 'save'} onDismiss={() => setAsking(null)}>
          <Dialog.Title>Save the photo</Dialog.Title>
          <Dialog.Content>
            <Text style={{ color: colors.onSurfaceVariant }}>Save a new copy and keep the original, or change the original photo.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => void save(true)}>Replace original</Button>
            <Button mode="contained" onPress={() => void save(false)}>
              Save as copy
            </Button>
          </Dialog.Actions>
        </Dialog>
        <Dialog visible={asking === 'leave'} onDismiss={() => setAsking(null)}>
          <Dialog.Title>Throw away the changes?</Dialog.Title>
          <Dialog.Actions>
            <Button onPress={() => setAsking(null)}>Keep editing</Button>
            <Button textColor={colors.error} onPress={onClose}>
              Throw away
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function ResetRow({ onPress }: { onPress: () => void }) {
  return (
    <View style={[styles.row, { paddingVertical: 6 }]}>
      <Chip label="Reset" on={false} onPress={onPress} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  before: { position: 'absolute', top: 12, color: '#fff', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, fontWeight: '600' },
  panel: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 12 },
  tools: { paddingHorizontal: 16, minHeight: 150, maxHeight: 240 },
  looks: { gap: 10, paddingBottom: 8 },
  look: { width: 68, alignItems: 'center', gap: 4 },
  lookPicture: { width: 64, height: 64, borderRadius: 14, borderWidth: 2.5, overflow: 'hidden' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 8, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  label: { fontSize: 13 },
  sticker: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 16 },
  tabs: { paddingHorizontal: 8, paddingTop: 6, gap: 2 },
  tab: { width: 62, alignItems: 'center', gap: 2 },
  tabIcon: { width: 52, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
