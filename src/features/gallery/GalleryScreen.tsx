import { ArrowLeft, Images, Info, Pencil, Share2, Trash2, Video } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, FlatList, Image, Pressable, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import { useCameraSettings } from '../settings/CameraSettings';

/** Full-screen preview of the shots taken this session. Swipe left/right between them. */
export function GalleryScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { shots, removeShot } = useCameraSettings();
  const [index, setIndex] = useState(0);
  const current = shots[Math.min(index, shots.length - 1)];

  // The phone's back button goes back to the camera instead of closing the app.
  const backRef = useRef(onBack);
  backRef.current = onBack;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  function remove() {
    if (!current) return;
    Alert.alert('Remove from preview?', 'This removes the shot from this list. The copy in your gallery stays.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeShot(current.uri) },
    ]);
  }

  return (
    <View style={styles.root}>
      {shots.length === 0 ? (
        <View style={styles.empty}>
          <AnimatedIcon icon={Images} size={40} color="rgba(255,255,255,0.5)" motion="nod" />
          <Text style={styles.emptyText}>No shots yet. Take a photo or video first.</Text>
        </View>
      ) : (
        <FlatList
          data={shots}
          keyExtractor={(s) => s.uri}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <View style={{ width, flex: 1, justifyContent: 'center' }}>
              {item.type === 'photo' ? (
                <Image source={{ uri: item.uri }} style={styles.image} resizeMode="contain" />
              ) : (
                <View style={styles.empty}>
                  <AnimatedIcon icon={Video} size={48} />
                  <Text style={styles.emptyText}>Video saved</Text>
                </View>
              )}
            </View>
          )}
        />
      )}

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={onBack} hitSlop={12}>
          <AnimatedIcon icon={ArrowLeft} size={24} motion="nod" />
        </Pressable>
        <Text style={styles.count}>{shots.length ? `${Math.min(index, shots.length - 1) + 1} / ${shots.length}` : ''}</Text>
        <View style={{ width: 24 }} />
      </View>

      {current && (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable style={styles.action} onPress={() => Share.share({ url: current.uri, message: current.uri })}>
            <AnimatedIcon icon={Share2} size={22} />
            <Text style={styles.actionText}>Share</Text>
          </Pressable>
          <Pressable style={styles.action} onPress={() => Alert.alert('Edit', 'Editing tools come with the LUT update.')}>
            <AnimatedIcon icon={Pencil} size={22} />
            <Text style={styles.actionText}>Edit</Text>
          </Pressable>
          <Pressable style={styles.action} onPress={remove}>
            <AnimatedIcon icon={Trash2} size={22} motion="wiggle" />
            <Text style={styles.actionText}>Delete</Text>
          </Pressable>
          <Pressable
            style={styles.action}
            onPress={() => Alert.alert('Info', `${current.type === 'photo' ? 'Photo' : 'Video'}\n${new Date(current.takenAt).toLocaleString()}`)}
          >
            <AnimatedIcon icon={Info} size={22} />
            <Text style={styles.actionText}>Info</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  image: { width: '100%', height: '100%' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyText: { color: 'rgba(255,255,255,0.7)', fontSize: 15 },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  count: { color: '#FFF', fontSize: 16, fontWeight: '600' },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  action: { alignItems: 'center', gap: 6, minWidth: 60 },
  actionText: { color: '#FFF', fontSize: 12 },
});
