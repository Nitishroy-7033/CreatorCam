import { Clapperboard, Play, Trash2, Undo2 } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Alert, Animated, Image, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { tick } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { ACCENT, BUTTON_BG, textShadow } from '../camera/constants';
import { RoundIcon } from '../camera/components/CameraButtons';
import type { Vlog } from './useVlog';

const STEP = 60; // width of one clip with its gap

export const clock = (seconds: number) => {
  const all = Math.round(seconds);
  return `${Math.floor(all / 60)}:${String(all % 60).padStart(2, '0')}`;
};

/** The vlog's clips above the controls: tap one to play it, hold and drag to move it, and make the finished video. */
export function ClipStrip({ vlog, bottom, onOpen, onExport }: { vlog: Vlog; bottom: number; onOpen: (index: number) => void; onExport: () => void }) {
  const { clips } = vlog;
  const [held, setHeld] = useState<{ index: number; to: number } | null>(null);
  const heldRef = useRef(held);
  heldRef.current = held;
  const shift = useRef(new Animated.Value(0)).current;
  const dragging = useRef(false); // a finger is moving the held clip
  const latest = useRef(vlog);
  latest.current = vlog;

  const drop = () => {
    const h = heldRef.current;
    if (h && h.to !== h.index) latest.current.move(h.index, h.to);
    heldRef.current = null;
    dragging.current = false;
    setHeld(null);
    shift.setValue(0);
  };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: () => heldRef.current !== null,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        dragging.current = true;
      },
      onPanResponderMove: (_, g) => {
        const h = heldRef.current;
        if (!h) return;
        shift.setValue(g.dx);
        const to = Math.max(0, Math.min(latest.current.clips.length - 1, h.index + Math.round(g.dx / STEP)));
        if (to === h.to) return;
        tick();
        heldRef.current = { ...h, to };
        setHeld(heldRef.current);
      },
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    }),
  ).current;

  if (!clips.length && !vlog.removed) return null;
  const total = clips.reduce((sum, c) => sum + c.end - c.start, 0);

  /** How far a clip moves aside to show where the held one will land. */
  const aside = (i: number) => {
    if (!held || i === held.index) return 0;
    if (i > held.index && i <= held.to) return -STEP;
    if (i < held.index && i >= held.to) return STEP;
    return 0;
  };

  return (
    <View style={[styles.root, { bottom }]} pointerEvents="box-none">
      <View style={styles.head} pointerEvents="box-none">
        <Text style={styles.total}>{clips.length === 1 ? '1 clip' : `${clips.length} clips`} · {clock(total)}</Text>
        {vlog.removed && (
          <Pressable onPress={vlog.undo} hitSlop={10} style={styles.undo} accessibilityRole="button">
            <AnimatedIcon icon={Undo2} size={14} color={ACCENT} motion="wiggle" />
            <Text style={styles.undoText}>Undo delete</Text>
          </Pressable>
        )}
      </View>
      {clips.length > 0 && (
        <View style={styles.row}>
          <View style={styles.list} {...pan.panHandlers}>
            <ScrollView horizontal scrollEnabled={!held} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.clips}>
              {clips.map((c, i) => (
                <Animated.View key={c.uri} style={[held?.index === i && styles.held, { transform: [{ translateX: held?.index === i ? shift : aside(i) }] }]}>
                  <Pressable
                    onPress={() => onOpen(i)}
                    delayLongPress={280}
                    onLongPress={() => {
                      tick();
                      heldRef.current = { index: i, to: i };
                      setHeld(heldRef.current);
                    }}
                    onPressOut={() => {
                      // Held but never moved: the drag above did not start, so let go here.
                      if (heldRef.current) setTimeout(() => !dragging.current && drop(), 60);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Clip ${i + 1}, ${clock(c.seconds)}`}
                    style={styles.clip}
                  >
                    <Image source={{ uri: c.picture }} style={StyleSheet.absoluteFill} />
                    <Text style={styles.length}>{clock(c.end - c.start)}</Text>
                  </Pressable>
                </Animated.View>
              ))}
            </ScrollView>
          </View>
          <RoundIcon label="Play all clips" icon={Play} onPress={() => onOpen(0)} size={38} />
          <RoundIcon label="Make one video" icon={Clapperboard} active motion="nod" onPress={onExport} size={38} />
          <RoundIcon
            label="Delete all clips"
            icon={Trash2}
            motion="wiggle"
            size={38}
            onPress={() =>
              Alert.alert('Start a new vlog?', `This deletes the ${clips.length} clips here. Videos you already made stay in your gallery.`, [
                { text: 'Keep clips', style: 'cancel' },
                { text: 'Delete clips', style: 'destructive', onPress: vlog.clear },
              ])
            }
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  total: { color: '#FFF', fontSize: 12, fontWeight: '600', ...textShadow },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.6)' },
  undoText: { color: ACCENT, fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 14 },
  list: { flex: 1 },
  clips: { paddingLeft: 14, paddingVertical: 4 },
  clip: { width: STEP - 8, height: 64, marginRight: 8, borderRadius: 10, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: BUTTON_BG },
  held: { zIndex: 2, opacity: 0.85 },
  length: { color: '#FFF', fontSize: 11, fontWeight: '700', textAlign: 'center', paddingBottom: 3, ...textShadow },
});
