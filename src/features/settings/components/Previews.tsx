import { type LucideIcon, TimerOff } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import type { ColorMatrix } from '../../camera/data/filters';
import { ACCENT } from './SettingRows';

// The little picture drawn in the previews: sky, sun, two hills and ground.
const SKY = '#7FB2E5';
const SUN = '#FFD27A';
const HILL_BACK = '#5E8C46';
const HILL_FRONT = '#7BA65A';
const GROUND = '#6B4A35';

/** The colour after a filter's 4x5 colour matrix. */
function filtered(hex: string, m: ColorMatrix | null) {
  if (!m) return hex;
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const ch = (row: number) => Math.round(Math.max(0, Math.min(255, m[row] * r + m[row + 1] * g + m[row + 2] * b + m[row + 3] * 255 + m[row + 4])));
  return `rgb(${ch(0)},${ch(5)},${ch(10)})`;
}

/** A small landscape that fills its parent. With `matrix`, drawn the way that filter shows it. */
export function Scene({ matrix = null, dim = false }: { matrix?: ColorMatrix | null; dim?: boolean }) {
  const c = (hex: string) => filtered(hex, matrix);
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c(SKY) }]} />
      <View style={[styles.sun, { backgroundColor: c(SUN) }]} />
      <View style={[styles.hillBack, { backgroundColor: c(HILL_BACK) }]} />
      <View style={[styles.hillFront, { backgroundColor: c(HILL_FRONT) }]} />
      <View style={[styles.ground, { backgroundColor: c(GROUND) }]} />
      {dim && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]} />}
    </View>
  );
}

/** The scene in a frame of the given width and height. */
function Frame({ width, height, children, dim }: { width: number; height: number; children?: React.ReactNode; dim?: boolean }) {
  return (
    <View style={[styles.frame, { width, height }]}>
      <Scene dim={dim} />
      {children}
    </View>
  );
}

/** Grid lines over the picture. */
export function GridPreview({ lines }: { lines: number[] }) {
  return (
    <Frame width={96} height={72}>
      {lines.map((f) => (
        <View key={`v${f}`} style={[styles.gridV, { left: `${f * 100}%` }]} />
      ))}
      {lines.map((f) => (
        <View key={`h${f}`} style={[styles.gridH, { top: `${f * 100}%` }]} />
      ))}
    </Frame>
  );
}

/** A small slider ruler: bent into an arc, or straight. The orange needle is the value. */
export function SliderPreview({ curve }: { curve: boolean }) {
  const ticks = Array.from({ length: 11 }, (_, i) => i - 5);
  return (
    <Frame width={96} height={72}>
      <View style={styles.sliderBox}>
        {ticks.map((t) => {
          const angle = curve ? t * 0.13 : 0;
          const x = curve ? 60 * Math.sin(angle) : t * 7.5;
          const y = curve ? 60 * (1 - Math.cos(angle)) : 0;
          return (
            <View
              key={t}
              style={[styles.sliderTick, t % 5 === 0 && styles.sliderTickBig, { transform: [{ translateX: x }, { translateY: y }, { rotate: `${angle}rad` }] }]}
            />
          );
        })}
        <View style={styles.sliderNeedle} />
      </View>
    </Frame>
  );
}

/** The picture's shape: width divided by height. */
export function RatioPreview({ ratio, label }: { ratio: number; label: string }) {
  const height = 80;
  const width = Math.min(100, height * ratio);
  return (
    <Frame width={width} height={width / ratio}>
      <Text style={styles.frameLabel}>{label}</Text>
    </Frame>
  );
}

/** A big value in the middle, like 3s or 4K. */
export function BigText({ text, small, color = '#FFF' }: { text: string; small?: string; color?: string }) {
  return (
    <View style={styles.center}>
      <Text style={[styles.big, { color }]}>{text}</Text>
      {small && <Text style={styles.small}>{small}</Text>}
    </View>
  );
}

