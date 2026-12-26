import { StyleSheet, View } from 'react-native';

/** Corner radii in points: top left, top right, bottom left, bottom right. */
export type Corners = [number, number, number, number];

/**
 * Rounds the corners of the picture by painting black outside a quarter circle in each.
 * The camera preview is a surface that ignores rounded clipping on Android, so the corners are covered instead.
 * Only the screen changes: saved photos and videos keep their square corners.
 */
export function CurvedCorners({ radii, color = '#000' }: { radii: Corners; color?: string }) {
  const spots = [
    { top: true, left: true },
    { top: true, left: false },
    { top: false, left: true },
    { top: false, left: false },
  ];
  return (
    <>
      {spots.map((spot, i) => {
        const radius = radii[i] ?? 0;
        if (radius <= 0) return null;
        // A ring whose hole is a circle of `radius`, cut to one corner: everything outside the curve is `color`.
        const ring = {
          width: radius * 4,
          height: radius * 4,
          borderRadius: radius * 2,
          borderWidth: radius,
          borderColor: color,
          ...(spot.top ? { top: -radius } : { bottom: -radius }),
          ...(spot.left ? { left: -radius } : { right: -radius }),
        };
        const box = { width: radius, height: radius, ...(spot.top ? { top: 0 } : { bottom: 0 }), ...(spot.left ? { left: 0 } : { right: 0 }) };
        return (
          <View key={i} pointerEvents="none" style={[styles.corner, box]}>
            <View style={[styles.ring, ring]} />
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', overflow: 'hidden' },
  ring: { position: 'absolute' },
});
