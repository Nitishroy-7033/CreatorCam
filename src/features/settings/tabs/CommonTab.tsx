import {
  Clapperboard,
  Crosshair,
  FlipHorizontal,
  GalleryHorizontalEnd,
  Grid3x3,
  HardDrive,
  HardDriveDownload,
  History,
  Info,
  RefreshCw,
  MapPin,
  Palette,
  PanelTop,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  ShieldCheck,
  Smartphone,
  Stamp,
  SunMoon,
  Vibrate,
  Volume2,
} from 'lucide-react-native';
import { useMemo } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { checkForUpdate, installedVersion } from '../../update/update';
import { askForPlace } from '../../camera/usePlace';
import { cleanModes } from '../../camera/data/modes';
import { focusHex, TOP_SLOTS, useCameraSettings } from '../CameraSettings';
import { StagedList } from '../components/StagedList';
import { ACCENT, LinkRow, RowShell, Section, ToggleRow } from '../components/SettingRows';
import { type PageKey, TOP_BUTTON_ICONS } from '../pages';
import { storageLeft } from '../storage';
import type { TabProps } from './types';

type Props = TabProps & {
  /** The app's theme colour. */
  seed: string;
  onOpenModes: () => void;
  onOpenPermissions: () => void;
};

const Dot = ({ color }: { color: string }) => <View style={[styles.dot, { backgroundColor: color }]} />;

/** Settings for photos and videos alike, and for the app itself. */
export function CommonTab({ link, seed, onOpenModes, onOpenPermissions }: Props) {
  const s = useCameraSettings();
  const version = useMemo(() => installedVersion()?.name ?? '1.0.0', []);
  const storage = useMemo(() => storageLeft(s), [s]);

  function confirmReset() {
    Alert.alert('Reset all settings?', 'Every camera setting goes back to its default value.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: s.reset },
    ]);
  }

  return (
    <StagedList>
      <Section title="CAMERA SCREEN">
        {link('cameraLayout', Smartphone, 'Camera Layout', { hint: 'Classic, or picture from top to controls' })}
        <LinkRow icon={GalleryHorizontalEnd} title="Customize Modes" hint={cleanModes(s.modes).row.join(', ')} onPress={onOpenModes} />
        {link('gridStyle', Grid3x3, 'Grid')}
        <ToggleRow k="levelLine" icon={Ruler} title="Level Line" hint="Turns green when the phone is straight" />
        {link('sliderStyle', SlidersHorizontal, 'Slider Style', { hint: 'Curve or Flat' })}
        {link('focusShape', Crosshair, 'Focus Mark Shape', { hint: 'What shows where you tap' })}
        {link('focusColor', Palette, 'Focus Mark Colour', { thumb: <Dot color={focusHex(s.focusColor)} />, last: true })}
      </Section>

      <Section title="TOP BUTTONS">
        {TOP_SLOTS.map((slot, i) => (
          <View key={slot}>{link(`top${i}` as PageKey, TOP_BUTTON_ICONS[s.topButtons[i]] ?? PanelTop, slot, { last: i === TOP_SLOTS.length - 1 })}</View>
        ))}
      </Section>

      <Section title="CONTROLS">
        {link('volumeButtons', Volume2, 'Volume Buttons', { hint: 'Only on the camera screen' })}
        <ToggleRow k="haptics" icon={Vibrate} title="Vibration Feedback" />
        <ToggleRow k="rememberLastMode" icon={History} title="Remember Last Mode" />
        {link('startMode', Clapperboard, 'Default Mode', { hint: 'Used when Remember Last Mode is off', last: true })}
      </Section>

      <Section title="SAVED FILES">
        <ToggleRow k="mirrorFront" icon={FlipHorizontal} title="Mirror Front Camera" hint="Saves selfies the way the preview shows them" />
        <ToggleRow k="watermark" icon={Stamp} title="Watermark" hint="Your text on every photo and video" />
        {s.watermark && link('watermarkStyle', Stamp, 'Watermark Style', { hint: 'See how each one looks' })}
        <ToggleRow k="saveLocation" icon={MapPin} title="Location Tag" hint="Anyone you share the file with can see where it was taken" allow={askForPlace} />
        <ToggleRow k="saveToGallery" icon={HardDriveDownload} title="Save to Gallery" hint="Off keeps shots only in this session" last={!storage} />
        {storage && <RowShell icon={HardDrive} title="Storage Left" hint={storage.fits} last right={<Text style={styles.value}>{storage.free}</Text>} />}
      </Section>

      <Section title="APP">
        <LinkRow icon={ShieldCheck} title="Permissions" hint="Camera, microphone and gallery" onPress={onOpenPermissions} />
        {link('appTheme', SunMoon, 'App Theme')}
        {link('themeColor', Palette, 'Theme Colour', { thumb: <Dot color={seed} /> })}
        <RowShell icon={RefreshCw} title="Check for Updates" hint="The app also looks once a day" onPress={() => void checkForUpdate()} />
        <RowShell icon={RotateCcw} title="Reset to Defaults" onPress={confirmReset} />
        <RowShell
          icon={Info}
          title="About"
          last
          onPress={() => Alert.alert('Creator Camera', `Version ${version}\nA camera for content creators.`)}
          right={<Text style={styles.value}>v{version}</Text>}
        />
      </Section>
    </StagedList>
  );
}

const styles = StyleSheet.create({
  value: { color: 'rgba(255,255,255,0.6)', fontSize: 14 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
});