export function TimerPreview({ seconds }: { seconds: number }) {
  if (!seconds) return <AnimatedIcon icon={TimerOff} size={36} color="rgba(255,255,255,0.6)" />;
  return (
    <View style={styles.timerRing}>
      <Text style={styles.big}>{seconds}</Text>
      <Text style={styles.small}>seconds</Text>
    </View>
  );
}

/** One icon in a round button, as in the camera. */
export function IconPreview({ icon, color = '#FFF', filled }: { icon: LucideIcon; color?: string; filled?: boolean }) {
  return (
    <View style={[styles.iconCircle, filled && { backgroundColor: ACCENT }]}>
      <AnimatedIcon icon={icon} size={26} color={filled ? '#000' : color} motion="pop" trigger={1} />
    </View>
  );
}

/** Nested boxes: a bigger box is a bigger photo. `share` is this size compared with the largest, 0 to 1. */
export function SizePreview({ label, share }: { label: string; share: number }) {
  const side = 40 + 56 * Math.sqrt(Math.max(0.05, share));
  return (
    <View style={styles.center}>
      <View style={[styles.sizeBox, { width: side, height: side * 0.75 }]}>
        <Scene />
      </View>
      <Text style={[styles.small, { marginTop: 6, color: '#FFF', fontWeight: '700' }]}>{label}</Text>
    </View>
  );
}

/** The picture made of square dots: fewer, bigger dots for lower quality. */
export function QualityPreview({ blocks }: { blocks: number }) {
  const size = 96;
  const cell = size / blocks;
  const colorAt = (x: number, y: number) => {
    const dx = x - 0.72;
    const dy = y - 0.28;
    if (dx * dx + dy * dy < 0.018) return SUN;
    if (y > 0.82) return GROUND;
    if (y > 0.62 + 0.1 * Math.sin(x * 5)) return HILL_FRONT;
    if (y > 0.55 - 0.15 * Math.sin(x * 3 + 1)) return HILL_BACK;
    return SKY;
  };
  const rows = [];
  for (let j = 0; j < blocks; j++) {
    const row = [];
    for (let i = 0; i < blocks; i++) {
      row.push(<View key={i} style={{ width: cell, height: cell, backgroundColor: colorAt((i + 0.5) / blocks, (j + 0.5) / blocks) }} />);
    }
    rows.push(
      <View key={j} style={{ flexDirection: 'row' }}>
        {row}
      </View>,
    );
  }
  return <View style={[styles.frame, { width: size, height: size * 0.75, overflow: 'hidden' }]}>{rows}</View>;
}

/** The path a shaky hand makes: wobblier with less stabilization. */
export function ShakePreview({ amount }: { amount: number }) {
  const dots = Array.from({ length: 14 }, (_, i) => amount * (Math.sin(i * 1.3) + 0.5 * Math.sin(i * 2.9)));
  return (
    <Frame width={100} height={72} dim>
      <View style={styles.shakeRow}>
        {dots.map((y, i) => (
          <View key={i} style={[styles.shakeDot, { transform: [{ translateY: y }] }]} />
        ))}
      </View>
    </Frame>
  );
}

/** The focus mark in its shape and colour over the picture. */
export function FocusPreview({ shape, color }: { shape: string; color: string }) {
  const size = 44;
  const line = { borderColor: color };
  return (
    <Frame width={100} height={75} dim>
      <View style={[styles.focusBox, { width: size, height: size }]}>
        {shape === 'Square' && <View style={[StyleSheet.absoluteFill, styles.focusLine, { borderRadius: 6 }, line]} />}
        {shape === 'Corners' &&
          (['tl', 'tr', 'bl', 'br'] as const).map((k) => <View key={k} style={[styles.corner, cornerStyles[k], line]} />)}
        {shape === 'Dot' && (
          <>
            <View style={[StyleSheet.absoluteFill, styles.focusLine, { borderRadius: size / 2, opacity: 0.4 }, line]} />
            <View style={[styles.focusDot, { backgroundColor: color }]} />
          </>
        )}
        {shape === 'Circle' && <View style={[StyleSheet.absoluteFill, styles.focusLine, { borderRadius: size / 2 }, line]} />}
      </View>
    </Frame>
  );
}

