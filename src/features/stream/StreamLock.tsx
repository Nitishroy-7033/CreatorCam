import { Circle, Pause, Radio, Square } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ObsState } from '../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../components/AnimatedIcon';
import { useOriginals } from './originals';
import { setOnAir } from './streamControl';

const DIM_AFTER_MS = 20_000;

function clock(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/**
 * While the stream is live, this screen covers the whole camera: no modes, no recording, no settings, so nothing on
 * the phone can change the picture by accident. The laptop panel has every control. Pause (here or on the laptop)
 * gives the phone back. After 20 s it goes dark to save battery; a touch brings it back.
 */
export function StreamLock({ obs, since, onStop }: { obs: ObsState; /** When the recording for OneClick began, or null. */ since: number | null; onStop: () => void }) {
  const insets = useSafeAreaInsets();
  const started = useRef(Date.now());
  const [now, setNow] = useState(Date.now());
  const [dim, setDim] = useState(false);
  const waiting = useOriginals();
  const lost = obs.computer && obs.state !== 'live';
  const dimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wake = () => {
    setDim(false);
    if (dimTimer.current) clearTimeout(dimTimer.current);
    dimTimer.current = setTimeout(() => setDim(true), DIM_AFTER_MS);
  };
  useEffect(() => {
    wake();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(tick);
      if (dimTimer.current) clearTimeout(dimTimer.current);
    };
  }, []);

  const viewers = lost ? 'Looking for OneClick…' : obs.computer ? 'Connected' : obs.viewers === 1 ? '1 laptop watching' : `${obs.viewers} laptops watching`;
  return (
    <View style={styles.cover} onStartShouldSetResponder={() => true} onResponderGrant={wake}>
      {dim ? (
        <Text style={styles.dimText}>{since === null ? 'Live' : 'Recording'} · tap to wake</Text>
      ) : (
        <View style={[styles.inner, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 40 }]}>
          <View style={styles.badge}>
            <AnimatedIcon icon={since === null ? Radio : Circle} size={16} color="#FFF" motion="zap" />
            <Text style={styles.badgeText}>{since === null ? 'LIVE' : 'RECORDING'}</Text>
          </View>
          <Text style={styles.time}>{clock(Math.max(0, Math.floor((now - (since ?? started.current)) / 1000)))}</Text>
          <Text style={styles.sub}>{viewers} · {obs.height}p {obs.fps} fps{obs.sound ? ' · mic on' : ''}</Text>
          <View style={styles.codeBox}>
            <Text style={styles.codeLabel}>{obs.computer ? 'LIVE IN' : 'STREAM CODE'}</Text>
            <Text style={styles.code}>{obs.computer ? 'OneClick' : obs.code}</Text>
          </View>
          {waiting > 0 && <Text style={styles.sub}>{waiting === 1 ? '1 recording still goes' : `${waiting} recordings still go`} to OneClick</Text>}
          <Text style={styles.note}>The phone is locked while live. {since !== null ? 'It records in full quality and sends that to OneClick afterwards.' : obs.computer ? 'OneClick starts and stops the recording.' : 'Change looks, beauty and the camera from the laptop panel.'}</Text>
          {since === null ? (
            <Pressable style={({ pressed }) => [styles.pause, pressed && { opacity: 0.8 }]} onPress={() => setOnAir(false)} accessibilityLabel="Pause the stream">
              <AnimatedIcon icon={Pause} size={20} color="#111" motion="pop" />
              <Text style={styles.pauseText}>Pause</Text>
            </Pressable>
          ) : (
            <Pressable style={({ pressed }) => [styles.pause, styles.stop, pressed && { opacity: 0.8 }]} onPress={onStop} accessibilityLabel="Stop the recording">
              <AnimatedIcon icon={Square} size={20} color="#FFF" motion="pop" />
              <Text style={[styles.pauseText, styles.stopText]}>Stop Recording</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center', zIndex: 100, elevation: 100 },
  inner: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FF3B30', paddingHorizontal: 16, paddingVertical: 7, borderRadius: 18 },
  badgeText: { color: '#FFF', fontWeight: '800', fontSize: 15, letterSpacing: 2 },
  time: { color: '#FFF', fontSize: 56, fontWeight: '200', fontVariant: ['tabular-nums'], marginTop: 8 },
  sub: { color: '#9A9AA0', fontSize: 15 },
  codeBox: { marginTop: 24, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 18, paddingVertical: 14, paddingHorizontal: 28 },
  codeLabel: { color: '#5D5D63', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  code: { color: '#FFF', fontSize: 28, fontWeight: '600', letterSpacing: 4, marginTop: 4, fontFamily: 'monospace' },
  note: { color: '#9A9AA0', fontSize: 14, textAlign: 'center', lineHeight: 20, marginTop: 12 },
  pause: { marginTop: 28, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FF9500', paddingHorizontal: 40, paddingVertical: 16, borderRadius: 30 },
  stop: { backgroundColor: '#FF3B30' },
  stopText: { color: '#FFF' },
  pauseText: { color: '#111', fontSize: 17, fontWeight: '700' },
  dimText: { color: '#555', fontSize: 14 },
});
