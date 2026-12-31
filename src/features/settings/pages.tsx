import {
  Bluetooth,
  Camera,
  Crop,
  Grid3x3,
  Image as ImageIcon,
  Headphones,
  Search,
  type LucideIcon,
  Mic,
  Settings as SettingsIcon,
  Smile,
  Sparkles,
  Sun,
  Timer,
  Volume2,
  Smartphone,
  Usb,
  WandSparkles,
  Zap,
} from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import { SEED_COLORS } from '../../theme/createTheme';
import { GRID_LINES } from '../camera/constants';
import { FILTERS } from '../camera/data/filters';
import { ALL_MODES } from '../camera/data/modes';
import { matchPhotoSize } from '../camera/data/photoSizes';
import { usePhotoSizes } from './CameraSession';
import type { ThemeMode } from '../theme/ThemeScreen';
import {
  CAMERA_LAYOUTS,
  FOCUS_COLORS,
  FOCUS_SHAPES,
  focusHex,
  GRID_STYLES,
  MIC_VOLUME,
  PEAK_COLORS,
  PHOTO_FORMATS,
  PROMPTER_SIZES,
  PHOTO_QUALITIES,
  placeTopButton,
  RATIO_NAMES,
  SLIDER_STYLES,
  STABILIZATION,
  START_MODES,
  STOP_AFTER,
  VOLUME_ACTIONS,
  TIMER_OPTIONS,
  TOP_BUTTONS,
  TOP_SLOTS,
  useCameraSettings,
  VIDEO_FORMATS,
  VIDEO_QUALITY,
  phoneVideoRates,
  phoneVideoSizes,
} from './CameraSettings';
import { phone } from './phone';
import { modeWorks } from './phoneFit';
import { AUTO_MIC, micInfo, phoneVideo, useMicrophones } from './useMicrophones';
import { MicPreview } from './components/MicLevels';
import { REMOTE_MIC, RemoteMicSection, useRemoteMic } from './components/RemoteMicSection';
import type { Choice } from './components/ChoicePage';
import { CornerControls, DualCornerSlider } from './components/CornerControls';
import { DUAL_LAYOUTS, DUAL_SHAPES } from '../dual/dualLayout';
import { DualPreview } from '../dual/DualPreview';
import { LayoutPreview } from './components/LayoutPreview';
import {
  BigText,
  FocusPreview,
  GridPreview,
  IconPreview,
  QualityPreview,
  RatioPreview,
  Scene,
  ShakePreview,
  SizePreview,
  SliderPreview,
  Swatch,
  ThemePreview,
  TimerPreview,
} from './components/Previews';
import { ACCENT } from './components/SettingRows';
import { WATERMARK_INFO, WATERMARK_STYLES, WatermarkPreview, WatermarkTextField } from './components/WatermarkPreview';

export type PageKey =
  | 'top0'
  | 'top1'
  | 'top2'
  | 'top3'
  | 'cameraLayout'
  | 'photoResolution'
  | 'photoQuality'
  | 'videoResolution'
  | 'photoFormat'
  | 'volumeButtons'
  | 'videoFps'
  | 'streamQuality'
  | 'streamFps'
  | 'videoQuality'
  | 'videoBitrate'
  | 'prompterSize'
  | 'peakColor'
  | 'videoFormat'
  | 'stabilization'
  | 'microphone'
  | 'micVolume'
  | 'stopAfter'
  | 'gridStyle'
  | 'sliderStyle'
  | 'defaultTimer'
  | 'focusShape'
  | 'dualLayout'
  | 'dualFrontShape'
  | 'dualBackShape'
  | 'focusColor'
  | 'startMode'
  | 'defaultFilter'
  | 'photoRatio'
  | 'videoRatio'
  | 'appTheme'
  | 'themeColor'
  | 'watermarkStyle';

export type SettingPage = {
  title: string;
  description?: string;
  header?: ReactNode;
  footer?: ReactNode;
  choices: Choice[];
  value: string;
  /** Text for the row in the settings list. */
  valueLabel: string;
  onPick: (value: string) => void;
  columns?: 2 | 3;
};

