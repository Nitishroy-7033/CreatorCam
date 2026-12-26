import { Maximize2, X } from 'lucide-react-native';
import { type GestureResponderHandlers, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from 'react-native-paper';

import { AnimatedIcon } from '../../../components/AnimatedIcon';

/** The frame around the chosen text or layer on the picture: delete in one corner, size and turn in the other. */
export function Knobs({ name, grow, onRemove }: { name: string; grow: GestureResponderHandlers; onRemove: () => void }) {
  const { colors } = useTheme();
  return (
    <>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.border, { borderColor: colors.primary }]} />
      <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Delete ${name}`} style={[styles.knob, styles.remove]}>
        <AnimatedIcon icon={X} size={13} color="#000" strokeWidth={2.6} motion="spin" />
      </Pressable>
      <View {...grow} accessibilityLabel="Size and turn" style={[styles.knob, styles.grow]}>
        <AnimatedIcon icon={Maximize2} size={13} color="#000" strokeWidth={2.6} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  border: { borderWidth: 1.5, borderRadius: 6 },
  knob: { position: 'absolute', width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF' },
  remove: { left: -13, top: -13 },
  grow: { right: -13, bottom: -13 },
});
