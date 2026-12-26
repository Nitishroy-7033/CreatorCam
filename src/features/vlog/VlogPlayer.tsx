import { Pause, Play, SkipBack, SkipForward, Trash2, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ClipPlayer } from '../../../modules/camera-looks/index';
import { showToast } from '../../components/Toast';
import { RoundIcon } from '../camera/components/CameraButtons';
import { clock } from './VlogLibrary';
import type { Vlog } from './useVlog';

/** Plays the clips one after the other over the whole screen, starting with the tapped one. */
export function VlogPlayer({ vlog, folderId, start, onClose }: { vlog: Vlog; folderId: string; start: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start);
  const [playing, setPlaying] = useState(true);
  const clips = vlog.folders.find((f) => f.id === folderId)?.clips ?? [];
  const clip = clips[index];

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);
  useEffect(() => {
    if (!clip) onClose(); // the last clip was deleted
  }, [clip, onClose]);
  if (!clip) return null;

  const go = (to: number) => {
    setIndex(Math.max(0, Math.min(clips.length - 1, to)));
    setPlaying(true);
  };
  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
      <ClipPlayer
        style={StyleSheet.absoluteFill}
        uri={clip.uri}
        playing={playing}
        onEnd={({ nativeEvent }) => {
          if (nativeEvent.failed) showToast('error', 'This clip cannot be played');
          if (index < clips.length - 1) setIndex(index + 1);
          else setPlaying(false);
        }}
      />
      <View style={[styles.top, { top: insets.top + 8 }]}>
        <RoundIcon label="Close" icon={X} motion="spin" onPress={onClose} size={40} />
        <Text style={styles.title}>{`${index + 1} / ${clips.length} · ${clock(clip.seconds)}`}</Text>
        <RoundIcon
          label="Delete this clip"
          icon={Trash2}
          motion="wiggle"
          size={40}
          onPress={() => {
            vlog.remove(folderId, [clip.uri]);
            if (index === clips.length - 1) setIndex(Math.max(0, index - 1));
          }}
        />
      </View>
      <View style={[styles.bottom, { bottom: insets.bottom + 24 }]}>
        <RoundIcon label="Previous clip" icon={SkipBack} onPress={() => go(index - 1)} size={46} />
        <RoundIcon label={playing ? 'Pause' : 'Play'} icon={playing ? Pause : Play} onPress={() => setPlaying((p) => !p)} size={60} />
        <RoundIcon label="Next clip" icon={SkipForward} onPress={() => go(index + 1)} size={46} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: '#000' },
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: '#FFF', fontSize: 15, fontWeight: '600' },
  bottom: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28 },
});
