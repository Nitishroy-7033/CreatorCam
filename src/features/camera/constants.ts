import type { CameraRatio, FlashMode } from 'expo-camera';
import { CircleDot, type LucideIcon, Zap, ZapOff } from 'lucide-react-native';

import { phone } from '../settings/phone';
import { WHITE_VALUES } from './components/FocusRing';

export const QUALITY: Record<string, number> = { High: 1, Standard: 0.8, Low: 0.6 };
/** The same three steps for HEIC. The highest step still makes much smaller files than JPEG, and lower ones lose fine detail quickly. */
export const HEIC_QUALITY: Record<string, number> = { High: 100, Standard: 90, Low: 75 };
// Grid line positions (fractions of the screen) for each grid style.
export const GRID_LINES: Record<string, number[]> = { '3x3': [1 / 3, 2 / 3], '4x4': [0.25, 0.5, 0.75], Golden: [0.382, 0.618] };

// One warm orange accent on black, as in the design.
export const ACCENT = '#FF9500';

// The last place in the mode row: a page with every mode, shown in place of the camera.
export const MORE = 'More';
export const MODE_WIDTH = 84;

// Sky, skin, leaf and wood: shown in the filter panel until there is a photo to use.
export const SAMPLE_COLORS = ['#7FB2E5', '#E3B08F', '#6F9A4E', '#6B4A35'];

// `shape` is the little outline drawn on the ratio's card: [width, height].
export const RATIOS: { key: string; ratio: CameraRatio; shape: [number, number] }[] = [
  { key: '4:3', ratio: '4:3', shape: [30, 40] },
  { key: '16:9', ratio: '16:9', shape: [24, 42] },
  { key: '1:1', ratio: '1:1', shape: [34, 34] },
  { key: 'Full', ratio: '16:9', shape: [20, 44] },
];
/** The camera's flash modes, plus 'ring': the front camera's screen ring light. */
export type FlashChoice = FlashMode | 'ring';
export const FLASH_OPTIONS: { mode: FlashChoice; label: string; icon: LucideIcon }[] = [
  { mode: 'auto', label: 'Auto', icon: Zap },
  { mode: 'on', label: 'On', icon: Zap },
  { mode: 'ring', label: 'Ring light', icon: CircleDot },
  { mode: 'off', label: 'Off', icon: ZapOff },
];
/** The flash choices for one camera: Auto and On only where it has a light, and the ring light only for the front camera. */
export function flashOptions(front: boolean) {
  const light = front ? phone().flashFront : phone().flashBack;
  return FLASH_OPTIONS.filter((o) => o.mode === 'off' || (o.mode === 'ring' ? front : light));
}
export const TIMERS = [0, 3, 5, 10];

// Height of the top row under the front-camera hole, and of zoom + modes + shutter above the navigation bar.
export const TOP_BAR_HEIGHT = 48;
export const CONTROLS_HEIGHT = 216;
/** Height of the picture for each ratio on an upright phone, as a multiple of its width. */
export const FRAME_HEIGHT: Record<string, number> = { '4:3': 4 / 3, '16:9': 16 / 9, '1:1': 1 };

// Pro values, sent to the camera by StudioView. With only ISO or S by hand, the other one follows the light.
export const PRO: Record<string, string[]> = {
  ISO: ['Auto', '100', '200', '400', '800', '1600', '3200'],
  S: ['Auto', '1/1000', '1/500', '1/250', '1/100', '1/50', '1/30', '1/15', '1/8', '1/4', '1/2', '1s'],
  EV: ['-2.0', '-1.5', '-1.0', '-0.5', '0.0', '+0.5', '+1.0', '+1.5', '+2.0'],
  WB: WHITE_VALUES,
};
export const PRO_KEYS = ['ISO', 'S', 'EV', 'WB'];
export const PRO_NAMES: Record<string, string> = { ISO: 'ISO', S: 'Shutter speed', EV: 'Exposure', WB: 'White balance' };

// How much slower Slow Motion plays, and how much faster Time Lapse does.
export const SPEEDS: Record<string, number[]> = { 'Slow Motion': [2, 4, 8], 'Time Lapse': [10, 30, 60, 120] };
/** Width divided by height of the saved picture. Full saves what the screen shows, which depends on the phone. */
export const SHAPES: Record<string, number> = { '4:3': 3 / 4, '16:9': 9 / 16, '1:1': 1 };

// The bars have no background, so text over the picture needs its own shadow to stay readable.
export const textShadow = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 5 } as const;
// One see-through grey for every button that can sit on the picture.
export const BUTTON_BG = 'rgba(40,40,42,0.55)';
export const SIDE_ON = '#FFD60A';

/** Ratios from shortest to tallest picture. Dragging the picture's bottom edge moves one step along this list. */
export const RATIO_ORDER = ['1:1', '4:3', '16:9', 'Full'];
/** How round the picture's top corners are on screen. */
export const CORNER_RADIUS = 22;
/** How far above the picture's bottom edge a finger can grab it. */
export const EDGE_GRAB = 30;
/** How close (in points) the dragged edge must come to a ratio before it catches on it. */
export const EDGE_SNAP = 22;
