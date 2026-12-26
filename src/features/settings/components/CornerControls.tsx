import { Scan } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { BeautySlider } from '../../camera/components/BeautyPanel';
import { useCameraSettings } from '../CameraSettings';
import { ACCENT, RowShell, Section } from './SettingRows';

type Corners = [number, number, number, number];
const NAMES = ['Top left', 'Top right', 'Bottom left', 'Bottom right'] as const;

/**
 * How curved the corners of the camera picture are on screen, 0 (square) to 100.
 * One slider moves all four; "Set each corner" shows a slider per corner. Saved photos are never rounded.
 */
export function CornerControls() {
  const s = useCameraSettings();
  const corners = s.previewCorners;
  // Opens split when the saved corners already differ, so a custom shape is not hidden.
  const [each, setEach] = useState(() => corners.some((c) => c !== corners[0]));

  const setAll = (v: number) => s.set('previewCorners', [v, v, v, v]);
  const setOne = (i: number, v: number) => {
    const next = [...corners] as Corners;
    next[i] = v;
    s.set('previewCorners', next);
  };
  const toggleEach = (on: boolean) => {
    setEach(on);
    if (!on) setAll(corners[0]); // back to one value: every corner takes the top left one
  };

  return (
    <Section title="PREVIEW CORNERS">
      {!each && (
        <View style={styles.slider}>
          <BeautySlider name="All corners" value={corners[0]} onChange={setAll} />
        </View>
      )}
      <RowShell
        icon={Scan}
        title="Set each corner"
        hint="A different curve for every corner"
        last={!each}
        onPress={() => toggleEach(!each)}
        right={<Switch value={each} onValueChange={toggleEach} trackColor={{ true: ACCENT, false: '#3A3A3C' }} thumbColor="#FFF" />}
      />
      {each &&
        NAMES.map((name, i) => (
          <View key={name} style={styles.slider}>
            <BeautySlider name={name} value={corners[i]} onChange={(v) => setOne(i, v)} />
          </View>
        ))}
    </Section>
  );
}

/** Dual Video: how round the Rounded shape is, for both cameras. `bare` leaves out the section, for use inside one. */
export function DualCornerSlider({ bare }: { bare?: boolean }) {
  const s = useCameraSettings();
  const slider = (
    <View style={styles.slider}>
      <BeautySlider name="Corner roundness" value={s.dualCorners} onChange={(v) => s.set('dualCorners', v)} />
    </View>
  );
  return bare ? slider : <Section title="ROUNDED CORNERS">{slider}</Section>;
}

const styles = StyleSheet.create({
  slider: { paddingVertical: 6 },
});
