import { CameraView, type CameraRatio, type CameraType, type FlashMode } from 'expo-camera';
import { Asset } from 'expo-media-library';
import {
  CameraOff,
  ChevronUp,
  Clapperboard,
  Copy,
  ExternalLink,
  Grid3x3,
  Menu,
  MonitorSmartphone,
  Settings,
  Share2,
  Smile,
  WandSparkles,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  SwitchCamera,
  Timer,
  X,
  Zap,
  ZapOff,
} from 'lucide-react-native';
import { Histogram, pushHistogram } from './components/Histogram';
import { ScriptSheet } from '../teleprompter/ScriptSheet';
import { connectComputer, sendShot } from '../studio/computer';
import { computerName, isComputerCode } from '../studio/model/handoff';
import { TeleprompterOverlay } from '../teleprompter/TeleprompterOverlay';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Keyboard,
  Linking,
  PanResponder,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  Vibration,
} from 'react-native';
import { Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  applyToPhoto,
  applyToVideo,
  copyText,
  copyPlace,
  cropPhoto,
  cancelJoin,
  developDocument,
  developPortrait,
  LookView,
  fxPhoto,
  lutPhoto,
  type LookViewRef,
  maxZoom,
  nativePhotoSizes,
  slowDown,
  makeupPhoto,
  shapePhoto,
  smoothPhoto,
  type StudioEvent,
  type StudioRef,
  StudioView,
  stampPhoto,
  stampVideo,
  tagPlace,
  toHeic,
  galleryOfPhone,
  gallerySwap,
  improvePhoto,
  muteMic,
  setVibration,
} from '../../../modules/camera-looks/index';
import { screenLight } from '../../../modules/camera-looks/index';
import { RingLight, useRingColour } from './components/RingLight';
import { MicMeter } from './components/MicMeter';
import { RecTimer } from './components/RecTimer';
import { AnimatedIcon, type IconMotion } from '../../components/AnimatedIcon';
import { AiBeautyPanel } from './components/AiBeautyPanel';
import { BeautyPanel, BeautySlider } from './components/BeautyPanel';
import { CompareLine } from './components/CompareLine';
import { FilterPanel } from './components/FilterPanel';
import { stepper } from './tick';
import { LevelLine } from './components/LevelLine';
import { usePlace } from './usePlace';
import { useVolumeKeys } from './useVolumeKeys';
import { StepRuler } from './components/StepRuler';
import { FocusRing, LockTag, WHITE_VALUES, WhiteBalanceBar, whiteName } from './components/FocusRing';
import { showToast, ToastHost } from '../../components/Toast';
import { clampZoom, MAX_ZOOM, ZoomControl } from './components/ZoomControl';
import { ModeEditor } from './components/ModeEditor';
import { PickSheets } from './components/PickSheets';
import { QuickSheet } from './components/QuickSheet';
import { nameOf, type PickedShot, ShotBanner, ShotDone, ShotSheet } from './components/ShotSheet';
import { ShutterRow } from './components/ShutterRow';
import { createZoomStore } from './components/zoomStore';
import { holdOriginals, keepOriginal } from '../stream/originals';
import { reportCamera, reportRecords, setCameraHandler, startToComputer, type StreamCommand, tellRecording, useObs, useOnAir } from '../stream/streamControl';
import { StreamLock } from '../stream/StreamLock';
import { StreamLive } from '../stream/StreamLive';
import { CurvedCorners } from './components/CurvedTop';
import type { PermissionItem, PermissionKey } from '../permissions/useAppPermissions';
import { focusHex, GRID_STYLES, MIC_VOLUME, peakHex, STOP_AFTER, phoneVideoSizes, useCameraSettings, VIDEO_QUALITY } from '../settings/CameraSettings';
import { phone } from '../settings/phone';
import { modeWorks, proKeys, sideOf, wideOf } from '../settings/phoneFit';
import { makeupList, useMakeup } from './data/makeup';
import { BEAUTY_CONTROLS, beautyMatrix, type BeautyKey, isBeautyOn, shapeAmounts, useBeauty } from './data/beauty';
import { type Adjust, adjustMatrix, combine, FILTER_NAMES, NO_ADJUST } from './data/filters';
import { AI_BEAUTY, cleanModes, findMode } from './data/modes';
import { EFFECT_NAMES, needsShader } from './data/effects';
import { useLuts } from './data/useLuts';
import { usePhotoSizes, useShots } from '../settings/CameraSession';
import { BackdropBar } from '../imageBackground/BackdropBar';
import { BoxOverlay } from '../imageBackground/BoxOverlay';
import { DualBar } from '../dual/DualBar';
import { type DualChoice, placeDual } from '../dual/dualLayout';
import { type Place, useBackdrop } from '../imageBackground/useBackdrop';
import { useVlog } from '../vlog/useVlog';
import { FolderChip, VlogLibrary } from '../vlog/VlogLibrary';
import { matchPhotoSize, photoSizesFor } from './data/photoSizes';
import { ACCENT, BUTTON_BG, CONTROLS_HEIGHT, EDGE_GRAB, FRAME_HEIGHT, GRID_LINES, HEIC_QUALITY, MODE_WIDTH, MORE, PRO, PRO_KEYS, PRO_NAMES, QUALITY, EDGE_SNAP, type FlashChoice, flashOptions, RATIO_ORDER, SHAPES, SIDE_ON, SPEEDS, textShadow, TOP_BAR_HEIGHT } from './constants';
import { coverRect, messageOf, nextOf, previewFrame, shutterSeconds } from './utils';
import { styles } from './CameraScreen.styles';
import { Chip, CodeButton, QuickTile, RoundIcon, SideButton, spring } from './components/CameraButtons';

// Kept while the app is open, so visiting Settings or the gallery does not switch the light off for good.
let lastFlash: FlashChoice = __DEV__ ? 'off' : 'auto'; // off in development builds, so testing never fires the light
// Kept while the app is open, so visiting the gallery does not drop the filter in use.
let lastFilter: string | null = null;
const LOOK_NAMES = [...FILTER_NAMES, ...EFFECT_NAMES];
/** The last photo before its filter, shown in the filter panel so looks are not applied twice. */
let lastUnfiltered: string | null = null;

type SheetName = 'flash' | 'timer' | 'ratio' | 'resolution' | 'quick' | null;

type Props = {
  permissions: Record<PermissionKey, PermissionItem>;
  onOpenPermissions: () => void;
  /** A recording begins or ends. */
  onRecording: (on: boolean) => void;
  onOpenSettings: () => void;
  onOpenGallery: () => void;
  /** `folder` is the vlog folder to edit. */
  onOpenStudio: (folder?: string) => void;
};

