import { ArrowLeft, Camera, SlidersHorizontal, Video } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import { ModeEditor } from '../camera/components/ModeEditor';
import { findMode } from '../camera/data/modes';
import { useCameraSettings } from './CameraSettings';
import { ChoicePage } from './components/ChoicePage';
import { LinkRow } from './components/SettingRows';
import { TabBar } from './components/TabBar';
import { type PageKey, type ThemeProps, useSettingPages } from './pages';
import { CommonTab } from './tabs/CommonTab';
import { PhotoTab } from './tabs/PhotoTab';
import type { TabProps } from './tabs/types';
import { VideoTab } from './tabs/VideoTab';

const TABS = [
  { key: 'Photo', icon: Camera },
  { key: 'Video', icon: Video },
  { key: 'Common', icon: SlidersHorizontal },
] as const;
type TabKey = (typeof TABS)[number]['key'];

type Props = ThemeProps & {
  onBack: () => void;
  onOpenPermissions: () => void;
};

/** Camera settings in three tabs: Photo, Video and Common. Choices open their own page with pictures; on/off switches stay in the list. */
export function CameraSettingsScreen({ onBack, onOpenPermissions, ...theme }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const s = useCameraSettings();
  const pages = useSettingPages(theme);
  const [modesOpen, setModesOpen] = useState(false);
  const [page, setPage] = useState<PageKey | null>(null);
  const slide = useRef(new Animated.Value(0)).current;

  // Opens on the tab of the mode the camera was in.
  const [tab, setTab] = useState<TabKey>(() => (findMode(s.lastMode)?.video ? 'Video' : 'Photo'));

  const openPage = (key: PageKey) => {
    setPage(key);
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  const closePage = () =>
    Animated.timing(slide, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setPage(null));

  // The phone's back button closes the open page first, then leaves Settings.
  const closeRef = useRef(closePage);
  closeRef.current = page ? closePage : onBack;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const link: TabProps['link'] = (key, icon, title, options) => (
    <LinkRow icon={icon} title={title} value={pages[key].valueLabel} onPress={() => openPage(key)} {...options} />
  );
  const open = page ? pages[page] : null;
  const pageX = slide.interpolate({ inputRange: [0, 1], outputRange: [width, 0] });
  const listX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, -width * 0.25] });

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.root, { transform: [{ translateX: listX }] }]}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <AnimatedIcon icon={ArrowLeft} size={24} motion="nod" />
          </Pressable>
          <Text style={styles.headerTitle}>Settings</Text>
        </View>

        <TabBar tabs={[...TABS]} value={tab} onChange={setTab} />
        {/* A new list for each tab, so every tab starts at its top. */}
        <ScrollView key={tab} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
          {tab === 'Photo' && <PhotoTab link={link} />}
          {tab === 'Video' && <VideoTab link={link} />}
          {tab === 'Common' && (
            <CommonTab link={link} seed={theme.seed} onOpenModes={() => setModesOpen(true)} onOpenPermissions={onOpenPermissions} />
          )}
        </ScrollView>
      </Animated.View>

      {open && (
        <Animated.View style={[StyleSheet.absoluteFill, styles.page, { transform: [{ translateX: pageX }] }]}>
          <ChoicePage
            key={page!}
            title={open.title}
            description={open.description}
            header={open.header}
            footer={open.footer}
            choices={open.choices}
            value={open.value}
            onPick={open.onPick}
            onBack={closePage}
            columns={open.columns}
          />
        </Animated.View>
      )}

      <ModeEditor visible={modesOpen} onClose={() => setModesOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  page: { backgroundColor: '#000', elevation: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 18, paddingBottom: 14 },
  headerTitle: { color: '#FFF', fontSize: 22, fontWeight: '600' },
});
