import { ArrowLeft, GripVertical, Minus, Plus, RotateCcw } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCameraSettings } from '../../settings/CameraSettings';
import { cleanModes, DEFAULT_MODES, findMode, type ModeLayout } from '../data/modes';
import { AnimatedIcon } from '../../../components/AnimatedIcon';

const ACCENT = '#FF9500';
const ROW = 50;
// Both groups are one list with this heading between them, so a mode can be dragged straight across.
const DIVIDER = '|';

const toList = ({ row, more }: ModeLayout) => [...row, DIVIDER, ...more];
const toLayout = (list: string[]): ModeLayout => {
  const at = list.indexOf(DIVIDER);
  return { row: list.slice(0, at), more: list.slice(at + 1) };
};

/** The list with one mode moved to another place, or the same list if that would leave the camera row empty. */
function move(list: string[], name: string, to: number) {
  const next = list.filter((n) => n !== name);
  next.splice(to, 0, name);
  return next[0] === DIVIDER ? list : next;
}

type RowProps = {
  name: string;
  index: number;
  inRow: boolean;
  /** Tells the list where the finger is, as a place in the list. */
  onDrag: (name: string, to: number) => void;
  onDragging: (dragging: boolean) => void;
  onToggle: (name: string) => void;
};

function ModeRow({ name, index, inRow, onDrag, onDragging, onToggle }: RowProps) {
  const y = useRef(new Animated.Value(index * ROW)).current;
  const [held, setHeld] = useState(false);
  const startY = useRef(0);
  const latest = useRef({ index, onDrag, onDragging });
  latest.current = { index, onDrag, onDragging };

  // Slide to the new place, unless the finger is holding this row.
  useEffect(() => {
    if (!held) Animated.spring(y, { toValue: index * ROW, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }, [index, held, y]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startY.current = latest.current.index * ROW;
        setHeld(true);
        latest.current.onDragging(true);
      },
      onPanResponderMove: (_, g) => {
        y.setValue(startY.current + g.dy);
        latest.current.onDrag(name, Math.round((startY.current + g.dy) / ROW));
      },
      onPanResponderRelease: () => {
        setHeld(false);
        latest.current.onDragging(false);
      },
      onPanResponderTerminate: () => {
        setHeld(false);
        latest.current.onDragging(false);
      },
    }),
  ).current;

  const mode = findMode(name);
  if (!mode) return null;
  return (
    <Animated.View style={[styles.row, held && styles.rowHeld, { transform: [{ translateY: y }, { scale: held ? 1.02 : 1 }] }]}>
      <Pressable
        onPress={() => onToggle(name)}
        hitSlop={8}
        style={[styles.toggle, !inRow && styles.toggleAdd]}
        accessibilityRole="button"
        accessibilityLabel={inRow ? `Move ${name} to More` : `Show ${name} on camera`}
      >
        <AnimatedIcon icon={inRow ? Minus : Plus} size={15} strokeWidth={2.5} color={inRow ? '#FFF' : '#000'} trigger={inRow} />
      </Pressable>
      <AnimatedIcon icon={mode.icon} size={19} color={inRow ? ACCENT : 'rgba(255,255,255,0.6)'} motion={mode.motion} trigger={held} />
      <Text style={styles.name}>{name}</Text>
      <View {...pan.panHandlers} style={styles.grip} accessibilityLabel={`Drag ${name}`}>
        <AnimatedIcon icon={GripVertical} size={20} color={held ? ACCENT : 'rgba(255,255,255,0.45)'} trigger={held} />
      </View>
    </Animated.View>
  );
}

/** Full page to choose which modes are on the camera, which are in More, and their order. Saves as you go. */
export function ModeEditor({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { modes, set } = useCameraSettings();
  const [dragging, setDragging] = useState(false);
  const list = toList(cleanModes(modes));
  const divider = list.indexOf(DIVIDER);

  const save = (next: string[]) => {
    if (next.join() !== list.join()) set('modes', toLayout(next));
  };
  const drag = (name: string, to: number) => save(move(list, name, Math.max(0, Math.min(list.length - 1, to))));
  // Leaving the camera puts a mode first in More; coming back puts it last on the camera, next to More.
  const toggle = (name: string) => save(move(list, name, divider));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar hidden />
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <AnimatedIcon icon={ArrowLeft} size={24} motion="nod" />
          </Pressable>
          <Text style={styles.title}>Camera Modes</Text>
          <Pressable onPress={() => set('modes', DEFAULT_MODES)} hitSlop={12} style={styles.reset} accessibilityRole="button" accessibilityLabel="Reset modes">
            <AnimatedIcon icon={RotateCcw} size={16} color={ACCENT} motion="spin" />
            <Text style={styles.resetText}>Reset</Text>
          </Pressable>
        </View>
        <ScrollView scrollEnabled={!dragging} contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
          <Text style={styles.help}>Hold the dots and drag to change the order. Tap − or + to move a mode between the camera and More.</Text>
          <Text style={styles.heading}>ON CAMERA</Text>
          <View style={{ height: list.length * ROW }}>
            <View style={[styles.divider, { top: divider * ROW }]}>
              <Text style={styles.dividerText}>IN MORE</Text>
            </View>
            {/* A fixed order here keeps React from re-attaching a row while the finger is on it. */}
            {[...list].filter((n) => n !== DIVIDER).sort().map((name) => {
              const index = list.indexOf(name);
              return (
                <ModeRow key={name} name={name} index={index} inRow={index < divider} onDrag={drag} onDragging={setDragging} onToggle={toggle} />
              );
            })}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 18, paddingBottom: 10 },
  title: { flex: 1, color: '#FFF', fontSize: 22, fontWeight: '600' },
  reset: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  resetText: { color: ACCENT, fontSize: 14, fontWeight: '600' },
  help: { color: 'rgba(255,255,255,0.55)', fontSize: 13, lineHeight: 18, paddingHorizontal: 22, marginBottom: 14 },
  heading: { color: ACCENT, fontSize: 12, fontWeight: '700', letterSpacing: 1, marginLeft: 22, marginBottom: 8 },
  divider: { position: 'absolute', left: 22, height: ROW, justifyContent: 'flex-end', paddingBottom: 8 },
  dividerText: { color: ACCENT, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  row: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: ROW - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingLeft: 14,
    borderRadius: 14,
    backgroundColor: '#1C1C1E',
  },
  rowHeld: { zIndex: 1, elevation: 8, backgroundColor: '#2C2C2E' },
  toggle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  toggleAdd: { backgroundColor: ACCENT },
  name: { flex: 1, color: '#FFF', fontSize: 15 },
  grip: { alignSelf: 'stretch', width: 56, alignItems: 'center', justifyContent: 'center' },
});
