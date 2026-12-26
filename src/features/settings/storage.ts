import { canHeic, freeSpace } from '../../../modules/camera-looks/index';
import { type Settings, VIDEO_QUALITY } from './CameraSettings';
import { phoneVideo } from './useMicrophones';

/** Bytes that one pixel of a photo takes, by Photo Quality. A careful guess: a photo with much fine detail takes far more than a dark one. */
const JPEG_BYTES: Record<string, number> = { High: 0.4, Standard: 0.13, Low: 0.09 };
const HEIC_BYTES: Record<string, number> = { High: 0.2, Standard: 0.08, Low: 0.05 };

/** False on phones without the parts to make HEIC files, and in an app built before this existed. */
export function canSaveHeic() {
  try {
    return canHeic();
  } catch {
    return false;
  }
}

/** Bits of video per second with these settings, or 0 when the phone does not say. */
function videoBits(s: Settings) {
  if (s.videoBitrate !== 'Auto') return Number(s.videoBitrate) * 1_000_000;
  const side = s.videoResolution === '4K' ? '2160' : s.videoResolution.replace('p', '');
  return (phoneVideo().rates[side] ?? 0) * (VIDEO_QUALITY[s.videoQuality] ?? 1);
}

/** 160 becomes "2 h 40 min". */
export function hours(minutes: number) {
  const h = Math.floor(minutes / 60);
  const min = Math.floor(minutes % 60);
  return h > 0 ? `${h} h ${min} min` : `${min} min`;
}

/** What still fits on the phone, such as { free: "42 GB", fits: "About 9,200 photos or 2 h 40 min of video" }. */
export function storageLeft(s: Settings): { free: string; fits: string } | null {
  let bytes: number;
  try {
    bytes = freeSpace();
  } catch {
    return null; // an app built before this existed
  }
  const pixels = (parseFloat(s.photoResolution) || 12) * 1_000_000;
  const each = pixels * ((s.photoFormat === 'HEIC' ? HEIC_BYTES : JPEG_BYTES)[s.photoQuality] ?? JPEG_BYTES.High);
  const count = Math.floor(bytes / each);
  const photos = count >= 1000 ? Math.floor(count / 100) * 100 : count; // it is only a guess, so no exact number
  const bits = videoBits(s);
  const video = bits ? ` or ${hours((bytes * 8) / bits / 60)} of video` : '';
  const gb = bytes / 1_000_000_000;
  return { free: gb >= 10 ? `${Math.floor(gb)} GB` : `${gb.toFixed(1)} GB`, fits: `About ${photos.toLocaleString('en-US')} photos${video}` };
}
