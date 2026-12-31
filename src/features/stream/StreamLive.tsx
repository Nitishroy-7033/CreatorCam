import { Eye, Play, Radio } from 'lucide-react-native';
import { type MutableRefObject, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ObsState } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { resumeHere, useHeld } from './streamControl';

const DIM_AFTER_MS = 20_000;

/**
 * While a laptop watches: a LIVE pill at the top, and after 20 s without a touch the screen goes dark to save battery.
 * The stream itself keeps going; any touch brings the screen back.
 */
export function StreamLive({ obs, wake, keepOn, paused = false }: { obs: ObsState; wake: MutableRefObject<() => void>; keepOn: boolean; paused?: boolean }) {
  const live = obs.state === 'live';
  const [dim, setDim] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const held = useHeld();

  useEffect(() => {
    const arm = () => {
      if (timer.current) clearTimeout(timer.current);
      setDim(false);
      if (live && !keepOn && !paused) timer.current = setTimeout(() => setDim(true), DIM_AFTER_MS);
    };
    wake.current = arm;
    arm();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [live, keepOn, wake]);

  if (!live) return null;
  return (
    <>
      {held ? (
        // Paused here while OneClick still records: one tap goes live again. OneClick can resume it too.
        <Pressable style={({ pressed }) => [styles.pill, styles.pillPaused, { top: insets.top + 64 }, pressed && { opacity: 0.8 }]} onPress={resumeHere} accessibilityLabel="Resume the stream">
          <AnimatedIcon icon={Play} size={13} color="#FFF" motion="pop" />
          <Text style={styles.pillText}>PAUSED · RESUME</Text>
        </Pressable>
      ) : (
        <View pointerEvents="none" style={[styles.pill, paused && styles.pillPaused, { top: insets.top + 64 }]}>
          <AnimatedIcon icon={paused ? Eye : Radio} size={13} color="#FFF" motion={paused ? 'pop' : 'zap'} />
          <Text style={styles.pillText}>{paused ? 'PREVIEW' : 'LIVE'}{obs.viewers > 1 ? ` · ${obs.viewers}` : ''}</Text>
        </View>
      )}
      {dim && (
        <Pressable style={styles.dim} onPress={() => wake.current()}>
          <Text style={styles.dimText}>Streaming · tap to wake</Text>
        </Pressable>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FF3B30',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pillPaused: { backgroundColor: 'rgba(60,60,64,0.9)' },
  pillText: { color: '#FFF', fontWeight: '700', fontSize: 12, letterSpacing: 1 },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  dimText: { color: '#666', fontSize: 14 },
});
