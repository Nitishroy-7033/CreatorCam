import { useEffect, useRef, useState } from 'react';
import { Animated, Image, PanResponder, PixelRatio, StyleSheet } from 'react-native';

import { galleryPart } from '../../../modules/camera-looks';

type Props = {
  uri: string;
  /** Width divided by height of the photo. */
  shape: number;
  width: number;
  height: number;
  /** Zoomed in or not: the pager must not turn the page while the photo is zoomed. */
  onZoom: (zoomed: boolean) => void;
  onTap: () => void;
  /** Pulled down far enough to close. */
  onClose: () => void;
};

const MOST = 5;
const DOUBLE = 280; // ms between two taps of a double tap
const REST = 250; // ms without movement before the part in view is read in full detail

type Part = { uri: string; left: number; top: number; width: number; height: number };

/** A photo that zooms with two fingers or a double tap, moves when zoomed, and closes when pulled down. */
export function ZoomPhoto({ uri, shape, width, height, onZoom, onTap, onClose }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const pull = useRef(new Animated.Value(0)).current;
  const now = useRef({ s: 1, x: 0, y: 0, start: { s: 1, x: 0, y: 0, d: 0, mx: 0, my: 0 }, two: false, pulling: false, lastTap: 0, tapTimer: 0 as unknown as ReturnType<typeof setTimeout> });
  const props = useRef({ width, height, onZoom, onTap, onClose });
  props.current = { width, height, onZoom, onTap, onClose };

  // The phone shows a photo with at most 2048 points on its long side, which looks soft when zoomed in. So once the
  // photo rests, the part in view is read again in full detail and laid on top.
  const [part, setPart] = useState<Part | null>(null);
  const partTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const partTurn = useRef(0); // a slow answer for an older place must not win
  const sharpen = () => {
    clearTimeout(partTimer.current);
    const turn = ++partTurn.current;
    const { s, x: px, y: py } = now.current;
    if (s <= 1.01) return setPart(null);
    partTimer.current = setTimeout(async () => {
      const { width: w, height: h } = props.current;
      const tall = shape < w / h;
      const photo = { width: tall ? h * shape : w, height: tall ? h : w / shape };
      const edge = { left: (w - photo.width) / 2, top: (h - photo.height) / 2 };
      const left = Math.max(edge.left, w / 2 - (w / 2 + px) / s);
      const top = Math.max(edge.top, h / 2 - (h / 2 + py) / s);
      const right = Math.min(edge.left + photo.width, w / 2 + (w / 2 - px) / s);
      const bottom = Math.min(edge.top + photo.height, h / 2 + (h / 2 - py) / s);
      if (right - left < 1 || bottom - top < 1) return;
      const shares = [(left - edge.left) / photo.width, (top - edge.top) / photo.height, (right - left) / photo.width, (bottom - top) / photo.height];
      try {
        const sharp = await galleryPart(uri, shares, Math.round(PixelRatio.getPixelSizeForLayoutSize(Math.max(w, h))));
        if (turn === partTurn.current) setPart({ uri: sharp, left, top, width: right - left, height: bottom - top });
      } catch {
        // an app build without it, or a photo that cannot be read in parts: the softer picture stays
      }
    }, REST);
  };
  useEffect(
    () => () => {
      clearTimeout(partTimer.current);
      partTurn.current = -1;
    },
    [],
  );
  const sharpenRef = useRef(sharpen);
  sharpenRef.current = sharpen;

  const clampXY = (s: number, px: number, py: number) => {
    const { width: w, height: h } = props.current;
    const mx = ((s - 1) * w) / 2;
    const my = ((s - 1) * h) / 2;
    return [Math.max(-mx, Math.min(mx, px)), Math.max(-my, Math.min(my, py))];
  };
  const show = (s: number, px: number, py: number, animate = false) => {
    const n = now.current;
    const wasZoomed = n.s > 1.01;
    [px, py] = clampXY(s, px, py);
    Object.assign(n, { s, x: px, y: py });
    if (animate) {
      Animated.parallel([
        Animated.spring(scale, { toValue: s, useNativeDriver: true, bounciness: 0 }),
        Animated.spring(x, { toValue: px, useNativeDriver: true, bounciness: 0 }),
        Animated.spring(y, { toValue: py, useNativeDriver: true, bounciness: 0 }),
      ]).start();
    } else {
      scale.setValue(s);
      x.setValue(px);
      y.setValue(py);
    }
    sharpenRef.current();
    if (wasZoomed !== s > 1.01) props.current.onZoom(s > 1.01);
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: (e, g) =>
        e.nativeEvent.touches.length === 2 || now.current.s > 1.01 || (g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.6),
      // The pager may take a sideways swipe only when the photo is not zoomed.
      onPanResponderTerminationRequest: () => now.current.s <= 1.01 && !now.current.two && !now.current.pulling,
      onPanResponderGrant: () => {
        const n = now.current;
        n.start = { s: n.s, x: n.x, y: n.y, d: 0, mx: 0, my: 0 };
        n.two = false;
        n.pulling = false;
      },
      onPanResponderMove: (e, g) => {
        const n = now.current;
        const t = e.nativeEvent.touches;
        if (t.length === 2) {
          const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
          const mx = (t[0].pageX + t[1].pageX) / 2;
          const my = (t[0].pageY + t[1].pageY) / 2;
          if (!n.two) {
            n.two = true;
            n.start = { s: n.s, x: n.x, y: n.y, d, mx, my };
            return;
          }
          const s = Math.max(1, Math.min(MOST, (n.start.s * d) / n.start.d));
          show(s, n.start.x * (s / n.start.s) + (mx - n.start.mx), n.start.y * (s / n.start.s) + (my - n.start.my));
          return;
        }
        if (n.two) return; // one finger left after a pinch: wait for the next touch
        if (n.s > 1.01) return show(n.s, n.start.x + g.dx, n.start.y + g.dy);
        if (g.dy > 0 && Math.abs(g.dy) > Math.abs(g.dx)) {
          n.pulling = true;
          pull.setValue(g.dy);
        }
      },
      onPanResponderRelease: (e, g) => {
        const n = now.current;
        if (n.pulling) {
          n.pulling = false;
          if (g.dy > 120 || g.vy > 1.2) return props.current.onClose();
          Animated.spring(pull, { toValue: 0, useNativeDriver: true }).start();
          return;
        }
        if (n.two) return;
        if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) {
          const time = Date.now();
          if (time - n.lastTap < DOUBLE) {
            clearTimeout(n.tapTimer);
            n.lastTap = 0;
            if (n.s > 1.01) return show(1, 0, 0, true);
            const { width: w, height: h } = props.current;
            const s = 2.5;
            return show(s, (w / 2 - e.nativeEvent.locationX) * (s - 1), (h / 2 - e.nativeEvent.locationY) * (s - 1), true);
          }
          n.lastTap = time;
          n.tapTimer = setTimeout(() => props.current.onTap(), DOUBLE);
        }
      },
      onPanResponderTerminate: () => {
        now.current.pulling = false;
        Animated.spring(pull, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  const fade = pull.interpolate({ inputRange: [0, 300], outputRange: [1, 0.4], extrapolate: 'clamp' });
  const shrink = pull.interpolate({ inputRange: [0, 300], outputRange: [1, 0.8], extrapolate: 'clamp' });
  return (
    <Animated.View {...pan.panHandlers} style={{ width, height, overflow: 'hidden', opacity: fade }}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: pull }, { scale: shrink }, { translateX: x }, { translateY: y }, { scale }] }]}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" resizeMethod="scale" accessibilityLabel="Photo" />
        {part && <Image source={{ uri: part.uri }} style={{ position: 'absolute', left: part.left, top: part.top, width: part.width, height: part.height }} resizeMode="stretch" resizeMethod="none" fadeDuration={0} />}
      </Animated.View>
    </Animated.View>
  );
}
