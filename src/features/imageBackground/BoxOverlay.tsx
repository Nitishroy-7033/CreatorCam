import { useRef, useState } from 'react';
import { type GestureResponderEvent, PanResponder, StyleSheet, View } from 'react-native';

import { tick } from '../../../modules/camera-looks/index';
import { type BoxKind, boxTall, type Place } from './useBackdrop';

type Rect = { left: number; top: number; width: number; height: number };
type Props = {
  kind: BoxKind;
  place: Place;
  /** Where the whole 16:9 picture sits on the screen. It can be larger than the part that shows. */
  picture: Rect;
  /** The part of the picture that shows and is saved. */
  seen: Rect;
  /** Called for every finger move, so it must not cause a new render of the camera screen. */
  onMove: (place: Place) => void;
  onDone: (place: Place) => void;
  /** A tap on the camera, as shares of the camera's own picture, and where on the screen it was. */
  onTap: (spot: { x: number; y: number }, screen: { x: number; y: number }) => void;
};

const CATCH = 10; // points: how near the shape must come before it sticks to the middle or an edge
const MARGIN = 14; // points left free at the edges it sticks to

/** The invisible handle over the camera shape: drag to move, pinch to resize, tap to focus. */
export function BoxOverlay(props: Props) {
  const [moving, setMoving] = useState<Place | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const now = useRef(props.place);
  if (!moving) now.current = props.place;
  const from = useRef({ place: props.place, dx: 0, dy: 0, distance: 0 });
  const stuck = useRef('');

  const distance = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
  };

  const settle = (place: Place, resizing: boolean): Place => {
    const { picture, seen, kind } = latest.current;
    const width = Math.max(0.2, Math.min(seen.width / picture.width, place.width));
    const w = width * picture.width;
    const h = w * boxTall(kind);
    // The middle always stays on the picture, so the shape can never be lost past an edge.
    let x = Math.max(seen.left, Math.min(seen.left + seen.width, picture.left + place.x * picture.width));
    let y = Math.max(seen.top, Math.min(seen.top + seen.height, picture.top + place.y * picture.height));
    let mark = '';
    if (!resizing) {
      const near = (value: number, stops: number[], name: string) => {
        const i = stops.findIndex((s) => Math.abs(s - value) < CATCH);
        if (i >= 0) mark += name + i;
        return i >= 0 ? stops[i] : value;
      };
      x = near(x, [seen.left + seen.width / 2, seen.left + MARGIN + w / 2, seen.left + seen.width - MARGIN - w / 2], 'x');
      y = near(y, [seen.top + seen.height / 2, seen.top + MARGIN + h / 2, seen.top + seen.height - MARGIN - h / 2], 'y');
    }
    if (mark.length > stuck.current.length) tick();
    stuck.current = mark;
    return { x: (x - picture.left) / picture.width, y: (y - picture.top) / picture.height, width };
  };

  const changed = useRef(false); // moved or resized since the finger went down
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        from.current = { place: now.current, dx: 0, dy: 0, distance: distance(e) };
        stuck.current = '';
        changed.current = false;
      },
      onPanResponderMove: (e, g) => {
        const { picture } = latest.current;
        const d = distance(e);
        // A finger joined or left: go on from here, so nothing jumps.
        if (d > 0 !== from.current.distance > 0) {
          from.current = { place: now.current, dx: g.dx, dy: g.dy, distance: d };
          return;
        }
        if (d === 0 && Math.abs(g.dx) < 4 && Math.abs(g.dy) < 4 && !stuck.current && now.current === from.current.place) return;
        const start = from.current;
        now.current = settle(
          {
            x: start.place.x + (g.dx - start.dx) / picture.width,
            y: start.place.y + (g.dy - start.dy) / picture.height,
            width: d > 0 ? (start.place.width * d) / start.distance : start.place.width,
          },
          d > 0,
        );
        changed.current = true;
        latest.current.onMove(now.current);
        setMoving(now.current);
      },
      onPanResponderRelease: (_, g) => {
        const { kind, picture, onDone, onTap } = latest.current;
        if (!changed.current) {
          const w = now.current.width * picture.width;
          const h = w * boxTall(kind);
          // The camera fills the shape and its own 16:9 picture is cut to fit.
          const shape = w / h;
          const part = { x: Math.min(1, shape / (9 / 16)), y: Math.min(1, 9 / 16 / shape) };
          const x = (g.x0 - (picture.left + now.current.x * picture.width)) / w;
          const y = (g.y0 - (picture.top + now.current.y * picture.height)) / h;
          onTap({ x: 0.5 + x * part.x, y: 0.5 + y * part.y }, { x: g.x0, y: g.y0 });
          return;
        }
        onDone(now.current);
        setMoving(null);
      },
      onPanResponderTerminate: () => {
        latest.current.onDone(now.current);
        setMoving(null);
      },
    }),
  ).current;

  const place = moving ?? props.place;
  const width = place.width * props.picture.width;
  const height = width * boxTall(props.kind);
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel="Camera shape"
      accessibilityHint="Drag to move it, pinch to change its size"
      style={[
        styles.box,
        {
          width,
          height,
          left: props.picture.left + place.x * props.picture.width - width / 2,
          top: props.picture.top + place.y * props.picture.height - height / 2,
          borderRadius: (width / 2) * (props.kind === 'circle' ? 1 : props.kind === 'box' ? 0.22 : 0.06),
        },
        moving && styles.moving,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', borderWidth: 2, borderColor: 'transparent' },
  moving: { borderColor: 'rgba(255,255,255,0.85)' },
});
