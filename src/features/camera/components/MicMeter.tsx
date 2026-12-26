import { MicOff } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { micLevel, micSource, probeMic } from '../../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../../components/AnimatedIcon';

/** Lines in the wave. New sound comes in on the right and moves left. */
const LINES = 32;
const TALLEST = 22;

/** 0 to 1 on a log scale, the way loudness is heard: -48 dB and below is flat, 0 dB is full height. */
function heightOf(level: number) {
  const db = level > 0 ? 20 * Math.log10(level) : -100;
  return Math.max(0, Math.min(1, (db + 48) / 48));
}

/**
 * The microphone's sound as a moving wave, shown under the timer while a clip records, so it is clear sound comes in.
 * `probe`: normal video modes, where expo-camera records and the meter has to listen by itself.
 * Muted, it shows a crossed-out microphone instead.
 */
export function MicMeter({ muted, probe }: { muted: boolean; probe: boolean }) {
  const [wave, setWave] = useState<number[]>(() => new Array(LINES).fill(0));
  const [source, setSource] = useState('');

  // The microphone can change mid-clip (a headset plugged in), so it is asked again now and then.
  useEffect(() => {
    const ask = () => {
      try {
        setSource(micSource());
      } catch {} // an app build without it: no name shown
    };
    const first = setTimeout(ask, 400); // the microphone is known only once it has started
    const timer = setInterval(ask, 2000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  const sourceLine = source ? <Text style={styles.source}>{source}</Text> : null;

  useEffect(() => {
    if (!probe) return;
    try {
      probeMic(true);
    } catch {
      return; // an app build without the meter
    }
    return () => {
      try {
        probeMic(false);
      } catch {}
    };
  }, [probe]);

  useEffect(() => {
    if (muted) return;
    const timer = setInterval(() => {
      let level = 0;
      try {
        level = micLevel();
      } catch {
        return; // an app build without the meter: the wave stays flat
      }
      setWave((old) => [...old.slice(1), heightOf(level)]);
    }, 60);
    return () => clearInterval(timer);
  }, [muted]);

  if (muted) {
    return (
      <View style={styles.column}>
        <View style={[styles.box, styles.mutedBox]}>
          <AnimatedIcon icon={MicOff} size={14} color="#FFF" motion="wiggle" trigger={muted} />
          <Text style={styles.mutedText}>Sound off</Text>
        </View>
      </View>
    );
  }
  const loud = Math.round(wave[LINES - 1] * 100);
  return (
    <View style={styles.column}>
      <View style={styles.box} accessibilityLabel={`Sound level ${loud} percent`}>
        {wave.map((h, i) => (
          <View key={i} style={[styles.line, { height: 2 + h * TALLEST, opacity: 0.35 + 0.65 * (i / LINES) }]} />
        ))}
      </View>
      {sourceLine}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', gap: 4 },
  source: { color: '#FFF', fontSize: 11, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3 },
  box: {
    flexDirection: 'row',
    alignItems: 'center', // lines grow up and down from the middle, like a sound wave
    gap: 2,
    height: TALLEST + 8,
    paddingHorizontal: 10,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  line: { width: 2, borderRadius: 1, backgroundColor: '#FFF' },
  mutedBox: { gap: 6 },
  mutedText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
});
