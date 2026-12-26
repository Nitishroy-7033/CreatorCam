import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

// Logo is drawn on a 100 x 100 grid, the same grid as assets/logo.svg.
// The native splash draws assets/splash-icon.png 240dp wide with the logo at 60% of it,
// so 1 grid unit = 240 * 0.6 / 100 dp. Matching this size makes the hand-over invisible.
const U = (240 * 0.6) / 100;
const BOX = 100 * U;
// The native image centres the logo's own middle (grid y 47), so shift everything down 3 units.
const dy = 3;

const COLORS = {
  // Lighter than the app icon's #202124 so the camera stands out on the black splash.
  body: '#3C4043',
  red: '#EA4335',
  yellow: '#FBBC04',
  green: '#34A853',
  blue: '#4285F4',
};

type Props = {
  /** Called once the animation has finished and the overlay can be removed. */
  onDone: () => void;
};

/**
 * Full-screen black overlay with the animated logo. It starts as an exact copy of the
 * native splash, hides the native splash, plays about 2 seconds of animation, then fades
 * out to show the camera, which has been starting up underneath the whole time.
 */
export function LaunchSplash({ onDone }: Props) {
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const dot = useRef(new Animated.Value(1)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const started = useRef(false);

  const start = () => {
    if (started.current) return;
    started.current = true;
    // The overlay is now drawn, so the native splash can go without any blank frame.
    void SplashScreen.hideAsync();
    Animated.sequence([
      Animated.parallel([
        Animated.timing(spin, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.timing(pulse, { toValue: 0.92, duration: 250, useNativeDriver: true }),
          Animated.spring(pulse, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
        ]),
      ]),
      Animated.sequence([
        Animated.timing(dot, { toValue: 0.15, duration: 180, useNativeDriver: true }),
        Animated.timing(dot, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.timing(dot, { toValue: 0.15, duration: 180, useNativeDriver: true }),
        Animated.timing(dot, { toValue: 1, duration: 180, useNativeDriver: true }),
      ]),
      Animated.timing(exit, {
        toValue: 1,
        duration: 380,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => onDone());
  };

  // Safety net: if layout never fires, still hide the native splash.
  useEffect(() => {
    const t = setTimeout(start, 1500);
    return () => clearTimeout(t);
  }, []);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const logoScale = Animated.multiply(
    pulse,
    exit.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }),
  );
  const opacity = exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.screen, { opacity }]}
      onLayout={start}
      pointerEvents="none"
    >
      <Animated.View style={[styles.box, { transform: [{ scale: logoScale }] }]}>
        <View style={[styles.abs, rect(28, 19, 22, 14, 4.5), { backgroundColor: COLORS.body }]} />
        <View style={[styles.abs, rect(13, 27, 74, 48, 13), { backgroundColor: COLORS.body }]} />
        {/* Four-color ring: each border side is one color, so the joins fall on the diagonals. */}
        <Animated.View
          style={[
            styles.abs,
            rect(30.5, 31.5, 39, 39, 19.5),
            {
              borderWidth: 9 * U,
              borderTopColor: COLORS.red,
              borderRightColor: COLORS.yellow,
              borderBottomColor: COLORS.green,
              borderLeftColor: COLORS.blue,
              transform: [{ rotate }],
            },
          ]}
        />
        <View style={[styles.abs, rect(45, 46, 10, 10, 5), { backgroundColor: '#FFFFFF' }]} />
        <Animated.View
          style={[styles.abs, rect(73, 34, 6, 6, 3), { backgroundColor: COLORS.red, opacity: dot }]}
        />
      </Animated.View>
    </Animated.View>
  );
}

function rect(x: number, y: number, w: number, h: number, r: number) {
  return { left: x * U, top: (y + dy) * U, width: w * U, height: h * U, borderRadius: r * U };
}

const styles = StyleSheet.create({
  screen: { backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  box: { width: BOX, height: BOX },
  abs: { position: 'absolute' },
});
