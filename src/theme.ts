import { Platform, type ViewStyle } from 'react-native';

/**
 * Central design tokens. Every component pulls colours, spacing and radii
 * from here so the look stays consistent across the app.
 */
export const colors = {
  background: '#07080C',
  surface: 'rgba(12, 14, 21, 0.82)',
  surfaceSolid: '#12141C',
  surfaceElevated: 'rgba(20, 23, 33, 0.94)',
  border: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.22)',
  overlay: 'rgba(8, 9, 14, 0.68)',
  overlayBorder: 'rgba(255, 255, 255, 0.12)',
  overlayEdge: 'rgba(8, 9, 14, 0.96)',
  overlayEmpty: 'rgba(255, 255, 255, 0.04)',
  text: '#FFFFFF',
  textSecondary: 'rgba(255, 255, 255, 0.72)',
  textMuted: 'rgba(255, 255, 255, 0.50)',
  accent: '#FF4A5E',
  accentSoft: 'rgba(255, 74, 94, 0.16)',
  pause: '#FFB224',
  pauseSoft: 'rgba(255, 178, 36, 0.16)',
  success: '#3DDC97',
  successSoft: 'rgba(61, 220, 151, 0.16)',
  track: 'rgba(255, 255, 255, 0.18)',
  scrim: 'rgba(0, 0, 0, 0.58)',
  /** Borderless see-through fill for controls floating over the camera. */
  glass: 'rgba(0, 0, 0, 0.34)',
  glassPressed: 'rgba(0, 0, 0, 0.5)',
  /** Shadow that keeps white text readable over any camera image. */
  textHalo: 'rgba(0, 0, 0, 0.75)',
} as const;

/**
 * Dark green look for the Settings page, built around the app icon's green
 * (#15803D).
 */
export const greenTheme = {
  sheet: '#08160F',
  sheetBorder: 'rgba(74, 222, 128, 0.16)',
  card: '#0F2419',
  cardBorder: 'rgba(74, 222, 128, 0.10)',
  divider: 'rgba(134, 239, 172, 0.14)',
  iconWell: 'rgba(34, 197, 94, 0.16)',
  icon: '#86EFAC',
  /** Section headings. */
  heading: '#4ADE80',
  /** Switches "on", selected options. */
  accent: '#16A34A',
  /** The app icon's green: selected segment fill. */
  accentDeep: '#15803D',
  accentBright: '#22C55E',
  accentSoft: 'rgba(34, 197, 94, 0.14)',
  accentBorder: 'rgba(74, 222, 128, 0.55)',
  control: 'rgba(134, 239, 172, 0.10)',
  track: 'rgba(134, 239, 172, 0.16)',
  well: 'rgba(0, 0, 0, 0.28)',
  textMuted: 'rgba(220, 252, 231, 0.55)',
  textSecondary: 'rgba(220, 252, 231, 0.78)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  pill: 999,
} as const;

export const shadows: Record<'floating' | 'sheet' | 'thumb', ViewStyle | undefined> = {
  floating: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#000000',
      shadowOpacity: 0.35,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
    },
    default: { elevation: 10 },
  }),
  sheet: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: -8 },
    },
    default: { elevation: 24 },
  }),
  thumb: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#000000',
      shadowOpacity: 0.35,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
    },
    default: { elevation: 4 },
  }),
};