/** A small phone screen in light, dark or both (follows the phone). */
export function ThemePreview({ mode, tint }: { mode: 'light' | 'dark' | 'system'; tint: string }) {
  const screen = (dark: boolean) => (
    <View style={[styles.phoneHalf, { backgroundColor: dark ? '#121212' : '#F4F4F6' }]}>
      <View style={[styles.bar, { backgroundColor: tint, width: '60%' }]} />
      <View style={[styles.bar, { backgroundColor: dark ? '#2C2C2E' : '#DADADF' }]} />
      <View style={[styles.bar, { backgroundColor: dark ? '#2C2C2E' : '#DADADF', width: '75%' }]} />
    </View>
  );
  return (
    <View style={styles.phone}>
      {mode === 'system' ? (
        <>
          {screen(false)}
          {screen(true)}
        </>
      ) : (
        screen(mode === 'dark')
      )}
    </View>
  );
}

/** A round colour sample. */
export function Swatch({ color, size = 44 }: { color: string; size?: number }) {
  return (
    <View style={[styles.swatchRing, { width: size + 10, height: size + 10, borderRadius: (size + 10) / 2, borderColor: color }]}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

const T = 2;
const cornerStyles = StyleSheet.create({
  tl: { top: 0, left: 0, borderTopWidth: T, borderLeftWidth: T },
  tr: { top: 0, right: 0, borderTopWidth: T, borderRightWidth: T },
  bl: { bottom: 0, left: 0, borderBottomWidth: T, borderLeftWidth: T },
  br: { bottom: 0, right: 0, borderBottomWidth: T, borderRightWidth: T },
});

const styles = StyleSheet.create({
  sliderBox: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1C1C1E' },
  sliderTick: { position: 'absolute', width: 2, height: 8, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.7)' },
  sliderTickBig: { height: 14, backgroundColor: '#FFF' },
  sliderNeedle: { position: 'absolute', width: 3, height: 20, borderRadius: 2, backgroundColor: ACCENT },
  sun: { position: 'absolute', width: '22%', aspectRatio: 1, borderRadius: 999, top: '14%', right: '16%' },
  hillBack: { position: 'absolute', width: '90%', aspectRatio: 1, borderRadius: 999, left: '-25%', top: '48%' },
  hillFront: { position: 'absolute', width: '100%', aspectRatio: 1, borderRadius: 999, right: '-40%', top: '58%' },
  ground: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '16%' },
  frame: { borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#222' },
  frameLabel: { color: '#FFF', fontSize: 13, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  gridV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.85)' },
  gridH: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.85)' },
  center: { alignItems: 'center', justifyContent: 'center' },
  big: { color: '#FFF', fontSize: 30, fontWeight: '700' },
  small: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '600', letterSpacing: 0.5 },
  timerRing: { width: 74, height: 74, borderRadius: 37, borderWidth: 3, borderColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  iconCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  sizeBox: { borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  shakeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  shakeDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: ACCENT },
  focusBox: { alignItems: 'center', justifyContent: 'center' },
  focusLine: { borderWidth: 1.5 },
  focusDot: { width: 10, height: 10, borderRadius: 5 },
  corner: { position: 'absolute', width: 12, height: 12 },
  phone: { width: 60, height: 92, borderRadius: 10, borderWidth: 2, borderColor: '#555', overflow: 'hidden', flexDirection: 'row' },
  phoneHalf: { flex: 1, padding: 6, gap: 5 },
  bar: { height: 7, borderRadius: 3.5, width: '100%' },
  swatchRing: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
