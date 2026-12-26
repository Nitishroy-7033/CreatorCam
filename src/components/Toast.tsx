import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { AnimatedIcon, type IconMotion } from './AnimatedIcon';

export type ToastKind = 'error' | 'warning' | 'success' | 'info';

type ToastData = { id: number; kind: ToastKind; title: string; message?: string };

const LOOK: Record<ToastKind, { icon: LucideIcon; color: string; motion: IconMotion }> = {
  error: { icon: CircleAlert, color: '#FF6B6B', motion: 'wiggle' },
  warning: { icon: TriangleAlert, color: '#FFB340', motion: 'wiggle' },
  success: { icon: CircleCheck, color: '#4CD964', motion: 'pop' },
  info: { icon: Info, color: '#64B5FF', motion: 'nod' },
};

let show: ((toast: ToastData) => void) | null = null;
let nextId = 1;

/** Shows a short message at the top of the camera. A newer message replaces the one on screen. */
export function showToast(kind: ToastKind, title: string, message?: string) {
  show?.({ id: nextId++, kind, title, message: message?.trim() || undefined });
}

/** Draws the toasts. Put it once, above everything else on the screen. */
export function ToastHost({ top }: { top: number }) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const slide = useRef(new Animated.Value(0)).current; // 0 hidden, 1 shown
  const drag = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(slide, { toValue: 0, duration: 180, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setToast(null);
    });
  };

  useEffect(() => {
    show = (next) => {
      if (timer.current) clearTimeout(timer.current);
      drag.setValue(0);
      setToast(next);
      slide.setValue(0);
      Animated.spring(slide, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 6 }).start();
      // Longer messages and errors stay a little longer, so there is time to read them.
      const words = `${next.title} ${next.message ?? ''}`.split(/\s+/).length;
      timer.current = setTimeout(hide, Math.min(7000, (next.kind === 'error' ? 3200 : 2400) + words * 180));
    };
    return () => {
      show = null;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Swipe it up to send it away.
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6,
      onPanResponderMove: (_, g) => drag.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -24 || g.vy < -0.5) hide();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  if (!toast) return null;
  const look = LOOK[toast.kind];
  const translateY = Animated.add(slide.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }), drag);

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top }]}>
      <Animated.View
        {...swipe.panHandlers}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.toast, { opacity: slide, transform: [{ translateY }, { scale: slide.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}
      >
        <Pressable onPress={hide} style={styles.row} hitSlop={6}>
          <View style={[styles.badge, { backgroundColor: `${look.color}26` }]}>
            <AnimatedIcon icon={look.icon} size={17} color={look.color} strokeWidth={2.4} motion={look.motion} trigger={toast.id} />
          </View>
          <View style={styles.words}>
            <Text style={styles.title} numberOfLines={1}>
              {toast.title}
            </Text>
            {!!toast.message && (
              <Text style={styles.message} numberOfLines={3}>
                {toast.message}
              </Text>
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 100, elevation: 100 },
  toast: {
    maxWidth: '92%',
    minWidth: 180,
    borderRadius: 22,
    backgroundColor: 'rgba(24,24,27,0.94)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingLeft: 9, paddingRight: 16, gap: 10 },
  badge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  words: { flexShrink: 1 },
  title: { color: '#FFF', fontSize: 14, fontWeight: '600', letterSpacing: 0.1 },
  message: { color: 'rgba(235,235,245,0.7)', fontSize: 12.5, lineHeight: 17, marginTop: 1 },
});
