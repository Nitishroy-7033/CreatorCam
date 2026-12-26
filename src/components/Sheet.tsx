import { X } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedIcon } from './AnimatedIcon';

type Props = { visible: boolean; title: string; onClose: () => void; children: ReactNode };

const MARGIN = 10; // space around the floating card

/** Floating card that slides up from the bottom over the camera. Swipe it down, tap outside or tap X to close. */
export function Sheet({ visible, title, onClose, children }: Props) {
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const [height, setHeight] = useState(0); // 0 until the card is laid out
  const t = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current; // how far the finger has pulled the card down
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 70 || g.vy > 0.8) onCloseRef.current();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }).start();
      },
      onPanResponderTerminate: () => drag.setValue(0),
    }),
  ).current;

  useEffect(() => {
    if (!visible) return;
    drag.setValue(0);
    setMounted(true);
  }, [visible, drag]);

  // Slide only once the card is measured, so the whole motion is seen and it starts exactly off screen.
  useEffect(() => {
    if (!mounted || (visible && !height)) return;
    const run = Animated.timing(t, {
      toValue: visible ? 1 : 0,
      duration: visible ? 360 : 220,
      easing: visible ? Easing.bezier(0.22, 1, 0.36, 1) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (!finished || visible) return;
      setMounted(false);
      setHeight(0);
    });
    return () => run.stop();
  }, [visible, mounted, height > 0, t]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted) return null;
  const slide = t.interpolate({ inputRange: [0, 1], outputRange: [height ? height + insets.bottom + MARGIN : 1000, 0] });

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: t }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={[styles.card, { bottom: insets.bottom + MARGIN, transform: [{ translateY: Animated.add(slide, drag) }] }]}
        {...pan.panHandlers}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={14} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
            <AnimatedIcon icon={X} size={16} motion="spin" />
          </Pressable>
        </View>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  card: {
    position: 'absolute',
    left: MARGIN,
    right: MARGIN,
    paddingTop: 10,
    paddingBottom: 18,
    paddingHorizontal: 16,
    borderRadius: 30,
    backgroundColor: '#1C1C1E',
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, paddingLeft: 4 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginBottom: 12, backgroundColor: 'rgba(255,255,255,0.25)' },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  title: { color: '#FFF', fontSize: 17, fontWeight: '600' },
});
