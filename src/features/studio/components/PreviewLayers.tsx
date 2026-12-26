import { View } from 'react-native';

import { type Clock, useClock } from '../clock';
import { clipLength, type StudioLayer } from '../model/project';
import { Knobs } from './Knobs';
import { useMoveAndTurn } from './useMoveAndTurn';

type Props = {
  layers: StudioLayer[];
  clock: Clock;
  width: number;
  height: number;
  selected: string | null;
  onSelect: (id: string) => void;
  onChange: (id: string, change: Partial<StudioLayer>, group: string) => void;
  onDone: () => void;
  onRemove: (id: string) => void;
};

/** Touch areas over the video layers. The pictures themselves are drawn by the player. */
export function PreviewLayers({ layers, clock, selected, ...rest }: Props) {
  // As one text, so playing redraws this only when a layer comes or goes.
  const shown = useClock(clock, (t) => layers.filter((l) => t >= l.at - 0.001 && t < l.at + clipLength(l)).map((l) => l.id).join()).split(',');
  return [...layers]
    .sort((a, b) => a.layer - b.layer)
    .filter((l) => shown.includes(l.id) || l.id === selected)
    .map((l) => <OneLayer key={l.id} layer={l} on={l.id === selected} {...rest} />);
}

function OneLayer({ layer, on, width, height, onSelect, onChange, onDone, onRemove }: { layer: StudioLayer; on: boolean } & Omit<Props, 'layers' | 'clock' | 'selected'>) {
  // The same size as in EditPlan.Layer.fit.
  const wide = layer.shape > width / height;
  const w = (wide ? width : height * layer.shape) * layer.scale;
  const h = (wide ? width / layer.shape : height) * layer.scale;
  const { move, grow } = useMoveAndTurn({ item: layer, canvas: { width, height }, box: { w, h }, on, scales: [0.1, 4], onSelect, onChange, onDone });
  return (
    <View {...move} accessibilityLabel="Video layer" style={{ position: 'absolute', width: w, height: h, left: layer.x * width - w / 2, top: layer.y * height - h / 2, transform: [{ rotate: `${layer.turn}deg` }] }}>
      {on && <Knobs name="layer" grow={grow} onRemove={() => onRemove(layer.id)} />}
    </View>
  );
}
