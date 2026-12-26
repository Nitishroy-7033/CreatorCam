/** The things you change without touching the page itself. */

/**
 * Where the Download APK button goes, for example 'https://example.com/creator-camera.apk'.
 * While this is empty the page says the download is coming soon, so no button leads nowhere.
 */
export const APK_URL = '';

/**
 * Real screenshots or screen recordings. Put the file in public/media and name it here;
 * it then replaces the drawn screen of that mode. Upright pictures, about 1080 x 2400.
 *   { Video: '/media/video.mp4', Night: '/media/night.webp' }
 */
export const MEDIA: Record<string, string> = {};
