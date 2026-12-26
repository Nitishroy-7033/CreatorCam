import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useCameraSettings } from '../CameraSettings';
import { Scene } from './Previews';
import { ACCENT } from './SettingRows';

/** The watermark styles. Same names as Stamp.kt reads. */
export const WATERMARK_STYLES = ['Mark', 'Mark + Text', 'Text', 'Signature'] as const;

export const WATERMARK_INFO: Record<string, string> = {
  Mark: 'Only the small lens logo',
  'Mark + Text': 'Logo and your text',
  Text: 'Thin, light text',
  Signature: 'Handwritten, with a line under it',
};

const INK = 'rgba(255,255,255,0.85)';

/** The lens logo, drawn the same way as in Stamp.kt: a ring, a dot and a small glint. */
function Mark({ size }: { size: number }) {
  const ring = size * 0.09;
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderWidth: ring }]} />
      <View style={[styles.fill, { width: size * 0.34, height: size * 0.34, borderRadius: size, left: size * 0.33, top: size * 0.33 }]} />
      <View style={[styles.fill, { width: size * 0.1, height: size * 0.1, borderRadius: size, left: size * 0.65, top: size * 0.25 }]} />
    </View>
  );
}

/** A picture with the watermark at the bottom left, the way it is saved in the file. */
export function WatermarkPreview({ kind, text }: { kind: string; text: string }) {
  const words = text.trim() || 'Your text';
  return (
    <View style={StyleSheet.absoluteFill}>
      <Scene />
      <View style={styles.spot}>
        {(kind === 'Mark' || kind === 'Mark + Text') && <Mark size={kind === 'Mark' ? 16 : 12} />}
        {kind === 'Mark + Text' && (
          <Text numberOfLines={1} style={[styles.words, styles.medium]}>
            {words}
          </Text>
        )}
        {kind === 'Text' && (
          <Text numberOfLines={1} style={[styles.words, styles.light]}>
            {words}
          </Text>
        )}
        {kind === 'Signature' && (
          <View>
            <Text numberOfLines={1} style={[styles.words, styles.script]}>
              {words}
            </Text>
            <View style={styles.underline} />
          </View>
        )}
      </View>
    </View>
  );
}

/** Below the cards: the text that goes on the photo. Hidden for Mark, which has no text. */
export function WatermarkTextField() {
  const s = useCameraSettings();
  if (s.watermarkStyle === 'Mark') return null;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>WATERMARK TEXT</Text>
      <TextInput
        value={s.watermarkText}
        onChangeText={(t) => s.set('watermarkText', t.slice(0, 40))}
        placeholder="Watermark text"
        placeholderTextColor="rgba(255,255,255,0.35)"
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  spot: { position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  ring: { position: 'absolute', borderColor: INK },
  fill: { position: 'absolute', backgroundColor: INK },
  words: { color: INK, fontSize: 9, flexShrink: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 2 },
  medium: { fontFamily: 'sans-serif-medium' },
  light: { fontFamily: 'sans-serif-light', letterSpacing: 0.6 },
  script: { fontFamily: 'cursive', fontStyle: 'italic', fontSize: 12 },
  underline: { height: 1, marginTop: 1, marginLeft: '8%', backgroundColor: INK, borderRadius: 1 },
  field: { marginTop: 20, gap: 8 },
  label: { color: ACCENT, fontSize: 13, fontWeight: '600', letterSpacing: 0.5 },
  input: { color: '#FFF', fontSize: 15, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: ACCENT },
});
