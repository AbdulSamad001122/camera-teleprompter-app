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
 * Dark, minimal look for the Settings page: near-black and quiet greys,
 * with the app icon's green (#15803D) only on switches and selections.
 */
export const greenTheme = {
  sheet: '#0B0C0D',
  sheetBorder: 'rgba(255, 255, 255, 0.06)',
  card: '#141616',
  cardBorder: 'transparent',
  divider: 'rgba(255, 255, 255, 0.06)',
  iconWell: 'rgba(255, 255, 255, 0.05)',
  icon: 'rgba(255, 255, 255, 0.62)',
  /** Section headings. */
  heading: 'rgba(255, 255, 255, 0.42)',
  /** Switches "on", selected options. */
  accent: '#15803D',
  /** The app icon's green: selected segment fill. */
  accentDeep: '#166534',
  accentBright: '#16A34A',
  accentSoft: 'rgba(21, 128, 61, 0.12)',
  accentBorder: 'rgba(22, 163, 74, 0.45)',
  control: 'rgba(255, 255, 255, 0.07)',
  track: 'rgba(255, 255, 255, 0.12)',
  well: 'rgba(255, 255, 255, 0.04)',
  /** Reel folders; the green ones are for the reel being recorded. */
  folderBack: '#2A302D',
  folderFront: '#1B1F1D',
  folderPaper: '#0F1211',
  folderBackCurrent: '#0F4424',
  folderIcon: '#4ADE80',
  textMuted: 'rgba(255, 255, 255, 0.45)',
  textSecondary: 'rgba(255, 255, 255, 0.68)',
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
