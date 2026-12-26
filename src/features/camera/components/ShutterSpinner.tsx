import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

/** A ring that spins over the shutter's white border while a photo is being taken and saved (a 50MP photo takes about 1.5 s). */
export function ShutterSpinner({ color }: { color: string }) {
  const turn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [turn]);

  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLabel="Saving photo"
      style={[styles.ring, { borderTopColor: color, borderRightColor: color, transform: [{ rotate }] }]}
    />
  );
}

const styles = StyleSheet.create({
  // Sits exactly on the shutter's 3.5 px border (76 px circle).
  ring: {
    position: 'absolute',
    top: -3.5,
    left: -3.5,
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3.5,
    borderColor: 'transparent',
  },
});
