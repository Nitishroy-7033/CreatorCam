import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { micLevels, probeMic } from '../../../../modules/camera-looks/index';
import { ACCENT } from './SettingRows';

type Levels = { probe: number; probeKey: string; remote: number };
const QUIET: Levels = { probe: 0, probeKey: 'phone', remote: 0 };

// One timer for every bar on the page, so ten cards do not ask the phone ten times.
const listeners = new Set<(l: Levels) => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function listen(cb: (l: Levels) => void) {
  listeners.add(cb);
  if (!timer) {
    try {
      probeMic(true);
    } catch {}
    timer = setInterval(() => {
      let l = QUIET;
      try {
        l = micLevels();
      } catch {
        // an app built before this existed: the bars stay empty
      }
      listeners.forEach((f) => f(l));
    }, 80);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size || !timer) return;
    clearInterval(timer);
    timer = undefined;
    try {
      probeMic(false);
    } catch {}
  };
}

/** How loud one source is right now. `source` is a microphone key, such as "phone", "remote" or "auto". */
function levelOf(l: Levels, source: string) {
  if (source === 'remote') return l.remote;
  if (source === 'auto') return l.probe; // Automatic uses what the phone picks, which is what the meter hears
  return source === l.probeKey ? l.probe : 0;
}

/** A thin live bar under a microphone card. Accent color while normal, red when close to too loud. */
export function LevelBar({ source, active = true }: { source: string; active?: boolean }) {
  const width = useRef(new Animated.Value(0)).current;
  const color = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      width.setValue(0);
      return;
    }
    return listen((l) => {
      const v = levelOf(l, source);
      // Loudness feels logarithmic: show -60 dB to 0 dB across the bar.
      const db = v > 0 ? 20 * Math.log10(v) : -60;
      const to = Math.max(0, Math.min(1, (db + 60) / 60));
      Animated.timing(width, { toValue: to, duration: 70, useNativeDriver: false }).start();
      color.setValue(v > 0.7 ? 1 : 0);
    });
  }, [active, source, width, color]);
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel="Sound level">
      <Animated.View
        style={[
          styles.fill,
          {
            width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
            backgroundColor: color.interpolate({ inputRange: [0, 1], outputRange: [ACCENT, '#FF453A'] }),
          },
        ]}
      />
    </View>
  );
}

/** The card picture of a microphone with its live level along the bottom. */
export function MicPreview({ children, source, active }: { children: React.ReactNode; source: string; active: boolean }) {
  return (
    <View style={styles.preview}>
      {children}
      <View style={styles.bottom}>
        <LevelBar source={source} active={active} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 14, right: 14, bottom: 10 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
