import { MD3DarkTheme, type MD3Theme } from 'react-native-paper';

/** The Studio is always black with one blue, whatever the app theme is, so the colours of the video are easy to judge. */
export const studioTheme: MD3Theme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: '#1A82EC',
    onPrimary: '#FFFFFF',
    primaryContainer: '#0F2B47',
    onPrimaryContainer: '#CFE6FF',
    secondaryContainer: '#232327',
    onSecondaryContainer: '#F4F4F5',
    background: '#0A0A0B',
    onBackground: '#F4F4F5',
    surface: '#121214',
    onSurface: '#F4F4F5',
    surfaceVariant: '#242428',
    onSurfaceVariant: '#A9A9B0',
    outline: '#5C5C63',
    outlineVariant: '#2B2B30',
    elevation: { level0: 'transparent', level1: '#161618', level2: '#1A1A1D', level3: '#1E1E21', level4: '#202024', level5: '#242428' },
  },
};

/** See-through grey of the cards on the timeline and of the tool bar. */
export const glass = {
  fill: 'rgba(255,255,255,0.08)',
  button: 'rgba(255,255,255,0.09)',
  line: 'rgba(255,255,255,0.20)',
  chosen: 'rgba(26,130,236,0.22)',
};
