import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

/** Colours for the screen ring light: plain white first, then warm and cool whites, then soft tints. */
export const RING_COLOURS = ['#FFFFFF', '#FFE2B8', '#D6E8FF', '#FFD1E3', '#E4D6FF', '#D4FFE6'];
const KEY = 'ring-colour-v1';

/** The ring colour the user picked last, kept between visits. */
export function useRingColour() {
  const [colour, setColour] = useState(RING_COLOURS[0]);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => v && setColour(v)).catch(() => {});
  }, []);
  const pick = (c: string) => {
    setColour(c);
    AsyncStorage.setItem(KEY, c).catch(() => {});
  };
  return [colour, pick] as const;
}

type Props = {
  width: number;
  height: number;
  /** Space kept clear above and below the hole, for the top bar and the shutter controls. */
  top: number;
  bottom: number;
  colour: string;
  onColour: (c: string) => void;
};

/**
 * Front camera "flash": the screen turns into a bright ring and the picture shows only in the
 * rounded window in the middle. One thick border round a hole draws the whole ring.
 */
export function RingLight({ width, height, top, bottom, colour, onColour }: Props) {
  const side = 26;
  const holeW = width - side * 2;
  const holeH = Math.max(120, height - top - bottom);
  const radius = 36;
  const edge = Math.max(width, height); // thick enough to cover the screen from the hole outwards
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: side - edge,
          top: top - edge,
          width: holeW + edge * 2,
          height: holeH + edge * 2,
          borderWidth: edge,
          borderRadius: radius + edge,
          borderColor: colour,
        }}
      />
      <View pointerEvents="box-none" style={[styles.row, { top: top + holeH + 6 - 34 }]}>
        {RING_COLOURS.map((c) => (
          <Pressable
            key={c}
            onPress={() => onColour(c)}
            hitSlop={6}
            accessibilityLabel={`Ring colour ${c}`}
            style={[styles.dot, { backgroundColor: c }, c === colour && styles.picked]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(0,0,0,0.35)' },
  picked: { borderWidth: 3, borderColor: '#111', transform: [{ scale: 1.15 }] },
});
