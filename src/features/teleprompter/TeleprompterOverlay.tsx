import { Pencil } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import { PROMPTER_SIZES } from '../settings/CameraSettings';

type Props = {
  script: string;
  /** 1 (slow) to 10 (fast). */
  speed: number;
  size: string;
  mirror: boolean;
  /** Only moves when dragged; never scrolls by itself. */
  manual: boolean;
  /** Scrolling only happens while this is true. */
  running: boolean;
  /** Goes up when each recording starts and stops, so the script goes back to the top. */
  restartKey: number;
  /** Where the box sits on the screen. */
  top: number;
  onEdit: () => void;
};

/** Points scrolled per second at speed 1. Speed 10 is ten times this. */
const BASE_SPEED = 9;
const BOX_HEIGHT = 190;

/**
 * The script over the camera, near the lens so the eyes look almost into it. It is a normal view on top of the
 * camera, so it is never part of the saved video. Drag it to go back or forward; tap it to pause the scrolling.
 */
export function TeleprompterOverlay({ script, speed, size, mirror, manual, running, restartKey, top, onEdit }: Props) {
  const offset = useRef(new Animated.Value(0)).current;
  const at = useRef(0); // the offset now, kept in step with the animated value
  const [textHeight, setTextHeight] = useState(0);
  const [held, setHeld] = useState(false); // paused by a tap, apart from the recording
  const [nudge, setNudge] = useState(0); // goes up after a drag, so the scroll goes on from the new place
  const anim = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    const id = offset.addListener(({ value }) => (at.current = value));
    return () => offset.removeListener(id);
  }, [offset]);

  // A new recording starts the script again from the top.
  useEffect(() => {
    setHeld(false);
    offset.setValue(0);
  }, [restartKey, offset]);

  const moving = !manual && running && !held && textHeight > 0;
  useEffect(() => {
    if (!moving) return;
    const end = textHeight; // the last line scrolls fully out of the top
    const left = end - at.current;
    if (left <= 0) return;
    anim.current = Animated.timing(offset, {
      toValue: end,
      duration: (left / (BASE_SPEED * speed)) * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    anim.current.start();
    return () => anim.current?.stop();
    // restartKey: setValue(0) above stops any running animation, so start again after it.
  }, [moving, speed, textHeight, offset, nudge, restartKey]);
  const heightRef = useRef(0);
  heightRef.current = textHeight;

  const startAt = useRef(0);
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6,
      onPanResponderGrant: () => {
        anim.current?.stop();
        startAt.current = at.current;
      },
      onPanResponderMove: (_, g) => offset.setValue(Math.min(heightRef.current, Math.max(0, startAt.current - g.dy))),
      onPanResponderRelease: () => setNudge((n) => n + 1),
      onPanResponderTerminate: () => setNudge((n) => n + 1),
    }),
  ).current;

  const fontSize = PROMPTER_SIZES[size] ?? PROMPTER_SIZES.Medium;
  const empty = !script.trim();

  return (
    <View style={[styles.box, { top }]} pointerEvents="box-none">
      <Pressable style={styles.window} onPress={() => (empty ? onEdit() : !manual && setHeld((h) => !h))} {...pan.panHandlers} accessibilityLabel="Teleprompter">
        {empty ? (
          <Text style={[styles.empty, { fontSize: fontSize * 0.7 }]}>Tap to write your script</Text>
        ) : (
          <Animated.View style={{ transform: [{ translateY: Animated.multiply(offset, -1) }, { scaleX: mirror ? -1 : 1 }], paddingTop: BOX_HEIGHT * 0.35 }}>
            <Text style={[styles.text, { fontSize, lineHeight: fontSize * 1.3 }]} onLayout={(e) => setTextHeight(e.nativeEvent.layout.height + BOX_HEIGHT * 0.35)}>
              {script}
            </Text>
          </Animated.View>
        )}
        {/* The line being read */}
        {!empty && <View pointerEvents="none" style={styles.readLine} />}
      </Pressable>
      <View style={styles.footer} pointerEvents="box-none">
        {manual && running && <Text style={styles.paused}>Drag to scroll</Text>}
        {!manual && held && running && <Text style={styles.paused}>Paused · tap to go on</Text>}
        {!running && (
          <Pressable onPress={onEdit} hitSlop={10} style={styles.edit} accessibilityRole="button" accessibilityLabel="Edit script">
            <AnimatedIcon icon={Pencil} size={14} color="#FFF" motion="wiggle" />
            <Text style={styles.editText}>Edit</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', left: 16, right: 16 },
  window: { height: BOX_HEIGHT, overflow: 'hidden', borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 16 },
  text: { color: '#FFF', fontWeight: '600', textAlign: 'center' },
  empty: { color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginTop: BOX_HEIGHT / 2 - 14 },
  readLine: { position: 'absolute', left: 8, right: 8, top: BOX_HEIGHT * 0.35, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,214,10,0.5)' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 6, minHeight: 24 },
  paused: { color: '#FFD60A', fontSize: 12, fontWeight: '600', marginRight: 'auto' },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.55)' },
  editText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
});
