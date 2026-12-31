import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import { Appbar, PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LaunchSplash } from './src/components/LaunchSplash';
import { PaperIcon } from './src/components/PaperIcon';
import { useAppPermissions } from './src/features/permissions/useAppPermissions';
import { CameraScreen } from './src/features/camera/CameraScreen';
import { StreamSync, useOnAir, usePreview } from './src/features/stream/streamControl';
import { CameraSettingsScreen } from './src/features/settings/SettingsScreen';
import { GalleryScreen } from './src/features/gallery/GalleryScreen';
import { StudioScreen } from './src/features/studio/StudioScreen';
import { CameraSettingsProvider } from './src/features/settings/CameraSettings';
import { CameraSessionProvider } from './src/features/settings/CameraSession';
import { PermissionsScreen } from './src/features/permissions/PermissionsScreen';
import type { ThemeMode } from './src/features/theme/ThemeScreen';
import { UpdateDialog } from './src/features/update/components/UpdateDialog';
import { updateOnStart } from './src/features/update/update';
import { createTheme, SEED_COLORS } from './src/theme/createTheme';

const ROUTES = [
  { key: 'camera', title: 'Camera', focusedIcon: 'camera', unfocusedIcon: 'camera-outline' },
  { key: 'theme', title: 'Theme', focusedIcon: 'palette', unfocusedIcon: 'palette-outline' },
  { key: 'gallery', title: 'Gallery', focusedIcon: 'image', unfocusedIcon: 'image-outline' },
  { key: 'studio', title: 'Studio', focusedIcon: 'movie', unfocusedIcon: 'movie-outline' },
];

// Keep the native logo splash up until the animated copy of it is on screen.
void SplashScreen.preventAutoHideAsync();

// Paper draws its own icons (back arrow, check marks) through the same animated Lucide set.
const paperSettings = { icon: PaperIcon };

export default function App() {
  const systemScheme = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>('dark');
  const [seed, setSeed] = useState<string>(SEED_COLORS[0].hex);
  const [index, setIndex] = useState(0);
  const [studioFolder, setStudioFolder] = useState<string>(); // the vlog folder the studio opens with
  const [studioFiles, setStudioFiles] = useState<string[]>(); // or gallery items for a new project
  // The camera starts behind the logo animation and is ready when the animation ends.
  const [splashDone, setSplashDone] = useState(false);
  const permissions = useAppPermissions();
  // The camera opens straight away. The permissions page opens only when asked for from the camera or settings.
  const [showPermissions, setShowPermissions] = useState(false);
  // First launch: ask for every permission once with the system pop-ups, on top of the camera.
  const askedOnStart = useRef(false);
  useEffect(() => {
    if (!splashDone || askedOnStart.current || permissions.isLoading || !permissions.hasUnasked) return;
    askedOnStart.current = true;
    void permissions.requestAll();
  }, [splashDone, permissions.isLoading, permissions.hasUnasked, permissions.requestAll]);

  useEffect(() => {
    if (splashDone) void updateOnStart();
  }, [splashDone]);
  const [recording, setRecording] = useState(false);

  // Live: the phone stays on the camera, where the stream screen covers everything until Pause.
  const onAir = useOnAir();
  useEffect(() => {
    if (!onAir) return;
    setIndex(0);
    setShowPermissions(false);
  }, [onAir]);
  // The camera runs only on its own screen. So a new preview opens that screen once, for example after the switch in the
  // settings. Nothing is locked: from there every other page can be opened again.
  const preview = usePreview();
  useEffect(() => {
    if (preview) setIndex(0);
  }, [preview]);

  const isDark = mode === 'system' ? systemScheme === 'dark' : mode === 'dark';
  const theme = useMemo(() => createTheme(seed, isDark), [seed, isDark]);
  const isCamera = ROUTES[index].key === 'camera';

  return (
    <SafeAreaProvider>
      <CameraSettingsProvider>
      <CameraSessionProvider>
      <StreamSync />
      <PaperProvider theme={theme} settings={paperSettings}>
        <StatusBar hidden style="light" /* full screen: a swipe from the top still shows it for a moment */ />
        <View style={[styles.fill, { backgroundColor: theme.colors.background }]}>
          {showPermissions ? (
            <>
              <Appbar.Header>
                <Appbar.Content title="Permissions" />
              </Appbar.Header>
              <PermissionsScreen
                items={permissions.items}
                onRequestAll={permissions.requestAll}
                onDone={() => setShowPermissions(false)}
              />
            </>
          ) : (
            isCamera ? (
            <CameraScreen
              permissions={permissions.byKey}
              onRecording={setRecording}
              onOpenPermissions={() => setShowPermissions(true)}
              onOpenSettings={() => setIndex(1)}
              onOpenGallery={() => setIndex(2)}
              onOpenStudio={(folder) => {
                setStudioFolder(folder);
                setStudioFiles(undefined);
                setIndex(3);
              }}
            />
          ) : ROUTES[index].key === 'gallery' ? (
            <GalleryScreen
              onBack={() => setIndex(0)}
              onOpenStudio={(files) => {
                setStudioFolder(undefined);
                setStudioFiles(files);
                setIndex(3);
              }}
            />
          ) : ROUTES[index].key === 'studio' ? (
            <StudioScreen folder={studioFolder} files={studioFiles} onBack={() => setIndex(0)} />
          ) : (
            <CameraSettingsScreen
              onBack={() => setIndex(0)}
              onOpenPermissions={() => setShowPermissions(true)}
              themeMode={mode}
              onThemeModeChange={setMode}
              seed={seed}
              onSeedChange={setSeed}
            />
          )
          )}
          <UpdateDialog hold={recording || onAir || !splashDone} />
          {!splashDone && <LaunchSplash onDone={() => setSplashDone(true)} />}
        </View>
      </PaperProvider>
      </CameraSessionProvider>
      </CameraSettingsProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
