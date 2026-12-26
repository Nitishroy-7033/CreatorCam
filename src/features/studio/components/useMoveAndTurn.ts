import { useRef } from 'react';
import { type GestureResponderHandlers, PanResponder } from 'react-native';

type Item = { id: string; x: number; y: number; scale: number; turn: number };
type Change = Partial<Pick<Item, 'x' | 'y' | 'scale' | 'turn'>>;

/** The finger work for something on the picture: `move` drags it, `grow` on its lower right corner sizes and turns it. */
export function useMoveAndTurn(now: {
  item: Item;
  /** Size of the canvas and of the item itself, in screen points. */
  canvas: { width: number; height: number };
  box: { w: number; h: number };
  on: boolean;
  scales: [least: number, most: number];
  onSelect: (id: string) => void;
  onChange: (id: string, change: Change, group: string) => void;
  onDone: () => void;
}): { move: GestureResponderHandlers; grow: GestureResponderHandlers } {
  const latest = useRef({ ...now, from: now.item, fromBox: now.box });
  Object.assign(latest.current, now);
  const handlers = useRef<{ move: GestureResponderHandlers; grow: GestureResponderHandlers } | null>(null);
  if (!handlers.current) {
    const both = {
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: () => latest.current.onDone(),
      onPanResponderTerminate: () => latest.current.onDone(),
    };
    const move = PanResponder.create({
      ...both,
      onPanResponderGrant: () => {
        const n = latest.current;
        n.from = n.item;
        if (!n.on) n.onSelect(n.item.id);
      },
      onPanResponderMove: (_, g) => {
        const n = latest.current;
        if (Math.abs(g.dx) + Math.abs(g.dy) < 3) return;
        // Snaps to the middle, so it is easy to centre.
        const snap = (v: number, side: number) => (Math.abs(v - 0.5) * side < 6 ? 0.5 : Math.max(0, Math.min(1, v)));
        n.onChange(n.item.id, { x: snap(n.from.x + g.dx / n.canvas.width, n.canvas.width), y: snap(n.from.y + g.dy / n.canvas.height, n.canvas.height) }, 'item-move');
      },
    });
    const grow = PanResponder.create({
      ...both,
      onPanResponderGrant: () => {
        latest.current.from = latest.current.item;
        latest.current.fromBox = latest.current.box;
      },
      onPanResponderMove: (_, g) => {
        const n = latest.current;
        // The corner seen from the middle of the item, before and after the finger moved.
        const angle = (n.from.turn * Math.PI) / 180;
        const [hw, hh] = [n.fromBox.w / 2, n.fromBox.h / 2];
        const first = { x: hw * Math.cos(angle) - hh * Math.sin(angle), y: hw * Math.sin(angle) + hh * Math.cos(angle) };
        const next = { x: first.x + g.dx, y: first.y + g.dy };
        const scale = Math.hypot(next.x, next.y) / Math.max(1, Math.hypot(first.x, first.y));
        let turn = n.from.turn + ((Math.atan2(next.y, next.x) - Math.atan2(first.y, first.x)) * 180) / Math.PI;
        turn = ((((turn + 180) % 360) + 360) % 360) - 180;
        if (Math.abs(turn) < 4) turn = 0;
        n.onChange(n.item.id, { scale: Math.max(n.scales[0], Math.min(n.scales[1], n.from.scale * scale)), turn }, 'item-size');
      },
    });
    handlers.current = { move: move.panHandlers, grow: grow.panHandlers };
  }
  return handlers.current;
}
