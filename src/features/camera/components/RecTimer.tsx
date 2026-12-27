import { useEffect, useState, type RefObject } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

/**
 * The recording clock. It keeps its own seconds, so each tick redraws only this text
 * and not the whole camera page (which used to redraw every second while recording).
 */
export function RecTimer({
  running,
  pausedRef,
  format,
  style,
}: {
  running: boolean;
  /** Read each second; while true the clock holds still. */
  pausedRef: RefObject<boolean>;
  /** Builds the shown text from "mm:ss". */
  format: (time: string) => string;
  style?: StyleProp<TextStyle>;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!running) return;
    // By the real time: ticks stop behind a locked screen, while Background Recording goes on.
    let last = Date.now();
    let total = 0;
    const t = setInterval(() => {
      const now = Date.now();
      if (!pausedRef.current) total += now - last;
      last = now;
      setSeconds(Math.round(total / 1000));
    }, 1000);
    return () => clearInterval(t);
  }, [running, pausedRef]);
  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return <Text style={style}>{format(time)}</Text>;
}