/** The icon each top-row button shows in the camera. */
export const TOP_BUTTON_ICONS: Record<string, LucideIcon> = {
  Flash: Zap,
  HDR: Sun,
  Resolution: ImageIcon,
  Ratio: Crop,
  Timer,
  Filters: Sparkles,
  Beauty: Smile,
  Grid: Grid3x3,
  Settings: SettingsIcon,
};

const RATIO_SHAPES: Record<string, number> = { '4:3': 3 / 4, '16:9': 9 / 16, '1:1': 1, Full: 9 / 20 };
const QUALITY_INFO: Record<string, [number, string]> = {
  High: [16, 'Sharpest, biggest files'],
  Standard: [10, 'Smaller files'],
  Low: [6, 'Smallest files'],
};
const VIDEO_QUALITY_INFO: Record<string, [number, string]> = {
  High: [16, 'Sharpest, biggest files'],
  Standard: [10, "The phone maker's own setting"],
  'Space Saver': [6, 'About half the size'],
};
const FPS_INFO: Record<number, string> = { 30: 'Smooth, the usual choice', 25: 'As European TV', 24: 'Film look', 20: 'Brighter in the dark' };
const MIC_ICONS: Record<string, LucideIcon> = { auto: WandSparkles, phone: Mic, wired: Headphones, usb: Usb, bluetooth: Bluetooth, remote: Smartphone };
const PHOTO_FORMAT_INFO: Record<string, string> = { JPEG: 'Opens everywhere', HEIC: 'Smaller files; some older apps cannot open it' };
const VOLUME_BUTTON_INFO: Record<string, [LucideIcon, string]> = {
  Shutter: [Camera, 'Take a photo, start or stop a video'],
  Zoom: [Search, 'Up zooms in, down zooms out'],
  'Normal Volume': [Volume2, 'They change the volume, as usual'],
};
const VOLUME_INFO: Record<string, string> = { Low: 'For concerts and loud places', Normal: 'As the microphone hears it', High: 'For quiet voices' };
const FORMAT_INFO: Record<string, string> = {
  'H.265': 'Better picture for the same size',
  'H.264': 'Opens on every old computer and app',
};
const SHAKE: Record<string, [number, string]> = {
  Off: [9, 'Every shake shows'],
  Standard: [3, 'For standing. Crops a little'],
  Cinematic: [1, 'For walking. Crops more'],
};
const MODE_LABELS: Record<ThemeMode, string> = { system: 'System', light: 'Light', dark: 'Dark' };

export type ThemeProps = {
  themeMode: ThemeMode;
  onThemeModeChange: (m: ThemeMode) => void;
  seed: string;
  onSeedChange: (hex: string) => void;
};

/** The top row as the camera shows it, with one place picked out. */
function TopRowPreview({ buttons, slot }: { buttons: string[]; slot: number }) {
  const button = (i: number) => {
    const Icon = TOP_BUTTON_ICONS[buttons[i]] ?? SettingsIcon;
    const on = i === slot;
    return (
      <View style={[styles.topButton, on && styles.topButtonOn]}>
        <AnimatedIcon icon={Icon} size={16} color={on ? '#000' : '#FFF'} motion="pop" trigger={buttons[i]} />
      </View>
    );
  };
  return (
    <View style={styles.topRow}>
      <View style={styles.topSide}>
        {button(0)}
        {button(1)}
      </View>
      <Text style={styles.topArrow}>⌃</Text>
      <View style={styles.topSide}>
        {button(2)}
        {button(3)}
      </View>
    </View>
  );
}

