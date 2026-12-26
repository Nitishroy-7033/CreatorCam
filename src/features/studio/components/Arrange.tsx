import { useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTheme } from 'react-native-paper';

import { formatTime } from '../clock';
import { clipLength, type StudioClip } from '../model/project';
import { ClipPicture } from './ClipPicture';
import { Panel } from './ui';

const SIZE = 62;
const GAP = 10;

/** All clips as equal tiles. Drag one to another place to change the order. */
export function Arrange({ clips, onMove, onDone }: { clips: StudioClip[]; onMove: (id: string, to: number) => void; onDone: () => void }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const columns = Math.max(1, Math.floor((width - 32 + GAP) / (SIZE + GAP)));
  const [drag, setDrag] = useState<{ index: number; dx: number; dy: number; to: number } | null>(null);
  const cell = SIZE + GAP;
  const placeOf = (i: number) => ({ left: (i % columns) * cell, top: Math.floor(i / columns) * (cell + 14) });

  function move(index: number, dx: number, dy: number) {
    const at = placeOf(index);
    const column = Math.max(0, Math.min(columns - 1, Math.round((at.left + dx) / cell)));
    const row = Math.max(0, Math.round((at.top + dy) / (cell + 14)));
    setDrag({ index, dx, dy, to: Math.max(0, Math.min(clips.length - 1, row * columns + column)) });
  }
  function drop() {
    if (drag && drag.to !== drag.index) onMove(clips[drag.index].id, drag.to);
    setDrag(null);
  }

  return (
    <Panel title="Change the order" onDone={onDone}>
      <ScrollView scrollEnabled={!drag} showsVerticalScrollIndicator={false}>
        <View style={{ height: Math.ceil(clips.length / columns) * (cell + 14) }}>
          {clips.map((clip, i) => {
            const held = drag?.index === i;
            // The others make room for the tile that is held.
            const shift = !drag || held ? 0 : i > drag.index && i <= drag.to ? -1 : i < drag.index && i >= drag.to ? 1 : 0;
            const at = placeOf(i + shift);
            return (
              <Tile key={clip.id} onMove={(dx, dy) => move(i, dx, dy)} onDrop={drop} style={[styles.tile, at, held && { transform: [{ translateX: drag.dx }, { translateY: drag.dy }, { scale: 1.1 }], zIndex: 10, elevation: 6 }]}>
                <View style={[styles.picture, { backgroundColor: colors.surfaceVariant, borderColor: held ? colors.primary : 'transparent' }]}>
                  <ClipPicture clip={clip} />
                </View>
                <Text style={[styles.time, { color: colors.onSurfaceVariant }]}>{formatTime(clipLength(clip))}</Text>
              </Tile>
            );
          })}
        </View>
      </ScrollView>
    </Panel>
  );
}

function Tile({ onMove, onDrop, style, children }: { onMove: (dx: number, dy: number) => void; onDrop: () => void; style: React.ComponentProps<typeof View>['style']; children: React.ReactNode }) {
  const now = useRef({ onMove, onDrop });
  now.current = { onMove, onDrop };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => now.current.onMove(g.dx, g.dy),
      onPanResponderRelease: () => now.current.onDrop(),
      onPanResponderTerminate: () => now.current.onDrop(),
    }),
  ).current;
  return (
    <View {...pan.panHandlers} style={style}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', width: SIZE, alignItems: 'center' },
  picture: { width: SIZE, height: SIZE, borderRadius: 14, overflow: 'hidden', borderWidth: 2 },
  time: { fontSize: 11, marginTop: 2, fontVariant: ['tabular-nums'] },
});
