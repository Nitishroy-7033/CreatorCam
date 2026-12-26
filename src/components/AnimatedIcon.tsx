import type { LucideIcon } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing } from 'react-native';

export type IconMotion = 'pop' | 'spin' | 'wiggle' | 'zap' | 'nod';

/**
 * Plays an icon's motion without a React redraw. A button calls `play()` right after its action,
 * so the action never waits for the animation or for a state update.
 */
export type IconTap = { play: () => void; listen: (run: () => void) => () => void };

export function useIconTap(): IconTap {
  const ref = useRef<IconTap | null>(null);
  if (!ref.current) {
    const listeners = new Set<() => void>();
    ref.current = {
      play: () => listeners.forEach((l) => l()),
      listen: (run) => {
        listeners.add(run);
        return () => listeners.delete(run);
      },
    };
  }
  return ref.current;
}

type Props = {
  icon: LucideIcon;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Colour inside the lines. Without it the icon is only lines. */
  fill?: string;
  /** How the icon moves. */
  motion?: IconMotion;
  /** The icon plays its motion once when it appears and again every time this value changes. */
  trigger?: unknown;
  /** Plays the motion on each `tap.play()`, with no redraw. Preferred for buttons. */
  tap?: IconTap;
};

const DURATION: Record<IconMotion, number> = { pop: 320, spin: 480, wiggle: 420, zap: 380, nod: 320 };

/** Builds the transform for a motion from one 0 -> 1 progress value. */
function transformFor(motion: IconMotion, t: Animated.Value) {
  const at = <T extends number | string>(inputRange: number[], outputRange: T[]) =>
    t.interpolate<T>({ inputRange, outputRange });
  switch (motion) {
    case 'spin':
      return [{ rotate: at([0, 1], ['0deg', '360deg']) }];
    case 'wiggle':
      return [{ rotate: at([0, 0.25, 0.5, 0.75, 1], ['0deg', '-16deg', '13deg', '-7deg', '0deg']) }];
    case 'zap':
      return [
        { scale: at([0, 0.35, 0.7, 1], [1, 1.35, 0.92, 1]) },
        { rotate: at([0, 0.35, 0.7, 1], ['0deg', '-10deg', '6deg', '0deg']) },
      ];
    case 'nod':
      return [{ translateY: at([0, 0.4, 1], [0, -4, 0]) }];
    default:
      return [{ scale: at([0, 0.4, 1], [1, 1.28, 1]) }];
  }
}

/**
 * The only way icons are drawn in this app: a Lucide icon that always moves.
 * It runs on the native driver, so it stays smooth while the camera is busy.
 * Memoized, and the transform is built once per motion: a parent redraw no longer rebuilds
 * the native animation nodes of every icon on the screen.
 */
export const AnimatedIcon = memo(function AnimatedIcon({
  icon: Icon,
  size = 20,
  color = '#FFF',
  strokeWidth = 2,
  fill = 'none',
  motion = 'pop',
  trigger,
  tap,
}: Props) {
  const progress = useRef(new Animated.Value(0)).current;
  const transform = useMemo(() => transformFor(motion, progress), [motion, progress]);

  useEffect(() => {
    let run: Animated.CompositeAnimation | null = null;
    const play = () => {
      run?.stop();
      progress.setValue(0);
      run = Animated.timing(progress, {
        toValue: 1,
        duration: DURATION[motion],
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      run.start();
    };
    play();
    const unlisten = tap?.listen(play);
    return () => {
      unlisten?.();
      run?.stop();
    };
  }, [trigger, motion, progress, tap]);

  return (
    <Animated.View style={{ transform }}>
      <Icon size={size} color={color} strokeWidth={strokeWidth} fill={fill} />
    </Animated.View>
  );
});