export function CameraScreen({ permissions, onOpenPermissions, onRecording, onOpenSettings, onOpenGallery, onOpenStudio }: Props) {
  const insets = useSafeAreaInsets();
  const { width, height: windowHeight } = useWindowDimensions();
  // Real height of this page: the window height can leave out the system bars.
  const [height, setHeight] = useState(windowHeight);
  const camera = useRef<CameraView>(null);
  const settings = useCameraSettings();
  const { shots, addShot } = useShots();

  // A tablet can have only a front camera. Then the camera starts there.
  const [facing, setFacing] = useState<CameraType>(() => (!phone().back && phone().front ? 'front' : 'back'));
  const [flashPick, setFlash] = useState<FlashChoice>(lastFlash);
  lastFlash = flashPick;
  // The choice stays for the camera that has the light. A camera without it uses none.
  const flash: FlashChoice = flashOptions(facing === 'front').some((o) => o.mode === flashPick) ? flashPick : 'off';
  // Photos and videos each keep their own ratio.
  const [ratios, setRatios] = useState({ photo: '4:3', video: '16:9' });
  const [timer, setTimer] = useState(0);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const zoomOpenRef = useRef(zoomOpen);
  zoomOpenRef.current = zoomOpen;
  const lens = useRef<LookViewRef>(null);
  // A tap glides over about a second; a finger is followed closely, with just the shaking smoothed out.
  const [zoom] = useState(() =>
    createZoomStore((level, byFinger) => {
      lens.current?.zoomTo(level, byFinger ? 0.12 : 0.45).catch(() => {}); // the camera page may just have closed
    }),
  );
  // The chosen mode by name, so it stays the same when the user reorders the row. MORE is the page of all modes.
  const [picked, setPicked] = useState('Photo');
  const countTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [modesOpen, setModesOpen] = useState(false);
  const layout = useMemo(() => cleanModes(settings.modes), [settings.modes]);
  const row = [...layout.row, MORE];
  const moreIndex = layout.row.length;
  const modeIndex = layout.row.includes(picked) ? layout.row.indexOf(picked) : moreIndex;
  const onMorePage = picked === MORE;
  const [isRecording, setIsRecording] = useState(false);
  /** Live-look clips only: the clip goes on recording, but its sound is silence. */
  const [micMuted, setMicMuted] = useState(false);
  /** Normal video modes: the clip was stopped to change mute, and the next one starts right away. */
  const restartRef = useRef(false);
  const [isPaused, setIsPaused] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [shotsOpen, setShotsOpen] = useState(false);
  const [shot, setShot] = useState<PickedShot | null>(null); // recorded for the shoot list of OneClick
  const [shotTake, setShotTake] = useState<{ uri: string; picked: PickedShot } | null>(null); // the clip that was just recorded for it
  const [takeNumber, setTakeNumber] = useState(0); // goes up at each recording start and stop, so the script goes back to the top
  const [countdown, setCountdown] = useState<number | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filter, setFilter] = useState('Original');
  const [filterDraft, setFilterDraft] = useState('Original');
  const luts = useLuts();
  const [adjust, setAdjust] = useState<Adjust>(NO_ADJUST); // the Adjust tab, on top of the filter
  const adjustBefore = useRef<Adjust>(NO_ADJUST);
  const [peek, setPeek] = useState<string | null>(null); // a filter held down in the panel, shown full screen
  const [liveSample, setLiveSample] = useState<string | null>(null); // a quiet snapshot of the view, for the filter tiles
  const amountsBefore = useRef<Record<string, number> | null>(null); // strengths when the filter panel opened, for its X
  const backdrop = useBackdrop();
  const vlog = useVlog();
  const [vlogOpen, setVlogOpen] = useState(false); // the vlog folders and clips page
  const beauty = useBeauty();
  const makeup = useMakeup();
  const [stockBokeh, setStockBokeh] = useState(false); // Portrait runs on the phone's own bokeh
  const [portraitBlur, setPortraitBlur] = useState(50); // 50 = the old fixed blur
  const [beautyOpen, setBeautyOpen] = useState(false);
  const [beautyKey, setBeautyKey] = useState<BeautyKey | null>(null); // the control whose slider is showing
  const [aiVideo, setAiVideo] = useState(false); // AI Beauty takes photos, or videos when this is on
  const [compare, setCompare] = useState(0); // AI Beauty's before / after line, as a share of the width; 0 is off
  const [bottomHeight, setBottomHeight] = useState(0); // how tall the bottom controls are now, with any panel in them
  const [savingVideos, setSavingVideos] = useState(0); // clips still getting their filter
  const [proKey, setProKey] = useState<string | null>(null);
  const [proValues, setProValues] = useState<Record<string, string>>({ ISO: 'Auto', S: 'Auto', EV: '0.0', WB: 'Auto' });
  const [raw, setRaw] = useState(false);
  const [canRaw, setCanRaw] = useState(false);
  const [wide, setWide] = useState(1); // the widest zoom of the camera that runs now, as it said when it started
  const [speeds, setSpeeds] = useState<Record<string, number>>({ 'Slow Motion': 4, 'Time Lapse': 30 });
  const [hint, setHint] = useState(''); // short advice over the picture, such as "Hold still"
  const [taking, setTaking] = useState(false); // a photo is being taken or finished
  const [slowing, setSlowing] = useState<number | null>(null); // percent done of the slow motion clip
  const [lapse, setLapse] = useState(0); // seconds the finished time lapse will last
  const [code, setCode] = useState<string | null>(null); // text found in Scan
  const studio = useRef<StudioRef>(null);
  // Where the yellow focus circle is. `locked` after a press and hold.
  const [focus, setFocus] = useState<{ x: number; y: number; id: number; locked: boolean } | null>(null);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [brightness, setBrightnessState] = useState(0); // -1 to 1, moved with the sun next to the circle
  const brightnessRef = useRef(0);
  // Clicks while dragging: every 0.1 of brightness, every 0.1x of pinch zoom.
  const brightnessTick = useMemo(() => stepper(0.1), []);
  const pinchTick = useMemo(() => stepper(0.1), []);
  const sentBrightness = useRef(0);
  const [whiteOpen, setWhiteOpen] = useState(false);
  const dragBrightness = useRef<number | null>(null); // brightness when the drag began, while dragging the sun
  const isProRef = useRef(false);
  const keepRingRef = useRef(() => {});
  const fadeRingRef = useRef(() => {});
  const changeBrightnessRef = useRef((_: number) => {});
  const brightnessFrame = useRef<number | null>(null);

  const white = proValues.WB;
  const whiteRef = useRef(white);
  whiteRef.current = white;
  const setWhite = (value: string) => setProValues((p) => ({ ...p, WB: value }));
  /** The camera forgets the white when it restarts, so it is sent again each time one is ready. */
  const sendWhite = () => lens.current?.setWhite(whiteRef.current).catch(() => {});

  // Names of looks and presets are typed in the panel at the bottom, so it moves above the keyboard.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  const [flipNotice, setFlipNotice] = useState<CameraType | null>(null);

  // Animated values. All run on the native driver except the shutter colour.
  const modeX = useRef(new Animated.Value(-modeIndex * MODE_WIDTH)).current;
  const recordMorph = useRef(new Animated.Value(0)).current;
  const flashOpacity = useRef(new Animated.Value(0)).current;
  const thumbScale = useRef(new Animated.Value(1)).current;
  const recPulse = useRef(new Animated.Value(1)).current;
  const focusAnim = useRef(new Animated.Value(0)).current;
  const noticeAnim = useRef(new Animated.Value(0)).current;
  const countAnim = useRef(new Animated.Value(0)).current;
  const pageAnim = useRef(new Animated.Value(0)).current;
  // How far the finger has moved the picture's bottom edge, in points (not native: it changes sizes).
  const edgeGrow = useRef(new Animated.Value(0)).current;
  const edgeShow = useRef(new Animated.Value(0)).current; // the big ratio name in the middle of the picture
  /** What the edge drag needs from the latest render: each ratio it can reach, and how far the finger moves to reach it. */
  const edgeRef = useRef<{ enabled: boolean; current: string; stops: { key: string; dy: number }[] }>({ enabled: false, current: '', stops: [] });
  const edgeReset = useRef(''); // the ratio and screen the drag was last reset for
  const [edgeLabel, setEdgeLabel] = useState<string | null>(null); // ratio named while the edge is dragged
  const edgeLabelRef = useRef<string | null>(null);
  const edgeSnapRef = useRef<string | null>(null); // the ratio the edge is held on, for one buzz per catch
  const pickRatioRef = useRef((_: string) => {});
  const tapRef = useRef((_x: number, _y: number) => {});
  const hapticsRef = useRef(true);
  const nearestStop = (dy: number) =>
    edgeRef.current.stops.reduce((best, s) => (Math.abs(s.dy - dy) < Math.abs(best.dy - dy) ? s : best), edgeRef.current.stops[0]);
  const nameEdge = (key: string | null) => {
    if (key === edgeLabelRef.current) return;
    edgeLabelRef.current = key;
    setEdgeLabel(key);
  };
  const edgeDrag = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => edgeRef.current.enabled,
      onMoveShouldSetPanResponder: () => edgeRef.current.enabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        edgeGrow.stopAnimation();
        edgeSnapRef.current = edgeRef.current.current;
      },
      onPanResponderMove: (_, g) => {
        const { stops } = edgeRef.current;
        if (Math.abs(g.dy) > 4 && edgeLabelRef.current === null) {
          nameEdge(edgeRef.current.current);
          Animated.timing(edgeShow, { toValue: 1, duration: 120, useNativeDriver: false }).start();
        }
        const min = stops[0].dy;
        const max = stops[stops.length - 1].dy;
        // Past the last ratio either way the edge only gives a little, like a rubber band.
        let dy = g.dy < min ? min + Math.max(-EDGE_SNAP, (g.dy - min) * 0.2) : g.dy > max ? max + Math.min(EDGE_SNAP, (g.dy - max) * 0.2) : g.dy;
        // Near a ratio the edge catches on it and holds there, with a small buzz.
        const near = nearestStop(dy);
        const caught = Math.abs(near.dy - dy) < EDGE_SNAP;
        if (caught) dy = near.dy;
        if (caught && edgeSnapRef.current !== near.key && hapticsRef.current) Vibration.vibrate(10);
        edgeSnapRef.current = caught ? near.key : null;
        edgeGrow.setValue(dy);
        nameEdge(near.key);
      },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dy) < 8 && Math.abs(g.dx) < 8) {
          edgeGrow.setValue(0);
          nameEdge(null);
          edgeShow.setValue(0);
          tapRef.current(g.x0, g.y0); // a plain tap on the edge still focuses there
          return;
        }
        // Settle on the nearest ratio, then switch the camera to it.
        const stop = nearestStop(g.dy);
        Animated.spring(edgeGrow, { toValue: stop.dy, useNativeDriver: false, speed: 16, bounciness: 4 }).start(({ finished }) => {
          if (finished && stop.key !== edgeRef.current.current) pickRatioRef.current(stop.key);
        });
        Animated.timing(edgeShow, { toValue: 0, duration: 260, delay: 220, useNativeDriver: false }).start(({ finished }) => finished && nameEdge(null));
      },
      onPanResponderTerminate: () => {
        Animated.spring(edgeGrow, { toValue: 0, useNativeDriver: false }).start();
        Animated.timing(edgeShow, { toValue: 0, duration: 160, useNativeDriver: false }).start(() => nameEdge(null));
      },
    }),
  ).current;

  // AI Beauty is the Photo or the Video camera with its own panel, so everything below treats it as one of those.
  const isAi = picked === AI_BEAUTY;
  // Before Android 13 a photo cannot show the beauty live, so AI Beauty is always the Video camera there.
  const mode = onMorePage ? 'Photo' : isAi ? (aiVideo || !phone().liveLooks ? 'Video' : 'Photo') : picked;
  const compareNow = isAi ? compare : 0;
  const modeInfo = findMode(mode);
  const isVideo = modeInfo?.video ?? false;
  const isStudio = modeInfo?.studio ?? false;
  const isSession = modeInfo?.session ?? false;
  const liveLook = modeInfo?.liveLook ?? false;
  // Skin, face shape, effects and .cube looks can be seen live here. What cannot be seen is not offered and not saved.
  const fullLooks = liveLook || phone().liveLooks;
  const isPro = mode === 'Pro';
  const isVlog = mode === 'Vlog';
  const onAir = useOnAir();
  const canShots = isVideo && isStudio && !isVlog; // the modes that end in finishSession
  const isBackdrop = mode === 'Image Background';
  const isDual = mode === 'Dual Video';
  const [studioReadyKey, setStudioReadyKey] = useState(0); // goes up each time the camera says it is ready
  const dual: DualChoice = {
    layout: settings.dualLayout,
    swap: settings.dualSwap,
    frontShape: settings.dualFrontShape,
    backShape: settings.dualBackShape,
    corners: settings.dualCorners,
  };
  const dualKey = JSON.stringify(dual);
  const changeDual = (next: Partial<DualChoice>) => {
    if (next.layout !== undefined) settings.set('dualLayout', next.layout);
    if (next.swap !== undefined) settings.set('dualSwap', next.swap);
    if (next.frontShape !== undefined) settings.set('dualFrontShape', next.frontShape);
    if (next.backShape !== undefined) settings.set('dualBackShape', next.backShape);
  };
  const hasBlur = mode === 'Portrait' || mode === 'Video Portrait';
  isProRef.current = isPro;
  keepRingRef.current = keepRing;
  fadeRingRef.current = fadeRing;
  changeBrightnessRef.current = changeBrightness;
  const isScan = mode === 'Scan';
  const hasZoom = mode !== 'Panorama'; // a sweep is only joined right at 1x
  const ratioKey = isVideo ? ratios.video : ratios.photo;
  const setRatioKey = (key: string) => setRatios((r) => (isVideo ? { ...r, video: key } : { ...r, photo: key }));
  const shownRatio = modeInfo?.ratio ?? ratioKey;
  // The camera stream keeps one shape: 4:3 (the whole sensor) for photos, 16:9 for video. Changing the ratio then
  // only changes how much of it the screen shows, with no camera restart (no blank screen). Photos are cropped to the
  // ratio when saved, and the liveLook modes save the part of the video that shows.
  const streamRatio: CameraRatio = isVideo ? '16:9' : '4:3';
  const streamTall = isVideo ? 16 / 9 : 4 / 3;

  // Real photo sizes of the current lens, as a comma list so an unchanged answer does not re-render.
  const [rawSizes, setRawSizes] = useState('');
  const photoSizes = useMemo(() => photoSizesFor(rawSizes.split(','), isStudio ? '4:3' : streamRatio), [rawSizes, streamRatio, isStudio]); // both crop later
  const photoSize = matchPhotoSize(photoSizes, settings.photoResolution);
  // Only what the camera in use gives and the phone can pack. A front camera often stops at 1080p.
  const cameraSizes = phoneVideoSizes(facing === 'front');
  const modeSizes = modeInfo?.max1080 ? cameraSizes.filter((r) => sideOf(r) <= 1080) : cameraSizes;
  const videoResolutions = modeSizes.length ? modeSizes : cameraSizes;
  const videoResolution = videoResolutions.includes(settings.videoResolution) ? settings.videoResolution : videoResolutions[0];
  const resolution = isVideo ? videoResolution : (photoSize?.label ?? settings.photoResolution);
  const { setPhotoSizes } = usePhotoSizes();
  useEffect(() => setPhotoSizes(photoSizes), [photoSizes, setPhotoSizes]); // the Settings page lists these too
  // What the preview shows is what gets saved: the imported look or filter, then skin tone and brightness from Beauty.
  const looksFor = (name: string) => (fullLooks || !needsShader(name) ? name : 'Original');
  const shownFilter = looksFor(filterOpen ? (peek ?? filterDraft) : filter);
  const lut = modeInfo?.noFilter ? null : (luts.find(shownFilter)?.path ?? null);
  const lutAmount = luts.amountOf(shownFilter) / 100;
  const look = useMemo(() => {
    if (modeInfo?.noFilter) return null;
    const steps = [luts.matrixOf(shownFilter), adjustMatrix(adjust), beautyMatrix(beauty.values)].filter((m) => m !== null);
    return steps.length ? combine(...steps) : null;
  }, [modeInfo?.noFilter, shownFilter, luts.amounts, adjust, beauty.values]); // eslint-disable-line react-hooks/exhaustive-deps
  // Some effects soften skin too; the stronger of the two counts.
  const smooth = modeInfo?.noFilter || !fullLooks ? 0 : Math.max(beauty.values.smooth / 100, luts.smoothOf(shownFilter));
  /** Grain, frames, light and so on, drawn last. */
  const fx = useMemo(() => (modeInfo?.noFilter ? null : luts.fxOf(shownFilter)), [modeInfo?.noFilter, shownFilter, luts.amounts]); // eslint-disable-line react-hooks/exhaustive-deps
  const shape = useMemo(() => (modeInfo?.noFilter || !fullLooks ? null : shapeAmounts(beauty.values)), [modeInfo?.noFilter, fullLooks, beauty.values]);
  // Makeup is a tool of AI Beauty only.
  const paint = useMemo(() => (isAi ? makeupList(makeup.values) : null), [isAi, makeup.values]);
  const controlsHeight = insets.bottom + CONTROLS_HEIGHT;
  const controlsTop = Math.max(0, height - controlsHeight);
  const fullView = settings.cameraLayout === 'Full View';
  /**
   * Where the picture sits for a ratio. Full: the whole screen. Full View: from the very top of the screen, in its
   * exact shape, but never past the top of the controls. Classic: exact shape, centred between the top row and the controls.
   */
  const frameFor = (key: string) => {
    if (key === 'Full') return { top: 0, height };
    if (fullView) return { top: 0, height: Math.min(width * FRAME_HEIGHT[key], controlsTop) };
    return previewFrame(key, { width, height }, insets.top + TOP_BAR_HEIGHT, controlsHeight);
  };
  const frame = frameFor(shownRatio);
  /** Width divided by height of what shows. The liveLook modes save exactly this part. */
  const cut = width / frame.height;
  const canPause = isRecording && (liveLook || (camera.current?.getSupportedFeatures?.().toggleRecordingAsyncAvailable ?? false));
  const videoValues = useMemo(
    () => ({
      size: sideOf(videoResolution),
      cut,
      hevc: settings.videoFormat === 'H.265',
      quality: VIDEO_QUALITY[settings.videoQuality] ?? 1,
      bitrate: settings.videoBitrate === 'Auto' ? 0 : Number(settings.videoBitrate) * 1_000_000,
      fps: settings.videoFps,
      mic: settings.microphone,
      gain: MIC_VOLUME[settings.micVolume] ?? 1,
      clean: settings.noiseReduction,
      stereo: settings.stereoSound,
      limit: onAir ? 0 : (STOP_AFTER[settings.stopAfter] ?? 0), // OneClick says when its recording ends
      awake: settings.keepAwake,
      background: settings.backgroundRecording,
      lut,
      lutAmount,
      box: isBackdrop ? backdrop.kind : null,
      back: isBackdrop ? backdrop.picture : null,
      stabilize: settings.stabilization,
      mirrorFront: settings.mirrorFront,
      matrix: look,
      smooth,
      shape,
      makeup: paint,
      fx,
    }),
    [videoResolution, cut, settings.videoFormat, settings.videoQuality, settings.videoBitrate, settings.videoFps, settings.microphone, settings.micVolume, settings.noiseReduction, settings.stereoSound, settings.stopAfter, onAir, settings.keepAwake, settings.backgroundRecording, settings.stabilization, settings.mirrorFront, look, lut, lutAmount, smooth, shape, paint, fx, isBackdrop, backdrop.kind, backdrop.picture],
  );
  // Flash "On" keeps the light burning, in photo and video. The front camera has no light, so it flashes the normal way.
  // Flash "On" keeps the light burning on either camera (this phone has a front light too).
  const torch = flash === 'on';
  // "Ring light" turns the screen into a bright ring round the picture; front camera only.
  const ringOn = flash === 'ring' && facing === 'front';
  const camFlash: FlashMode = flash === 'ring' ? 'off' : flash;
  const [ringColour, setRingColour] = useRingColour();
  useEffect(() => {
    screenLight(ringOn ? 1 : -1);
    return () => screenLight(-1);
  }, [ringOn]);
  // ISO and shutter speed only for a camera that can set them by hand. The front camera often cannot.
  const manual = facing === 'front' ? phone().manualFront : phone().manualBack;
  // The dial of a key this camera does not have stays shut: ISO, after a turn to a front camera without it.
  const shownKey = proKey !== null && proKeys(PRO_KEYS, manual).includes(proKey) ? proKey : null;
  const pro = useMemo(
    () => ({
      iso: !manual || proValues.ISO === 'Auto' ? null : Number(proValues.ISO),
      shutter: manual ? shutterSeconds(proValues.S) : null,
      ev: Number(proValues.EV),
      white: proValues.WB,
    }),
    [proValues, manual],
  );
  const cameraAllowed = permissions.camera.status === 'granted';
  const canSave = permissions.gallery.status === 'granted';
  const lastShot = shots[0];

  // Refs so callbacks created once always see the latest values.
  const modeIndexRef = useRef(modeIndex);
  modeIndexRef.current = modeIndex;
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const moreIndexRef = useRef(moreIndex);
  moreIndexRef.current = moreIndex;
  // Zebra, peaking and the histogram: video modes only, as they are drawn by the video engine.
  const proTools = useMemo(
    () => ({
      zebra: liveLook && settings.zebra,
      peaking: liveLook && settings.peaking,
      peak: peakHex(settings.peakColor),
      histogram: liveLook && settings.histogram,
    }),
    [liveLook, settings.zebra, settings.peaking, settings.peakColor, settings.histogram],
  );
  useEffect(() => {
    // Also on stop, so the script is back at the top while waiting for the next take.
    setTakeNumber((n) => n + 1);
  }, [isRecording]);
  useEffect(() => {
    onRecording(isRecording);
    return () => onRecording(false);
  }, [isRecording, onRecording]);
  const recordingRef = useRef(isRecording);
  recordingRef.current = isRecording;
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const blockedRef = useRef(false);
  blockedRef.current = sheet !== null || filterOpen || beautyOpen || shownKey !== null || whiteOpen || vlogOpen || shotsOpen || !!shotTake;
  const topZoom = useMemo(() => Math.min(MAX_ZOOM, maxZoom(facing === 'front')), [facing]);
  const topZoomRef = useRef(topZoom);
  topZoomRef.current = hasZoom ? topZoom : 1;
  // An ultra-wide lens lets the zoom go below 1x. Only the app's own camera says that it has one.
  const lowZoom = isStudio && hasZoom ? wide : 1;
  const lowZoomRef = useRef(lowZoom);
  lowZoomRef.current = lowZoom;
  const takingRef = useRef(taking);
  takingRef.current = taking;
  const startingRef = useRef(false); // between the tap and the first moment of a clip
  /** Leaving now would lose what is being started or saved. */
  const staysHere = () => recordingRef.current || takingRef.current || startingRef.current;
  // The gallery of the app needs Android 10. An older phone opens its own gallery app, where the shots also are.
  const openGallery = () => {
    if (phone().gallery) return onOpenGallery();
    const missing = () => showToast('warning', 'No gallery app opened', 'Your photos and videos are in the gallery of the phone.');
    galleryOfPhone().then((opened) => opened || missing(), missing);
  };
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);

  // Once saved settings are read, start with the user's default mode, timer, filter and ratio.
  const appliedDefaults = useRef(false);
  useEffect(() => {
    if (!settings.loaded || appliedDefaults.current) return;
    appliedDefaults.current = true;
    const start = settings.rememberLastMode ? settings.lastMode : settings.startMode;
    if (findMode(start) && modeWorks(start, phone())) setPicked(start);
    setTimer(settings.defaultTimer === 'Off' ? 0 : parseInt(settings.defaultTimer, 10));
    setFilter(lastFilter ?? settings.defaultFilter);
    setFilterDraft(lastFilter ?? settings.defaultFilter);
    setRatios({ photo: settings.photoRatio, video: settings.videoRatio });
  }, [settings]);

  // Remember the last mode for next launch.
  const setSetting = settings.set;
  useEffect(() => {
    if (appliedDefaults.current && modeIndex !== moreIndex) setSetting('lastMode', picked);
  }, [modeIndex, moreIndex, picked, setSetting]);

  useEffect(() => {
    spring(modeX, -modeIndex * MODE_WIDTH).start();
    Animated.timing(recordMorph, {
      toValue: isVideo ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // colour cannot use the native driver
    }).start();
  }, [modeIndex, isVideo, modeX, recordMorph]);

  // Changing mode closes the Pro dial and clears what the last mode was showing.
  useEffect(() => {
    setProKey(null);
    setHint('');
    setCode(null);
  }, [picked]);

  useEffect(() => {
    if (!onMorePage) return;
    pageAnim.setValue(0);
    Animated.timing(pageAnim, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [onMorePage, pageAnim]);

  useEffect(() => {
    if (!isRecording) {
      recPulse.setValue(1);
      setIsPaused(false);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(recPulse, { toValue: 0.2, duration: 600, useNativeDriver: true }),
        Animated.timing(recPulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isRecording, recPulse]);

  useEffect(() => {
    sendWhite();
  }, [white]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new mode or camera starts fresh: no focus circle, no lock, automatic brightness.
  useEffect(() => {
    if (ringTimer.current) clearTimeout(ringTimer.current);
    setFocus(null);
    setWhiteOpen(false);
    brightnessRef.current = 0;
    sentBrightness.current = 0;
    setBrightnessState(0);
    lens.current?.resetFocus().catch(() => {});
  }, [picked, facing]);

  // expo-camera reports its sizes when it starts; for the other modes they are read directly.
  useEffect(() => {
    if (isStudio) setRawSizes(nativePhotoSizes(facing === 'front').join(','));
  }, [isStudio, facing]);

  // Every mode and camera starts at 1x, so the zoom buttons always match the picture. Macro starts closer.
  const startZoom = picked === 'Macro' && facing === 'back' ? 2 : 1;
  useEffect(() => {
    zoom.set(startZoom);
    setZoomOpen(false);
  }, [picked, facing, zoom, startZoom]);
  // The camera on the other side says its own widest zoom when it starts. Until then there is no ultra-wide button.
  useEffect(() => setWide(1), [facing]);
  // The camera that started cannot go as wide as the zoom says, for example after a turn to the front camera.
  useEffect(() => {
    if (zoom.get() < lowZoom) zoom.set(lowZoom);
  }, [zoom, lowZoom]);

  const touchDistance = (touches: readonly { pageX: number; pageY: number }[]) =>
    Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);

  // Swipe left/right anywhere to change mode (the strip follows the finger); pinch with two fingers to zoom.
  const swipe = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (e) => {
        dragBrightness.current = null;
        return e.nativeEvent.touches.length === 2;
      },
      onMoveShouldSetPanResponder: (e, g) => {
        const twoFingers = e.nativeEvent.touches.length === 2;
        // Up and down while the focus circle shows moves its sun: brighter or darker.
        // Decided here, because the gesture's distances start again from 0 once it is granted.
        const brightness =
          !twoFingers && !!focusRef.current && !blockedRef.current && !isProRef.current && Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5;
        dragBrightness.current = brightness ? brightnessRef.current : null;
        return (
          twoFingers ||
          brightness ||
          (!recordingRef.current && !blockedRef.current && !takingRef.current && !startingRef.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5)
        );
      },
      onPanResponderGrant: () => {
        if (dragBrightness.current !== null) keepRingRef.current();
      },
      onPanResponderMove: (e, g) => {
        const touches = e.nativeEvent.touches;
        if (dragBrightness.current !== null && touches.length < 2) {
          changeBrightnessRef.current(Math.max(-1, Math.min(1, dragBrightness.current - g.dy / 200)));
          return;
        }
        if (touches.length === 2) {
          const distance = touchDistance(touches);
          if (!pinch.current) {
            pinch.current = { distance, zoom: zoom.get() };
            spring(modeX, -modeIndexRef.current * MODE_WIDTH).start(); // undo any half swipe
          }
          const next = Math.round(clampZoom((pinch.current.zoom * distance) / pinch.current.distance, topZoomRef.current, lowZoomRef.current) * 100) / 100;
          zoom.set(next, true);
          pinchTick(next);
          if (!zoomOpenRef.current) setZoomOpen(true); // once, not on every pinch move
          return;
        }
        if (pinch.current || recordingRef.current) return;
        const base = -modeIndexRef.current * MODE_WIDTH;
        const min = -moreIndexRef.current * MODE_WIDTH;
        let x = base + g.dx * 0.6;
        if (x > 0) x = x * 0.3; // rubber-band past the ends
        if (x < min) x = min + (x - min) * 0.3;
        modeX.setValue(x);
      },
      onPanResponderRelease: (_, g) => {
        if (dragBrightness.current !== null) {
          dragBrightness.current = null;
          fadeRingRef.current();
          return;
        }
        if (pinch.current || recordingRef.current) {
          pinch.current = null;
          return;
        }
        const moved = g.dx * 0.6 + g.vx * 120; // a quick flick counts as a full step
        const steps = Math.round(-moved / MODE_WIDTH) || (Math.abs(g.vx) > 0.4 ? -Math.sign(g.vx) : 0);
        const next = Math.max(0, Math.min(moreIndexRef.current, modeIndexRef.current + steps));
        if (next === modeIndexRef.current) spring(modeX, -next * MODE_WIDTH).start();
        else goToRef.current(next);
      },
      onPanResponderTerminate: () => {
        if (dragBrightness.current !== null) {
          dragBrightness.current = null;
          fadeRingRef.current();
          return;
        }
        pinch.current = null;
        spring(modeX, -modeIndexRef.current * MODE_WIDTH).start();
      },
    }),
  ).current;

  function goTo(index: number) {
    if (!staysHere()) setPicked(row[index]);
    else spring(modeX, -modeIndexRef.current * MODE_WIDTH).start();
  }

  function selectMode(index: number) {
    if (isRecording || taking) return;
    goTo(index);
  }

  function closeBeauty() {
    setBeautyOpen(false);
    setBeautyKey(null);
  }

  // While the filter panel is open, a quiet low-quality snapshot every 3 seconds feeds the tiles, so each shows
  // what the camera sees now. Skipped with the flash on (it would fire), in Studio modes and while recording.
  useEffect(() => {
    if (!filterOpen || isStudio || isRecording || flash !== 'off') return;
    let alive = true;
    const grab = async () => {
      try {
        const shot = await camera.current?.takePictureAsync({ quality: 0.1, skipProcessing: true, shutterSound: false });
        if (alive && shot) setLiveSample(shot.uri);
      } catch {
        // the camera is busy or in video mode: keep the last picture
      }
    };
    grab();
    const t = setInterval(grab, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [filterOpen, isStudio, isRecording, flash]);

  function keepFilter() {
    setPeek(null);
    setFilter(filterDraft);
    lastFilter = LOOK_NAMES.includes(filterDraft) || luts.find(filterDraft) ? filterDraft : null;
    setFilterOpen(false);
  }

  /** A tap focuses there; a press and hold (`lock`) also keeps focus, brightness and white where they are. */
  function tapToFocus(x: number, y: number, lock = false) {
    if (blockedRef.current) {
      if (filterOpen) keepFilter(); // tapping outside keeps the look on screen; only X undoes it
      closeBeauty();
      setSheet(null);
      setProKey(null);
      setWhiteOpen(false);
      return;
    }
    setZoomOpen(false);
    if (y < frame.top || y > frame.top + frame.height) return; // the black area around the picture
    if (isBackdrop) return; // the picture behind the camera; BoxOverlay handles taps on the camera itself
    // The camera takes the spot as shares of its own picture, which can be bigger than the screen (Full, Full View).
    const spot = isStudio && !liveLook ? { left: 0, top: 0, width, height: frame.height } : cameraBox;
    focusOn((x - spot.left) / spot.width, (y - frame.top - spot.top) / spot.height, { x, y }, lock);
  }

  /** `sx` and `sy` are shares of the camera's own picture; `at` is where the circle goes on the screen. */
  function focusOn(sx: number, sy: number, at: { x: number; y: number }, lock: boolean) {
    lens.current?.focusAt(sx, sy, lock).catch(() => {});
    if (!isPro) changeBrightness(0); // each new spot starts from the camera's own brightness
    if (lock && settings.haptics) Vibration.vibrate(25);
    setFocus({ ...at, id: Date.now(), locked: lock });
    focusAnim.setValue(0);
    Animated.spring(focusAnim, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 8 }).start();
    fadeRing(lock);
  }

  /** Keeps the focus circle fully on screen, for example while its sun is dragged. */
  function keepRing() {
    if (ringTimer.current) clearTimeout(ringTimer.current);
    focusAnim.stopAnimation();
    focusAnim.setValue(1);
  }

  /** After a moment the circle goes away. A locked one stays, dimmed, until the next tap. */
  function fadeRing(locked = focusRef.current?.locked ?? false) {
    if (ringTimer.current) clearTimeout(ringTimer.current);
    ringTimer.current = setTimeout(() => {
      Animated.timing(focusAnim, { toValue: locked ? 0.55 : 0, duration: 400, useNativeDriver: true }).start(({ finished }) => {
        if (finished && !locked) setFocus(null);
      });
    }, 2600);
  }

  function changeBrightness(value: number) {
    brightnessTick(value);
    brightnessRef.current = value;
    // Redraw the page at most once a frame while the sun is dragged, not on every touch move.
    if (brightnessFrame.current === null) {
      brightnessFrame.current = requestAnimationFrame(() => {
        brightnessFrame.current = null;
        setBrightnessState(brightnessRef.current);
      });
    }
    // The camera has only a few brightness steps, so small moves are not sent one by one.
    if (Math.abs(value - sentBrightness.current) >= 0.04 || value === 0 || Math.abs(value) === 1) {
      sentBrightness.current = value;
      lens.current?.setBrightness(value).catch(() => {});
    }
  }

  // The self-timer stops when the mode or camera changes, or the screen closes.
  useEffect(
    () => () => {
      if (countTimer.current) clearInterval(countTimer.current);
      setCountdown(null);
    },
    [picked, facing],
  );

  const facingRef = useRef(facing);
  function flipCamera() {
    if (!(phone().back && phone().front)) return; // one camera: nothing to turn to
    // In the video modes the camera can also turn while a clip starts, runs or is being saved.
    if (!liveLook && (isRecording || taking || startingRef.current)) return;
    const next = facingRef.current === 'back' ? 'front' : 'back';
    facingRef.current = next; // two quick taps can come before the next render
    setFacing(next);
    if (isRecording) return; // the picture itself shows the change; no big notice over the clip
    setFlipNotice(next);
    noticeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(noticeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(700),
      Animated.timing(noticeAnim, { toValue: 0, duration: 250, useNativeDriver: true }),
    ]).start(() => setFlipNotice(null));
  }

  // What goes into the files. Dual Video is drawn by the same engine as the liveLook modes.
  // Stamp.kt reads "<style>\n<text>". Mark needs no text.
  const stampText = settings.watermarkStyle === 'Mark' ? '' : settings.watermarkText.trim();
  const stamp = settings.watermark && (stampText || settings.watermarkStyle === 'Mark') ? `${settings.watermarkStyle}\n${stampText}` : '';
  const stampsLive = liveLook || isDual;
  const placeMissing = useRef(false);
  usePlace(settings.saveLocation);

  /** Gives the address in the gallery and the file it was made from, or nothing when it did not go there. */
  async function save(uri: string, type: 'photo' | 'video', always = false) {
    let done = uri;
    if (type === 'photo' && stamp) {
      try {
        done = await stampPhoto(uri, stamp, quality);
      } catch {
        showToast('warning', 'Watermark not added', 'The photo was saved without it.');
      }
    }
    if (settings.saveLocation) {
      const known = await tagPlace(done, type === 'video').catch(() => false);
      if (!known && !placeMissing.current) showToast('warning', 'Location not added', 'The phone does not know where it is yet. Check that location is on.');
      placeMissing.current = !known; // say it once, not for every shot
    }
    addShot({ uri: done, type, takenAt: Date.now() });
    thumbScale.setValue(0.6);
    spring(thumbScale, 1).start();
    if (!canSave || !(always || settings.saveToGallery)) return;
    // The app itself keeps showing the JPEG. Only the gallery gets the HEIC.
    let file = done;
    if (type === 'photo' && settings.photoFormat === 'HEIC') {
      try {
        file = await toHeic(done, HEIC_QUALITY[settings.photoQuality] ?? 100);
      } catch {
        showToast('warning', 'Saved as JPEG', 'This photo could not be made into a HEIC file.');
      }
    }
    const asset = await Asset.create(file);
    return { id: asset.id, file, jpeg: done };
  }

  /** Never lose a shot: if the filter fails, keep the original and say so. */
  async function keepOriginalOnError(filtered: Promise<string>, original: string) {
    try {
      return await filtered;
    } catch {
      showToast('warning', 'Filter not applied', 'The original photo was saved.');
      return original;
    }
  }

  const quality = Math.round((QUALITY[settings.photoQuality] ?? 1) * 100);

  /** Photos come from the 4:3 stream: keep the centre part in the chosen ratio, as the screen showed it. */
  async function cropToRatio(uri: string) {
    const shape = SHAPES[shownRatio] ?? 9 / 16; // Full is saved as 16:9
    if (Math.abs(shape - 3 / 4) < 0.01) return uri;
    try {
      return await cropPhoto(uri, shape, quality);
    } catch {
      showToast('warning', 'Photo not cropped', 'Install the newest app build to save this ratio. The 4:3 photo was saved.');
      return uri;
    }
  }

  /** Adds the filter and skin smoothing to a photo. If one fails, the photo is kept without it. */
  async function finishPhoto(uri: string, strict = false) {
    const withFallback = strict ? (made: Promise<string>) => made : keepOriginalOnError;
    let done = uri;
    // Makeup first, on the picture as it comes, as in the preview.
    if (paint) done = await withFallback(makeupPhoto(done, paint, quality), done);
    if (lut && lutAmount > 0) done = await withFallback(lutPhoto(done, lut, lutAmount, look, quality), done);
    else if (look) done = await withFallback(applyToPhoto(done, look, quality), done);
    if (shape) done = await withFallback(shapePhoto(done, shape, quality), done);
    if (smooth > 0) done = await withFallback(smoothPhoto(done, smooth, quality), done);
    if (fx) done = await withFallback(fxPhoto(done, fx, quality), done);
    return done;
  }

  /** Runs a camera call, and waits for a camera that is still opening, so a quick tap after a change is not lost. */
  async function whenReady<T>(run: (view: NonNullable<typeof studio.current>) => Promise<T>) {
    const until = Date.now() + 2500;
    while (true) {
      try {
        if (studio.current) return await run(studio.current);
        if (Date.now() > until) throw new Error('The camera is not ready yet');
      } catch (e) {
        if (Date.now() > until || !messageOf(e).includes('not ready yet')) throw e;
      }
      await new Promise((done) => setTimeout(done, 80));
    }
  }

  // Photos that still get their filter and go to the gallery, one after the other.
  const finishing = useRef<Promise<void>>(Promise.resolve());
  const unfinished = useRef(0);
  const photoNumber = useRef(0);

  const improving = useRef<Promise<void>>(Promise.resolve());

  /**
   * Makes the better version of a photo and puts it in the place of the quick one in the gallery. It starts again from
   * the photo of the camera, so a filter or a watermark goes on top as before. If anything fails, the quick one stays.
   */
  async function improve(uri: string, saved: { id: string; file: string; jpeg: string }) {
    // Taking photos and videos comes first: this uses much of the phone.
    while (recordingRef.current || takingRef.current || startingRef.current || unfinished.current > 0) await new Promise((next) => setTimeout(next, 400));
    let better = await finishPhoto(await improvePhoto(uri, quality), true);
    if (stamp) better = await stampPhoto(better, stamp, quality);
    await copyPlace(saved.jpeg, better); // where it was taken, not where the phone is by now
    if (/\.hei[cf]$/i.test(saved.file)) better = await toHeic(better, HEIC_QUALITY[settings.photoQuality] ?? 100);
    await gallerySwap(saved.id, saved.file, better);
  }

  /** Photos from StudioView. Portrait and Documents get their finish here, then the filter. */
  async function takeStudioPhoto() {
    if (takingRef.current) return;
    takingRef.current = true; // two quick taps can come before the next render
    setTaking(true);
    const own = ++photoNumber.current;
    // Very many quick photos: the camera waits here, so they do not pile up.
    if (unfinished.current >= 5) await finishing.current;
    unfinished.current++;
    let handedOver = false;
    try {
      const [photo, negative] = await whenReady((view) => view.take());
      let uri = photo;
      // With the phone's own bokeh the photo is already blurred.
      if ((mode === 'Portrait' && !stockBokeh) || mode === 'Documents') {
        setHint(mode === 'Portrait' ? 'Blurring the background…' : 'Cleaning the page…');
        const done = await (mode === 'Portrait' ? developPortrait(uri, quality, portraitBlur / 100) : developDocument(uri, quality));
        uri = done.uri;
        setHint(done.found ? '' : mode === 'Portrait' ? 'No person found, so nothing was blurred' : 'No page found, so the whole photo was saved');
      }
      lastUnfiltered = uri;
      handedOver = true;
      finishing.current = finishing.current.then(async () => {
        try {
          const saved = await save(await finishPhoto(uri), 'photo');
          if (saved && settings.improvePhotos && mode !== 'Night' && mode !== 'Documents') {
            improving.current = improving.current.then(() => improve(uri, saved)).catch((e) => console.warn('Photo not improved', messageOf(e)));
          }
          if (negative && canSave && settings.saveToGallery) await Asset.create(negative);
        } catch (e) {
          showToast('error', 'Photo not saved', messageOf(e));
        } finally {
          unfinished.current--;
        }
      });
    } catch (e) {
      showToast('error', 'Photo not taken', messageOf(e));
    } finally {
      if (!handedOver) unfinished.current--;
      // After 'free' a newer photo may be on its way; that one ends its own wait.
      if (photoNumber.current === own) {
        takingRef.current = false;
        setTaking(false);
      }
    }
  }

  async function startSession(): Promise<boolean> {
    if (startingRef.current) return false;
    startingRef.current = true;
    try {
      setLapse(0);
      await whenReady((view) => view.start());
      setMicMuted(false);
      try {
        muteMic(false);
      } catch {} // an app build without mute
      setIsRecording(true);
      return true;
    } catch (e) {
      showToast('error', 'Could not start', messageOf(e));
      return false;
    } finally {
      startingRef.current = false;
    }
  }

  /** The recording for OneClick that runs now. `first` and `at`: the first picture of the whole and of this file, in milliseconds. `ended`: Stop was pressed. */
  const live = useRef<{ id: string; project: string; first?: number; at?: number; ended?: boolean } | null>(null);
  const [liveSince, setLiveSince] = useState<number | null>(null);
  useEffect(() => holdOriginals(isRecording), [isRecording]);

  /** OneClick starts to record, and this phone records the same in full quality. */
  async function recordLive(id: string, project: string) {
    if (live.current?.id === id) return tellRecording({ take: id, on: true, at: live.current.first });
    if (!canShots || settings.streamMicOnly || recordingRef.current || takingRef.current || startingRef.current || countdown !== null) return tellRecording({ take: id, on: false, lost: true });
    live.current = { id, project };
    if (await startSession()) {
      setLiveSince(Date.now());
      if (live.current.ended) await finishLive(false);
      return;
    }
    live.current = null;
    tellRecording({ take: id, on: false, lost: true });
  }

  /** Stop can also come while a file starts or ends. Then the one that does this sees `ended`. */
  function stopLive() {
    if (!live.current) return;
    live.current.ended = true;
    finishSession();
  }

  /** A file is ready. `full`: it ended by itself, for example at 4 GB, and the recording goes on in a new one. */
  async function finishLive(full: boolean) {
    const own = live.current!;
    const { first, at } = own;
    let saved: Promise<string> | null = null;
    setTaking(true);
    try {
      saved = saveVideo(await studio.current!.stop());
    } catch (e) {
      showToast('warning', 'Nothing saved', messageOf(e));
    } finally {
      setIsRecording(false);
      setTaking(false);
    }
    const more = full && !!saved && !own.ended && (await startSession());
    if (!more) {
      live.current = null;
      setLiveSince(null);
      tellRecording({ take: own.id, on: false, lost: !saved && first === undefined });
    } else if (own.ended) void finishLive(false);
    saved?.then(
      (uri) => keepOriginal(uri, { id: own.id, project: own.project, after: ((at ?? 0) - (first ?? 0)) / 1000, more }),
      (e) => {
        showToast('error', 'Not saved to the gallery', messageOf(e));
        tellRecording({ take: own.id, on: false, lost: true });
      },
    );
  }

  async function finishSession(full = false) {
    if (!recordingRef.current || takingRef.current || !studio.current) return;
    if (live.current) return finishLive(full);
    setTaking(true);
    setHint(mode === 'Panorama' ? 'Joining the panorama…' : '');
    try {
      const uri = await studio.current.stop();
      setIsRecording(false);
      // Adding a filter takes a while; the next clip can start meanwhile.
      if (isVlog) {
        vlog.add(uri, { look: shownFilter, front: facing === 'front' }).catch((e) => showToast('error', 'Clip not added', messageOf(e)));
      } else if (isVideo) {
        const wanted = shot;
        saveVideo(uri).then(
          (done) => wanted && setShotTake({ uri: done, picked: wanted }),
          (e) => showToast('error', 'Not saved to the gallery', messageOf(e)),
        );
      }
      else await save(await finishPhoto(uri), 'photo');
    } catch (e) {
      showToast('warning', 'Nothing saved', messageOf(e));
    } finally {
      setIsRecording(false);
      setHint('');
      setTaking(false);
    }
  }

  /** Sends the new clip to OneClick, where it lands at its place, and goes on with the next shot of the list. */
  function sendTake() {
    if (!shotTake) return;
    const take = shotTake;
    const { list, shot: made } = take.picked;
    const left = list.shots.filter((s) => s.id !== made.id);
    const next = left[list.shots.indexOf(made)] ?? left[0];
    setShotTake(null);
    setShot(next ? { list: { ...list, shots: left }, shot: next } : null);
    showToast('info', 'Sending the clip…');
    sendShot(list, made, take.uri).then(
      () => showToast('success', 'Sent to OneClick', next ? `Next: ${nameOf(next)}` : 'That was the last shot.'),
      // The shot comes back, so it can be recorded or sent once more.
      (e) => {
        showToast('error', 'Not sent', messageOf(e));
        if (recordingRef.current) return; // the clip is in the gallery, and the shot stays on the list in OneClick
        setShot(take.picked);
        setShotTake(take);
      },
    );
  }

  function onStudio(event: StudioEvent) {
    if (event.kind === 'ready') {
      setCanRaw(event.raw);
      setStockBokeh(!!event.stockBokeh);
      setWide(wideOf(event.wide));
      sendWhite();
      const { x, y, width: w } = backdrop.placeRef.current;
      studio.current?.placeBox(x, y, w).catch(() => {}); // an app built before this mode existed has no placeBox
      setStudioReadyKey((k) => k + 1);
    }
    else if (event.kind === 'free') {
      // The next photo can be taken; this one is finished in the background. These two still need the person to wait.
      if (mode === 'Portrait' || mode === 'Documents') return;
      takingRef.current = false;
      setTaking(false);
    }
    else if (event.kind === 'sizes') setRawSizes(nativePhotoSizes(facing === 'front').join(','));
    else if (event.kind === 'histogram') pushHistogram(event.bins);
    else if (event.kind === 'hint') setHint(event.message);
    else if (event.kind === 'notice') showToast('warning', event.message);
    else if (event.kind === 'length') setLapse(event.value);
    else if (event.kind === 'begun') {
      const own = live.current;
      if (!own) return;
      own.at = event.at;
      if (own.first !== undefined) return;
      own.first = event.at;
      tellRecording({ take: own.id, on: true, at: own.first });
    }
    else if (event.kind === 'full') finishSession(true);
    else if (event.kind === 'error') showToast('error', 'Camera problem', event.message);
    else if (event.kind === 'code') {
      setCode(event.text);
      if (settings.haptics) Vibration.vibrate(30);
    }
  }

  async function capture() {
    try {
      await shoot();
    } catch (e) {
      showToast('error', isVideo ? 'Video not saved' : 'Photo not saved', messageOf(e));
    }
  }
  const captureRef = useRef(capture);
  captureRef.current = capture;

  // Not while something lies over the camera: there the buttons change the volume as usual.
  const catchKeys = !onAir && settings.volumeButtons !== 'Normal Volume' && cameraAllowed && !onMorePage && !modesOpen && !vlogOpen && !shotsOpen && !shotTake && sheet === null;
  useVolumeKeys(catchKeys, (up, held) => {
    if (settings.volumeButtons === 'Shutter') {
      if (!held) handleShutter();
      return;
    }
    const now = zoom.get();
    const step = Math.max(0.1, now * 0.08); // the same feel at 1x and at 10x
    zoom.set(Math.round(clampZoom(up ? now + step : now - step, topZoomRef.current, lowZoomRef.current) * 10) / 10, true);
  });

  async function shoot() {
    if (isStudio) {
      if (isScan) return;
      if (settings.haptics) Vibration.vibrate(15);
      await (isSession ? startSession() : takeStudioPhoto());
      return;
    }
    if (!camera.current) return;
    if (settings.haptics) Vibration.vibrate(15);
    if (!isVideo) {
      if (settings.shutterFlash) {
        flashOpacity.setValue(0.85);
        Animated.timing(flashOpacity, { toValue: 0, duration: 260, useNativeDriver: true }).start();
      }
      const photo = await camera.current.takePictureAsync({
        shutterSound: settings.shutterSound,
        quality: QUALITY[settings.photoQuality] ?? 1,
      });
      if (!photo) return;
      const shaped = await cropToRatio(photo.uri);
      lastUnfiltered = shaped;
      await save(await finishPhoto(shaped), 'photo');
      return;
    }
    setMicMuted(false);
    setIsRecording(true);
    // Mute in these modes ends the clip and starts the next one with the new sound setting, so there can be several.
    const clips: string[] = [];
    try {
      for (;;) {
        restartRef.current = false;
        const video = await camera.current?.recordAsync();
        if (video) clips.push(video.uri);
        if (!restartRef.current || !camera.current) break;
        await new Promise((done) => setTimeout(done, 350)); // the camera takes the new mute setting first
      }
    } finally {
      setIsRecording(false);
    }
    for (const uri of clips) {
      if (mode === 'Slow Motion') await saveSlowed(uri);
      else await saveVideo(uri);
    }
  }

  async function saveSlowed(original: string) {
    setSlowing(0);
    let uri = original;
    try {
      // The imported look comes before the matrix, so with one of those both are added after slowing down.
      uri = await slowDown(original, speeds['Slow Motion'], lut ? null : look, setSlowing);
      if (lut || smooth > 0 || shape || fx) uri = await keepOriginalOnError(applyToVideo(uri, lut ? look : null, smooth, shape, lut, lutAmount, fx), uri);
    } catch (e) {
      showToast('warning', 'Saved at normal speed', `Slow motion could not be made. ${messageOf(e)}`);
    } finally {
      setSlowing(null);
    }
    await save(await stampLater(uri), 'video');
  }

  /** The watermark for videos of the modes that cannot add it while recording. */
  async function stampLater(uri: string) {
    if (!stamp || stampsLive) return uri;
    try {
      return await stampVideo(uri, stamp);
    } catch {
      showToast('warning', 'Watermark not added', 'The video was saved without it.');
      return uri;
    }
  }

  async function saveVideo(uri: string) {
    const hasLook = !liveLook && (!!look || !!lut || smooth > 0 || !!shape || !!fx);
    if (!hasLook && (!stamp || stampsLive)) {
      await save(uri, 'video');
      return uri;
    }
    setSavingVideos((n) => n + 1);
    try {
      const looked = hasLook ? await keepOriginalOnError(applyToVideo(uri, look, smooth, shape, lut, lutAmount, fx), uri) : uri;
      const done = await stampLater(looked);
      await save(done, 'video');
      return done;
    } finally {
      setSavingVideos((n) => n - 1);
    }
  }

  const closeVlog = useCallback(() => setVlogOpen(false), []);
  /** Saves each vlog clip to the gallery as its own video. The clips stay in their folder. */
  async function exportClips(uris: string[]) {
    if (!canSave) {
      showToast('warning', 'Gallery access needed', 'Allow gallery access in the settings, then export again.');
      return;
    }
    let failed = 0;
    for (const uri of uris) await save(uri, 'video', true).catch(() => failed++);
    if (failed) showToast('error', `${failed} of ${uris.length} not saved`, 'Try exporting again.');
    else showToast('success', 'Clips saved', `${uris.length === 1 ? '1 video is' : `${uris.length} videos are`} in your gallery. They also stay in this folder.`);
  }

  // Dual Video: tell the camera where each camera goes. It is sent again whenever the layout or the facing changes.
  useEffect(() => {
    if (!isDual) return;
    const placed = placeDual(dual);
    // The camera opened first is `facing`; swap puts the other one in the box.
    studio.current?.setDual(placed.box, placed.back, placed.boxFront !== (facing === 'front')).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDual, dualKey, facing, studioReadyKey]);

  const moveBox = (p: Place) => {
    studio.current?.placeBox(p.x, p.y, p.width).catch(() => {});
  };

  function handleShutter() {
    if (countdown !== null || startingRef.current || taking || slowing !== null || vlog.exporting !== null) return;
    if (isRecording) {
      if (isStudio) finishSession();
      else camera.current?.stopRecording();
      return;
    }
    if (timer === 0) {
      capture();
      return;
    }
    // Self-timer: a big number counts down in the middle, then it shoots.
    let left = timer;
    const tick = (n: number) => {
      setCountdown(n);
      countAnim.setValue(0);
      Animated.timing(countAnim, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    };
    tick(left);
    const t = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(t);
        setCountdown(null);
        captureRef.current(); // with what is chosen now, not when the button was pressed
      } else tick(left);
    }, 1000);
    countTimer.current = t;
  }

  function toggleMute() {
    const next = !micMuted;
    if (!liveLook) {
      // expo-camera takes the sound setting only when a clip starts: this clip ends here and a new one begins.
      restartRef.current = true;
      setMicMuted(next);
      camera.current?.stopRecording();
      return;
    }
    try {
      muteMic(next);
    } catch (e) {
      showToast('error', 'Could not mute', messageOf(e));
      return;
    }
    setMicMuted(next);
  }

  async function togglePause() {
    try {
      if (liveLook) await studio.current?.pause(!isPaused);
      else await camera.current?.toggleRecordingAsync();
      setIsPaused((p) => !p);
    } catch {
      // Not supported on this phone; the button is hidden in that case anyway.
    }
  }

  const innerColor = recordMorph.interpolate({ inputRange: [0, 1], outputRange: [ACCENT, '#FF3B30'] });

  // Full and Full View zoom the picture until it covers the frame when the frame is shorter than the picture
  // (Full; 16:9 in Full View), so its edges run past the screen instead of leaving bars. Those edges are still saved.
  const cameraBox = coverRect(streamTall, { width, height: frame.height });
  // The vlog folder chip above the controls: where new clips go and how many are there. The side buttons move up for it.
  const stripShown = isVlog && !isRecording && !beautyOpen && !filterOpen;
  // Lowest part of the picture that the controls do not cover.
  const coveredByControls = Math.max(0, frame.top + frame.height - controlsTop);

  // Dragging the picture's bottom edge moves it to the next shorter or taller ratio, one step per drag.
  // Full runs behind the controls, so the edge a finger can reach is never lower than the top of the controls.
  const edgeOf = (f: { top: number; height: number }) => Math.min(f.top + f.height, controlsTop);
  const frameBottom = frame.top + frame.height;
  const edgeY = edgeOf(frame);
  const ratioStep = RATIO_ORDER.indexOf(shownRatio);
  const reach = [RATIO_ORDER[ratioStep - 1], shownRatio, RATIO_ORDER[ratioStep + 1]].filter((k): k is string => !!k && ratioStep >= 0);
  const stops = reach.map((key) => {
    const f = frameFor(key);
    // 16:9 and Full can both run behind the controls. A short pull then still leads from one to the other.
    const step = Math.sign(RATIO_ORDER.indexOf(key) - ratioStep);
    const pull = edgeOf(f) - edgeY;
    return { key, dy: step * Math.max(step * pull, EDGE_SNAP * 3), top: f.top, bottom: f.top + f.height };
  });
  edgeRef.current = {
    enabled: !onMorePage && !isRecording && !modeInfo?.ratio && countdown === null && stops.length > 1,
    current: shownRatio,
    stops: stops.map(({ key, dy }) => ({ key, dy })),
  };
  hapticsRef.current = settings.haptics;
  setVibration(settings.haptics);
  const resetKey = `${shownRatio}|${settings.cameraLayout}|${width}x${height}`;
  if (edgeReset.current !== resetKey) {
    // A new ratio is showing: the dragged-out edge is now the real one.
    edgeReset.current = resetKey;
    edgeGrow.setValue(0);
  }
  // While dragging, the picture's top and bottom move together from this ratio's place to the next one's.
  const range = stops.length > 1 ? stops : [{ dy: -1, top: frame.top, bottom: frameBottom }, { dy: 1, top: frame.top, bottom: frameBottom }];
  const liveTop = edgeGrow.interpolate({ inputRange: range.map((s) => s.dy), outputRange: range.map((s) => s.top), extrapolate: 'clamp' });
  const liveBottom = edgeGrow.interpolate({ inputRange: range.map((s) => s.dy), outputRange: range.map((s) => s.bottom), extrapolate: 'extend' });
  const liveHeight = Animated.subtract(liveBottom, liveTop);
  // The camera picture keeps covering the moving frame: it grows with it instead of leaving black.
  const tall = streamTall;
  const liveBoxW = liveHeight.interpolate({ inputRange: [0, width * tall, width * tall * 4], outputRange: [width, width, width * 4] });
  const liveBoxH = Animated.multiply(liveBoxW, tall);
  const liveBox = {
    width: liveBoxW,
    height: liveBoxH,
    left: Animated.multiply(Animated.subtract(liveBoxW, width), -0.5),
    top: Animated.multiply(Animated.subtract(liveBoxH, liveHeight), -0.5),
  };
  pickRatioRef.current = (key) => {
    setRatioKey(key);
  };
  tapRef.current = (x, y) => tapToFocus(x, y);

  const openFilters = () => {
    closeBeauty();
    amountsBefore.current = luts.amounts;
    adjustBefore.current = adjust;
    setFilterDraft(filter);
    setFilterOpen(true);
  };
  const openBeauty = () => {
    if (filterOpen) keepFilter();
    setBeautyOpen(true);
  };
  const nextGrid = () => settings.set('gridStyle', nextOf(GRID_STYLES, settings.gridStyle));
  const resolutionOptions = isVideo ? videoResolutions : photoSizes.map((p) => p.label);
  const setResolution = (r: string) => settings.set(isVideo ? 'videoResolution' : 'photoResolution', r);
  /** Saves a sheet choice, then closes the sheet once the picked card has bounced. */
  const onOff = (v: boolean) => (v ? 'On' : 'Off');

  // Every button the top row can hold. The user picks four of them in Settings.
  const topButtons: Record<string, ReactNode> = {
    Flash: flashOptions(facing === 'front').length > 1 && <RoundIcon label="Flash" icon={flash === 'off' ? ZapOff : Zap} onPress={() => setSheet('flash')} active={flash === 'on' || ringOn} motion="zap" />,
    HDR: mode === 'Photo' && <Chip label="HDR" active={settings.mergeHdr} onPress={() => settings.set('mergeHdr', !settings.mergeHdr)} />,
    Resolution: !modeInfo?.fixedSize && <Chip label={resolution} onPress={() => setSheet('resolution')} />,
    Ratio: !modeInfo?.ratio && <Chip label={ratioKey} onPress={() => setSheet('ratio')} />,
    Timer: <RoundIcon label="Timer" icon={Timer} onPress={() => setSheet('timer')} active={timer > 0} motion="wiggle" />,
    Filters: !modeInfo?.noFilter && <RoundIcon label="Filters" icon={Sparkles} onPress={openFilters} active={looksFor(filter) !== 'Original'} motion="zap" />,
    Beauty: !modeInfo?.noFilter && !isAi && <RoundIcon label="Beauty" icon={Smile} onPress={openBeauty} active={isBeautyOn(beauty.values, fullLooks)} motion="nod" />,
    Grid: <RoundIcon label="Grid" icon={Grid3x3} onPress={nextGrid} active={settings.gridStyle !== 'Off'} />,
    Settings: <RoundIcon label="Settings" icon={Settings} onPress={() => staysHere() || onOpenSettings()} motion="spin" />,
  };
  const topGroup = (names: string[], right = false) => (
    <View style={[styles.topGroup, right && styles.topGroupRight]}>
      {names.map((n) => (
        <View key={n}>{topButtons[n]}</View>
      ))}
    </View>
  );


  const obs = useObs();
  const streamWake = useRef(() => {});
  // Going live ends a recording that was started here: the phone is locked on the stream screen until Pause. One of OneClick goes on.
  useEffect(() => {
    if (onAir && isRecording && !live.current) handleShutter();
  }, [onAir]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stream to Laptop / OBS: the laptop panel moves the same controls as the buttons here, and sees what they show.
  const [zoomNow, setZoomNow] = useState(1);
  useEffect(() => zoom.subscribe(() => setZoomNow(zoom.get())), [zoom]);
  const handler = (c: StreamCommand) => {
    if (c.record?.on) void recordLive(c.record.take, c.record.project ?? '');
    else if (c.record && live.current?.id === c.record.take) stopLive();
    if (typeof c.filter === 'string' && looksFor(c.filter) === c.filter && (LOOK_NAMES.includes(c.filter) || luts.find(c.filter))) {
      setFilterOpen(false);
      setFilter(c.filter);
      lastFilter = c.filter;
    }
    if (c.beauty && BEAUTY_CONTROLS.some((b) => b.key === c.beauty!.key)) beauty.set(c.beauty.key as BeautyKey, c.beauty.value);
    if (c.beautyReset) beauty.reset();
    if ((c.facing === 'front' || c.facing === 'back') && c.facing !== facingRef.current) flipCamera();
    if (typeof c.zoom === 'number') zoom.set(Math.round(clampZoom(c.zoom, topZoomRef.current, lowZoomRef.current) * 10) / 10);
    if (typeof c.ev === 'number') changeBrightness(Math.max(-1, Math.min(1, c.ev)));
    if (typeof c.wb === 'string' && WHITE_VALUES.includes(c.wb)) setWhite(c.wb);
    if (typeof c.focusLock === 'boolean') {
      focusOn(0.5, 0.5, { x: width / 2, y: frame.top + frame.height / 2 }, c.focusLock);
      fadeRing(c.focusLock);
    }
  };
  // Without the camera permission there is no camera to steer. With no handler, OneClick hears that its recording is lost.
  setCameraHandler(cameraAllowed ? handler : null);
  useEffect(() => () => setCameraHandler(null), []);
  useEffect(() => {
    if (!cameraAllowed) return;
    reportCamera({
      filter,
      filters: [...LOOK_NAMES.map((f) => ({ value: f, label: f })), ...luts.luts.map((l) => ({ value: l.path, label: l.name }))].filter((f) => looksFor(f.value) === f.value),
      beauty: beauty.values,
      beautyControls: BEAUTY_CONTROLS,
      facing,
      zoom: zoomNow,
      maxZoom: topZoom,
      ev: brightness,
      wb: white,
      wbChoices: WHITE_VALUES,
      focusLocked: focus?.locked ?? false,
    });
  }, [cameraAllowed, filter, luts.luts, fullLooks, beauty.values, facing, zoomNow, topZoom, brightness, white, focus?.locked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => reportCamera(null), []);
  useEffect(() => {
    if (cameraAllowed) reportRecords(canShots && !settings.streamMicOnly);
  }, [cameraAllowed, canShots, settings.streamMicOnly]);

  // Below the last hook, not above it. With a return above a hook, the first drawing without the permission has
  // fewer hooks than the next one with it, and React stops the app: every new install closed at its first start.
  if (!cameraAllowed) {
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top }]}>
        <View style={styles.blockedIcon}>
          <AnimatedIcon icon={CameraOff} size={32} color={ACCENT} strokeWidth={1.75} motion="wiggle" />
        </View>
        <Text style={styles.title}>Turn on the camera</Text>
        <Text style={styles.body}>Creator Camera needs camera access to show the preview and shoot.</Text>
        <Button mode="contained" buttonColor={ACCENT} textColor="#000" onPress={onOpenPermissions} style={styles.permButton}>
          Review permissions
        </Button>
      </View>
    );
  }

  return (
    <View style={styles.root} onLayout={(e) => setHeight(e.nativeEvent.layout.height)} onTouchStart={() => streamWake.current()} {...swipe.panHandlers}>
      {/* The picture, with everything drawn on it, in the exact shape that is saved. The camera is off on the More page. */}
      {!onMorePage && (
        <Animated.View style={[styles.frame, { top: liveTop, height: liveHeight }]}>
          <LookView
            ref={lens}
            // Video draws the look itself, on the screen and in the file.
            matrix={liveLook ? null : look}
            lut={liveLook ? null : lut}
            lutAmount={lutAmount}
            smooth={liveLook ? 0 : smooth}
            shape={liveLook ? null : shape}
            makeup={liveLook ? null : paint}
            fx={liveLook ? null : fx}
            compare={liveLook ? 0 : compareNow}
            style={StyleSheet.absoluteFill}
          >
            {isStudio ? (
              // Video keeps its whole 16:9 picture and lets the screen cut it, like the normal camera below.
              <Animated.View style={liveLook ? [styles.camera, liveBox] : StyleSheet.absoluteFill}>
              <StudioView
                key={mode}
                ref={studio}
                style={StyleSheet.absoluteFill}
                mode={mode}
                blur={portraitBlur / 100}
                front={facing === 'front'}
                torch={torch}
                flashAuto={camFlash !== 'off'} // this camera has no forced flash, so On fires when the scene needs it
                shape={SHAPES[shownRatio] ?? width / height}
                photoSize={photoSize?.size} // always sent: the largest may be a hidden size (HdPhoto) the camera only uses when asked
                quality={quality}
                raw={isPro && raw}
                hdr={settings.mergeHdr}
                pro={pro}
                recordSound={settings.recordAudio}
                clickSound={settings.shutterSound}
                speed={speeds['Time Lapse']}
                video={liveLook ? videoValues : undefined}
                stamp={stamp || null}
                tools={proTools}
                compare={liveLook ? compareNow : 0}
                onStudio={(e) => onStudio(e.nativeEvent)}
              />
              </Animated.View>
            ) : (
              // No zoom prop here: LookView moves the zoom, see zoomTo
              <Animated.View style={[styles.camera, liveBox]}>
              <CameraView
                ref={camera}
                style={StyleSheet.absoluteFill}
                facing={facing}
                flash={torch ? 'off' : camFlash} // the light is already on; firing the flash too would make it blink
                enableTorch={torch}
                ratio={streamRatio}
                // The camera already uses its largest size by default, so only a smaller choice needs a restart.
                pictureSize={photoSize === photoSizes[0] ? undefined : photoSize?.size}
                onCameraReady={async () => {
                  sendWhite();
                  const sizes = await camera.current?.getAvailablePictureSizesAsync();
                  if (sizes?.length) setRawSizes(sizes.join(','));
                }}
                mode={isVideo ? 'video' : 'picture'}
                videoQuality={mode === 'Slow Motion' ? '1080p' : settings.videoResolution === '4K' ? '2160p' : settings.videoResolution === '720p' ? '720p' : '1080p'}
                videoStabilizationMode={settings.stabilization.toLowerCase() as 'auto' | 'standard' | 'cinematic' | 'off'}
                mute={!settings.recordAudio || (!liveLook && micMuted)}
                mirror={settings.mirrorFront}
                autofocus={settings.autofocus ? 'on' : 'off'}
              />
              </Animated.View>
            )}
          </LookView>

          {/* Rule-of-thirds grid */}
          {GRID_LINES[settings.gridStyle] && (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {GRID_LINES[settings.gridStyle].map((f) => (
                <View key={`v${f}`} style={[styles.gridLine, styles.gridV, { left: `${f * 100}%` }]} />
              ))}
              {GRID_LINES[settings.gridStyle].map((f) => (
                <View key={`h${f}`} style={[styles.gridLine, styles.gridH, { top: `${f * 100}%` }]} />
              ))}
            </View>
          )}

          {settings.levelLine && !onMorePage && !isScan && mode !== 'Panorama' && <LevelLine />}

          {/* The ratio the edge is on, big in the middle while dragging */}
          {/* Always mounted, so its fade is ready before the first drag. */}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { opacity: edgeShow }]}>
            <Text style={styles.ratioBig}>{edgeLabel ?? ''}</Text>
          </Animated.View>

          {/* Curved corners, each set in Settings (square by default). Preview only: saved files stay rectangles. */}
          <CurvedCorners radii={settings.previewCorners.map((v) => v * 0.4) as [number, number, number, number]} />
        </Animated.View>
      )}

      {/* Tap anywhere on the preview to focus there */}
      <Pressable
        style={StyleSheet.absoluteFill}
        delayLongPress={450}
        onLongPress={(e) => tapToFocus(e.nativeEvent.locationX, e.nativeEvent.locationY, true)}
        onPress={(e) => {
          const wasBlocked = blockedRef.current;
          tapToFocus(e.nativeEvent.locationX, e.nativeEvent.locationY);
          // "Tap Screen to Shoot": a tap also takes a photo (not in video modes, not when closing a panel).
          if (settings.tapToShoot && !wasBlocked && !isVideo && !isSession && !isScan) handleShutter();
        }}
      />

      {/* A strip along the picture's bottom edge: drag it down for a taller ratio, up for a shorter one. */}
      {edgeRef.current.enabled && (
        <View style={[styles.edgeStrip, { top: edgeY - EDGE_GRAB }]} {...edgeDrag.panHandlers}>
          <Animated.View style={[styles.edgeHandle, edgeLabel ? null : styles.hidden, { transform: [{ translateY: edgeGrow }] }]} />
        </View>
      )}

      {/* Image Background: the camera's shape can be dragged and pinched, also while recording. */}
      {isBackdrop && !blockedRef.current && (
        <BoxOverlay
          kind={backdrop.kind}
          place={backdrop.place}
          picture={{ ...cameraBox, top: frame.top + cameraBox.top }}
          seen={{ left: 0, top: frame.top, width, height: frame.height }}
          onMove={moveBox}
          onDone={(place) => {
            moveBox(place);
            backdrop.set({ place });
          }}
          onTap={(spot, at) => focusOn(spot.x, spot.y, at, false)}
        />
      )}
      {isDual && !beautyOpen && !filterOpen && (settings.dualShowLayouts || settings.dualShowShape) && (
        <DualBar
          choice={dual}
          showLayouts={settings.dualShowLayouts}
          showShape={settings.dualShowShape}
          bottom={controlsHeight + (fullView ? TOP_BAR_HEIGHT : 0) + 10}
          onChange={changeDual}
        />
      )}
      {isBackdrop && !beautyOpen && !filterOpen && (
        <BackdropBar
          kind={backdrop.kind}
          recording={isRecording}
          bottom={controlsHeight + (fullView ? TOP_BAR_HEIGHT : 0) + 10}
          onKind={(kind) => backdrop.set({ kind })}
          onPicture={(picture) => backdrop.set({ picture })}
        />
      )}
      {stripShown && (
        <FolderChip vlog={vlog} bottom={controlsHeight + (fullView ? TOP_BAR_HEIGHT : 0) + 10} onPress={() => setVlogOpen(true)} />
      )}

      {/* Focus circle at the tap point, with the brightness sun and the white balance button */}
      {focus && !onMorePage && (
        <FocusRing
          key={focus.id}
          x={focus.x}
          y={focus.y}
          id={focus.id}
          shown={focusAnim}
          brightness={brightness}
          showSun={!isPro}
          locked={focus.locked}
          shape={settings.focusShape}
          color={focusHex(settings.focusColor)}
          white={white}
          onWhitePress={() => {
            keepRing();
            setWhiteOpen((o) => !o);
          }}
        />
      )}

      {focus?.locked && !onMorePage && <LockTag top={Math.max(frame.top, insets.top + TOP_BAR_HEIGHT) + 10} id={focus.id} color={focusHex(settings.focusColor)} />}

      {/* Portrait and Video Portrait: how much the background is blurred, live and in the saved photo. */}
      {hasBlur && !onMorePage && !(isRecording && !liveLook) && !beautyOpen && !filterOpen && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: controlsHeight + (fullView ? TOP_BAR_HEIGHT : 0) + 8 }}>
          <BeautySlider name="Background blur" value={portraitBlur} onChange={setPortraitBlur} />
        </View>
      )}

      {whiteOpen && !onMorePage && (
        <WhiteBalanceBar value={white} onChange={setWhite} bottom={controlsHeight + 12} width={width} />
      )}

      {ringOn && !onMorePage && (
        <RingLight
          width={width}
          height={height}
          top={insets.top + TOP_BAR_HEIGHT + 8}
          bottom={controlsHeight + 8}
          colour={ringColour}
          onColour={setRingColour}
        />
      )}

      {/* White flash when a photo is taken */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.flash, { opacity: flashOpacity }]} />

      {!onMorePage && proTools.histogram && (
        <Histogram top={(fullView ? insets.top + 8 : Math.max(frame.top, insets.top + TOP_BAR_HEIGHT)) + (settings.prompterOn ? 290 : 48)} right={12} />
      )}

      {/* Teleprompter: a view over the camera, so it is never in the saved video. */}
      {!onMorePage && liveLook && settings.prompterOn && !filterOpen && !beautyOpen && (
        <TeleprompterOverlay
          script={settings.prompterScript}
          speed={settings.prompterSpeed}
          size={settings.prompterSize}
          mirror={settings.prompterMirror}
          manual={settings.prompterManual}
          running={isRecording && !isPaused}
          restartKey={takeNumber}
          top={(fullView ? insets.top + 8 : Math.max(frame.top, insets.top + TOP_BAR_HEIGHT)) + 48}
          onEdit={() => setScriptOpen(true)}
        />
      )}

      {/* Top bar: the only row at the top. While recording it shows just the timer. */}
      {!onMorePage && (
        <View
          pointerEvents="box-none"
          style={[
            styles.topBar,
            // Full View: the row sits on the bottom of the picture, just above the controls, so the top stays clear.
            fullView ? [styles.topBarLow, { top: controlsTop - TOP_BAR_HEIGHT }] : { paddingTop: insets.top },
          ]}
        >
          {isRecording ? (
            <View key="recording" style={styles.recRow}>
              <View style={styles.recPill}>
                <Animated.View style={[styles.recDot, { opacity: recPulse }]} />
                <RecTimer
                  running={isRecording}
                  pausedRef={isPausedRef}
                  style={styles.recText}
                  format={(time) => (mode === 'Time Lapse' ? `${time}  →  ${lapse.toFixed(1)}s clip` : liveLook && videoValues.limit ? `${time} / ${settings.stopAfter}` : time)}
                />
              </View>
              {settings.recordAudio && mode !== 'Time Lapse' && (
                <View style={styles.waveSlot} pointerEvents="none">
                  <MicMeter muted={micMuted} probe={!liveLook && !micMuted} />
                </View>
              )}
            </View>
          ) : (
            <>
              {topGroup(settings.topButtons.slice(0, 2))}
              <RoundIcon label="Quick settings" icon={ChevronUp} onPress={() => setSheet('quick')} motion="nod" />
              {topGroup(settings.topButtons.slice(2, 4), true)}
            </>
          )}
        </View>
      )}

      {/* Beauty, one tap away in every photo and video mode: a small button at the bottom left of the picture.
          It moves up over the Pro ruler and the Dual Video / Image BG bars, so it never covers their buttons. */}
      {!onMorePage && !modeInfo?.noFilter && !isRecording && !filterOpen && !isAi && (
        <View style={[styles.sideButtons, { top: Math.min(Math.min(frame.top + frame.height - coveredByControls, fullView ? controlsTop - TOP_BAR_HEIGHT : Infinity) - (hasBlur && !beautyOpen ? 146 : 46) - (beautyOpen ? 0 : proKey ? 100 : (isDual && (settings.dualShowLayouts || settings.dualShowShape)) || isBackdrop ? 56 : 0), stripShown ? controlsTop - (fullView ? TOP_BAR_HEIGHT : 0) - 100 : Infinity) }]}>
          <SideButton label="Beauty" icon={WandSparkles} on={isBeautyOn(beauty.values, fullLooks) || beautyOpen} onPress={beautyOpen ? closeBeauty : openBeauty} motion="wiggle" />
        </View>
      )}

      {/* The video editor, at the bottom right of the picture, across from Beauty. */}
      {!onMorePage && !isRecording && !filterOpen && !beautyOpen && !onAir && !isAi && (
        <View style={[styles.sideButtons, styles.sideButtonsRight, { top: Math.min(Math.min(frame.top + frame.height - coveredByControls, fullView ? controlsTop - TOP_BAR_HEIGHT : Infinity) - (hasBlur ? 146 : 46) - (proKey ? 100 : (isDual && (settings.dualShowLayouts || settings.dualShowShape)) || isBackdrop ? 56 : 0), stripShown ? controlsTop - (fullView ? TOP_BAR_HEIGHT : 0) - 100 : Infinity) }]}>
          <SideButton label="Studio, edit videos" icon={Clapperboard} on={false} onPress={() => staysHere() || onOpenStudio()} motion="wiggle" />
        </View>
      )}

      {/* AI Beauty: the before / after line, over the part of the picture the controls leave free. */}
      {compareNow > 0 && !filterOpen && (
        <CompareLine value={compareNow} onChange={setCompare} width={width} top={frame.top} height={Math.min(frame.top + frame.height, height - bottomHeight) - frame.top} />
      )}

      {/* Self-timer countdown */}
      {countdown !== null && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <Animated.Text
            style={[
              styles.countdown,
              {
                opacity: countAnim.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0.2] }),
                transform: [{ scale: countAnim.interpolate({ inputRange: [0, 1], outputRange: [1.6, 0.9] }) }],
              },
            ]}
          >
            {countdown}
          </Animated.Text>
        </View>
      )}

      {/* "Switch to front camera" notice */}
      {flipNotice && (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { opacity: noticeAnim }]}>
          <View style={styles.flipBubble}>
            <AnimatedIcon icon={SwitchCamera} size={30} motion="spin" trigger={flipNotice} />
          </View>
          <Text style={styles.flipText}>
            Switch to{'\n'}
            {flipNotice === 'front' ? 'Front' : 'Back'} Camera
          </Text>
        </Animated.View>
      )}

      {!onMorePage && (slowing !== null || vlog.exporting !== null || savingVideos > 0 || !!hint) && (
        <View pointerEvents="box-none" style={[styles.savingPill, styles.savingRow, { top: Math.max(frame.top, insets.top + TOP_BAR_HEIGHT) + 10 }]}>
          <Text style={styles.savingText}>
            {slowing !== null ? `Making slow motion… ${slowing}%` : vlog.exporting !== null ? `Joining clips… ${vlog.exporting}%` : hint || 'Adding filter to video…'}
          </Text>
          {slowing === null && vlog.exporting !== null && (
            <Pressable onPress={cancelJoin} hitSlop={10} style={styles.cancelJoin} accessibilityRole="button" accessibilityLabel="Cancel joining">
              <Text style={styles.cancelJoinText}>Cancel</Text>
            </Pressable>
          )}
        </View>
      )}

      {onMorePage ? (
        <Animated.View style={[styles.morePage, { opacity: pageAnim, paddingTop: insets.top + 8 }]}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.moreScroll}>
            <View style={styles.moreHead}>
              <Text style={styles.moreTitle}>Modes</Text>
              <Pressable onPress={() => setModesOpen(true)} hitSlop={12} style={styles.customize} accessibilityRole="button" accessibilityLabel="Customize">
                <AnimatedIcon icon={SlidersHorizontal} size={16} color={ACCENT} motion="wiggle" />
                <Text style={styles.customizeText}>Customize</Text>
              </Pressable>
            </View>
            <View style={[styles.moreGrid, styles.center]}>
              {[...layout.row, ...layout.more].map((name) => {
                const m = findMode(name)!;
                return <QuickTile key={name} icon={m.icon} name={name} motion={m.motion} onPress={() => staysHere() || setPicked(name)} />;
              })}
            </View>
          </ScrollView>
        </Animated.View>
      ) : (
        <View style={styles.spacer} pointerEvents="none" />
      )}

      {/* Bottom controls. Their empty top runs over the clip strip and the shape bar, so it lets touches through. */}
      <View pointerEvents="box-none" onLayout={(e) => setBottomHeight(e.nativeEvent.layout.height)} style={[styles.bottom, { paddingBottom: insets.bottom + 18, transform: [{ translateY: -keyboard }] }]}>
        {beautyOpen ? (
          <BeautyPanel beauty={beauty} selected={beautyKey} onSelect={setBeautyKey} onClose={closeBeauty} full={fullLooks} />
        ) : filterOpen ? (
          <FilterPanel
            luts={luts}
            value={looksFor(filterDraft)}
            full={fullLooks}
            onChange={setFilterDraft}
            sample={liveSample ?? lastUnfiltered}
            adjust={adjust}
            onAdjust={setAdjust}
            onPeek={setPeek}
            onCancel={() => {
              setFilterOpen(false);
              setPeek(null);
              setAdjust(adjustBefore.current);
              // The look that was in use may have been deleted here.
              const back = filter.endsWith('.lut') && !luts.find(filter) ? 'Original' : filter;
              setFilter(back);
              setFilterDraft(back);
              if (amountsBefore.current) luts.setAmounts(amountsBefore.current);
            }}
            onKeep={keepFilter}
          />
        ) : (
          <View pointerEvents="box-none" style={[styles.controls, onMorePage && styles.controlsSmall]}>
            {isAi ? (
              <AiBeautyPanel
                beauty={beauty}
                makeup={makeup}
                selected={beautyKey}
                onSelect={setBeautyKey}
                video={aiVideo}
                onVideo={setAiVideo}
                photos={phone().liveLooks}
                recording={isRecording || taking}
                comparing={compare > 0}
                onCompare={() => setCompare((c) => (c > 0 ? 0 : 0.5))}
                filterOn={filter !== 'Original'}
                onFilters={openFilters}
              />
            ) : isPro ? (
              <>
                {shownKey && (
                  <StepRuler
                    key={shownKey}
                    name={PRO_NAMES[shownKey]}
                    steps={PRO[shownKey].filter((v) => v !== 'Auto')}
                    auto={shownKey === 'EV' ? '0.0' : 'Auto'}
                    value={proValues[shownKey]}
                    label={shownKey === 'WB' ? (v) => (v === 'Auto' ? v : whiteName(v)) : undefined}
                    onChange={(v) => setProValues((p) => ({ ...p, [shownKey]: v }))}
                  />
                )}
                <View style={styles.proButtons}>
                  {proKeys(PRO_KEYS, manual).map((k) => {
                    const on = shownKey === k;
                    return (
                      <Pressable key={k} onPress={() => setProKey(on ? null : k)}>
                        <View style={[styles.proCircle, on && styles.proCircleOn]}>
                          <Text style={[styles.proCircleKey, on && { color: ACCENT }]}>{k}</Text>
                          <Text style={styles.proCircleVal}>{proValues[k]}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  {canRaw && (
                    <Pressable onPress={() => setRaw((r) => !r)} accessibilityRole="button" accessibilityLabel={`RAW, ${onOff(raw)}`}>
                      <View style={[styles.proCircle, raw && styles.proCircleOn]}>
                        <Text style={[styles.proCircleKey, raw && { color: ACCENT }]}>RAW</Text>
                        <Text style={styles.proCircleVal}>{onOff(raw)}</Text>
                      </View>
                    </Pressable>
                  )}
                </View>
              </>
            ) : onMorePage ? null : code ? (
              <View style={styles.codeCard}>
                <Text style={styles.codeText} numberOfLines={3} selectable={!isComputerCode(code)}>{isComputerCode(code) ? `OneClick on ${computerName(code)}` : code}</Text>
                <View style={styles.codeRow}>
                  {/^https?:\/\//i.test(code) && (
                    <CodeButton icon={ExternalLink} label="Open" onPress={() => Linking.openURL(code).catch(() => showToast('error', 'Could not open this link'))} />
                  )}
                  {/* This code holds the key of the computer, so it is not copied or shared. */}
                  {isComputerCode(code) && (
                    <CodeButton icon={MonitorSmartphone} label="Connect" onPress={() => {
                      setCode(null);
                      showToast('info', 'Connecting…');
                      connectComputer(code).then(
                        (name) => {
                          // Linked: the live picture goes to OneClick at once, so nobody has to find the switch in the settings.
                          try {
                            startToComputer(settings, code);
                          } catch {}
                          showToast('success', `Connected with ${name}`, 'Live in OneClick is on. Switch it off in Settings, Video.');
                        },
                        (e) => showToast('error', 'Not connected', messageOf(e)),
                      );
                    }} />
                  )}
                  {!isComputerCode(code) && <CodeButton icon={Copy} label="Copy" onPress={() => {
                      copyText(code);
                      showToast('success', 'Copied');
                    }} />}
                  {!isComputerCode(code) && <CodeButton icon={Share2} label="Share" onPress={() => Share.share({ message: code }).catch(() => {})} />}
                  <CodeButton icon={X} label="Close" onPress={() => setCode(null)} />
                </View>
              </View>
            ) : !hasZoom ? null : (
              <View style={styles.stretch}>
                {SPEEDS[mode] && !isRecording && !zoomOpen && (
                  <View style={styles.speedRow}>
                    {SPEEDS[mode].map((v) => (
                      <Chip
                        key={v}
                        label={mode === 'Slow Motion' ? `1/${v}×` : `${v}×`}
                        active={speeds[mode] === v}
                        onPress={() => setSpeeds((all) => ({ ...all, [mode]: v }))}
                      />
                    ))}
                  </View>
                )}
                <ZoomControl zoom={zoom} max={topZoom} min={lowZoom} expanded={zoomOpen} onExpandedChange={setZoomOpen} />
              </View>
            )}

            {/* Mode carousel: selected mode slides to the centre */}
            {!zoomOpen && !isRecording && (
              <View style={styles.modeWindow}>
                <Animated.View
                  style={[styles.modeTrack, { paddingLeft: width / 2 - MODE_WIDTH / 2, transform: [{ translateX: modeX }] }]}
                >
                  {row.map((m, i) => {
                    const on = i === modeIndex;
                    const name = on ? picked : m; // a mode opened from More shows its own name there
                    const label = findMode(name)?.short ?? name;
                    return (
                      <Pressable key={m} onPress={() => selectMode(i)} style={styles.modeItem}>
                        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.modeText, on && styles.modeTextOn]}>
                          {label}
                        </Text>
                        {i === moreIndex && <AnimatedIcon icon={Menu} size={14} color={on ? ACCENT : '#FFF'} trigger={on} />}
                      </Pressable>
                    );
                  })}
                </Animated.View>
                <View style={styles.modeLine} />
              </View>
            )}
          </View>
        )}

        <ShutterRow
          isRecording={isRecording}
          isPaused={isPaused}
          canPause={canPause}
          micMuted={micMuted}
          showMute={settings.recordAudio && mode !== 'Time Lapse'}
          liveLook={liveLook}
          isVideo={isVideo}
          taking={taking}
          hideShutter={onMorePage || isScan}
          hideFlip={onMorePage || !(phone().back && phone().front)}
          isDual={isDual}
          flipKey={isDual ? String(dual.swap) : facing}
          innerColor={innerColor}
          thumbScale={thumbScale}
          lastShot={lastShot}
          onShutter={handleShutter}
          onPause={togglePause}
          onMute={toggleMute}
          onFlip={isDual ? () => changeDual({ swap: !dual.swap }) : flipCamera}
          onGallery={() => staysHere() || openGallery()}
        />
      </View>

      {canShots && shot && !filterOpen && !beautyOpen && (
        <ShotBanner picked={shot} top={Math.max(frame.top, insets.top + TOP_BAR_HEIGHT) + 10} recording={isRecording} onClear={() => setShot(null)} />
      )}

      {/* Bottom sheets */}
      <PickSheets
        open={sheet}
        onClose={() => setSheet(null)}
        flash={flash}
        front={facing === 'front'}
        onFlash={setFlash}
        timer={timer}
        onTimer={setTimer}
        ratioKey={ratioKey}
        onRatio={setRatioKey}
        resolution={resolution}
        onResolution={setResolution}
        isVideo={isVideo}
        videoResolutions={videoResolutions}
        photoSizes={photoSizes}
      />

      <QuickSheet
        visible={sheet === 'quick'}
        onClose={() => setSheet(null)}
        flash={flash}
        front={facing === 'front'}
        onFlash={setFlash}
        timer={timer}
        onTimer={setTimer}
        white={white}
        onWhite={setWhite}
        ratioKey={!modeInfo?.ratio ? ratioKey : null}
        onRatio={setRatioKey}
        resolution={!modeInfo?.fixedSize ? resolution : null}
        resolutionOptions={resolutionOptions}
        onResolution={setResolution}
        isPhoto={mode === 'Photo'}
        isVideo={isVideo}
        liveLook={liveLook}
        filterName={luts.nameOf(filter)}
        filterOn={filter !== 'Original'}
        beautyOn={modeInfo?.noFilter ? null : isBeautyOn(beauty.values, fullLooks)}
        onFilters={openFilters}
        onBeauty={openBeauty}
        onScript={() => setScriptOpen(true)}
        onShots={canShots ? () => setShotsOpen(true) : null}
        shotOn={!!shot}
        onAllSettings={onOpenSettings}
      />

      {vlogOpen && <VlogLibrary vlog={vlog} onClose={closeVlog} onExport={exportClips} onEdit={(id) => staysHere() || onOpenStudio(id)} />}
      <ScriptSheet visible={scriptOpen} onClose={() => setScriptOpen(false)} />
      <ShotSheet visible={shotsOpen} onClose={() => setShotsOpen(false)} picked={shot} onPick={setShot} />
      <ShotDone picked={shotTake?.picked ?? null} visible={!!shotTake} onSend={sendTake} onAgain={() => setShotTake(null)} />
      <ModeEditor visible={modesOpen} onClose={() => setModesOpen(false)} />
      <ToastHost top={Math.max(frame.top, insets.top + TOP_BAR_HEIGHT) + 10} />
      {onAir ? <StreamLock obs={obs} since={liveSince} onStop={stopLive} /> : <StreamLive obs={obs} wake={streamWake} keepOn={isRecording} paused />}
    </View>
  );
}
