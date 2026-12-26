// SPDX-License-Identifier: MIT
import { Circle, Columns2, PictureInPicture2, RectangleVertical, Rows2, Square, Squircle, type LucideIcon } from 'lucide-react-native';
import { ScrollView, StyleSheet, View } from 'react-native';

import { RoundIcon } from '../camera/components/CameraButtons';
import { DUAL_SHAPES, type DualChoice, placeDual } from './dualLayout';

const LAYOUT_ICONS: { name: string; label: string; icon: LucideIcon }[] = [
  { name: 'Top & Bottom', label: 'Top and bottom', icon: Rows2 },
  { name: 'Side by Side', label: 'Side by side', icon: Columns2 },
  { name: 'Front Small', label: 'Front camera small', icon: PictureInPicture2 },
  { name: 'Back Small', label: 'Back camera small', icon: RectangleVertical },
  { name: 'Circle', label: 'Circle in the corner', icon: Circle },
];
const SHAPE_ICONS: Record<string, LucideIcon> = { Box: Square, Rounded: Squircle, Circle };

type Props = { choice: DualChoice; showLayouts: boolean; showShape: boolean; bottom: number; onChange: (next: Partial<DualChoice>) => void };

/**
 * Dual Video: the layouts and the shape of the camera in the box. Also works while recording. Settings choose which
 * of them show. Switching the views is the turn-camera button's job in this mode.
 */
export function DualBar({ choice, showLayouts, showShape, bottom, onChange }: Props) {
  const { boxFront } = placeDual(choice);
  const shapeKey = boxFront ? 'frontShape' : 'backShape';
  const shape = choice[shapeKey];
  const nextShape = DUAL_SHAPES[(DUAL_SHAPES.indexOf(shape as never) + 1) % DUAL_SHAPES.length];
  return (
    <View style={[styles.bar, { bottom }]} pointerEvents="box-none">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {showLayouts &&
          LAYOUT_ICONS.map((l) => (
            <RoundIcon key={l.name} label={l.label} icon={l.icon} active={choice.layout === l.name} onPress={() => onChange({ layout: l.name })} size={40} />
          ))}
        {showLayouts && showShape && <View style={styles.divider} />}
        {showShape && (
        <RoundIcon
          label={`Shape of the ${boxFront ? 'front' : 'back'} camera: ${shape}. Tap for ${nextShape}`}
          icon={SHAPE_ICONS[shape] ?? Squircle}
          motion="spin"
          onPress={() => onChange({ [shapeKey]: nextShape })}
          size={40}
        />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0 },
  row: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  divider: { width: 1, height: 26, backgroundColor: 'rgba(255,255,255,0.3)' },
});