/** Every setting that opens its own page, with its choices drawn as pictures. */
export function useSettingPages({ themeMode, onThemeModeChange, seed, onSeedChange }: ThemeProps): Record<PageKey, SettingPage> {
  const s = useCameraSettings();
  const { photoSizes } = usePhotoSizes();
  const focusColor = focusHex(s.focusColor);
  const biggest = Math.max(1, ...photoSizes.map((p) => parseInt(p.label, 10) || 0));
  const photoSize = matchPhotoSize(photoSizes, s.photoResolution);

  const topPage = (i: number): SettingPage => ({
    title: TOP_SLOTS[i],
    description: 'Pick what this place in the camera top row shows. A button already used elsewhere swaps places.',
    header: <TopRowPreview buttons={s.topButtons} slot={i} />,
    choices: TOP_BUTTONS.map((b) => ({ value: b, label: b, preview: <IconPreview icon={TOP_BUTTON_ICONS[b]} filled={b === s.topButtons[i]} /> })),
    value: s.topButtons[i],
    valueLabel: s.topButtons[i],
    onPick: (v) => s.set('topButtons', placeTopButton(s.topButtons, i, v)),
    columns: 3,
  });

  const connected = useMicrophones();
  // The chosen one stays in the list when it is unplugged, so it is clear what is chosen.
  const mics = [...new Set([AUTO_MIC, ...connected, s.microphone])];
  const isGone = (key: string) => key !== AUTO_MIC && !connected.includes(key);
  const remote = useRemoteMic();
  /** The other phone is named after itself once it is connected. */
  const micLabel = (key: string) => {
    const info = micInfo(key);
    const name = remote.device && remote.device !== 'Other phone' ? remote.device : remote.remembered;
    return key === REMOTE_MIC && name ? { ...info, label: name } : info;
  };

  /** Rough size of one minute, such as "190 MB a minute". Empty when the phone does not say. */
  const perMinute = (quality: string) => {
    const side = s.videoResolution === '4K' ? '2160' : s.videoResolution.replace('p', '');
    const rate = phoneVideo().rates[side];
    return rate ? `, about ${Math.round((rate * VIDEO_QUALITY[quality] * 60) / 8 / 10_000_000) * 10} MB a minute` : '';
  };

  const ratioPage = (key: 'photoRatio' | 'videoRatio', title: string, description: string): SettingPage => ({
    title,
    description,
    choices: RATIO_NAMES.map((r) => ({
      value: r,
      label: r,
      hint: r === 'Full' ? 'Whole screen' : r === '1:1' ? 'Square' : undefined,
      preview: <RatioPreview ratio={RATIO_SHAPES[r]} label={r} />,
    })),
    value: s[key],
    valueLabel: s[key],
    onPick: (v) => s.set(key, v),
  });

  return {
    top0: topPage(0),
    top1: topPage(1),
    top2: topPage(2),
    top3: topPage(3),
    cameraLayout: {
      title: 'Camera Layout',
      description:
        'Where the camera picture sits on the screen. Full View starts it at the very top of the screen, so 16:9 reaches down to the controls. In both, drag the bottom edge of the picture to change the ratio.',
      choices: CAMERA_LAYOUTS.map((l) => ({
        value: l,
        label: l,
        hint: l === 'Full View' ? 'Starts at the top of the screen' : 'Centred, black above and below',
        preview: <LayoutPreview full={l === 'Full View'} corners={s.previewCorners} />,
      })),
      footer: <CornerControls />,
      value: s.cameraLayout,
      valueLabel: s.cameraLayout,
      onPick: (v) => s.set('cameraLayout', v),
    },
    photoResolution: {
      title: 'Photo Resolution',
      description: 'More megapixels keep more detail for cropping, but make bigger files. In the dark, with HDR, the torch or a focus lock, or zoomed past 2×, the full size is saved at the normal size, which looks better or keeps your settings. Only sizes this phone supports are shown.',
      choices: photoSizes.map((p) => ({
        value: p.label,
        label: p.label,
        hint: p.size.replace('x', ' × '),
        preview: <SizePreview label={p.label} share={(parseInt(p.label, 10) || 0) / biggest} />,
      })),
      value: photoSize?.label ?? s.photoResolution,
      valueLabel: photoSize?.label ?? s.photoResolution,
      onPick: (v) => s.set('photoResolution', v),
    },
    photoQuality: {
      title: 'Photo Quality',
      description: 'How much the photo is squeezed when saved. Lower quality saves space but loses fine detail.',
      choices: PHOTO_QUALITIES.map((q) => ({ value: q, label: q, hint: QUALITY_INFO[q][1], preview: <QualityPreview blocks={QUALITY_INFO[q][0]} /> })),
      value: s.photoQuality,
      valueLabel: s.photoQuality,
      onPick: (v) => s.set('photoQuality', v),
    },
    videoResolution: {
      title: 'Video Resolution',
      description: 'Bigger videos look sharper on large screens and take more space.',
      choices: phoneVideoSizes().map((v) => ({ value: v, label: v, preview: <BigText text={v} color={v === '4K' ? ACCENT : '#FFF'} /> })),
      value: s.videoResolution,
      valueLabel: s.videoResolution,
      onPick: (v) => s.set('videoResolution', v),
    },
    photoFormat: {
      title: 'Photo Format',
      description: 'How photos are saved in your gallery. The filter and the ratio are added first, so both formats look the same.',
      choices: PHOTO_FORMATS.filter((f) => f !== 'HEIC' || phone().heic).map((f) => ({ value: f, label: f, hint: PHOTO_FORMAT_INFO[f], preview: <BigText text={f} color={f === s.photoFormat ? ACCENT : '#FFF'} /> })),
      value: s.photoFormat,
      valueLabel: s.photoFormat,
      onPick: (v) => s.set('photoFormat', v),
    },
    volumeButtons: {
      title: 'Volume Buttons',
      description: 'What the volume buttons on the side of the phone do while the camera is open.',
      choices: VOLUME_ACTIONS.map((v) => ({ value: v, label: v, hint: VOLUME_BUTTON_INFO[v][1], preview: <IconPreview icon={VOLUME_BUTTON_INFO[v][0]} filled={v === s.volumeButtons} /> })),
      value: s.volumeButtons,
      valueLabel: s.volumeButtons,
      onPick: (v) => s.set('volumeButtons', v),
    },
    videoFps: {
      title: 'Frame Rate',
      description: "How many pictures are taken each second. Only speeds this phone's camera supports are shown. Used in Video, Vlog, Video Portrait and Image Background.",
      choices: phoneVideo().fps.map((f) => ({ value: `${f}`, label: `${f} fps`, hint: FPS_INFO[f], preview: <BigText text={`${f}`} small="FPS" /> })),
      value: `${s.videoFps}`,
      valueLabel: `${s.videoFps} fps`,
      onPick: (v) => s.set('videoFps', Number(v)),
    },
    streamQuality: {
      title: 'Stream Quality',
      description: 'How sharp the picture on the laptop is. 1080p needs good Wi-Fi. Changes at once, without dropping OBS.',
      choices: [
        { value: '720p', label: '720p', hint: 'Smooth on most Wi-Fi', preview: <BigText text="720" small="HD" /> },
        { value: '1080p', label: '1080p', hint: 'Sharper; needs strong Wi-Fi', preview: <BigText text="1080" small="FULL HD" /> },
      ],
      value: s.streamQuality,
      valueLabel: s.streamQuality,
      onPick: (v) => s.set('streamQuality', v),
    },
    streamFps: {
      title: 'Stream Frame Rate',
      description: "Pictures sent each second. 60 only where this phone's camera can do it.",
      choices: [30, ...(phoneVideo().fps.includes(60) ? [60] : [])].map((f) => ({ value: `${f}`, label: `${f} fps`, preview: <BigText text={`${f}`} small="FPS" /> })),
      value: `${s.streamFps}`,
      valueLabel: `${s.streamFps} fps`,
      onPick: (v) => s.set('streamFps', Number(v)),
    },
    microphone: {
      title: 'Microphone',
      description:
        "Which microphone records the sound. The list changes when you plug one in or remove it. If the chosen one is not connected, the phone's own is used. Slow Motion and Dual Video always let the phone decide.",
      choices: mics.map((key) => {
        const { kind, label, hint } = micLabel(key);
        const gone = key === REMOTE_MIC ? remote.state !== 'connected' : isGone(key);
        // A remembered phone that dropped: the phone's own microphone records until it is back.
        const away = key === REMOTE_MIC && gone && !!remote.remembered && remote.state !== 'off';
        return {
          value: key,
          label,
          hint: away ? 'Reconnecting… Phone mic used meanwhile' : gone ? 'Not connected' : hint,
          preview: (
            <MicPreview source={key.startsWith(REMOTE_MIC) ? REMOTE_MIC : key} active={!gone}>
              <IconPreview icon={MIC_ICONS[kind] ?? Mic} filled={key === s.microphone} />
            </MicPreview>
          ),
        };
      }),
      value: s.microphone,
      valueLabel: micLabel(s.microphone).label,
      onPick: (v) => s.set('microphone', v),
      footer: <RemoteMicSection chosen={s.microphone === REMOTE_MIC} onUse={() => s.set('microphone', REMOTE_MIC)} />,
    },
    micVolume: {
      title: 'Mic Volume',
      description: 'How loud the sound is in the video. Very loud moments are turned down by themselves, so they do not crackle.',
      choices: Object.keys(MIC_VOLUME).map((v) => ({ value: v, label: v, hint: VOLUME_INFO[v], preview: <QualityPreview blocks={v === 'Low' ? 6 : v === 'High' ? 16 : 10} /> })),
      value: s.micVolume,
      valueLabel: s.micVolume,
      onPick: (v) => s.set('micVolume', v),
    },
    stopAfter: {
      title: 'Stop Recording After',
      description: 'The video ends and is saved by itself. Time spent paused does not count. Used in Video, Vlog, Video Portrait and Image Background.',
      choices: Object.keys(STOP_AFTER).map((v) => ({ value: v, label: v, preview: <BigText text={v} color={v === s.stopAfter ? ACCENT : '#FFF'} /> })),
      value: s.stopAfter,
      valueLabel: s.stopAfter,
      onPick: (v) => s.set('stopAfter', v),
      columns: 3,
    },
    videoQuality: {
      title: 'Video Quality',
      description: 'How much detail is kept when a video is saved. Used in Video, Vlog, Video Portrait and Image Background.',
      choices: Object.keys(VIDEO_QUALITY).map((q) => ({ value: q, label: q, hint: VIDEO_QUALITY_INFO[q][1] + perMinute(q), preview: <QualityPreview blocks={VIDEO_QUALITY_INFO[q][0]} /> })),
      value: s.videoQuality,
      valueLabel: s.videoQuality,
      onPick: (v) => s.set('videoQuality', v),
    },
    videoBitrate: {
      title: 'Bitrate',
      description: 'A fixed amount of data per second of video. Auto uses Video Quality. Higher keeps more detail in fast motion but makes bigger files. If the phone cannot record this much, it uses its most.',
      choices: phoneVideoRates().map((b) => ({
        value: b,
        label: b === 'Auto' ? 'Auto' : `${b} Mbps`,
        hint: b === 'Auto' ? 'From Video Quality' : `About ${Math.round((Number(b) * 60) / 8)} MB a minute`,
        preview: <BigText text={b === 'Auto' ? 'A' : b} small={b === 'Auto' ? 'AUTO' : 'MBPS'} color={b === s.videoBitrate ? ACCENT : '#FFF'} />,
      })),
      value: s.videoBitrate,
      valueLabel: s.videoBitrate === 'Auto' ? 'Auto' : `${s.videoBitrate} Mbps`,
      onPick: (v) => s.set('videoBitrate', v),
      columns: 3,
    },
    prompterSize: {
      title: 'Script Text Size',
      choices: Object.keys(PROMPTER_SIZES).map((k) => ({ value: k, label: k, preview: <BigText text="Aa" color={k === s.prompterSize ? ACCENT : '#FFF'} /> })),
      value: s.prompterSize,
      valueLabel: s.prompterSize,
      onPick: (v) => s.set('prompterSize', v),
      columns: 3,
    },
    peakColor: {
      title: 'Peaking Colour',
      description: 'The colour sharp edges get when Focus Peaking is on.',
      choices: PEAK_COLORS.map((c) => ({ value: c.name, label: c.name, preview: <BigText text="●" color={c.hex} /> })),
      value: s.peakColor,
      valueLabel: s.peakColor,
      onPick: (v) => s.set('peakColor', v),
      columns: 3,
    },
    videoFormat: {
      title: 'File Format',
      description: 'How videos are packed. Used in Video, Vlog, Video Portrait and Image Background. If the phone cannot make the chosen one, it uses the other.',
      choices: VIDEO_FORMATS.filter((f) => f !== 'H.265' || phone().hevc).map((f) => ({ value: f, label: f, hint: FORMAT_INFO[f], preview: <BigText text={f} color={f === s.videoFormat ? ACCENT : '#FFF'} /> })),
      value: s.videoFormat,
      valueLabel: s.videoFormat,
      onPick: (v) => s.set('videoFormat', v),
    },
    stabilization: {
      title: 'Stabilization',
      description: 'Smooths out hand shake in Video, Vlog, Video Portrait and Image Background. It cuts the edges to make room, which makes 4K videos a little softer. It cannot remove blur in dim light. The dots show the path a shaky hand leaves.',
      choices: STABILIZATION.map((v) => ({ value: v, label: v, hint: SHAKE[v][1], preview: <ShakePreview amount={SHAKE[v][0]} /> })),
      value: s.stabilization,
      valueLabel: s.stabilization,
      onPick: (v) => s.set('stabilization', v),
    },
    gridStyle: {
      title: 'Grid',
      description: 'Lines over the camera picture to help line up the shot. They are not saved in the photo.',
      choices: GRID_STYLES.map((g) => ({
        value: g,
        label: g,
        hint: g === 'Golden' ? 'Golden ratio lines' : undefined,
        preview: <GridPreview lines={GRID_LINES[g] ?? []} />,
      })),
      value: s.gridStyle,
      valueLabel: s.gridStyle,
      onPick: (v) => s.set('gridStyle', v),
    },
    sliderStyle: {
      title: 'Slider Style',
      description: 'How every slider and ruler looks: zoom, Pro (ISO, shutter, EV), white balance, filter strength, beauty, adjust, blur and corners.',
      choices: SLIDER_STYLES.map((v) => ({
        value: v,
        label: v,
        hint: v === 'Curve' ? 'A dial ruler bent into an arc' : 'A straight ruler',
        preview: <SliderPreview curve={v === 'Curve'} />,
      })),
      value: s.sliderStyle,
      valueLabel: s.sliderStyle,
      onPick: (v) => s.set('sliderStyle', v),
    },
    defaultTimer: {
      title: 'Default Timer',
      description: 'Wait this long after the shutter is pressed before the photo is taken.',
      choices: TIMER_OPTIONS.map((t) => ({ value: t, label: t, preview: <TimerPreview seconds={parseInt(t, 10) || 0} /> })),
      value: s.defaultTimer,
      valueLabel: s.defaultTimer,
      onPick: (v) => s.set('defaultTimer', v),
    },
    focusShape: {
      title: 'Focus Mark Shape',
      description: 'What shows where you tap the screen to focus. Press and hold to lock focus.',
      choices: FOCUS_SHAPES.map((f) => ({ value: f, label: f, preview: <FocusPreview shape={f} color={focusColor} /> })),
      value: s.focusShape,
      valueLabel: s.focusShape,
      onPick: (v) => s.set('focusShape', v),
    },
    dualLayout: {
      title: 'Dual Video Layout',
      description: 'Where the two cameras go when Dual Video opens. You can change it on the camera screen too.',
      choices: DUAL_LAYOUTS.map((l) => ({ value: l, label: l, preview: <DualPreview choice={{ ...{ layout: s.dualLayout, swap: false, frontShape: s.dualFrontShape, backShape: s.dualBackShape, corners: s.dualCorners }, layout: l }} /> })),
      value: s.dualLayout,
      valueLabel: s.dualLayout,
      onPick: (v) => s.set('dualLayout', v),
    },
    dualFrontShape: {
      title: 'Front Camera Shape',
      description: 'The shape of the front camera in Dual Video when it is the small one or a half.',
      choices: DUAL_SHAPES.map((v) => ({ value: v, label: v, preview: <DualPreview choice={{ ...{ layout: s.dualLayout, swap: false, frontShape: s.dualFrontShape, backShape: s.dualBackShape, corners: s.dualCorners }, layout: 'Back Small', frontShape: v }} /> })),
      value: s.dualFrontShape,
      valueLabel: s.dualFrontShape,
      onPick: (v) => s.set('dualFrontShape', v),
      footer: <DualCornerSlider />,
    },
    dualBackShape: {
      title: 'Back Camera Shape',
      description: 'The shape of the back camera in Dual Video when it is the small one or a half.',
      choices: DUAL_SHAPES.map((v) => ({ value: v, label: v, preview: <DualPreview choice={{ ...{ layout: s.dualLayout, swap: false, frontShape: s.dualFrontShape, backShape: s.dualBackShape, corners: s.dualCorners }, layout: 'Front Small', backShape: v, swap: true }} /> })),
      value: s.dualBackShape,
      valueLabel: s.dualBackShape,
      onPick: (v) => s.set('dualBackShape', v),
      footer: <DualCornerSlider />,
    },
    focusColor: {
      title: 'Focus Mark Colour',
      description: 'The colour of the focus mark, the brightness sun and the lock label.',
      choices: FOCUS_COLORS.map((c) => ({ value: c.name, label: c.name, preview: <FocusPreview shape={s.focusShape} color={c.hex} /> })),
      value: s.focusColor,
      valueLabel: s.focusColor,
      onPick: (v) => s.set('focusColor', v),
      columns: 3,
    },
    startMode: {
      title: 'Default Mode',
      description: 'The mode the camera opens in. Used when Remember Last Mode is off.',
      choices: START_MODES.filter((m) => modeWorks(m, phone())).map((m) => {
        const mode = ALL_MODES.find((x) => x.name === m);
        return { value: m, label: m, preview: mode ? <IconPreview icon={mode.icon} filled={m === s.startMode} /> : <BigText text={m[0]} /> };
      }),
      value: s.startMode,
      valueLabel: s.startMode,
      onPick: (v) => s.set('startMode', v),
      columns: 3,
    },
    watermarkStyle: {
      title: 'Watermark',
      description: 'Added only to the saved photo or video, at the bottom left. It does not show on the camera screen.',
      choices: WATERMARK_STYLES.map((w) => ({ value: w, label: w, hint: WATERMARK_INFO[w], preview: <WatermarkPreview kind={w} text={s.watermarkText} /> })),
      footer: <WatermarkTextField />,
      value: s.watermarkStyle,
      valueLabel: s.watermarkStyle,
      onPick: (v) => s.set('watermarkStyle', v),
    },
    defaultFilter: {
      title: 'Default Filter',
      description: 'The look the camera starts with. You can still change it in the camera.',
      choices: FILTERS.map((f) => ({ value: f.name, label: f.name, preview: <Scene matrix={f.matrix} /> })),
      value: s.defaultFilter,
      valueLabel: s.defaultFilter,
      onPick: (v) => s.set('defaultFilter', v),
      columns: 3,
    },
    photoRatio: ratioPage('photoRatio', 'Photo Aspect Ratio', 'The shape of photos when the camera opens. Full fills the screen and is saved as 16:9.'),
    videoRatio: ratioPage('videoRatio', 'Video Aspect Ratio', 'The shape of videos when the camera opens. They are saved the way the screen shows them; Slow Motion, Time Lapse and Dual Video always as 16:9.'),
    appTheme: {
      title: 'App Theme',
      description: 'Light or dark screens outside the camera. System follows the phone.',
      choices: (Object.keys(MODE_LABELS) as ThemeMode[]).map((m) => ({ value: m, label: MODE_LABELS[m], preview: <ThemePreview mode={m} tint={seed} /> })),
      value: themeMode,
      valueLabel: MODE_LABELS[themeMode],
      onPick: (v) => onThemeModeChange(v as ThemeMode),
      columns: 3,
    },
    themeColor: {
      title: 'Theme Colour',
      description: 'The main colour of buttons and highlights outside the camera.',
      choices: SEED_COLORS.map((c) => ({ value: c.hex, label: c.name, preview: <Swatch color={c.hex} /> })),
      value: seed,
      valueLabel: SEED_COLORS.find((c) => c.hex === seed)?.name ?? 'Blue',
      onPick: onSeedChange,
    },
  };
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#1C1C1E',
  },
  topSide: { flexDirection: 'row', gap: 10 },
  topButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  topButtonOn: { backgroundColor: ACCENT },
  topArrow: { color: '#FFF', fontSize: 18, marginTop: 6 },
});
