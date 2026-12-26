import {
  argbFromHex,
  Hct,
  hexFromArgb,
  SchemeTonalSpot,
} from '@material/material-color-utilities';
import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

export const SEED_COLORS = [
  { name: 'Blue', hex: '#0B57D0' },
  { name: 'Green', hex: '#146C2E' },
  { name: 'Orange', hex: '#B3500B' },
  { name: 'Rose', hex: '#B3265E' },
] as const;

function withAlpha(hex: string, alpha: number): string {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${alpha})`;
}

/** Builds a full Material 3 theme from one seed color. */
export function createTheme(seedHex: string, isDark: boolean): MD3Theme {
  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seedHex)), isDark, 0);
  const base = isDark ? MD3DarkTheme : MD3LightTheme;
  const hex = hexFromArgb;

  return {
    ...base,
    colors: {
      ...base.colors,
      primary: hex(scheme.primary),
      onPrimary: hex(scheme.onPrimary),
      primaryContainer: hex(scheme.primaryContainer),
      onPrimaryContainer: hex(scheme.onPrimaryContainer),
      secondary: hex(scheme.secondary),
      onSecondary: hex(scheme.onSecondary),
      secondaryContainer: hex(scheme.secondaryContainer),
      onSecondaryContainer: hex(scheme.onSecondaryContainer),
      tertiary: hex(scheme.tertiary),
      onTertiary: hex(scheme.onTertiary),
      tertiaryContainer: hex(scheme.tertiaryContainer),
      onTertiaryContainer: hex(scheme.onTertiaryContainer),
      error: hex(scheme.error),
      onError: hex(scheme.onError),
      errorContainer: hex(scheme.errorContainer),
      onErrorContainer: hex(scheme.onErrorContainer),
      background: hex(scheme.background),
      onBackground: hex(scheme.onBackground),
      surface: hex(scheme.surface),
      onSurface: hex(scheme.onSurface),
      surfaceVariant: hex(scheme.surfaceVariant),
      onSurfaceVariant: hex(scheme.onSurfaceVariant),
      surfaceDisabled: withAlpha(hex(scheme.onSurface), 0.12),
      onSurfaceDisabled: withAlpha(hex(scheme.onSurface), 0.38),
      outline: hex(scheme.outline),
      outlineVariant: hex(scheme.outlineVariant),
      inverseSurface: hex(scheme.inverseSurface),
      inverseOnSurface: hex(scheme.inverseOnSurface),
      inversePrimary: hex(scheme.inversePrimary),
      shadow: hex(scheme.shadow),
      scrim: hex(scheme.scrim),
      backdrop: withAlpha(hex(scheme.scrim), 0.4),
      elevation: {
        level0: 'transparent',
        level1: hex(scheme.surfaceContainerLow),
        level2: hex(scheme.surfaceContainer),
        level3: hex(scheme.surfaceContainerHigh),
        level4: hex(scheme.surfaceContainerHigh),
        level5: hex(scheme.surfaceContainerHighest),
      },
    },
  };
}
