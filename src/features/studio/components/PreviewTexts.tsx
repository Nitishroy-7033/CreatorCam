import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type Clock, useClock } from '../clock';
import { fontFor } from '../fonts';
import type { StudioText } from '../model/project';
import { Knobs } from './Knobs';
import { useMoveAndTurn } from './useMoveAndTurn';

type Props = {
  texts: StudioText[];
  clock: Clock;
  width: number;
  height: number;
  selected: string | null;
  onSelect: (id: string) => void;
  onChange: (id: string, change: Partial<StudioText>, group: string) => void;
  onDone: () => void;
  onRemove: (id: string) => void;
};

/** The texts on the picture. The selected one can be moved, and sized and turned with its corner. */
export function PreviewTexts({ texts, clock, selected, ...rest }: Props) {
  // The ids on screen as one text, so playing redraws this only when a text comes or goes.
  const shown = useClock(clock, (t) => texts.filter((x) => t >= x.at - 0.001 && t < x.at + x.length).map((x) => x.id).join());
  const ids = shown.split(',');
  return texts.filter((t) => ids.includes(t.id) || t.id === selected).map((t) => <OneText key={t.id} text={t} on={t.id === selected} {...rest} />);
}

/**
 * Sizes must stay the same as in EditExport.kt, which draws the text into the video: letters are 0.08 of the short
 * side of the canvas, lines break at 0.9 of its width, and the space around the text is 0.3 of a letter.
 */
function OneText({ text, on, width, height, onSelect, onChange, onDone, onRemove }: { text: StudioText; on: boolean } & Omit<Props, 'texts' | 'clock' | 'selected'>) {
  const size = Math.min(width, height) * 0.08 * text.scale;
  const [box, setBox] = useState({ w: 0, h: 0 });
  const { move, grow } = useMoveAndTurn({ item: text, canvas: { width, height }, box, on, scales: [0.3, 5], onSelect, onChange, onDone });

  // A large frame around the place of the text keeps it in the middle there, however long it is.
  const [fw, fh] = [width * 6, height * 6];
  return (
    <View pointerEvents="box-none" style={[styles.frame, { width: fw, height: fh, left: text.x * width - fw / 2, top: text.y * height - fh / 2 }]}>
      <View
        {...move}
        onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        accessibilityLabel={`Text: ${text.text}`}
        style={{ maxWidth: width * 0.9 * text.scale, padding: size * 0.3, borderRadius: size * 0.3, backgroundColor: text.back ?? undefined, transform: [{ rotate: `${text.turn}deg` }] }}
      >
        <Text
          allowFontScaling={false}
          style={[
            { color: text.color, fontSize: size, fontFamily: fontFor(text.font), fontWeight: 'bold', textAlign: text.align },
            !text.back && { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: Math.max(0.5, size * 0.08), textShadowOffset: { width: 0, height: size * 0.03 } },
          ]}
        >
          {text.text || ' '}
        </Text>
        {on && <Knobs name="text" grow={grow} onRemove={() => onRemove(text.id)} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
