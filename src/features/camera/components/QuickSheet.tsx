import {
  BarChart3,
  Clapperboard,
  Crop,
  Focus as FocusIcon,
  Grid3x3,
  Hand,
  Image as ImageIcon,
  Rows3,
  ScrollText,
  Settings,
  Smile,
  Sparkles,
  Stamp,
  Sun,
  Thermometer,
  Timer,
  Vibrate,
  Volume2,
  VolumeX,
  Zap,
  ZapOff,
} from 'lucide-react-native';
import { View } from 'react-native';

import { Sheet } from '../../../components/Sheet';
import { GRID_STYLES, type Settings as SettingsShape, useCameraSettings } from '../../settings/CameraSettings';
import { styles } from '../CameraScreen.styles';
import { flashOptions, type FlashChoice, RATIOS, TIMERS } from '../constants';
import { nextOf } from '../utils';
import { QuickTile } from './CameraButtons';
import { WHITE_VALUES, whiteName } from './FocusRing';

type Props = {
  visible: boolean;
  onClose: () => void;
  flash: FlashChoice;
  onFlash: (v: FlashChoice) => void;
  /** Front camera: offers the screen ring light too. */
  front?: boolean;
  timer: number;
  onTimer: (v: number) => void;
  white: string;
  onWhite: (v: string) => void;
  /** Null hides the tile (the mode fixes it). */
  ratioKey: string | null;
  onRatio: (v: string) => void;
  /** Null hides the tile (the mode fixes it). */
  resolution: string | null;
  resolutionOptions: string[];
  onResolution: (v: string) => void;
  isPhoto: boolean;
  isVideo: boolean;
  /** Modes that show the live look (zebra, peaking, histogram, teleprompter). */
  liveLook: boolean;
  filterName: string;
  filterOn: boolean;
  /** Null hides the tile (the mode has no beauty). */
  beautyOn: boolean | null;
  onFilters: () => void;
  onBeauty: () => void;
  onScript: () => void;
  /** Null hides the tile (the mode cannot record for the shoot list of OneClick). */
  onShots: (() => void) | null;
  shotOn: boolean;
  onAllSettings: () => void;
};

type Toggle = { [K in keyof SettingsShape]: SettingsShape[K] extends boolean ? K : never }[keyof SettingsShape];

const onOff = (v: boolean) => (v ? 'On' : 'Off');

/** Opened by the arrow in the top row. A tap switches to the next value; the sheet stays open. */
export function QuickSheet(p: Props) {
  const s = useCameraSettings();
  const flip = (k: Toggle) => s.set(k, !s[k]);
  // Leaves the sheet for another screen or panel.
  const away = (go: () => void) => () => {
    p.onClose();
    go();
  };

  return (
    <Sheet visible={p.visible} title="Quick Settings" onClose={p.onClose}>
      <View style={styles.moreGrid}>
        {flashOptions(!!p.front).length > 1 && (
        <QuickTile
          icon={p.flash === 'off' ? ZapOff : Zap}
          name="Flash"
          value={flashOptions(!!p.front).find((o) => o.mode === p.flash)?.label}
          on={p.flash === 'on' || p.flash === 'ring'}
          motion="zap"
          onPress={() => p.onFlash(nextOf(flashOptions(!!p.front).map((o) => o.mode), p.flash))}
        />
        )}
        <QuickTile icon={Timer} name="Timer" value={p.timer ? `${p.timer}s` : 'Off'} on={p.timer > 0} motion="wiggle" onPress={() => p.onTimer(nextOf(TIMERS, p.timer))} />
        <QuickTile
          icon={Thermometer}
          name="White balance"
          value={p.white === 'Auto' ? 'Auto' : whiteName(p.white).split(' · ')[1]}
          on={p.white !== 'Auto'}
          motion="wiggle"
          onPress={() => p.onWhite(nextOf(WHITE_VALUES, p.white))}
        />
        <QuickTile icon={Grid3x3} name="Grid" value={s.gridStyle} on={s.gridStyle !== 'Off'} onPress={() => s.set('gridStyle', nextOf(GRID_STYLES, s.gridStyle))} />
        {p.ratioKey !== null && (
          <QuickTile icon={Crop} name="Ratio" value={p.ratioKey} onPress={() => p.onRatio(nextOf(RATIOS.map((r) => r.key), p.ratioKey!))} />
        )}
        {p.resolution !== null && (
          <QuickTile
            icon={ImageIcon}
            name="Resolution"
            value={p.resolution}
            onPress={() => p.resolutionOptions.length > 0 && p.onResolution(nextOf(p.resolutionOptions, p.resolution!))}
          />
        )}
        {p.isPhoto && <QuickTile icon={Sun} name="HDR" value={onOff(s.mergeHdr)} on={s.mergeHdr} motion="spin" onPress={() => flip('mergeHdr')} />}
        <QuickTile icon={Sparkles} name="Filters" value={p.filterName} on={p.filterOn} motion="zap" onPress={away(p.onFilters)} />
        {p.beautyOn !== null && <QuickTile icon={Smile} name="Beauty" value={onOff(p.beautyOn)} on={p.beautyOn} motion="nod" onPress={away(p.onBeauty)} />}
        {p.onShots && <QuickTile icon={Clapperboard} name="Shoot List" value={p.shotOn ? 'Shot picked' : 'OneClick'} on={p.shotOn} motion="nod" onPress={away(p.onShots)} />}
        {p.liveLook && (
          <>
            <QuickTile
              icon={ScrollText}
              name="Teleprompter"
              value={onOff(s.prompterOn)}
              on={s.prompterOn}
              motion="nod"
              onPress={() => {
                flip('prompterOn');
                // Turning it on with no script: open the script editor first.
                if (!s.prompterOn && !s.prompterScript.trim()) away(p.onScript)();
              }}
            />
            <QuickTile icon={Rows3} name="Zebra" value={onOff(s.zebra)} on={s.zebra} motion="wiggle" onPress={() => flip('zebra')} />
            <QuickTile icon={FocusIcon} name="Peaking" value={onOff(s.peaking)} on={s.peaking} motion="nod" onPress={() => flip('peaking')} />
            <QuickTile icon={BarChart3} name="Histogram" value={onOff(s.histogram)} on={s.histogram} motion="nod" onPress={() => flip('histogram')} />
          </>
        )}
        <QuickTile icon={s.shutterSound ? Volume2 : VolumeX} name="Sound" value={onOff(s.shutterSound)} on={s.shutterSound} onPress={() => flip('shutterSound')} />
        {!p.isVideo && <QuickTile icon={Hand} name="Tap to Shoot" value={onOff(s.tapToShoot)} on={s.tapToShoot} motion="nod" onPress={() => flip('tapToShoot')} />}
        <QuickTile icon={Stamp} name="Watermark" value={onOff(s.watermark)} on={s.watermark} motion="nod" onPress={() => flip('watermark')} />
        <QuickTile icon={Vibrate} name="Vibration" value={onOff(s.haptics)} on={s.haptics} motion="wiggle" onPress={() => flip('haptics')} />
        <QuickTile icon={Settings} name="All Settings" motion="spin" onPress={away(p.onAllSettings)} />
      </View>
    </Sheet>
  );
}
