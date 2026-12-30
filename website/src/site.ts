/** The things you change without touching the page itself. */

/**
 * Where the Download APK button goes. `npm run publish:github` puts the app next to the page and its name in here.
 * While this is empty the page says the download is coming soon, so no button leads nowhere.
 */
export const APK_URL: string = import.meta.env.VITE_APK_URL ?? './CreatorCamera.apk';
/** Shown under the button. `npm run publish:github` puts the real size of the file in here. */
export const APK_SIZE = import.meta.env.VITE_APK_SIZE ?? 'size shown when published';
export const APK_VERSION = import.meta.env.VITE_APK_VERSION ?? '1.0.0';

/**
 * Real screenshots or screen recordings. Put the file in public/media and name it here;
 * it then replaces the drawn screen of that mode. Upright pictures, about 1080 x 2400.
 *   { Video: '/media/video.mp4', Night: '/media/night.webp' }
 */
export const MEDIA: Record<string, string> = {};
