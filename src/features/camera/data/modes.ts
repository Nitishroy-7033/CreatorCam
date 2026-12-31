import {
  Aperture,
  Camera,
  CirclePlay,
  Clapperboard,
  FileText,
  Flower,
  GalleryHorizontal,
  Hourglass,
  type LucideIcon,
  Moon,
  ScanLine,
  Sparkles,
  UserRound,
  Users,
  UserRoundCheck,
  Video,
  Wallpaper,
  WandSparkles,
} from 'lucide-react-native';

import type { IconMotion } from '../../../components/AnimatedIcon';
import { phone } from '../../settings/phone';
import { modeWorks } from '../../settings/phoneFit';

export type CameraMode = {
  name: string;
  /** Shown in the narrow mode row when the full name is too long for it. */
  short?: string;
  icon: LucideIcon;
  motion?: IconMotion;
  video?: boolean;
  /** Runs in StudioView, the app's own camera, and not in expo-camera. */
  studio?: boolean;
  /** The shutter starts it and a second press ends it. */
  session?: boolean;
  /** Filters and beauty are recorded straight into the file, so nothing is added afterwards. */
  liveLook?: boolean;
  /** This mode always has this shape. */
  ratio?: '4:3' | '16:9';
  /** This mode picks its own size, so there is nothing to choose. */
  fixedSize?: boolean;
  /** The colours matter here (or nothing is saved), so filters stay off. */
  noFilter?: boolean;
  /** Too much work per picture for 4K, so 1080p is the most. */
  max1080?: boolean;
};

/** Photos and videos with the full set of beauty tools. The camera inside is Photo or Video, picked in its panel. */
export const AI_BEAUTY = 'AI Beauty';

/** Every camera mode. Where each one shows is the user's choice; see ModeLayout. */
export const ALL_MODES: CameraMode[] = [
  { name: 'Night', icon: Moon, motion: 'wiggle', studio: true, fixedSize: true },
  { name: 'Portrait', icon: UserRound, motion: 'nod', studio: true },
  // Native, so it can use the sensor's full size (50MP and up); the expo camera stops at about 12MP.
  { name: 'Photo', icon: Camera, studio: true },
  { name: AI_BEAUTY, short: 'AI Beauty', icon: WandSparkles, motion: 'wiggle', studio: true },
  { name: 'Video', icon: Video, video: true, studio: true, session: true, liveLook: true },
  { name: 'Vlog', icon: Clapperboard, motion: 'nod', video: true, studio: true, session: true, liveLook: true },
  { name: 'Video Portrait', short: 'Portrait Vid', icon: UserRoundCheck, motion: 'nod', video: true, studio: true, session: true, liveLook: true, max1080: true },
  { name: 'Image Background', short: 'Image BG', icon: Wallpaper, video: true, studio: true, session: true, liveLook: true },
  { name: 'Pro', icon: Aperture, motion: 'spin', studio: true },
  { name: 'Panorama', icon: GalleryHorizontal, studio: true, session: true, ratio: '4:3', fixedSize: true },
  { name: 'Slow Motion', icon: CirclePlay, video: true, fixedSize: true },
  { name: 'Time Lapse', icon: Hourglass, motion: 'wiggle', video: true, studio: true, session: true, ratio: '16:9', fixedSize: true },
  { name: 'Documents', icon: FileText, motion: 'nod', studio: true, ratio: '4:3', noFilter: true },
  { name: 'Scan', icon: ScanLine, motion: 'nod', studio: true, ratio: '4:3', fixedSize: true, noFilter: true },
  { name: 'Macro', icon: Flower, motion: 'spin', studio: true },
  { name: 'Light Trails', icon: Sparkles, motion: 'zap', studio: true, session: true, fixedSize: true },
  { name: 'Dual Video', icon: Users, motion: 'nod', video: true, studio: true, session: true, ratio: '16:9', fixedSize: true },
];

export const findMode = (name: string) => ALL_MODES.find((m) => m.name === name);

/** Which modes are in the row on the camera and which are in the More menu, each in the user's order. */
export type ModeLayout = { row: string[]; more: string[] };

export const DEFAULT_MODES: ModeLayout = {
  row: ['Night', 'Portrait', 'Photo', AI_BEAUTY, 'Video', 'Pro'],
  more: ['Vlog', 'Video Portrait', 'Image Background', 'Panorama', 'Slow Motion', 'Time Lapse', 'Documents', 'Scan', 'Macro', 'Light Trails', 'Dual Video'],
};

/**
 * Makes a saved layout safe to use: unknown modes and modes this phone cannot run go, new ones join More, and the row
 * is never empty. The saved layout itself stays whole, so nothing is lost on a phone that can do more.
 */
export function cleanModes({ row, more }: ModeLayout): ModeLayout {
  const can = phone();
  const known = (list: string[]) => list.filter((name, i) => findMode(name) && modeWorks(name, can) && list.indexOf(name) === i);
  const cleanRow = known(row);
  if (!cleanRow.length) cleanRow.push('Photo');
  const cleanMore = known([...more, ...ALL_MODES.map((m) => m.name)]).filter((name) => !cleanRow.includes(name));
  return { row: cleanRow, more: cleanMore };
}
